import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  FolderInput,
  Maximize,
  Maximize2,
  Mic,
  Minimize,
  Minimize2,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/tvEngine';
import { qualityDisplayLabel } from '../lib/voiceAgent';
import type {
  EngineSettings,
  OrientationPreference,
  SponsorSegment,
  VideoItem,
  VideoQuality,
} from '../types';

const ALLOWED_YT_ORIGINS = new Set([
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
]);

const QUALITY_OPTIONS: Array<{ value: VideoQuality; label: string }> = [
  { value: 'default', label: 'Oto' },
  { value: 'hd1080', label: '1080p' },
  { value: 'hd720', label: '720p' },
  { value: 'large', label: '480p' },
  { value: 'medium', label: '360p' },
];

export interface PlayerHandle {
  seekBy: (seconds: number) => void;
  togglePlayPause: () => void;
  setPlayState: (play: boolean) => void;
  keepPlaying: () => void;
  togglePiP: () => void;
  toggleMute: () => void;
  setMuteState: (mute: boolean) => void;
  setQuality: (quality: VideoQuality) => void;
  requestFullscreen: () => void;
  exitFullscreen: () => void;
}

interface PlayerViewProps {
  video: VideoItem;
  settings: EngineSettings;
  quality: VideoQuality;
  fillScreen: boolean;
  isFullscreen: boolean;
  orientationMode: OrientationPreference;
  isSaved: boolean;
  assistantActive?: boolean;
  currentFolderName?: string;
  onToggleSave: (video: VideoItem) => void;
  onOpenFolderPicker?: (video: VideoItem) => void;
  onChangeQuality: (quality: VideoQuality) => void;
  onToggleFullscreen: (force?: boolean) => void;
  onToggleFillScreen: (force?: boolean) => void;
  onCycleOrientation: () => void;
  onBack: () => void;
  onOpenVoice: () => void;
  onPlayingChange: (playing: boolean) => void;
  onAutoFallback?: (failedVideo: VideoItem, reason: string) => void;
  onNotify: (message: string) => void;
}

export const PlayerView = forwardRef<PlayerHandle, PlayerViewProps>(function PlayerView(
  {
    video,
    settings,
    quality,
    fillScreen,
    isFullscreen,
    orientationMode,
    isSaved,
    assistantActive = false,
    currentFolderName,
    onToggleSave,
    onOpenFolderPicker,
    onChangeQuality,
    onToggleFullscreen,
    onToggleFillScreen,
    onCycleOrientation,
    onBack,
    onOpenVoice,
    onPlayingChange,
    onAutoFallback,
    onNotify,
  },
  ref
) {
  const stageRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const [segments, setSegments] = useState<SponsorSegment[]>([]);
  const [isPlaying, setIsPlaying] = useState(true);
  const [userMuted, setUserMuted] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [useStreamProxy, setUseStreamProxy] = useState(false);
  const [embedStartSec, setEmbedStartSec] = useState<number>(0);
  const [ytHostMode, setYtHostMode] = useState<'nocookie' | 'standard'>('nocookie');
  const [ytOriginMode, setYtOriginMode] = useState<'with_origin' | 'no_origin'>('with_origin');

  const lastTimeRef = useRef<number>(0);
  const lastSkippedRef = useRef<Record<string, number>>({});
  const lastAudioGuardRef = useRef<number>(0);
  const userPausedRef = useRef<boolean>(false);
  const autoResumeUntilRef = useRef<number>(0);
  const assistantActiveRef = useRef<boolean>(assistantActive);
  const prevAssistantActiveRef = useRef<boolean>(assistantActive);
  const ytStateRef = useRef<number>(-1);
  const seekResumeTimersRef = useRef<number[]>([]);
  const captionTimersRef = useRef<number[]>([]);
  const captionsClearedForVideoRef = useRef<boolean>(false);
  const fallbackTriggeredRef = useRef<boolean>(false);
  const prevQualityRef = useRef<VideoQuality>(quality);
  const prevVideoIdRef = useRef<string>(video.id);

  assistantActiveRef.current = assistantActive;

  const clearSeekTimers = useCallback(() => {
    for (const tid of seekResumeTimersRef.current) {
      window.clearTimeout(tid);
    }
    seekResumeTimersRef.current = [];
  }, []);

  const clearCaptionTimers = useCallback(() => {
    for (const tid of captionTimersRef.current) {
      window.clearTimeout(tid);
    }
    captionTimersRef.current = [];
  }, []);

  const activeYtOrigin =
    ytHostMode === 'standard' ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';

  const triggerAutoFallback = useCallback(
    (reason: string, fallbackMessage: string) => {
      if (fallbackTriggeredRef.current) return;
      fallbackTriggeredRef.current = true;
      setMediaError(fallbackMessage);
      onPlayingChange(false);
      onAutoFallback?.(video, reason);
    },
    [onAutoFallback, onPlayingChange, video]
  );

  const buildProxyUrl = useCallback(
    (targetUrl: string): string => {
      const refPart =
        video.streamReferer && isSafeHttpUrl(video.streamReferer)
          ? `&ref=${encodeURIComponent(video.streamReferer)}`
          : '';
      return `/api/stream-proxy?url=${encodeURIComponent(targetUrl)}${refPart}`;
    },
    [video.streamReferer]
  );

  const sendYouTubeCommand = useCallback(
    (func: string, args: unknown[] = []) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(JSON.stringify({ event: 'command', func, args }), activeYtOrigin);
    },
    [activeYtOrigin]
  );

  const disableYouTubeCaptions = useCallback(() => {
    if (!settings.subtitlesDisabled || video.source !== 'youtube') return;
    sendYouTubeCommand('unloadModule', ['captions']);
    sendYouTubeCommand('unloadModule', ['cc']);
    sendYouTubeCommand('setOption', ['captions', 'track', {}]);
  }, [settings.subtitlesDisabled, video.source, sendYouTubeCommand]);

  const enforceHtmlMediaAudioAndCaptions = useCallback(() => {
    const el = videoElRef.current;
    if (!el) return;

    if (el.textTracks) {
      for (let i = 0; i < el.textTracks.length; i++) {
        const track = el.textTracks[i];
        if (!track) continue;
        if (settings.subtitlesDisabled) {
          track.mode = 'disabled';
        }
      }
    }

    const mediaWithAudioTracks = el as HTMLVideoElement & {
      audioTracks?: ArrayLike<{ enabled: boolean; language?: string; label?: string }>;
    };
    if (settings.turkishDubbedEnabled && mediaWithAudioTracks.audioTracks && mediaWithAudioTracks.audioTracks.length > 1) {
      let trIdx = -1;
      for (let i = 0; i < mediaWithAudioTracks.audioTracks.length; i++) {
        const t = mediaWithAudioTracks.audioTracks[i];
        const lang = (t?.language || '').toLowerCase();
        const label = (t?.label || '').toLowerCase();
        if (lang.startsWith('tr') || lang === 'tur' || label.includes('türk') || label.includes('turkish')) {
          trIdx = i;
          break;
        }
      }
      if (trIdx !== -1) {
        for (let i = 0; i < mediaWithAudioTracks.audioTracks.length; i++) {
          const track = mediaWithAudioTracks.audioTracks[i];
          if (track) track.enabled = i === trIdx;
        }
      }
    }
  }, [settings.subtitlesDisabled, settings.turkishDubbedEnabled]);

  // Reset per-video playback state when switching videos
  useEffect(() => {
    prevVideoIdRef.current = video.id;
    lastTimeRef.current = 0;
    lastSkippedRef.current = {};
    lastAudioGuardRef.current = 0;
    userPausedRef.current = false;
    ytStateRef.current = -1;
    captionsClearedForVideoRef.current = false;
    fallbackTriggeredRef.current = false;
    autoResumeUntilRef.current = Date.now() + 2500;
    clearSeekTimers();
    clearCaptionTimers();
    setEmbedStartSec(0);
    setYtHostMode('nocookie');
    setYtOriginMode('with_origin');
    setIsPlaying(true);
    setUserMuted(false);
    setMediaError(null);
    setUseStreamProxy(false);
    onPlayingChange(true);
    return () => {
      clearSeekTimers();
      clearCaptionTimers();
    };
  }, [video.id, video.source, onPlayingChange, clearSeekTimers, clearCaptionTimers]);

  // Apply subtitle / dubbing setting changes live on active player
  useEffect(() => {
    if (video.source === 'youtube' && settings.subtitlesDisabled) {
      captionsClearedForVideoRef.current = false;
      disableYouTubeCaptions();
    } else if (video.source === 'direct') {
      enforceHtmlMediaAudioAndCaptions();
    }
  }, [video.source, settings.subtitlesDisabled, settings.turkishDubbedEnabled, disableYouTubeCaptions, enforceHtmlMediaAudioAndCaptions]);

  // Preserve current playback position & nudge YouTube player quality when quality changes
  useEffect(() => {
    if (prevQualityRef.current === quality) return;
    prevQualityRef.current = quality;
    if (video.source !== 'youtube') return;

    const currentSec = Math.floor(lastTimeRef.current);
    if (currentSec > 2) {
      setEmbedStartSec(currentSec);
    }
    if (quality !== 'default') {
      sendYouTubeCommand('setPlaybackQuality', [quality]);
      sendYouTubeCommand('setPlaybackQualityRange', [quality, quality]);
    }
  }, [quality, video.source, sendYouTubeCommand]);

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

      if (payload.event === 'onError' && typeof payload.info === 'number') {
        const errCode = payload.info;
        if (errCode === 100 || errCode === 101 || errCode === 150 || errCode === 152 || errCode === 153) {
          const cur = Math.floor(lastTimeRef.current);
          if (cur > 2) setEmbedStartSec(cur);
          if (ytHostMode === 'nocookie') {
            setYtHostMode('standard');
            return;
          }
          if (ytOriginMode === 'with_origin') {
            setYtOriginMode('no_origin');
            return;
          }
          triggerAutoFallback(
            `YouTube embed kısıtlaması (${errCode})`,
            'Bu video sahibi tarafından harici oynatıcıda sınırlandırılmış. Sonraki kaynağa geçiliyor veya YouTube üzerinden açabilirsiniz.'
          );
          return;
        }
      }

      const info = payload.info as Record<string, unknown> | undefined;
      if (info && typeof info.playerState === 'number') {
        ytStateRef.current = info.playerState;
        const playing = info.playerState === 1;
        if (playing && settings.subtitlesDisabled && !captionsClearedForVideoRef.current) {
          captionsClearedForVideoRef.current = true;
          disableYouTubeCaptions();
        }
        if (
          (info.playerState === 2 || info.playerState === 5) &&
          !userPausedRef.current &&
          (assistantActiveRef.current || Date.now() < autoResumeUntilRef.current)
        ) {
          sendYouTubeCommand('playVideo');
        } else {
          setIsPlaying(playing);
          onPlayingChange(playing);
        }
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
              autoResumeUntilRef.current = Date.now() + 2000;
              sendYouTubeCommand('seekTo', [seg.end, true]);
              sendYouTubeCommand('playVideo');
              onNotify(`SponsorBlock: ${seg.category} atlandı`);
              break;
            }
          }
        }
      }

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
        activeYtOrigin
      );
    };
    subscribe();
    const timer = window.setInterval(subscribe, 500);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(timer);
    };
  }, [
    video.id,
    video.source,
    segments,
    ytHostMode,
    ytOriginMode,
    activeYtOrigin,
    settings.sponsorBlockEnabled,
    settings.audioGuardEnabled,
    settings.subtitlesDisabled,
    userMuted,
    sendYouTubeCommand,
    disableYouTubeCaptions,
    triggerAutoFallback,
    onPlayingChange,
    onNotify,
  ]);

  // Audio Guard for direct HTML5 <video> elements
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

  const isHlsStream = (() => {
    if (video.streamType === 'hls') return true;
    if (!isSafeHttpUrl(video.url)) return false;
    try {
      return /\.m3u8(\?|$)/i.test(new URL(video.url).pathname) || /\.m3u8(\?|$)/i.test(video.url);
    } catch {
      return false;
    }
  })();

  // Attach HLS.js automatically via zero-403 /api/stream-proxy for .m3u8 streams (with native fallback)
  useEffect(() => {
    if (video.source !== 'direct') return;
    const el = videoElRef.current;
    if (!el || !isSafeHttpUrl(video.url)) return;
    if (!isHlsStream) return;

    const proxiedUrl = buildProxyUrl(video.url);

    if (Hls.isSupported()) {
      let recoveredMediaOnce = false;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hls.loadSource(proxiedUrl);
      hls.attachMedia(el);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        void el.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMediaOnce) {
          recoveredMediaOnce = true;
          hls.recoverMediaError();
          return;
        }
        triggerAutoFallback(
          'HLS akış erişim hatası',
          'HLS yayını yüklenemedi. Akış kaynağı şu an erişimi kısıtlıyor veya çevrimdışı olabilir.'
        );
      });
      return () => {
        hls.destroy();
      };
    }

    if (el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = proxiedUrl;
      void el.play().catch(() => {});
      return;
    }
    return undefined;
  }, [video.source, video.url, isHlsStream, buildProxyUrl, triggerAutoFallback]);

  const seekBy = useCallback(
    (delta: number) => {
      clearSeekTimers();
      userPausedRef.current = false;
      autoResumeUntilRef.current = Date.now() + 3000;

      if (video.source === 'direct' && videoElRef.current) {
        const el = videoElRef.current;
        const maxDur = Number.isFinite(el.duration) ? el.duration : Infinity;
        el.currentTime = Math.max(0, Math.min(maxDur, el.currentTime + delta));
        void el.play().catch(() => {});
        const t1 = window.setTimeout(() => {
          if (!userPausedRef.current && videoElRef.current?.paused) {
            void videoElRef.current.play().catch(() => {});
          }
        }, 180);
        const t2 = window.setTimeout(() => {
          if (!userPausedRef.current && videoElRef.current?.paused) {
            void videoElRef.current.play().catch(() => {});
          }
        }, 550);
        seekResumeTimersRef.current = [t1, t2];
        setIsPlaying(true);
        onPlayingChange(true);
        return;
      }

      const next = Math.max(0, lastTimeRef.current + delta);
      lastTimeRef.current = next;
      sendYouTubeCommand('seekTo', [next, true]);
      sendYouTubeCommand('playVideo');
      const t1 = window.setTimeout(() => {
        if (!userPausedRef.current) {
          sendYouTubeCommand('playVideo');
        }
      }, 280);
      const t2 = window.setTimeout(() => {
        if (!userPausedRef.current) {
          sendYouTubeCommand('playVideo');
        }
      }, 850);
      seekResumeTimersRef.current = [t1, t2];
      setIsPlaying(true);
      onPlayingChange(true);
    },
    [video.source, sendYouTubeCommand, onPlayingChange, clearSeekTimers]
  );

  const setPlayState = useCallback(
    (play: boolean) => {
      userPausedRef.current = !play;
      if (!play) {
        autoResumeUntilRef.current = 0;
        clearSeekTimers();
      }
      if (video.source === 'direct' && videoElRef.current) {
        const el = videoElRef.current;
        if (play) {
          el.play().catch(() => {});
        } else {
          el.pause();
        }
        setIsPlaying(play);
        onPlayingChange(play);
        return;
      }
      sendYouTubeCommand(play ? 'playVideo' : 'pauseVideo');
      setIsPlaying(play);
      onPlayingChange(play);
    },
    [video.source, sendYouTubeCommand, onPlayingChange, clearSeekTimers]
  );

  const keepPlaying = useCallback(() => {
    if (userPausedRef.current) return;
    if (video.source === 'direct' && videoElRef.current) {
      const el = videoElRef.current;
      if (el.paused && !el.ended) {
        void el.play().catch(() => {});
        setIsPlaying(true);
        onPlayingChange(true);
      }
      return;
    }
    if (video.source === 'youtube' && ytStateRef.current !== 1 && ytStateRef.current !== 0) {
      sendYouTubeCommand('playVideo');
    }
  }, [video.source, sendYouTubeCommand, onPlayingChange]);

  // Guard playback silently whenever the voice assistant opens or closes
  useEffect(() => {
    if (prevAssistantActiveRef.current === assistantActive) return;
    prevAssistantActiveRef.current = assistantActive;
    if (userPausedRef.current) return;

    autoResumeUntilRef.current = Math.max(autoResumeUntilRef.current, Date.now() + 3500);
    keepPlaying();
    const t1 = window.setTimeout(keepPlaying, 280);
    const t2 = window.setTimeout(keepPlaying, 900);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [assistantActive, keepPlaying]);

  const togglePlayPause = useCallback(() => {
    setPlayState(!isPlaying);
  }, [isPlaying, setPlayState]);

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

  const setMuteState = useCallback(
    (mute: boolean) => {
      setUserMuted(mute);
      if (video.source === 'direct' && videoElRef.current) {
        videoElRef.current.muted = mute;
        return;
      }
      sendYouTubeCommand(mute ? 'mute' : 'unMute');
    },
    [video.source, sendYouTubeCommand]
  );

  const toggleMute = useCallback(() => {
    setMuteState(!userMuted);
  }, [userMuted, setMuteState]);

  const setQuality = useCallback(
    (nextQuality: VideoQuality) => {
      onChangeQuality(nextQuality);
      if (video.source === 'youtube' && nextQuality !== 'default') {
        sendYouTubeCommand('setPlaybackQuality', [nextQuality]);
        sendYouTubeCommand('setPlaybackQualityRange', [nextQuality, nextQuality]);
      } else if (video.source === 'direct') {
        onNotify(
          `Doğrudan medya akışında kalite kaynak dosyaya bağlıdır (${qualityDisplayLabel(nextQuality)} tercih olarak kaydedildi).`
        );
      }
    },
    [onChangeQuality, video.source, sendYouTubeCommand, onNotify]
  );

  const requestFullscreen = useCallback(() => {
    onToggleFullscreen(true);
  }, [onToggleFullscreen]);

  const exitFullscreen = useCallback(() => {
    onToggleFullscreen(false);
  }, [onToggleFullscreen]);

  useImperativeHandle(
    ref,
    () => ({
      seekBy,
      togglePlayPause,
      setPlayState,
      keepPlaying,
      togglePiP,
      toggleMute,
      setMuteState,
      setQuality,
      requestFullscreen,
      exitFullscreen,
    }),
    [
      seekBy,
      togglePlayPause,
      setPlayState,
      keepPlaying,
      togglePiP,
      toggleMute,
      setMuteState,
      setQuality,
      requestFullscreen,
      exitFullscreen,
    ]
  );

  const originParam =
    ytOriginMode === 'with_origin' &&
    typeof window !== 'undefined' &&
    window.location.origin &&
    window.location.origin !== 'null'
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  const qualityParam = quality !== 'default' ? `&vq=${encodeURIComponent(quality)}` : '';
  const startParam = embedStartSec > 2 ? `&start=${embedStartSec}` : '';
  const dubParam = settings.turkishDubbedEnabled ? '&hl=tr' : '';
  const captionParam = settings.subtitlesDisabled ? '&cc_load_policy=0' : '&cc_load_policy=1&cc_lang_pref=tr';

  const embedUrl = `${activeYtOrigin}/embed/${encodeURIComponent(
    video.id
  )}?autoplay=1&enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3${dubParam}${captionParam}${qualityParam}${startParam}${originParam}`;
  const providerBadge =
    video.provider || (video.source === 'direct' ? 'Doğrudan' : 'YouTube');
  const safeExternalUrl = isSafeHttpUrl(video.url) ? video.url : undefined;

  const orientationLabel =
    orientationMode === 'landscape'
      ? 'Yatay'
      : orientationMode === 'portrait'
        ? 'Dikey'
        : 'Oto Yön';

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#090a0f]">
      {!fillScreen && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/8 px-3 py-2.5 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onBack}
              className="flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/12 bg-white/6 px-3 py-1.5 text-sm font-semibold text-white/90 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:border-white focus:bg-[#0a84ff] focus:outline-none"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Geri</span>
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-bold text-white sm:text-base">{video.title}</h2>
              <div className="flex items-center gap-1.5 text-xs text-white/55">
                <span className="truncate">{video.channel}</span>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 font-semibold text-[#86c5ff]">{providerBadge}</span>
                {video.isTurkishDubbed && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 font-semibold text-[#9ef5aa]">TR Dublaj</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Quality Selector */}
            <label className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/6 px-2.5 py-1 text-xs font-semibold text-white/85">
              <span className="hidden text-white/55 sm:inline">Kalite</span>
              <select
                data-tv-focusable="true"
                aria-label="Video kalitesi"
                value={quality}
                onChange={(e) => setQuality(e.target.value as VideoQuality)}
                className="cursor-pointer bg-transparent text-xs font-bold text-white focus:outline-none"
              >
                {QUALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[#14161f] text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Fill Screen (Ekranı Kapla) */}
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => onToggleFillScreen()}
              title="Ekranı Kapla"
              className="flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/12 bg-white/6 px-2.5 py-1.5 text-xs font-semibold text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
            >
              <Maximize2 className="h-4 w-4" />
              <span className="hidden md:inline">Kapla</span>
            </button>

            {/* Fullscreen (Tam Ekran) */}
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => onToggleFullscreen()}
              title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran Yap'}
              className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus:outline-none ${
                isFullscreen
                  ? 'border-[#0a84ff] bg-[#0a84ff]/25 text-white'
                  : 'border-white/12 bg-white/6 text-white/85 hover:border-white hover:bg-[#0a84ff] hover:text-white'
              }`}
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              <span className="hidden md:inline">{isFullscreen ? 'Küçült' : 'Tam Ekran'}</span>
            </button>

            {/* Orientation Toggle (Yatay / Dikey / Oto) */}
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onCycleOrientation}
              title="Ekran yönünü değiştir (Yatay / Dikey / Otomatik)"
              className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus:outline-none ${
                orientationMode !== 'auto'
                  ? 'border-[#32d74b]/60 bg-[#32d74b]/15 text-white'
                  : 'border-white/12 bg-white/6 text-white/85 hover:border-white hover:bg-[#0a84ff] hover:text-white'
              }`}
            >
              <RotateCw className="h-4 w-4" />
              <span className="hidden lg:inline">{orientationLabel}</span>
            </button>

            <button
              type="button"
              data-tv-focusable="true"
              onClick={onOpenVoice}
              title="Sesli Komut Ver"
              className="flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/12 bg-[#0a84ff]/85 px-3 py-1.5 text-xs font-bold text-white transition hover:border-white hover:bg-[#0a84ff] focus:outline-none"
            >
              <Mic className="h-4 w-4" />
              <span className="hidden sm:inline">Sesli</span>
            </button>

            <button
              type="button"
              data-tv-focusable="true"
              onClick={toggleMute}
              title={userMuted ? 'Sesi aç' : 'Sessize al'}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/12 bg-white/6 p-2 text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
            >
              {userMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => onToggleSave(video)}
              title={isSaved ? 'Kitaplıktan çıkar' : 'Kitaplığa kaydet'}
              className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus:outline-none ${
                isSaved
                  ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                  : 'border-white/12 bg-white/6 text-white/85 hover:border-white hover:bg-white/10'
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              <span className="hidden sm:inline">{isSaved ? 'Kaydedildi' : 'Kaydet'}</span>
            </button>

            {onOpenFolderPicker && (
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onOpenFolderPicker(video)}
                title={
                  currentFolderName
                    ? `Klasör: ${currentFolderName} (Değiştir)`
                    : 'Videoyu klasöre yerleştir'
                }
                className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus:outline-none ${
                  currentFolderName
                    ? 'border-[#32d74b]/55 bg-[#32d74b]/15 text-[#9ef5aa]'
                    : 'border-white/12 bg-white/6 text-white/85 hover:border-white hover:bg-[#0a84ff] hover:text-white'
                }`}
              >
                <FolderInput className="h-4 w-4" />
                <span className="hidden md:inline max-w-[110px] truncate">
                  {currentFolderName || 'Klasör'}
                </span>
              </button>
            )}

            {safeExternalUrl && (
              <a
                href={safeExternalUrl}
                data-tv-focusable="true"
                target="_blank"
                rel="noopener noreferrer"
                title="Harici bağlantıyı aç"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/12 bg-white/6 p-2 text-white/75 transition hover:border-white hover:text-white focus:outline-none"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      )}

      <div ref={stageRef} className="group relative min-h-0 flex-1 overflow-hidden bg-black">
        {fillScreen && (
          <div className="pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-2 opacity-80 transition-opacity hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => onToggleFillScreen(false)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/25 bg-black/85 px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0a84ff] focus:outline-none"
            >
              <Minimize2 className="h-4 w-4" />
              <span>Normal Görünüm</span>
            </button>
          </div>
        )}

        {mediaError ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="max-w-lg text-sm font-semibold text-white/85">{mediaError}</p>
            {safeExternalUrl && (
              <a
                href={safeExternalUrl}
                data-tv-focusable="true"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0a84ff] px-4 py-2 text-sm font-bold text-white transition hover:brightness-110"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Bağlantıyı yeni sekmede aç</span>
              </a>
            )}
          </div>
        ) : video.source === 'youtube' ? (
          <iframe
            ref={iframeRef}
            title={video.title}
            src={embedUrl}
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => {
              iframeRef.current?.contentWindow?.postMessage(
                JSON.stringify({ event: 'listening', id: video.id }),
                activeYtOrigin
              );
              if (quality !== 'default') {
                sendYouTubeCommand('setPlaybackQuality', [quality]);
                sendYouTubeCommand('setPlaybackQualityRange', [quality, quality]);
              }
              if (settings.subtitlesDisabled) {
                clearCaptionTimers();
                disableYouTubeCaptions();
                captionTimersRef.current = [
                  window.setTimeout(disableYouTubeCaptions, 700),
                  window.setTimeout(disableYouTubeCaptions, 1800),
                ];
              }
            }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className={`h-full w-full border-0 ${
              fillScreen ? 'scale-[1.04]' : ''
            }`}
          />
        ) : (
          <video
            ref={videoElRef}
            src={
              safeExternalUrl && !isHlsStream
                ? useStreamProxy
                  ? buildProxyUrl(safeExternalUrl)
                  : safeExternalUrl
                : undefined
            }
            controls
            autoPlay
            playsInline
            onLoadedMetadata={() => enforceHtmlMediaAudioAndCaptions()}
            onPlay={() => {
              userPausedRef.current = false;
              enforceHtmlMediaAudioAndCaptions();
              setIsPlaying(true);
              onPlayingChange(true);
            }}
            onPause={(e) => {
              const el = e.currentTarget;
              if (
                !el.ended &&
                !userPausedRef.current &&
                (assistantActiveRef.current || Date.now() < autoResumeUntilRef.current)
              ) {
                void el.play().catch(() => {});
                return;
              }
              if (!el.ended) {
                userPausedRef.current = true;
              }
              setIsPlaying(false);
              onPlayingChange(false);
            }}
            onError={() => {
              if (safeExternalUrl && !isHlsStream && !useStreamProxy) {
                setUseStreamProxy(true);
                return;
              }
              triggerAutoFallback(
                'Medya akışı yüklenemedi',
                'Medya akışı yüklenemedi. Bağlantının erişilebilir ve desteklenen (HLS / MP4 / WebM) biçimde olduğundan emin olun.'
              );
            }}
            className={`h-full w-full bg-black ${fillScreen ? 'object-cover' : 'object-contain'}`}
          />
        )}
      </div>
    </div>
  );
});
