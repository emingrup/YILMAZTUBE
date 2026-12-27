import React, { useEffect, useRef } from 'react';
import {
  Home,
  ArrowLeft,
  Rewind,
  Play,
  Pause,
  FastForward,
  PictureInPicture2,
  Maximize,
  Minimize,
  Maximize2,
  Minimize2,
  Download,
  Mic,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { DownloadFeedback, DownloadFormat } from '../types';

interface ControlDockProps {
  visible: boolean;
  hasVideo: boolean;
  isPlaying: boolean;
  fillScreen: boolean;
  isFullscreen: boolean;
  downloadFormat: DownloadFormat;
  searchQuery: string;
  downloadFeedback: DownloadFeedback;
  canGoBack: boolean;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onHome: () => void;
  onBack: () => void;
  onSeekBack: () => void;
  onTogglePlay: () => void;
  onSeekForward: () => void;
  onPiP: () => void;
  onToggleFillScreen: () => void;
  onToggleFullscreen: () => void;
  onDownload: () => void;
  onOpenVoice: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  visible,
  hasVideo,
  isPlaying,
  fillScreen,
  isFullscreen,
  downloadFormat,
  searchQuery,
  downloadFeedback,
  canGoBack,
  onSearchChange,
  onSearchSubmit,
  onHome,
  onBack,
  onSeekBack,
  onTogglePlay,
  onSeekForward,
  onPiP,
  onToggleFillScreen,
  onToggleFullscreen,
  onDownload,
  onOpenVoice,
  onOpenSettings,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (visible) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [visible]);

  if (!visible) return null;

  const btnCls =
    'flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-transparent bg-white/8 px-3 py-2 text-xs sm:text-sm font-semibold text-[#f5f5f7] hover:border-white hover:bg-[#0a84ff] hover:text-white focus:border-white focus:bg-[#0a84ff] focus:text-white focus:outline-none disabled:opacity-40 disabled:hover:border-transparent disabled:hover:bg-white/8';

  const downloadLabel =
    downloadFeedback.state === 'loading'
      ? 'İniyor...'
      : downloadFeedback.state === 'done'
        ? 'İndi'
        : downloadFeedback.state === 'error'
          ? 'Hata'
          : `İndir (${downloadFormat.toUpperCase()})`;

  return (
    <section
      id="Dock"
      role="toolbar"
      aria-label="NovaTV Kumanda Çubuğu"
      className="animate-dock-in shrink-0 border-b border-white/10 bg-[#141720] px-3 py-2.5 sm:px-5"
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            data-tv-focusable="true"
            onClick={onHome}
            className={btnCls}
            title="Ana Ekran"
          >
            <Home className="h-4 w-4" />
            <span>Ana</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onBack}
            disabled={!canGoBack}
            className={btnCls}
            title="Geri"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Geri</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onSeekBack}
            disabled={!hasVideo}
            className={btnCls}
            title="10 saniye geri"
          >
            <Rewind className="h-4 w-4" />
            <span>-10s</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onTogglePlay}
            disabled={!hasVideo}
            className={btnCls}
            title="Oynat / Duraklat"
          >
            {isPlaying && hasVideo ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{isPlaying && hasVideo ? 'Duraklat' : 'Oynat'}</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onSeekForward}
            disabled={!hasVideo}
            className={btnCls}
            title="10 saniye ileri"
          >
            <FastForward className="h-4 w-4" />
            <span>+10s</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onPiP}
            disabled={!hasVideo}
            className={btnCls}
            title="Resim İçinde Resim"
          >
            <PictureInPicture2 className="h-4 w-4" />
            <span>PiP</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onToggleFillScreen}
            disabled={!hasVideo}
            className={btnCls}
            title="Ekranı Kapla"
          >
            {fillScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span>{fillScreen ? 'Normal' : 'Kapla'}</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onToggleFullscreen}
            className={btnCls}
            title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran Yap'}
          >
            {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            <span>{isFullscreen ? 'Küçült' : 'Tam Ekran'}</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onDownload}
            disabled={!hasVideo || downloadFeedback.state === 'loading'}
            className="flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-transparent bg-[#e62117] px-3 py-2 text-xs font-bold text-white transition-all duration-150 hover:border-white hover:brightness-110 focus:border-white focus:outline-none disabled:opacity-45 disabled:hover:border-transparent sm:text-sm"
            title={downloadFeedback.message || 'Medyayı indir'}
          >
            <Download className="h-4 w-4" />
            <span>{downloadLabel}</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onOpenVoice}
            className="flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-transparent bg-[#0a84ff] px-3 py-2 text-xs font-bold text-white transition-all duration-150 hover:border-white hover:brightness-110 focus:border-white focus:outline-none sm:text-sm"
            title="Sesli Asistan (Mikrofon)"
          >
            <Mic className="h-4 w-4" />
            <span>Sesli</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="flex min-w-[200px] flex-1 items-center gap-2"
        >
          <input
            ref={inputRef}
            type="text"
            data-tv-focusable="true"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Kumanda / Klavye ile TV'de Ara..."
            aria-label="Kumanda veya Klavye ile TV'de Ara"
            className="min-h-[42px] w-full rounded-xl border-2 border-white/15 bg-[#0b0d14] px-3.5 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#32d74b] focus:outline-none"
          />

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onOpenSettings}
            className={btnCls}
            title="Motor Ayarları"
            aria-label="Motor Ayarları"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onClose}
            aria-label="Kumanda çubuğunu kapat"
            className={btnCls}
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      </div>
    </section>
  );
};
