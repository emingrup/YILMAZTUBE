export interface MusicAudioCaptureResult {
  transcript: string;
  contour: string;
  intervals: number[];
  noteCount: number;
  rmsPeak: number;
}

export interface CaptureMusicAudioOptions {
  durationMs?: number;
  onLevel?: (level: number) => void;
  onTranscript?: (text: string) => void;
  onContour?: (contour: string) => void;
  signal?: AbortSignal;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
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

/**
 * Normalized autocorrelation fundamental frequency estimator (75 Hz - 1100 Hz)
 * optimized for sung/hummed/played melodies in browser Web Audio buffers.
 */
function detectPitchHz(buffer: Float32Array, sampleRate: number): { hz: number; rms: number } {
  const n = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sumSq += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < 0.014) {
    return { hz: 0, rms };
  }

  const minLag = Math.max(20, Math.floor(sampleRate / 1100));
  const maxLag = Math.min(Math.floor(n / 2) - 1, Math.floor(sampleRate / 75));
  if (maxLag <= minLag) return { hz: 0, rms };

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0;
    let normA = 0;
    let normB = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const a = buffer[i];
      const b = buffer[i + lag];
      cross += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    if (denom <= 1e-6) continue;
    const corr = cross / denom;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.56) {
    return { hz: 0, rms };
  }

  return { hz: sampleRate / bestLag, rms };
}

function hzToMidi(hz: number): number {
  return Math.round(69 + 12 * Math.log2(hz / 440));
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Captures ~6.5 seconds of microphone audio for song lyrics + melody pitch contour.
 * Runs Web Audio pitch tracking and optionally Web Speech API in parallel without
 * letting exclusive-mic browser errors abort melody capture.
 */
export async function captureMusicAudioClip(
  opts: CaptureMusicAudioOptions = {}
): Promise<MusicAudioCaptureResult> {
  const durationMs = opts.durationMs ?? 6500;
  const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const AudioCtx = win.AudioContext || win.webkitAudioContext;
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rec: SpeechRecognitionInstance | null = null;
  let rafId: number | null = null;

  let transcript = '';
  const rawMidis: number[] = [];
  const intervals: number[] = [];
  const contourChars: string[] = [];
  let stableMidi: number | null = null;
  let rmsPeak = 0;

  if (mediaDevices?.getUserMedia && AudioCtx) {
    try {
      stream = await mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const buf = new Float32Array(analyser.fftSize);
      const windowMidis: number[] = [];
      let lastSampleTime = 0;

      const tick = () => {
        if (opts.signal?.aborted) return;
        const now = performance.now();
        if (now - lastSampleTime >= 85) {
          lastSampleTime = now;
          analyser.getFloatTimeDomainData(buf);
          const { hz, rms } = detectPitchHz(buf, audioCtx?.sampleRate || 44100);
          rmsPeak = Math.max(rmsPeak, rms);
          opts.onLevel?.(Math.min(1, rms * 8));

          if (hz > 0) {
            const midi = hzToMidi(hz);
            windowMidis.push(midi);
            if (windowMidis.length >= 3) {
              const med = medianOf(windowMidis.slice(-3));
              rawMidis.push(med);
              if (stableMidi === null) {
                stableMidi = med;
              } else {
                const diff = med - stableMidi;
                if (Math.abs(diff) <= 14) {
                  if (diff >= 1) {
                    contourChars.push('U');
                    intervals.push(diff);
                    stableMidi = med;
                  } else if (diff <= -1) {
                    contourChars.push('D');
                    intervals.push(diff);
                    stableMidi = med;
                  } else if (contourChars.length === 0 || contourChars[contourChars.length - 1] !== 'R') {
                    contourChars.push('R');
                    intervals.push(0);
                  }
                  opts.onContour?.(contourChars.join('').slice(0, 32));
                }
              }
            }
          }
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    } catch {
      // Fall back to SpeechRecognition-only if getUserMedia is unavailable
    }
  }

  if (SpeechRec) {
    try {
      rec = new SpeechRec();
      rec.lang = 'tr-TR';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 3;
      rec.onresult = (ev) => {
        let joined = '';
        for (let i = 0; i < ev.results.length; i++) {
          joined += `${ev.results[i]?.[0]?.transcript || ''} `;
        }
        const clean = joined.trim();
        if (clean) {
          transcript = clean;
          opts.onTranscript?.(clean);
        }
      };
      rec.onerror = () => {
        // Ignore exclusive-hardware audio-capture errors so melody contour continues
      };
      rec.start();
    } catch {
      rec = null;
    }
  }

  if (!stream && !rec) {
    throw new Error('Mikrofon dinlemesi bu tarayıcıda başlatılamadı.');
  }

  await new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = () => finish();
    const timer = window.setTimeout(finish, durationMs);
    opts.signal?.addEventListener('abort', onAbort, { once: true });
  });

  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
  }
  if (rec) {
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.stop();
    } catch {
      // Ignore stop error
    }
  }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
  }
  if (audioCtx) {
    void audioCtx.close().catch(() => {});
  }

  return {
    transcript: transcript.trim(),
    contour: contourChars.join('').slice(0, 40),
    intervals: intervals.slice(0, 40),
    noteCount: rawMidis.length,
    rmsPeak,
  };
}
