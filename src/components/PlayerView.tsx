import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/tvEngine';
import type { EngineSettings, SponsorSegment, VideoItem } from '../types';

const ALLOWED_YT_ORIGINS = new Set([
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
]);

export interface PlayerHandle {
  seekBy: (seconds: number) => void;
  togglePlayPause: () => void;
  togglePiP: () => void;
  toggleMute: () => void;
}

interface PlayerViewProps {
  video: VideoItem;
  settings: EngineSettings;
  isSaved: boolean;
  onToggleSave: (video: VideoItem) => void;
  onBack: () => void;
  onPlayingChange: (playing: boolean) => void;
  onNotify: (message: string) => void;
}

export const PlayerView = forwardRef<PlayerHandle, PlayerViewProps>(function PlayerView(
  { video, settings, isSaved, onToggleSave, onBack, onPlayingChange, onNotify },
  ref
) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const [segments, setSegments] = useState<SponsorSegment[]>([]);
  const [isPlaying, setIsPlaying] = useState(true);
  const [userMuted, setUserMuted] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const lastTimeRef = useRef<number>(0);
  const lastSkippedRef = useRef<Record<string, number>>({});
  const lastAudioGuardRef = useRef<number>(0);

  // Reset per-video playback state when switching videos
  useEffect(() => {
    lastTimeRef.current = 0;
    lastSkippedRef.current = {};
    lastAudioGuardRef.current = 0;
    setIsPlaying(true);
    setUserMuted(false);
    setMediaError(null);
    onPlayingChange(true);
  }, [video.id, video.source, onPlayingChange]);

  const sendYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      'https://www.youtube-nocookie.com'
    );
  }, []);

  // Fetch real SponsorBlock segments when a YouTube video loads
  useEffect(() => {
    if (video.source !== 'youtube' || !settings.sponsorBlockEnabled) {
      setSegments([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/sponsorblock?videoId=${encodeURIComponent(video.id)}`)
      .then((res) => (res.ok ? res.json() : { segments: [] }))
      .then((data: { segments?: SponsorSegment[] }) => {
        if (!cancelled && Array.isArray(data.segments)) {
          setSegments(data.segments);
        }
      })
      .catch(() => {
        if (!cancelled) setSegments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [video.id, video.source, settings.sponsorBlockEnabled]);

  // Listen for YouTube iframe state/time updates & run SponsorBlock skip
  useEffect(() => {
    if (video.source !== 'youtube') return;

    const handleMessage = (event: MessageEvent) => {
      if (typeof event.origin !== 'string' || !ALLOWED_YT_ORIGINS.has(event.origin)) return;
      let payload: Record<string, unknown>;
      try {
        payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!payload || typeof payload !== 'object') return;

      const info = payload.info as Record<string, unknown> | undefined;
      if (info && typeof info.playerState === 'number') {
        const playing = info.playerState === 1;
        setIsPlaying(playing);
        onPlayingChange(playing);
      }

      if (info && typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) {
        lastTimeRef.current = info.currentTime;
        if (settings.sponsorBlockEnabled && segments.length > 0) {
          const now = Date.now();
          for (const seg of segments) {
            const segKey = `${seg.category}:${seg.start}-${seg.end}`;
            const lastSkip = lastSkippedRef.current[segKey] ?? 0;
            if (
              info.currentTime >= seg.start &&
              info.currentTime < seg.end - 0.3 &&
              now - lastSkip > 2000
            ) {
              lastSkippedRef.current[segKey] = now;
              lastTimeRef.current = seg.end;
              sendYouTubeCommand('seekTo', [seg.end, true]);
              onNotify(`SponsorBlock: ${seg.category} atlandı`);
              break;
            }
          }
        }
      }

      // Audio Guard for YouTube iframe: unmute if player auto-muted outside user request
      if (
        settings.audioGuardEnabled &&
        !userMuted &&
        info &&
        (info.muted === true || (typeof info.volume === 'number' && info.volume < 10))
      ) {
        const now = Date.now();
        if (now - lastAudioGuardRef.current > 1500) {
          lastAudioGuardRef.current = now;
          sendYouTubeCommand('unMute');
          sendYouTubeCommand('setVolume', [100]);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    const subscribe = () => {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: video.id }),
        'https://www.youtube-nocookie.com'
      );
    };
    const timer = window.setInterval(subscribe, 1000);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(timer);
    };
  }, [
    video.id,
    video.source,
    segments,
    settings.sponsorBlockEnabled,
    settings.audioGuardEnabled,
    userMuted,
    sendYouTubeCommand,
    onPlayingChange,
    onNotify,
  ]);

  // Audio Guard for direct HTML5 <video> elements (mirrors main.py lines 38-80)
  useEffect(() => {
    if (video.source !== 'direct' || !settings.audioGuardEnabled) return;
    const id = window.setInterval(() => {
      const el = videoElRef.current;
      if (!el || userMuted) return;
      if (el.muted) el.muted = false;
      if (el.volume < 0.1) el.volume = 1.0;
    }, 300);
    return () => window.clearInterval(id);
  }, [video.source, settings.audioGuardEnabled, userMuted]);

  const seekBy = useCallback(
    (delta: number) => {
      if (video.source === 'direct' && videoElRef.current) {
        const el = videoElRef.current;
        if (Number.isFinite(el.duration)) {
          el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + delta));
        }
        return;
      }
      const next = Math.max(0, lastTimeRef.current + delta);
      lastTimeRef.current = next;
      sendYouTubeCommand('seekTo', [next, true]);
    },
    [video.source, sendYouTubeCommand]
  );

  const togglePlayPause = useCallback(() => {
    if (video.source === 'direct' && videoElRef.current) {
      const el = videoElRef.current;
      if (el.paused) {
        el.play().catch(() => {});
        setIsPlaying(true);
        onPlayingChange(true);
      } else {
        el.pause();
        setIsPlaying(false);
        onPlayingChange(false);
      }
      return;
    }
    if (isPlaying) {
      sendYouTubeCommand('pauseVideo');
      setIsPlaying(false);
      onPlayingChange(false);
    } else {
      sendYouTubeCommand('playVideo');
      setIsPlaying(true);
      onPlayingChange(true);
    }
  }, [video.source, isPlaying, sendYouTubeCommand, onPlayingChange]);

  const togglePiP = useCallback(async () => {
    const el = videoElRef.current;
    if (!el) {
      onNotify('PiP yalnızca doğrudan medya (MP4/WebM) oynatımında kullanılabilir.');
      return;
    }
    try {
      el.removeAttribute('disablepictureinpicture');
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      onNotify('Tarayıcı PiP modunu başlatamadı.');
    }
  }, [onNotify]);

  const toggleMute = useCallback(() => {
    const nextMuted = !userMuted;
    setUserMuted(nextMuted);
    if (video.source === 'direct' && videoElRef.current) {
      videoElRef.current.muted = nextMuted;
      return;
    }
    sendYouTubeCommand(nextMuted ? 'mute' : 'unMute');
  }, [userMuted, video.source, sendYouTubeCommand]);

  useImperativeHandle(
    ref,
    () => ({
      seekBy,
      togglePlayPause,
      togglePiP,
      toggleMute,
    }),
    [seekBy, togglePlayPause, togglePiP, toggleMute]
  );

  const originParam =
    typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null'
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    video.id
  )}?autoplay=1&enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3${originParam}`;
  const safeExternalUrl = isSafeHttpUrl(video.url) ? video.url : undefined;

  return (
    <div className="flex h-full flex-col bg-[#090a0f]">
      <div className="flex items-center justify-between gap-4 border-b border-white/8 px-5 py-3 pr-28 sm:pr-32">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-semibold text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:border-white focus:bg-[#0a84ff] focus:outline-none"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Geri</span>
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-white">{video.title}</h2>
            <p className="truncate text-xs text-white/50">{video.channel}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            title={userMuted ? 'Sesi aç' : 'Sessize al'}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/80 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
          >
            {userMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => onToggleSave(video)}
            title={isSaved ? 'Kitaplıktan çıkar' : 'Kitaplığa kaydet'}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus:outline-none ${
              isSaved
                ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                : 'border-white/10 bg-white/5 text-white/80 hover:border-white hover:bg-white/10'
            }`}
          >
            {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            <span className="hidden sm:inline">{isSaved ? 'Kaydedildi' : 'Kaydet'}</span>
          </button>

          {safeExternalUrl && (
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Harici bağlantıyı aç"
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/70 transition hover:border-white hover:text-white"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>

      <div className="relative flex-1 bg-black">
        {video.source === 'youtube' ? (
          <iframe
            ref={iframeRef}
            title={video.title}
            src={embedUrl}
            onLoad={() => {
              iframeRef.current?.contentWindow?.postMessage(
                JSON.stringify({ event: 'listening', id: video.id }),
                'https://www.youtube-nocookie.com'
              );
            }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : mediaError ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-sm font-semibold text-white/85">{mediaError}</p>
            {safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0a84ff] px-4 py-2 text-sm font-bold text-white transition hover:brightness-110"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Bağlantıyı yeni sekmede aç</span>
              </a>
            )}
          </div>
        ) : (
          <video
            ref={videoElRef}
            src={safeExternalUrl}
            controls
            autoPlay
            playsInline
            onPlay={() => {
              setIsPlaying(true);
              onPlayingChange(true);
            }}
            onPause={() => {
              setIsPlaying(false);
              onPlayingChange(false);
            }}
            onError={() => {
              setMediaError('Medya akışı yüklenemedi. Bağlantının erişilebilir ve tarayıcı destekli (MP4/WebM) olduğundan emin olun.');
              onPlayingChange(false);
            }}
            className="h-full w-full bg-black object-contain"
          />
        )}
      </div>
    </div>
  );
});
