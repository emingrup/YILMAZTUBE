import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  FilePlus2,
  Film,
  Maximize,
  Minimize,
  Music2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MediaItem } from '../lib/store';
import { formatTime } from '../lib/store';

export interface PlayerHandle {
  togglePlay(): void;
  play(): void;
  pause(): void;
  seekBy(delta: number): void;
  mute(on: boolean): void;
  toggleMute(): void;
  toggleFullscreen(): void;
  requestPictureInPicture(): Promise<void>;
  isPlaying(): boolean;
  title(): string;
}

interface PlayerOverlayProps {
  item: MediaItem;
  qualityLabel?: string;
  hasPrev: boolean;
  hasNext: boolean;
  initialTime?: number;
  onSavePosition: (itemId: string, seconds: number) => void;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  onPickFiles: (files: FileList) => void;
}

export const PlayerOverlay = forwardRef<PlayerHandle, PlayerOverlayProps>(function PlayerOverlay(
  { item, qualityLabel, hasPrev, hasNext, initialTime = 0, onSavePosition, onClose, onNext, onPrev, onPickFiles },
  ref
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const hasMedia = Boolean(item.url);
  const isAudio = item.kind === 'audio';

  useEffect(() => {
    const id = window.setTimeout(() => playBtnRef.current?.focus(), 90);
    return () => window.clearTimeout(id);
  }, [item.id]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Save playback position when leaving this item
  useEffect(() => {
    return () => {
      const el = mediaRef.current;
      if (el && el.duration > 0 && Number.isFinite(el.currentTime) && el.currentTime > 1) {
        onSavePosition(item.id, el.currentTime);
      }
    };
  }, [item.id, onSavePosition]);

  const togglePlay = useCallback(() => {
    const el = mediaRef.current;
    if (el) {
      if (el.paused) {
        void el.play().catch(() => setMediaError('Oynatılamadı'));
      } else {
        el.pause();
      }
      return;
    }
    setPlaying((p) => !p);
  }, []);

  const play = useCallback(() => {
    const el = mediaRef.current;
    if (el) {
      void el.play().catch(() => setMediaError('Oynatılamadı'));
    } else {
      setPlaying(true);
    }
  }, []);

  const pause = useCallback(() => {
    const el = mediaRef.current;
    if (el) el.pause();
    setPlaying(false);
  }, []);

  const seekBy = useCallback((delta: number) => {
    const el = mediaRef.current;
    if (!el || !Number.isFinite(el.duration)) return;
    el.currentTime = Math.min(Math.max(0, el.currentTime + delta), el.duration);
    setCurrentTime(el.currentTime);
  }, []);

  const mute = useCallback((on: boolean) => {
    const el = mediaRef.current;
    if (el) el.muted = on;
    setMuted(on);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (mediaRef.current) mediaRef.current.muted = next;
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  const requestPictureInPicture = useCallback(async () => {
    const video = mediaRef.current;
    if (!(video instanceof HTMLVideoElement) || !document.pictureInPictureEnabled) {
      throw new Error('Picture-in-picture is unavailable');
    }
    await video.requestPictureInPicture();
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      togglePlay,
      play,
      pause,
      seekBy,
      mute,
      toggleMute,
      toggleFullscreen,
      requestPictureInPicture,
      isPlaying: () => playing,
      title: () => item.title,
    }),
    [togglePlay, play, pause, seekBy, mute, toggleMute, toggleFullscreen, requestPictureInPicture, playing, item.title]
  );

  const onLoaded = () => {
    const el = mediaRef.current;
    if (!el) return;
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    if (initialTime > 0 && initialTime < (el.duration || 0) - 2) {
      el.currentTime = initialTime;
      setCurrentTime(initialTime);
    }
  };

  const onTimeUpdate = () => {
    const el = mediaRef.current;
    if (el) setCurrentTime(el.currentTime);
  };

  const closePlayer = () => {
    const el = mediaRef.current;
    if (el && el.duration > 0) onSavePosition(item.id, el.currentTime);
    onClose();
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const Glyph = isAudio ? Music2 : Video;

  return (
    <div
      ref={rootRef}
      className="nv-player"
      data-tv-scope="player"
      role="dialog"
      aria-modal="true"
      aria-label={`Oynatıcı: ${item.title}`}
    >
      <div className="nv-player-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, minWidth: 0 }}>
          <span className="nv-stat-ico" aria-hidden="true">
            <Glyph size={19} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="nv-player-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {item.title}
            </div>
            <div className="nv-player-meta">
              {isAudio ? 'Ses' : 'Video'} · {item.format}
              {!isAudio && qualityLabel ? ` · ${qualityLabel}` : ''}
              {item.demo ? ' · Örnek kart' : ''}
            </div>
          </div>
        </div>
        <div className="nv-row" style={{ flexWrap: 'nowrap' }}>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <FilePlus2 size={15} /> Medya Aç
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn"
            aria-label="Oynatıcıyı kapat"
            title="Kapat (Esc)"
            onClick={closePlayer}
          >
            <X size={17} />
          </button>
          <input
            ref={fileInputRef}
            className="nv-hidden-input"
            type="file"
            accept="video/*,audio/*,.mkv,.m4v,.mov,.webm,.mp4,.mp3,.flac,.wav,.m4a,.ogg"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) onPickFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="nv-player-stage">
        {hasMedia && !isAudio ? (
          <video
            ref={(node) => {
              mediaRef.current = node;
            }}
            src={item.url}
            poster=""
            playsInline
            preload="metadata"
            onLoadedMetadata={onLoaded}
            onTimeUpdate={onTimeUpdate}
            onPlay={() => {
              setPlaying(true);
              setMediaError(null);
            }}
            onPause={() => {
              setPlaying(false);
              const el = mediaRef.current;
              if (el && el.duration > 0 && el.currentTime > 1) onSavePosition(item.id, el.currentTime);
            }}
            onEnded={() => {
              setPlaying(false);
              if (hasNext) onNext();
            }}
            onError={() => setMediaError('Oynatılamadı')}
          />
        ) : hasMedia && isAudio ? (
          <>
            <audio
              ref={(node) => {
                mediaRef.current = node;
              }}
              src={item.url}
              preload="metadata"
              onLoadedMetadata={onLoaded}
              onTimeUpdate={onTimeUpdate}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => {
                setPlaying(false);
                if (hasNext) onNext();
              }}
              onError={() => setMediaError('Oynatılamadı')}
            />
            <div className="nv-demo-stage">
              <span className="nv-demo-disc" aria-hidden="true">
                <Music2 size={44} strokeWidth={1.6} />
              </span>
              <div className="nv-demo-title">{item.title}</div>
              <div className="nv-eq" aria-hidden="true" style={{ opacity: playing ? 1 : 0.3 }}>
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <p className="nv-demo-text">{playing ? 'Oynatılıyor' : 'Hazır'}</p>
            </div>
          </>
        ) : (
          <div className="nv-demo-stage">
            <span className="nv-demo-disc" aria-hidden="true">
              <Film size={42} strokeWidth={1.6} />
            </span>
            <div className="nv-demo-title">{item.title}</div>
            <div className="nv-eq" aria-hidden="true" style={{ opacity: playing ? 1 : 0.25 }}>
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <p className="nv-demo-text">{mediaError || 'Örnek medya'}</p>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <FilePlus2 size={16} /> Medya Aç
            </button>
          </div>
        )}
        {hasMedia && mediaError ? (
          <div className="nv-demo-stage" style={{ position: 'absolute', inset: 0, background: 'rgba(4,4,6,0.86)' }}>
            <p className="nv-demo-text">{mediaError}</p>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <FilePlus2 size={16} /> Medya Aç
            </button>
          </div>
        ) : null}
      </div>

      <div className="nv-player-dock">
        <div className="nv-progress-row">
          <span>{hasMedia ? formatTime(currentTime) : '--:--'}</span>
          <input
            className="nv-range"
            type="range"
            data-tv-focusable="true"
            aria-label="Oynatma konumu"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.1}
            value={duration > 0 ? currentTime : 0}
            disabled={!hasMedia || duration <= 0}
            style={{ ['--fill' as string]: `${progressPercent}%` }}
            onChange={(e) => {
              const el = mediaRef.current;
              const next = Number(e.target.value);
              if (el) el.currentTime = next;
              setCurrentTime(next);
            }}
          />
          <span>{hasMedia && duration > 0 ? formatTime(duration) : item.duration}</span>
        </div>

        <div className="nv-dock-controls">
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl nv-icon-btn"
            style={{ flex: '0 0 46px' }}
            aria-label="Önceki medya"
            title="Önceki"
            disabled={!hasPrev}
            onClick={onPrev}
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl"
            aria-label="10 saniye geri"
            title="10 sn geri"
            disabled={!hasMedia}
            onClick={() => seekBy(-10)}
          >
            <RotateCcw size={16} /> 10
          </button>
          <button
            ref={playBtnRef}
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl nv-ctrl-main"
            aria-label={playing ? 'Duraklat' : 'Oynat'}
            onClick={togglePlay}
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            {playing ? 'Duraklat' : 'Oynat'}
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl"
            aria-label="10 saniye ileri"
            title="10 sn ileri"
            disabled={!hasMedia}
            onClick={() => seekBy(10)}
          >
            10 <RotateCw size={16} />
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl nv-icon-btn"
            style={{ flex: '0 0 46px' }}
            aria-label="Sonraki medya"
            title="Sonraki"
            disabled={!hasNext}
            onClick={onNext}
          >
            <SkipForward size={18} />
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl nv-icon-btn"
            style={{ flex: '0 0 46px' }}
            aria-label={muted ? 'Sesi aç' : 'Sesi kapat'}
            title={muted ? 'Sesi aç' : 'Sesi kapat'}
            onClick={toggleMute}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-ctrl nv-icon-btn"
            style={{ flex: '0 0 46px' }}
            aria-label={fullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
            title={fullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
            onClick={toggleFullscreen}
          >
            {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
        </div>
      </div>
    </div>
  );
});
