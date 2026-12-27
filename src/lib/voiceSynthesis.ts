import type { VoiceStyle } from '../types';

const FOREIGN_FEMALE_HINTS = [
  'alice',
  'elsa',
  'amelie',
  'audrey',
  'helena',
  'laura',
  'monica',
  'paulina',
  'samantha',
  'victoria',
  'karen',
  'sonia',
  'libby',
  'jenny',
  'aria',
  'zira',
  'natural',
  'female',
  'google uk english female',
  'google italiano',
  'google español',
  'google français',
];

const TURKISH_FEMALE_HINTS = [
  'emel',
  'yelda',
  'ayse',
  'zeynep',
  'female',
  'kadin',
  'google türkçe',
  'google turkce',
];

const PHONETIC_CHAR_MAP: Record<string, string> = {
  ğ: '',
  Ğ: '',
  ş: 'sh',
  Ş: 'Sh',
  ç: 'ch',
  Ç: 'Ch',
  c: 'dj',
  C: 'Dj',
  ı: 'i',
  İ: 'I',
  ö: 'o',
  Ö: 'O',
  ü: 'u',
  Ü: 'U',
};

/**
 * Phonetically adapts Turkish text for foreign-source female voices so Turkish words
 * remain clear and intelligible with a gentle foreign cadence.
 */
export function adaptTurkishForForeignVoice(text: string): string {
  return text.replace(/[ğĞşŞçÇcCıİöÖüÜ]/g, (ch) => PHONETIC_CHAR_MAP[ch] ?? ch);
}

function findBestVoice(
  voices: SpeechSynthesisVoice[],
  style: VoiceStyle
): { voice: SpeechSynthesisVoice | null; isForeign: boolean } {
  if (!voices || voices.length === 0) {
    return { voice: null, isForeign: false };
  }

  if (style === 'yabanci_narin') {
    // Prefer soft Romance / UK English female voices whose vowel cadence blends naturally with Turkish
    const preferredLangs = ['it-IT', 'it', 'es-ES', 'es', 'fr-FR', 'fr', 'en-GB', 'en-US', 'de-DE'];
    for (const langPrefix of preferredLangs) {
      const langVoices = voices.filter((v) =>
        v.lang.toLowerCase().startsWith(langPrefix.toLowerCase())
      );
      const female = langVoices.find((v) =>
        FOREIGN_FEMALE_HINTS.some((hint) => v.name.toLowerCase().includes(hint))
      );
      if (female) return { voice: female, isForeign: true };
    }

    // Any gentle foreign female voice
    const anyForeignFemale = voices.find(
      (v) =>
        !v.lang.toLowerCase().startsWith('tr') &&
        FOREIGN_FEMALE_HINTS.some((hint) => v.name.toLowerCase().includes(hint))
    );
    if (anyForeignFemale) return { voice: anyForeignFemale, isForeign: true };
  }

  // Turkish female voices (Emel, Yelda, Google Türkçe)
  const trVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('tr'));
  const trFemale = trVoices.find((v) =>
    TURKISH_FEMALE_HINTS.some((hint) => v.name.toLowerCase().includes(hint))
  );
  if (trFemale) return { voice: trFemale, isForeign: false };
  if (trVoices[0]) return { voice: trVoices[0], isForeign: false };

  return { voice: voices[0] ?? null, isForeign: !voices[0]?.lang.toLowerCase().startsWith('tr') };
}

/**
 * Speaks Turkish replies using a gentle feminine synthesis configuration:
 * prefers a foreign-source gentle female voice (with Turkish phonetic adaptation)
 * or a soft Turkish female voice depending on voiceStyle.
 */
export function speakGentleTurkish(
  text: string,
  voiceStyle: VoiceStyle,
  onDone?: () => void
): void {
  const clean = text.trim();
  if (!clean) {
    onDone?.();
    return;
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onDone?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const voices = window.speechSynthesis.getVoices();
    const { voice, isForeign } = findBestVoice(voices, voiceStyle);

    const spokenText = isForeign ? adaptTurkishForForeignVoice(clean) : clean;
    const utter = new SpeechSynthesisUtterance(spokenText);

    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = 'tr-TR';
    }

    // Gentle feminine pitch & calm conversational pacing
    utter.pitch = 1.18;
    utter.rate = isForeign ? 0.92 : 0.96;
    utter.volume = 0.95;

    let finished = false;
    const finishOnce = () => {
      if (finished) return;
      finished = true;
      onDone?.();
    };

    utter.onend = finishOnce;
    utter.onerror = finishOnce;

    window.speechSynthesis.speak(utter);

    // Fallback guard in case a WebView never fires utter.onend
    const estimatedMs = Math.min(9000, Math.max(1800, spokenText.length * 75));
    window.setTimeout(finishOnce, estimatedMs);
  } catch {
    onDone?.();
  }
}
