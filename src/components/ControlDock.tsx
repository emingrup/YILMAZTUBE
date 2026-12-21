import React, { useEffect, useRef } from 'react';
import {
  Home,
  ArrowLeft,
  Rewind,
  Play,
  Pause,
  FastForward,
  PictureInPicture2,
  Download,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { DownloadFeedback } from '../types';

interface ControlDockProps {
  visible: boolean;
  hasVideo: boolean;
  isPlaying: boolean;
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
  onDownload: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  visible,
  hasVideo,
  isPlaying,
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
  onDownload,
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
    'flex shrink-0 items-center gap-1.5 rounded-2xl border-2 border-transparent bg-white/6 px-3.5 py-2.5 text-sm font-bold text-[#f5f5f7] transition-all duration-150 hover:border-white hover:bg-[#0a84ff] hover:text-white focus:border-white focus:bg-[#0a84ff] focus:text-white focus:outline-none disabled:opacity-40 disabled:hover:border-transparent disabled:hover:bg-white/6';

  const downloadLabel =
    downloadFeedback.state === 'loading'
      ? 'İniyor...'
      : downloadFeedback.state === 'done'
        ? 'İndi'
        : downloadFeedback.state === 'error'
          ? 'Hata'
          : 'İndir';

  return (
    <div
      id="Dock"
      role="toolbar"
      aria-label="NovaTV Kumanda Çubuğu"
      className="animate-dock-in fixed top-5 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-[1220px] items-center gap-2 overflow-x-auto rounded-[24px] border-2 border-white/15 bg-[rgba(24,26,34,0.95)] px-3.5 py-2.5 shadow-2xl backdrop-blur-xl"
    >
      <button type="button" onClick={onHome} className={btnCls} title="Ana Ekran">
        <Home className="h-4 w-4" />
        <span>Ana</span>
      </button>

      <button
        type="button"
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
        onClick={onDownload}
        disabled={!hasVideo || downloadFeedback.state === 'loading'}
        className="flex shrink-0 items-center gap-1.5 rounded-2xl border-2 border-transparent bg-[#e62117] px-3.5 py-2.5 text-sm font-bold text-white transition-all duration-150 hover:border-white hover:brightness-110 focus:border-white focus:outline-none disabled:opacity-45 disabled:hover:border-transparent"
        title={downloadFeedback.message || 'Medyayı indir'}
      >
        <Download className="h-4 w-4" />
        <span>{downloadLabel}</span>
      </button>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit();
        }}
        className="min-w-[180px] flex-1"
      >
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Kumanda / Klavye ile TV'de Ara..."
          aria-label="Kumanda veya Klavye ile TV'de Ara"
          className="w-full rounded-2xl border-2 border-white/15 bg-[#14161f] px-4 py-2.5 text-[15px] text-white placeholder:text-white/40 focus:border-[#32d74b] focus:outline-none"
        />
      </form>

      <button type="button" onClick={onOpenSettings} className={btnCls} title="Motor Ayarları">
        <SlidersHorizontal className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label="Kumanda çubuğunu kapat"
        className={btnCls}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
