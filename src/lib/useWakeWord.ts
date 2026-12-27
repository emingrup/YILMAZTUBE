import { useCallback, useEffect, useRef, useState } from 'react';
import {
  damerauLevenshtein,
  endsWithTamamPhrase,
  normalizeTr,
  sanitizeWakeWord,
} from './voiceAgent';

export type WakeWordStatus = 'off' | 'waiting_gesture' | 'listening' | 'unsupported' | 'denied';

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
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function isChimeProneDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|Mobile|iPhone|iPad|TV|AFT|BRAVIA|GoogleTV|MiBOX|Shield|FireTV|WebView/i.test(
    navigator.userAgent || ''
  );
}

function wakeWordTokenMatches(spokenWord: string, targetWord: string): boolean {
  if (!spokenWord || !targetWord) return false;
  if (spokenWord === targetWord) return true;
  if (targetWord === 'hey' && /^he+y+$/.test(spokenWord)) return true;
  if (targetWord.length >= 5 && Math.abs(spokenWord.length - targetWord.length) <= 1) {
    return damerauLevenshtein(spokenWord, targetWord) <= 1;
  }
  return false;
}

function extractWakeMatch(
  rawTranscript: string,
  wakeWord: string
): { matched: boolean; trailing: string } {
  const norm = normalizeTr(rawTranscript);
  const normWords = norm.split(' ').filter(Boolean);
  if (normWords.length === 0) return { matched: false, trailing: '' };

  const targetWords = normalizeTr(sanitizeWakeWord(wakeWord)).split(' ').filter(Boolean);
  if (targetWords.length === 0 || normWords.length < targetWords.length) {
    return { matched: false, trailing: '' };
  }

  for (let i = 0; i < targetWords.length; i++) {
    if (!wakeWordTokenMatches(normWords[i], targetWords[i])) {
      return { matched: false, trailing: '' };
    }
  }

  const rawWords = rawTranscript.trim().split(/\s+/).filter(Boolean);
  const trailing =
    rawWords.length === normWords.length
      ? rawWords.slice(targetWords.length).join(' ')
      : normWords.slice(targetWords.length).join(' ');
  return { matched: true, trailing: trailing.trim() };
}

interface UseWakeWordOptions {
  enabled: boolean;
  wakeWord?: string;
  paused: boolean;
  onWakeOnly: () => void;
  onWakePartial?: (partialCommand: string) => void;
  onWakeCommand: (commandText: string) => void;
}

export function useWakeWord({
  enabled,
  wakeWord = 'Hey',
  paused,
  onWakeOnly,
  onWakePartial,
  onWakeCommand,
}: UseWakeWordOptions): { status: WakeWordStatus } {
  const [status, setStatus] = useState<WakeWordStatus>(() => {
    if (!enabled) return 'off';
    if (typeof window === 'undefined') return 'unsupported';
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return win.SpeechRecognition || win.webkitSpeechRecognition ? 'waiting_gesture' : 'unsupported';
  });

  const wakeWordRef = useRef(sanitizeWakeWord(wakeWord));
  const onWakeOnlyRef = useRef(onWakeOnly);
  const onWakePartialRef = useRef(onWakePartial);
  const onWakeCommandRef = useRef(onWakeCommand);
  wakeWordRef.current = sanitizeWakeWord(wakeWord);
  onWakeOnlyRef.current = onWakeOnly;
  onWakePartialRef.current = onWakePartial;
  onWakeCommandRef.current = onWakeCommand;

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const lastTriggeredAtRef = useRef<number>(0);
  const lastStartedAtRef = useRef<number>(0);
  const quickEndStreakRef = useRef<number>(0);
  const deniedRef = useRef<boolean>(false);

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    clearTimers();
    const rec = recRef.current;
    if (rec) {
      recRef.current = null;
      try {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort();
      } catch {
        // Ignore abort errors
      }
    }
  }, [clearTimers]);

  useEffect(() => {
    if (!enabled) {
      deniedRef.current = false;
      stopRecognition();
      setStatus('off');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setStatus('unsupported');
      return;
    }

    if (paused) {
      stopRecognition();
      return;
    }

    if (deniedRef.current) {
      setStatus('denied');
      return;
    }

    let disposed = false;

    const triggerWake = (trailing: string, forceComplete = false) => {
      const now = Date.now();
      if (now - lastTriggeredAtRef.current < 1800) return;
      lastTriggeredAtRef.current = now;
      clearTimers();

      const cleanTrailing = trailing.trim();
      if (cleanTrailing.length > 0) {
        if (forceComplete || endsWithTamamPhrase(cleanTrailing)) {
          onWakeCommandRef.current(cleanTrailing);
        } else if (onWakePartialRef.current) {
          onWakePartialRef.current(cleanTrailing);
        } else {
          onWakeCommandRef.current(cleanTrailing);
        }
      } else {
        onWakeOnlyRef.current();
      }
    };

    const startListening = () => {
      if (disposed || paused || !enabled || deniedRef.current) return;
      if (recRef.current) return;

      try {
        const rec = new SpeechRec();
        recRef.current = rec;
        rec.lang = 'tr-TR';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 5;

        rec.onstart = () => {
          lastStartedAtRef.current = Date.now();
          if (!disposed) setStatus('listening');
        };

        rec.onresult = (event) => {
          if (disposed) return;
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            if (!result) continue;

            let matchedInfo: { matched: boolean; trailing: string } | null = null;
            for (let altIdx = 0; altIdx < result.length; altIdx++) {
              const transcript = result[altIdx]?.transcript || '';
              const check = extractWakeMatch(transcript, wakeWordRef.current);
              if (check.matched) {
                matchedInfo = check;
                break;
              }
            }

            if (!matchedInfo) continue;

            const trailingSnapshot = matchedInfo.trailing;
            const hasTamam = trailingSnapshot.length > 0 && endsWithTamamPhrase(trailingSnapshot);

            if (hasTamam) {
              if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
              }
              debounceTimerRef.current = window.setTimeout(
                () => {
                  if (!disposed) {
                    triggerWake(trailingSnapshot, true);
                  }
                },
                result.isFinal ? 120 : 320
              );
              return;
            }

            if (debounceTimerRef.current !== null) {
              window.clearTimeout(debounceTimerRef.current);
            }
            // Wait long enough for the user to finish with "tamam" before handing off to active capture
            debounceTimerRef.current = window.setTimeout(
              () => {
                if (!disposed) {
                  triggerWake(trailingSnapshot, false);
                }
              },
              trailingSnapshot ? 1650 : 900
            );
          }
        };

        rec.onerror = (ev) => {
          const err = ev.error || '';
          recRef.current = null;
          if (disposed) return;
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            deniedRef.current = true;
            setStatus('denied');
            return;
          }
          if (err === 'audio-capture') {
            setStatus('waiting_gesture');
            return;
          }
        };

        rec.onend = () => {
          recRef.current = null;
          if (disposed || paused || !enabled || deniedRef.current) return;

          // Android / TV Box browsers play a mandatory OS chime on every SpeechRecognition.start(),
          // so never loop-restart in the background on those devices.
          if (isChimeProneDevice()) {
            stoppedByGuard = true;
            setStatus('waiting_gesture');
            return;
          }

          const livedMs = lastStartedAtRef.current > 0 ? Date.now() - lastStartedAtRef.current : 1000;
          if (livedMs < 1500) {
            quickEndStreakRef.current += 1;
          } else {
            quickEndStreakRef.current = 0;
          }
          if (quickEndStreakRef.current >= 2) {
            stoppedByGuard = true;
            setStatus('waiting_gesture');
            return;
          }
          const delayMs = quickEndStreakRef.current > 0 ? 1500 : 750;
          if (restartTimerRef.current !== null) {
            window.clearTimeout(restartTimerRef.current);
          }
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            startListening();
          }, delayMs);
        };

        lastStartedAtRef.current = Date.now();
        rec.start();
      } catch {
        recRef.current = null;
        if (!disposed) {
          setStatus('waiting_gesture');
        }
      }
    };

    let stoppedByGuard = false;
    const onGestureUnlock = () => {
      if (!disposed && !stoppedByGuard && !recRef.current && !deniedRef.current) {
        startListening();
      }
    };

    const startTimer = window.setTimeout(startListening, 260);
    window.addEventListener('pointerdown', onGestureUnlock, { passive: true });
    window.addEventListener('keydown', onGestureUnlock, { passive: true });

    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      window.removeEventListener('pointerdown', onGestureUnlock);
      window.removeEventListener('keydown', onGestureUnlock);
      stopRecognition();
    };
  }, [enabled, paused, clearTimers, stopRecognition]);

  return { status };
}
