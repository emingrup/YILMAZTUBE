import React from 'react';
import { Loader2, MessageSquareText, Mic, MicOff, Play, Volume2, VolumeX, X, Check } from 'lucide-react';
import { isSafeHttpUrl } from '../lib/tvEngine';
import type { PendingAgentIntent, VideoItem } from '../types';

interface InteractiveVoicePopupProps {
  open: boolean;
  listening: boolean;
  processing: boolean;
  speakReplies: boolean;
  liveTranscript: string;
  replyText: string;
  actionLabel?: string;
  error?: boolean;
  pendingIntent: PendingAgentIntent | null;
  searchCandidates?: VideoItem[];
  pendingSelectedVideo?: VideoItem | null;
  onToggleListen: () => void;
  onToggleSpeakReplies: () => void;
  onOpenFullWindow: () => void;
  onQuickUtterance: (text: string) => void;
  onFinishTamam: () => void;
  onClose: () => void;
}

function getStepLabel(
  listening: boolean,
  processing: boolean,
  pendingIntent: PendingAgentIntent | null
): string {
  if (processing) return 'İşleniyor';
  if (pendingIntent === 'choose_search_result') return 'Video Seçimi';
  if (pendingIntent === 'choose_audio_variant') return 'Ses / Altyazı Seçimi';
  if (pendingIntent === 'confirm_open_video') return 'Oynatmaya Hazır';
  if (pendingIntent === 'choose_repo_result_to_play') return 'Repo Seçimi';
  if (pendingIntent === 'choose_repo_to_add') return 'Repo Ekleme';
  if (pendingIntent === 'choose_quality') return 'Kalite Seçimi';
  if (pendingIntent === 'choose_download_format') return 'İndirme Biçimi';
  if (listening) return 'Dinliyor';
  return 'Sesli Asistan';
}

export const InteractiveVoicePopup: React.FC<InteractiveVoicePopupProps> = ({
  open,
  listening,
  processing,
  speakReplies,
  liveTranscript,
  replyText,
  actionLabel,
  error = false,
  pendingIntent,
  searchCandidates = [],
  pendingSelectedVideo = null,
  onToggleListen,
  onToggleSpeakReplies,
  onOpenFullWindow,
  onQuickUtterance,
  onFinishTamam,
  onClose,
}) => {
  if (!open) return null;

  const stepLabel = getStepLabel(listening, processing, pendingIntent);

  return (
    <div
      data-tv-scope="voice-popup"
      role="dialog"
      aria-live="polite"
      aria-label="İnteraktif Sesli Asistan"
      className="pointer-events-none fixed right-0 bottom-20 left-0 z-40 flex justify-center px-3 md:bottom-5 md:px-6"
    >
      <div className="pointer-events-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-white/18 bg-[#141418]/95 shadow-[0_20px_60px_rgba(0,0,0,0.8)] backdrop-blur-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2.5 px-4 pt-3.5 pb-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onToggleListen}
              disabled={processing}
              title={listening ? 'Dinlemeyi durdur' : 'Konuşmaya başla'}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60 ${
                listening
                  ? 'bg-[#16a34a] shadow-[0_0_20px_rgba(22,163,74,0.55)]'
                  : 'bg-[#0a84ff] hover:brightness-110'
              }`}
            >
              {listening && (
                <span className="absolute inset-0 animate-ping rounded-xl bg-[#16a34a]/45" />
              )}
              {processing ? (
                <Loader2 className="relative h-5 w-5 animate-spin" />
              ) : listening ? (
                <Mic className="relative h-5 w-5" />
              ) : (
                <MicOff className="relative h-5 w-5" />
              )}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-bold text-white">{stepLabel}</span>
                {actionLabel && (
                  <span className="hidden truncate text-[11px] font-medium text-[#86c5ff] sm:inline">
                    · {actionLabel}
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-white/50">
                Durakladığınızda uygulanır · Bitirmek için &quot;tamam&quot; deyin
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onToggleSpeakReplies}
              title={speakReplies ? 'Sesli yanıtı kapat' : 'Sesli yanıtı aç'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/6 text-white/80 transition hover:bg-white/15 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onOpenFullWindow}
              title="Tam sohbet penceresini aç"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/6 text-white/80 transition hover:bg-white/15 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <MessageSquareText className="h-4 w-4" />
            </button>
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onClose}
              aria-label="Asistanı kapat"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/6 text-white/80 transition hover:bg-[#e62117] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Response & live transcript */}
        <div className="space-y-2.5 px-4 pb-3.5">
          {liveTranscript && (
            <div className="rounded-xl border border-[#32d74b]/35 bg-[#32d74b]/10 px-3 py-1.5 text-xs font-medium text-[#c5ffd0]">
              &ldquo;{liveTranscript}&rdquo;
            </div>
          )}

          {replyText && (
            <p
              className={`text-sm font-medium leading-snug ${
                error ? 'text-[#ffb4ae]' : 'text-white/95'
              }`}
            >
              {replyText}
            </p>
          )}

          {/* Video Preview Cards in interactive popup when choosing search results */}
          {pendingIntent === 'choose_search_result' && searchCandidates.length > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
              {searchCandidates.slice(0, 4).map((v, i) => {
                const thumb =
                  v.thumbnail && (isSafeHttpUrl(v.thumbnail) || v.thumbnail === '/icon.png')
                    ? v.thumbnail
                    : '/icon.png';
                return (
                  <button
                    key={`${v.source}:${v.id}`}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onQuickUtterance(`${i + 1}. video`)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-white/12 bg-[#1b1e2b] text-left transition hover:border-[#0a84ff] hover:bg-[#222636] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      <img
                        src={thumb}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition group-hover:scale-105"
                      />
                      <span className="absolute top-1.5 left-1.5 flex h-5 min-w-[20px] items-center justify-center rounded bg-[#0a84ff] px-1 text-[10px] font-extrabold text-white shadow">
                        {i + 1}
                      </span>
                      {v.provider && v.provider !== 'YouTube' && (
                        <span className="absolute top-1.5 right-1.5 truncate rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-bold text-[#86c5ff] max-w-[70px]">
                          {v.provider.replace(/^(?:Repo|Harici)\s*·\s*/i, '')}
                        </span>
                      )}
                      {v.duration && (
                        <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1 py-0.5 text-[9px] font-semibold text-white">
                          {v.duration}
                        </span>
                      )}
                    </div>
                    <div className="p-2">
                      <p className="line-clamp-2 text-xs font-bold leading-tight text-white">
                        {v.title}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-white/50">{v.channel}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {pendingIntent === 'choose_audio_variant' && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onQuickUtterance('türkçe dublaj')}
                className="rounded-xl border border-[#32d74b]/40 bg-[#16a34a]/25 px-3.5 py-1.5 text-xs font-bold text-[#9ef5aa] transition hover:bg-[#16a34a] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Türkçe Dublaj
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onQuickUtterance('türkçe altyazılı')}
                className="rounded-xl border border-[#ffd580]/40 bg-[#f59e0b]/20 px-3.5 py-1.5 text-xs font-bold text-[#ffd580] transition hover:bg-[#f59e0b] hover:text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Altyazılı · Orijinal
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onQuickUtterance('olduğu gibi aç')}
                className="rounded-xl border border-white/15 bg-white/8 px-3.5 py-1.5 text-xs font-semibold text-white/90 transition hover:bg-[#0a84ff] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Olduğu Gibi Aç
              </button>
            </div>
          )}

          {pendingIntent === 'confirm_open_video' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onQuickUtterance('videoyu aç')}
                className="flex items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 py-1.5 text-xs font-bold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Videoyu Aç</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onFinishTamam}
                className="flex items-center gap-1.5 rounded-xl bg-[#16a34a] px-3.5 py-1.5 text-xs font-bold text-white transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Aç &amp; Kapat (Tamam)</span>
              </button>
              {pendingSelectedVideo && (
                <span className="truncate text-[11px] text-white/55">
                  {pendingSelectedVideo.title}
                </span>
              )}
            </div>
          )}

          {pendingIntent !== 'confirm_open_video' && (
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onFinishTamam}
                className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-3 py-1 text-[11px] font-bold text-white/85 transition hover:bg-[#16a34a] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Tamam</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
