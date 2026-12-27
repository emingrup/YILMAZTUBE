import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import type { AssistantMessage } from '../types';
import { detectVoiceProviderCompletion } from '../lib/voiceAgent';
import {
  cancelNativeVoice,
  hasNativeVoiceBridge,
  startNativeVoice,
  subscribeNativeVoiceEvents,
} from '../lib/nativeVoiceBridge';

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

interface AssistantPanelProps {
  open: boolean;
  autoListenTrigger: number;
  micKey: number;
  seedTranscript: string;
  messages: AssistantMessage[];
  processing: boolean;
  speakReplies: boolean;
  showTextInput: boolean;
  wakeWord: string;
  onToggleSpeakReplies: () => void;
  onSubmitUtterance: (utterance: string, alternatives: string[], source: 'voice' | 'text') => void;
  onNotify: (message: string) => void;
  onClose: () => void;
}

const QUICK_COMMANDS = [
  'YouTube aç',
  'Kitaplığı aç',
  'Geçmişi göster',
  'Sık kullanılanları göster',
  'Kullanıcılar',
  'Ayarları aç',
  'Sesli yanıtı kapat',
  'Tamam',
];

export function AssistantPanel({
  open,
  autoListenTrigger,
  micKey,
  seedTranscript,
  messages,
  processing,
  speakReplies,
  showTextInput,
  wakeWord,
  onToggleSpeakReplies,
  onSubmitUtterance,
  onNotify,
  onClose,
}: AssistantPanelProps) {
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micStatus, setMicStatus] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const nativeListeningRef = useRef(false);
  const isListeningRef = useRef(false);
  const manualStopRef = useRef(false);
  const submittedThisRunRef = useRef(false);
  const latestTranscriptRef = useRef('');
  const latestAlternativesRef = useRef<string[]>([]);
  const committedPrefixRef = useRef('');
  const silenceTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const micBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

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
        // Ignore abort errors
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
    setLiveTranscript('');
  }, [clearTimers]);

  const submitCapturedTranscript = useCallback(
    (rawText: string, alternatives: string[] = []) => {
      const clean = rawText.trim();
      if (!clean) return;
      manualStopRef.current = true;
      submittedThisRunRef.current = true;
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
      const alts = Array.from(new Set([clean, ...alternatives.map((a) => a.trim()).filter(Boolean)]));
      onSubmitUtterance(clean, alts, 'voice');
    },
    [clearTimers, onSubmitUtterance]
  );

  /* ---- Native Android SpeechRecognizer bridge ---- */
  useEffect(() => {
    if (!open || !hasNativeVoiceBridge()) return;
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
        const delay = completion === 'tamam' ? 220 : completion === 'youtube' ? 950 : 1250;
        silenceTimerRef.current = window.setTimeout(() => {
          if (latestTranscriptRef.current.trim()) {
            submitCapturedTranscript(latestTranscriptRef.current, latestAlternativesRef.current);
          }
        }, delay);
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
        if (primary) submitCapturedTranscript(primary, Array.from(new Set([primary, ...alts])));
        return;
      }

      if (ev.type === 'error') {
        clearTimers();
        nativeListeningRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        const pending = latestTranscriptRef.current.trim();
        if (pending && !submittedThisRunRef.current) {
          submitCapturedTranscript(pending, latestAlternativesRef.current);
          return;
        }
        setMicStatus(ev.message);
        onNotify(ev.message);
      }
    });
  }, [open, clearTimers, submitCapturedTranscript, onNotify]);

  const startListening = useCallback(
    (initialPrefix?: string) => {
      const seed = (initialPrefix ?? '').trim();
      setMicStatus(null);
      setLiveTranscript(seed);
      manualStopRef.current = false;
      submittedThisRunRef.current = false;
      committedPrefixRef.current = seed;
      latestTranscriptRef.current = seed;
      latestAlternativesRef.current = seed ? [seed] : [];
      clearTimers();

      // Prefer the native Android SpeechRecognizer bridge inside the TV Box APK
      if (hasNativeVoiceBridge()) {
        const ok = startNativeVoice('tr-TR');
        if (ok) {
          nativeListeningRef.current = true;
          isListeningRef.current = true;
          setIsListening(true);
          setMicStatus('Kumanda mikrofonu dinliyor... Komutunuzu söyleyin.');
          return;
        }
      }

      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechRec) {
        const msg = 'Bu ortamda ses tanıma yok. Komutunuzu yazabilir veya hızlı komutları seçebilirsiniz.';
        setMicStatus(msg);
        onNotify('Ses tanıma kullanılamıyor; komutunuzu yazın.');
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
            let sessionPrimary = '';
            const altSuffixes: string[] = [];
            for (let i = 0; i < event.results.length; i++) {
              const r = event.results[i];
              if (!r) continue;
              const chunk = r[0]?.transcript || '';
              sessionPrimary += `${chunk} `;
              if (i === event.results.length - 1) {
                const prefixWithoutLast = sessionPrimary
                  .slice(0, sessionPrimary.length - chunk.length - 1)
                  .trim();
                for (let a = 0; a < r.length; a++) {
                  const altText = (r[a]?.transcript || '').trim();
                  if (altText) altSuffixes.push(`${prefixWithoutLast} ${altText}`.trim());
                }
              }
            }
            const prefix = committedPrefixRef.current.trim();
            const combined = [prefix, sessionPrimary.trim()].filter(Boolean).join(' ').trim();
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
            if (silenceTimerRef.current !== null) {
              window.clearTimeout(silenceTimerRef.current);
              silenceTimerRef.current = null;
            }
            const completion = detectVoiceProviderCompletion(combined);
            const delay = completion === 'tamam' ? 200 : completion === 'youtube' ? 900 : 1200;
            silenceTimerRef.current = window.setTimeout(() => {
              if (latestTranscriptRef.current.trim()) {
                submitCapturedTranscript(latestTranscriptRef.current, latestAlternativesRef.current);
              }
            }, delay);
          };

          rec.onerror = (ev) => {
            const code = ev.error || '';
            if (code === 'not-allowed' || code === 'service-not-allowed') {
              clearTimers();
              manualStopRef.current = true;
              recognitionRef.current = null;
              isListeningRef.current = false;
              setIsListening(false);
              setMicStatus('Mikrofon izni verilmedi. Komutu aşağıya yazabilirsiniz.');
              onNotify('Mikrofon izni verilmedi.');
              return;
            }
            if (code === 'no-speech' || code === 'aborted') return;
            clearTimers();
            manualStopRef.current = true;
            const pending = latestTranscriptRef.current.trim();
            recognitionRef.current = null;
            isListeningRef.current = false;
            setIsListening(false);
            if (pending) {
              submitCapturedTranscript(pending, latestAlternativesRef.current);
            } else {
              setMicStatus('Mikrofon dinlemesi tamamlanamadı. Komutunuzu yazarak da gönderebilirsiniz.');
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
            if (accumulated) {
              submitCapturedTranscript(accumulated, latestAlternativesRef.current);
              return;
            }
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
            }, 320);
          };

          rec.start();
        };

        startRecognitionInstance();
        isListeningRef.current = true;
        setIsListening(true);
        setMicStatus('Dinliyorum... Durakladığınızda uygulanır, bitirmek için "tamam" deyin.');
      } catch {
        isListeningRef.current = false;
        setIsListening(false);
        setMicStatus('Ses tanıma başlatılamadı. Komutunuzu aşağıya yazabilirsiniz.');
      }
    },
    [clearTimers, submitCapturedTranscript, onNotify]
  );

  const toggleListening = useCallback(() => {
    if (isListeningRef.current) {
      const pending = latestTranscriptRef.current.trim();
      stopCapture();
      if (pending) {
        submitCapturedTranscript(pending, latestAlternativesRef.current);
      } else {
        setMicStatus('Dinleme durduruldu.');
      }
      return;
    }
    startListening();
  }, [startListening, stopCapture, submitCapturedTranscript]);

  // Focus the mic button when the panel opens (TV remote friendly)
  useEffect(() => {
    if (!open) {
      stopCapture();
      setMicStatus(null);
      setInputText('');
      return;
    }
    const id = window.setTimeout(() => micBtnRef.current?.focus(), 70);
    return () => window.clearTimeout(id);
  }, [open, stopCapture]);

  // Auto-start listening when opened from remote mic key / wake word
  useEffect(() => {
    if (open && autoListenTrigger > 0) {
      startListening(seedTranscript);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoListenTrigger]);

  // Remote mic hardware key pressed while the panel is already open
  useEffect(() => {
    if (open && micKey > 0) {
      toggleListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micKey]);

  // Scroll conversation to the latest message
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, processing, liveTranscript]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (nativeListeningRef.current) cancelNativeVoice();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [clearTimers]);

  const submitText = (text: string) => {
    const clean = text.trim();
    if (!clean || processing) return;
    setInputText('');
    onSubmitUtterance(clean, [clean], 'text');
  };

  if (!open) return null;

  const statusLabel = isListening
    ? 'Dinleniyor...'
    : processing
      ? 'Yanıt hazırlanıyor...'
      : micStatus ?? `Hazır · uyandırma kelimesi "${wakeWord}"`;

  return (
    <div
      className="nv-assistant-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="nv-assistant"
        data-tv-scope="assistant"
        role="dialog"
        aria-modal="true"
        aria-label="Nova Asistan"
      >
        <div className="nv-assistant-head">
          <span className={`nv-assistant-orb ${isListening ? 'listening' : ''}`} aria-hidden="true">
            <Sparkles size={19} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="nv-assistant-title">Nova Asistan</div>
            <div className="nv-assistant-status">{statusLabel}</div>
          </div>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn"
            aria-label={speakReplies ? 'Sesli yanıtları kapat' : 'Sesli yanıtları aç'}
            title={speakReplies ? 'Sesli yanıtlar açık' : 'Sesli yanıtlar kapalı'}
            onClick={onToggleSpeakReplies}
          >
            {speakReplies ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn"
            aria-label="Asistanı kapat"
            title="Kapat (Esc)"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>

        <div className="nv-assistant-body" ref={bodyRef}>
          {messages.map((msg) => (
            <div key={msg.id} className={`nv-msg ${msg.role}`}>
              <div>{msg.text}</div>
              {msg.actionLabel ? <div className="nv-msg-label">{msg.actionLabel}</div> : null}
            </div>
          ))}
          {processing ? (
            <div className="nv-msg assistant" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Loader2 size={15} className="animate-spin" /> Düşünüyor...
            </div>
          ) : null}
          {isListening ? (
            <div className="nv-msg user" style={{ opacity: 0.86 }}>
              {liveTranscript || 'Sizi dinliyorum...'}
            </div>
          ) : null}
        </div>

        {showTextInput ? (
          <div className="nv-assistant-quick">
            {QUICK_COMMANDS.map((command) => (
              <button
                key={command}
                type="button"
                data-tv-focusable="true"
                className="nv-chip"
                disabled={processing}
                onClick={() => submitText(command)}
              >
                {command}
              </button>
            ))}
          </div>
        ) : null}

        <div className="nv-assistant-input">
          <button
            ref={micBtnRef}
            type="button"
            data-tv-focusable="true"
            className={`nv-mic-btn ${isListening ? 'listening' : ''}`}
            onClick={toggleListening}
          >
            {isListening ? <MicOff size={17} /> : <Mic size={17} />}
            {isListening ? 'Durdur' : 'Konuş'}
          </button>
          {showTextInput ? (
            <form
              style={{ display: 'flex', flex: 1, minWidth: 0, gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                submitText(inputText);
              }}
            >
              <input
                ref={inputRef}
                data-tv-focusable="true"
                className="nv-input"
                style={{ flex: 1, minWidth: 0 }}
                placeholder="Komut yazın: YouTube aç, kitaplığı aç, geçmişi göster..."
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                aria-label="Asistan komutu"
              />
              <button
                type="submit"
                data-tv-focusable="true"
                className="nv-btn nv-btn-primary"
                disabled={!inputText.trim() || processing}
              >
                <Send size={15} /> Gönder
              </button>
            </form>
          ) : (
            <div style={{ flex: 1, fontSize: 12, color: 'var(--nv-muted)', lineHeight: 1.45 }}>
              Yazılı giriş kapalı. Konuşmak için &quot;Konuş&quot; düğmesine ya da kumanda mikrofon tuşuna basın.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
