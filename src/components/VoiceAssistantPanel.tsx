import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Music, Plus, Send, Volume2, VolumeX, X, Loader2 } from 'lucide-react';
import { captureMusicAudioClip } from '../lib/musicRecognizer';
import { detectVoiceProviderCompletion } from '../lib/voiceAgent';
import { isChimeProneDevice } from '../lib/useWakeWord';
import {
  cancelNativeVoice,
  hasNativeVoiceBridge,
  startNativeVoice,
  subscribeNativeVoiceEvents,
} from '../lib/nativeVoiceBridge';
import type { AssistantMessage, RepoSearchCandidate } from '../types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

interface VoiceAssistantPanelProps {
  open: boolean;
  showWindow?: boolean;
  autoListenTrigger: number;
  musicListenTrigger?: number;
  seedTranscript?: string;
  wakeWord?: string;
  messages: AssistantMessage[];
  repoCandidates?: RepoSearchCandidate[];
  processing: boolean;
  speakReplies: boolean;
  awaitingFollowUp?: boolean;
  sequentialActive?: boolean;
  onToggleSpeakReplies: () => void;
  onSubmitUtterance: (utterance: string, alternatives?: string[]) => void;
  onMusicAudioResult?: (payload: {
    transcript: string;
    contour: string;
    intervals: number[];
    rmsPeak: number;
  }) => void;
  onSelectRepoCandidate?: (index: number) => void;
  onListeningChange?: (listening: boolean) => void;
  onNotify?: (message: string) => void;
  onClose: () => void;
}

const QUICK_COMMANDS: string[] = [
  'Müzik ara',
  'Repo ara',
  'Teşkilat 1. bölüm aç YouTube',
  'Kurtlar Vadisi aç YouTube dışı',
  'Geçmişi temizle',
  'Tamam',
];

export const VoiceAssistantPanel: React.FC<VoiceAssistantPanelProps> = ({
  open,
  showWindow = true,
  autoListenTrigger,
  musicListenTrigger = 0,
  seedTranscript = '',
  wakeWord = 'Hey',
  messages,
  repoCandidates = [],
  processing,
  speakReplies,
  awaitingFollowUp = false,
  sequentialActive = false,
  onToggleSpeakReplies,
  onSubmitUtterance,
  onMusicAudioResult,
  onSelectRepoCandidate,
  onListeningChange,
  onNotify,
  onClose,
}) => {
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isMusicListening, setIsMusicListening] = useState(false);
  const [musicAudioLevel, setMusicAudioLevel] = useState(0);
  const [musicLiveLyrics, setMusicLiveLyrics] = useState('');
  const [musicContourPreview, setMusicContourPreview] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micStatus, setMicStatus] = useState<string | null>(null);

  useEffect(() => {
    onListeningChange?.(isListening || isMusicListening);
  }, [isListening, isMusicListening, onListeningChange]);

  useEffect(() => {
    return () => {
      onListeningChange?.(false);
    };
  }, [onListeningChange]);

  const musicAbortRef = useRef<AbortController | null>(null);
  const musicCancelledRef = useRef(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const nativeListeningRef = useRef(false);
  const isListeningRef = useRef(false);
  const submittedThisRunRef = useRef(false);
  const manualStopRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const micButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSubmittedRef = useRef<string>('');
  const committedPrefixRef = useRef<string>('');
  const latestTranscriptRef = useRef<string>('');
  const latestAlternativesRef = useRef<string[]>([]);
  const noSpeechCountRef = useRef<number>(0);
  const lastStartedAtRef = useRef<number>(0);
  const quickEndStreakRef = useRef<number>(0);
  const silenceTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopCapture = useCallback(() => {
    manualStopRef.current = true;
    clearTimers();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (nativeListeningRef.current) {
      nativeListeningRef.current = false;
      cancelNativeVoice();
    }
    committedPrefixRef.current = '';
    latestTranscriptRef.current = '';
    latestAlternativesRef.current = [];
    isListeningRef.current = false;
    setIsListening(false);
  }, [clearTimers]);

  const submitCapturedTranscript = useCallback(
    (rawText: string, alternatives?: string[]) => {
      const clean = rawText.trim();
      if (!clean || clean === lastSubmittedRef.current) return;
      manualStopRef.current = true;
      submittedThisRunRef.current = true;
      lastSubmittedRef.current = clean;
      committedPrefixRef.current = '';
      latestTranscriptRef.current = '';
      latestAlternativesRef.current = [];
      clearTimers();
      setLiveTranscript('');
      isListeningRef.current = false;
      setIsListening(false);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors
        }
        recognitionRef.current = null;
      }
      if (nativeListeningRef.current) {
        nativeListeningRef.current = false;
        cancelNativeVoice();
      }
      onSubmitUtterance(clean, alternatives && alternatives.length > 0 ? alternatives : [clean]);
    },
    [clearTimers, onSubmitUtterance]
  );

  useEffect(() => {
    if (!hasNativeVoiceBridge()) return;
    return subscribeNativeVoiceEvents((ev) => {
      if (ev.type === 'state') {
        if (ev.state === 'listening') {
          nativeListeningRef.current = true;
          isListeningRef.current = true;
          setIsListening(true);
        } else {
          nativeListeningRef.current = false;
          isListeningRef.current = false;
          setIsListening(false);
        }
        return;
      }

      if (ev.type === 'partial') {
        const prefix = committedPrefixRef.current.trim();
        const combined = [prefix, ev.text.trim()].filter(Boolean).join(' ').trim();
        if (!combined) return;
        latestTranscriptRef.current = combined;
        latestAlternativesRef.current = [combined];
        setLiveTranscript(combined);

        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        const completion = detectVoiceProviderCompletion(combined);
        if (completion !== null) {
          const delayMs =
            completion === 'tamam' ? 200 : completion === 'non_youtube' ? 350 : 900;
          silenceTimerRef.current = window.setTimeout(() => {
            if (latestTranscriptRef.current.trim()) {
              submitCapturedTranscript(latestTranscriptRef.current, latestAlternativesRef.current);
            }
          }, delayMs);
        }
        return;
      }

      if (ev.type === 'result') {
        clearTimers();
        nativeListeningRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        if (submittedThisRunRef.current) return;
        const prefix = committedPrefixRef.current.trim();
        const primary = [prefix, ev.text.trim()].filter(Boolean).join(' ').trim();
        const alts = Array.isArray(ev.alternatives) && ev.alternatives.length > 0
          ? ev.alternatives.map((a) => [prefix, a.trim()].filter(Boolean).join(' ').trim()).filter(Boolean)
          : [primary];
        if (primary) {
          submitCapturedTranscript(primary, Array.from(new Set([primary, ...alts])));
        }
        return;
      }

      if (ev.type === 'error') {
        clearTimers();
        nativeListeningRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        const pending = latestTranscriptRef.current.trim();
        const pendingAlts = [...latestAlternativesRef.current];
        if (pending && !submittedThisRunRef.current) {
          submitCapturedTranscript(pending, pendingAlts);
          return;
        }
        setMicStatus(ev.message);
        if (showWindow) {
          inputRef.current?.focus();
        } else {
          onNotify?.(ev.message);
          onClose();
        }
      }
    });
  }, [clearTimers, submitCapturedTranscript, showWindow, onNotify, onClose]);

  const startListening = useCallback(
    (initialPrefix?: string) => {
      if (isListeningRef.current) {
        const pending = latestTranscriptRef.current.trim();
        const pendingAlts = [...latestAlternativesRef.current];
        stopCapture();
        if (pending) {
          submitCapturedTranscript(pending, pendingAlts);
        } else {
          setMicStatus('Dinleme durduruldu.');
        }
        return;
      }

      const seed = (initialPrefix ?? '').trim();
      setMicStatus(null);
      setLiveTranscript(seed);
      manualStopRef.current = false;
      submittedThisRunRef.current = false;
      lastSubmittedRef.current = '';
      committedPrefixRef.current = seed;
      latestTranscriptRef.current = seed;
      latestAlternativesRef.current = seed ? [seed] : [];
      noSpeechCountRef.current = 0;
      quickEndStreakRef.current = 0;
      clearTimers();

      // Prefer native Android SpeechRecognizer bridge inside the TV Box APK
      if (hasNativeVoiceBridge()) {
        const ok = startNativeVoice('tr-TR');
        if (ok) {
          nativeListeningRef.current = true;
          isListeningRef.current = true;
          setIsListening(true);
          setMicStatus('Kumanda mikrofonu dinliyor... Komutunuzu söyleyin.');
          if (!showWindow) {
            onNotify?.('Kumanda mikrofonu dinliyor...');
          }
          return;
        }
      }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      const msg = 'Bu tarayıcıda ses tanıma desteklenmiyor; komutunuzu yazabilir veya seçebilirsiniz.';
      setMicStatus(msg);
      if (showWindow) {
        inputRef.current?.focus();
      } else {
        onNotify?.('Bu tarayıcıda ses tanıma desteklenmiyor.');
        onClose();
      }
      return;
    }

    try {
      const startRecognitionInstance = () => {
        if (manualStopRef.current || submittedThisRunRef.current) return;
        const rec = new SpeechRec();
        recognitionRef.current = rec;
        rec.lang = 'tr-TR';
        rec.interimResults = true;
        rec.continuous = true;
        rec.maxAlternatives = 5;

        rec.onresult = (event) => {
          noSpeechCountRef.current = 0;
          let sessionPrimary = '';
          const altSuffixes: string[] = [];

          for (let i = 0; i < event.results.length; i++) {
            const r = event.results[i];
            if (!r) continue;
            const primaryChunk = r[0]?.transcript || '';
            sessionPrimary += `${primaryChunk} `;

            if (i === event.results.length - 1) {
              const prefixWithoutLast = sessionPrimary.slice(0, sessionPrimary.length - primaryChunk.length - 1).trim();
              for (let a = 0; a < r.length; a++) {
                const altText = (r[a]?.transcript || '').trim();
                if (altText) {
                  altSuffixes.push(`${prefixWithoutLast} ${altText}`.trim());
                }
              }
            }
          }

          const prefix = committedPrefixRef.current.trim();
          const currentSession = sessionPrimary.trim();
          const combined = [prefix, currentSession].filter(Boolean).join(' ').trim();
          if (!combined) return;

          const allAlts = Array.from(
            new Set([
              combined,
              ...altSuffixes.map((s) => [prefix, s].filter(Boolean).join(' ').trim()),
            ])
          );
          latestTranscriptRef.current = combined;
          latestAlternativesRef.current = allAlts;
          setLiveTranscript(combined);

          // Wait until user finishes with "tamam", "YouTube", or "YouTube dışı"
          if (silenceTimerRef.current !== null) {
            window.clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = null;
          }
          const completion = detectVoiceProviderCompletion(combined);
          if (completion !== null) {
            const delayMs =
              completion === 'tamam' ? 180 : completion === 'non_youtube' ? 320 : 900;
            silenceTimerRef.current = window.setTimeout(() => {
              if (latestTranscriptRef.current.trim()) {
                submitCapturedTranscript(latestTranscriptRef.current, latestAlternativesRef.current);
              }
            }, delayMs);
          }
        };

        rec.onerror = (ev) => {
          const errCode = ev.error || '';
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            clearTimers();
            manualStopRef.current = true;
            recognitionRef.current = null;
            isListeningRef.current = false;
            setIsListening(false);
            const msg = 'Mikrofon izni verilmedi. Tarayıcıdan izin verin veya komutu aşağıya yazın.';
            setMicStatus(msg);
            if (showWindow) {
              inputRef.current?.focus();
            } else {
              onNotify?.('Mikrofon izni verilmedi.');
              onClose();
            }
            return;
          }
          if (errCode === 'no-speech') {
            noSpeechCountRef.current += 1;
            return;
          }
          if (errCode !== 'aborted') {
            clearTimers();
            manualStopRef.current = true;
            const pending = latestTranscriptRef.current.trim();
            const pendingAlts = [...latestAlternativesRef.current];
            recognitionRef.current = null;
            isListeningRef.current = false;
            setIsListening(false);
            if (pending) {
              submitCapturedTranscript(pending, pendingAlts);
              return;
            }
            setMicStatus('Mikrofon dinlemesi tamamlanamadı. Komutunuzu yazarak da gönderebilirsiniz.');
            if (showWindow) {
              inputRef.current?.focus();
            } else {
              onClose();
            }
          }
        };

        rec.onend = () => {
          recognitionRef.current = null;
          if (manualStopRef.current || submittedThisRunRef.current) {
            isListeningRef.current = false;
            setIsListening(false);
            return;
          }

          const accumulated = latestTranscriptRef.current.trim();
          if (accumulated && detectVoiceProviderCompletion(accumulated) !== null) {
            submitCapturedTranscript(accumulated, latestAlternativesRef.current);
            return;
          }

          // Preserve spoken text so far across browser engine pauses while still waiting for "tamam"
          if (accumulated) {
            committedPrefixRef.current = accumulated;
          }

          if (noSpeechCountRef.current >= 2 || isChimeProneDevice()) {
            isListeningRef.current = false;
            setIsListening(false);
            if (accumulated) {
              setMicStatus('Dinleme durdu. Devam etmek için Konuş veya Uygula düğmesine basın.');
            } else {
              setMicStatus('Ses algılanamadı. Konuş tuşuna basıp tekrar deneyin.');
              if (!showWindow) onClose();
            }
            return;
          }

          const livedMs = lastStartedAtRef.current > 0 ? Date.now() - lastStartedAtRef.current : 1000;
          if (livedMs < 600) {
            quickEndStreakRef.current += 1;
          } else {
            quickEndStreakRef.current = 0;
          }

          if (quickEndStreakRef.current >= 4) {
            isListeningRef.current = false;
            setIsListening(false);
            if (accumulated) {
              setMicStatus('Dinleme durakladı. Devam etmek için Konuş veya Uygula düğmesine basın.');
            } else {
              setMicStatus('Mikrofon şu an hazır değil. Komutunuzu yazarak gönderebilirsiniz.');
              if (!showWindow) onClose();
            }
            return;
          }

          const delayMs =
            quickEndStreakRef.current > 0
              ? Math.min(2500, 850 * quickEndStreakRef.current)
              : 280;

          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            if (!manualStopRef.current && !submittedThisRunRef.current) {
              try {
                startRecognitionInstance();
              } catch {
                isListeningRef.current = false;
                setIsListening(false);
              }
            }
          }, delayMs);
        };

        lastStartedAtRef.current = Date.now();
        rec.start();
      };

      startRecognitionInstance();
      isListeningRef.current = true;
      setIsListening(true);
      setMicStatus('Sizi dinliyorum... Komutunuzun sonunda "tamam" dediğinizde uygulanacak.');
      if (!showWindow) {
        onNotify?.('Dinleniyor... Bitirmek için "tamam" deyin.');
      }
    } catch {
      isListeningRef.current = false;
      setIsListening(false);
      setMicStatus('Ses tanıma başlatılamadı. Komutunuzu aşağıya yazabilirsiniz.');
      if (showWindow) {
        inputRef.current?.focus();
      } else {
        onClose();
      }
    }
  }, [showWindow, stopCapture, submitCapturedTranscript, clearTimers, onNotify, onClose]);

  const stopMusicListening = useCallback((cancelOnly = false) => {
    musicCancelledRef.current = cancelOnly;
    if (musicAbortRef.current) {
      musicAbortRef.current.abort();
      musicAbortRef.current = null;
    }
    setIsMusicListening(false);
    setMusicAudioLevel(0);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCapture();
      stopMusicListening(true);
      setLiveTranscript('');
      setMicStatus(null);
      return;
    }
    if (!showWindow) return;
    const id = window.setTimeout(() => {
      micButtonRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(id);
  }, [open, showWindow, stopCapture, stopMusicListening]);

  // Auto-start listening when opened via remote Microphone button or "Hey" handoff
  useEffect(() => {
    if (open && autoListenTrigger > 0 && !isMusicListening) {
      startListening(seedTranscript);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoListenTrigger]);

  // Start Music & Melody audio capture when "müzik ara" is triggered
  useEffect(() => {
    if (!open || musicListenTrigger <= 0) return;
    stopCapture();
    stopMusicListening(true);

    const controller = new AbortController();
    musicAbortRef.current = controller;
    musicCancelledRef.current = false;
    setIsMusicListening(true);
    setMusicAudioLevel(0);
    setMusicLiveLyrics('');
    setMusicContourPreview('');
    setMicStatus('Müzik dinleniyor... Şarkıyı söyleyin veya melodisini mırıldanın.');

    void (async () => {
      try {
        const clip = await captureMusicAudioClip({
          durationMs: 6500,
          signal: controller.signal,
          onLevel: (lvl) => setMusicAudioLevel(lvl),
          onTranscript: (txt) => setMusicLiveLyrics(txt),
          onContour: (cnt) => setMusicContourPreview(cnt),
        });
        if (musicCancelledRef.current) return;
        setIsMusicListening(false);
        setMusicAudioLevel(0);
        musicAbortRef.current = null;
        setMicStatus('Şarkı eşleştiriliyor...');
        onMusicAudioResult?.(clip);
      } catch (err) {
        if (musicCancelledRef.current) return;
        setIsMusicListening(false);
        setMusicAudioLevel(0);
        musicAbortRef.current = null;
        const msg =
          (err as Error)?.message || 'Müzik dinlemesi başlatılamadı; şarkı adını yazabilirsiniz.';
        setMicStatus(msg);
        onNotify?.(msg);
      }
    })();

    return () => {
      musicCancelledRef.current = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [musicListenTrigger, open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, liveTranscript, processing]);

  if (!open || !showWindow) return null;

  return (
    <div
      data-tv-scope="assistant"
      role="dialog"
      aria-modal="true"
      aria-label="NovaTV Sesli Asistan"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/82 p-3 sm:items-center sm:p-6"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#12141c] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                isListening ? 'bg-[#16a34a] text-white' : 'bg-[#0a84ff] text-white'
              }`}
            >
              <Mic className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-white">NovaTV Sesli Asistan</h2>
              <p className="truncate text-xs text-white/55">
                {micStatus ||
                  (awaitingFollowUp || sequentialActive
                    ? 'Sıralı sesli mod aktif — sıradaki komutu söyleyin veya "tamam" / "YouTube" / "YouTube dışı" deyin'
                    : `"${wakeWord}" diyerek açın; arama sonunda "YouTube", "YouTube dışı" veya "tamam" deyin`)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onToggleSpeakReplies}
              title={speakReplies ? 'Sesli yanıtı kapat' : 'Sesli yanıtı aç'}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
            >
              {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              <span className="whitespace-nowrap">{speakReplies ? 'Sesli Yanıt' : 'Sessiz'}</span>
            </button>

            <button
              type="button"
              data-tv-focusable="true"
              onClick={onClose}
              aria-label="Asistanı kapat"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2 text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Conversation History */}
        <div ref={scrollRef} className="min-h-[160px] flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {messages.length === 0 && !liveTranscript && (
            <div className="py-2">
              <p className="text-sm text-white/75">
                Merhaba! Komutlarınızı sırayla söyleyebilirsiniz; arama veya dizi sonunda &quot;YouTube&quot; ya da &quot;YouTube dışı&quot; diyerek kaynağı doğrudan seçebilirsiniz. Bitirmek için &quot;tamam&quot; demeniz yeterli.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {QUICK_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onSubmitUtterance(cmd)}
                    className="min-h-[42px] rounded-xl border border-white/10 bg-[#181b26] px-3.5 py-2 text-left text-xs font-semibold text-white/85 transition hover:border-white/30 hover:bg-[#0a84ff] hover:text-white focus:outline-none"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#0a84ff] text-white'
                    : msg.error
                      ? 'border border-[#ff6961]/40 bg-[#ff6961]/10 text-[#ffb4ae]'
                      : 'border border-white/10 bg-[#181b26] text-white/95'
                }`}
              >
                <p>{msg.text}</p>
                {msg.actionLabel && (
                  <p className="mt-1 text-[11px] font-medium text-white/60">{msg.actionLabel}</p>
                )}
              </div>
            </div>
          ))}

          {isMusicListening && (
            <div className="rounded-2xl border border-[#0a84ff]/45 bg-[#0a84ff]/12 p-3.5 text-sm text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-[#86c5ff]">
                  <Music className="h-4 w-4 animate-pulse" />
                  <span>Şarkı &amp; Melodi Dinleniyor...</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => stopMusicListening(false)}
                    className="rounded-xl bg-[#32d74b]/25 px-3 py-1 text-xs font-bold text-[#9ef5aa] transition hover:bg-[#32d74b]/35 focus:outline-none"
                  >
                    Şimdi Bul
                  </button>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      stopMusicListening(true);
                      setMicStatus('Müzik dinleme iptal edildi.');
                    }}
                    className="rounded-xl bg-white/10 px-3 py-1 text-xs font-semibold text-white/80 transition hover:bg-white/20 focus:outline-none"
                  >
                    İptal
                  </button>
                </div>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#32d74b] transition-all duration-100"
                  style={{ width: `${Math.max(8, Math.round(musicAudioLevel * 100))}%` }}
                />
              </div>
              {(musicLiveLyrics || musicContourPreview) && (
                <div className="mt-2 space-y-1 text-xs text-white/80">
                  {musicLiveLyrics && <p>Söz: &quot;{musicLiveLyrics}&quot;</p>}
                  {musicContourPreview && (
                    <p className="font-mono text-[11px] text-[#86c5ff]">
                      Melodi izi: {musicContourPreview}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {repoCandidates.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-violet-400/30 bg-[#161926] p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-violet-200">
                <span>Bulunan Repolar ({repoCandidates.length})</span>
                <span className="text-[11px] font-normal text-white/60">
                  &quot;1. repoyu ekle&quot; deyin veya seçin
                </span>
              </div>
              <div className="space-y-1.5">
                {repoCandidates.slice(0, 6).map((repo, i) => (
                  <div
                    key={repo.id || repo.url}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0e1017] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-white">
                        {i + 1}. {repo.name}
                      </p>
                      {repo.description && (
                        <p className="truncate text-[11px] text-white/55">{repo.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onSelectRepoCandidate?.(i + 1)}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-violet-500 focus:outline-none"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Ekle</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {liveTranscript && (
            <div className="flex justify-end">
              <div className="max-w-[88%] rounded-2xl border border-[#32d74b]/40 bg-[#32d74b]/10 px-4 py-2.5 text-sm text-white">
                {liveTranscript}
              </div>
            </div>
          )}

          {processing && (
            <div className="flex items-center gap-2 text-xs font-semibold text-white/65">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Komut uygulanıyor...</span>
            </div>
          )}
        </div>

        {/* Bottom Microphone & Input Controls */}
        <div className="border-t border-white/10 bg-[#0e1017] px-4 py-3.5 sm:px-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = inputText.trim();
              if (!trimmed || processing) return;
              setInputText('');
              onSubmitUtterance(trimmed);
            }}
            className="flex flex-wrap items-center gap-2.5"
          >
            <button
              ref={micButtonRef}
              type="button"
              data-tv-focusable="true"
              onClick={() => startListening()}
              disabled={processing}
              className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold text-white transition focus:outline-none disabled:opacity-50 ${
                isListening ? 'bg-[#e62117] hover:brightness-110' : 'bg-[#0a84ff] hover:brightness-110'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              <span className="whitespace-nowrap">{isListening ? 'Durdur' : 'Konuş'}</span>
            </button>

            <input
              ref={inputRef}
              type="text"
              data-tv-focusable="true"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Veya komutunuzu yazın..."
              aria-label="Sesli komut metni"
              className="min-h-[44px] min-w-[160px] flex-1 rounded-2xl border-2 border-white/15 bg-[#14161f] px-4 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#32d74b] focus:outline-none"
            />

            <button
              type="submit"
              data-tv-focusable="true"
              disabled={!inputText.trim() || processing}
              aria-label="Komutu gönder"
              className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#0a84ff] focus:outline-none disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Uygula</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
