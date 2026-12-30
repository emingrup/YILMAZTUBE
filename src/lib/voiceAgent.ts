import { extractYouTubeVideoId, isDirectMediaUrl } from './tvEngine';
import type {
  AssistantCommandResponse,
  DownloadFormat,
  EngineSettings,
  FolderColor,
  LibraryFolder,
  MediaProviderFilter,
  PendingAgentIntent,
  SidebarSection,
  VideoItem,
  VideoQuality,
} from '../types';

export const DEFAULT_WAKE_WORD = 'Hey';

export function sanitizeWakeWord(raw?: string): string {
  const cleaned = (raw ?? '')
    .replace(/["'“”‘’.,!?;:()[\]{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned || DEFAULT_WAKE_WORD;
}

export interface RepoResultChoice {
  index: number;
  title: string;
  repoName: string;
  provider?: string;
}

export interface AgentContext {
  activeSection: SidebarSection;
  currentVideo: VideoItem | null;
  isPlaying: boolean;
  visibleVideos: VideoItem[];
  settings: EngineSettings;
  libraryCount: number;
  historyCount: number;
  libraryFolders?: LibraryFolder[];
  selectedLibraryFolder?: string;
  pendingIntent?: PendingAgentIntent | null;
  pendingClarifyText?: string | null;
  keepSessionOpen?: boolean;
  repoSearchCount?: number;
  repoChoices?: RepoResultChoice[];
  searchChoices?: Array<{
    index: number;
    title: string;
    channel?: string;
    isTurkishDubbed?: boolean;
    isSubtitled?: boolean;
  }>;
  pendingSelectedVideo?: {
    title: string;
    isTurkishDubbed?: boolean;
    isSubtitled?: boolean;
  } | null;
}

export function normalizeTr(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[.,!?;:'"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ORDINAL_MAP: Array<[RegExp, number]> = [
  [/\b(1|bir|birinci|birinciyi|ilk|ilki|ilkini|en ustteki|en bastaki)\b/, 1],
  [/\b(2|iki|ikinci|ikinciyi|ikincisi)\b/, 2],
  [/\b(3|uc|ucuncu|ucuncuyu|ucuncusu)\b/, 3],
  [/\b(4|dort|dorduncu|dorduncuyu)\b/, 4],
  [/\b(5|bes|besinci|besinciyi)\b/, 5],
  [/\b(6|alti|altinci|altinciyi)\b/, 6],
  [/\b(7|yedi|yedinci|yedinciyi)\b/, 7],
  [/\b(8|sekiz|sekizinci|sekizinciyi)\b/, 8],
  [/\b(9|dokuz|dokuzuncu|dokuzuncuyu)\b/, 9],
  [/\b(10|on|onuncu|onuncuyu)\b/, 10],
];

const NUMBER_WORDS: Record<string, number> = {
  bir: 1,
  iki: 2,
  uc: 3,
  dort: 4,
  bes: 5,
  alti: 6,
  yedi: 7,
  sekiz: 8,
  dokuz: 9,
  on: 10,
  onbes: 15,
  yirmi: 20,
  otuz: 30,
  kirk: 40,
  elli: 50,
  altmis: 60,
  doksan: 90,
};

const CANONICAL_APP_COMMANDS: string[] = [
  'ayarları aç',
  'kullanıcı girişi yap',
  'çıkış yap',
  'sık kullanılanları göster',
  'sık kullanılanlara ekle',
  'sık kullanılanları temizle',
  'geçmişi göster',
  'geçmişi temizle',
  'kitaplığı aç',
  'ana sayfayı aç',
  'arama ekranını aç',
  'tam ekran yap',
  'tam ekrandan çık',
  'ekranı kapla',
  'normal görünüm',
  'yatay moda getir',
  'dikey moda getir',
  'otomatik yön',
  '720p olarak aç',
  '1080p olarak aç',
  '480p olarak aç',
  '360p olarak aç',
  'videoyu mp3 olarak indir',
  'videoyu mp4 olarak indir',
  'videoyu durdur',
  'videoyu oynat',
  'sesi kapat',
  'sesi aç',
  '10 saniye ileri sar',
  '10 saniye geri sar',
  'başa sar',
  'sonraki video',
  'önceki video',
  'kumandayı aç',
  'kumandayı kapat',
  'reklam engelleyiciyi aç',
  'reklam engelleyiciyi kapat',
  'hey dinlemeyi aç',
  'hey dinlemeyi kapat',
  'asistan penceresini aç',
  'asistan penceresini kapat',
  'tv tam ekran modunu aç',
  'tv tam ekran modunu kapat',
  'altyazıları kapat',
  'altyazıları aç',
  'türkçe dublajı aç',
  'türkçe dublajı kapat',
  'birinci videoyu aç',
  'ikinci videoyu aç',
  'üçüncü videoyu aç',
];

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

/**
 * Normalizes noisy Turkish Web Speech API transcripts and fixes common ASR misrecognitions
 * (spaced numbers/formats, homophones, polite suffixes, and clipped final verbs).
 */
export function autoCorrectTurkishSpeech(rawText: string): {
  corrected: string;
  wasCorrected: boolean;
} {
  let text = rawText.trim();
  if (!text) return { corrected: '', wasCorrected: false };

  const before = text;

  // Strip polite fillers and normalize spoken polite endings into crisp imperative verbs
  text = text
    .replace(/^(?:lütfen|lutfen|acaba|bana|hemen|şimdi|simdi|bi|birzahmet)\s+/i, '')
    .replace(/\s+(?:açar|acar|açabilir|acabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' aç')
    .replace(/\s+açsana$/i, ' aç')
    .replace(/\s+(?:yapar|yapabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' yap')
    .replace(/\s+yapsana$/i, ' yap')
    .replace(/\s+(?:getirir|getirebilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' getir')
    .replace(/\s+getirsene$/i, ' getir')
    .replace(/\s+(?:gösterir|gosterir|gösterebilir|gosterebilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' göster')
    .replace(/\s+göstersene$/i, ' göster')
    .replace(/\s+(?:indirir|indirebilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' indir')
    .replace(/\s+indirsene$/i, ' indir')
    .replace(/\s+(?:kapatır|kapatir|kapatabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' kapat')
    .replace(/\s+kapatsana$/i, ' kapat')
    .replace(/\s+(?:oynatır|oynatir|oynatabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' oynat')
    .replace(/\s+oynatsana$/i, ' oynat')
    .replace(/\s+(?:durdurur|durdurabilir)\s+m[uü]s[uü]n(?:[uü]z)?$/i, ' durdur')
    .replace(/\s+(?:sarar|sarabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' sar')
    .replace(/\s+(?:ayarlar|ayarlayabilir)\s+m[ıi]s[ıi]n(?:[ıi]z)?$/i, ' ayarla')
    .replace(/\s+(?:ekler|ekleyebilir)\s+misin(?:iz)?$/i, ' ekle')
    .replace(/\s+(?:temizler|temizleyebilir)\s+misin(?:iz)?$/i, ' temizle')
    .replace(/\s+(?:siler|silebilir)\s+misin(?:iz)?$/i, ' sil')
    .replace(/\s+(?:kaydeder|kaydedebilir)\s+misin(?:iz)?$/i, ' kaydet')
    .replace(/\s+(?:lütfen|lutfen|hemen|şimdi|simdi)$/i, '');

  // Fix common Turkish ASR spacing / phonetic errors
  const replacements: Array<[RegExp, string]> = [
    [/\b10\s*80\s*(?:p|pi|pe)?\b/gi, '1080p'],
    [/\b(?:on\s*seksen|bin\s*seksen)\s*(?:p|pi|pe)?\b/gi, '1080p'],
    [/\b7\s*20\s*(?:p|pi|pe)?\b/gi, '720p'],
    [/\b(?:yedi\s*y[üu]z\s*yirmi|yedi\s*yirmi)\s*(?:p|pi|pe)?\b/gi, '720p'],
    [/\b4\s*80\s*(?:p|pi|pe)?\b/gi, '480p'],
    [/\b(?:d[öo]rt\s*y[üu]z\s*seksen|d[öo]rt\s*seksen)\s*(?:p|pi|pe)?\b/gi, '480p'],
    [/\b3\s*60\s*(?:p|pi|pe)?\b/gi, '360p'],
    [/\b(?:[üu][çc]\s*y[üu]z\s*altm[ıi][şs]|[üu][çc]\s*altm[ıi][şs])\s*(?:p|pi|pe)?\b/gi, '360p'],
    [/(?:^|\s)(?:m\s*p\s*3|em\s*pi\s*[üu][çc]|em\s*pe\s*3|empe3|mp3['’]?[ae])(?=\s|$)/gi, ' mp3'],
    [/(?:^|\s)(?:m\s*p\s*4|em\s*pi\s*d[öo]rt|em\s*pe\s*4|empe4|mp4['’]?[ae])(?=\s|$)/gi, ' mp4'],
    [/\b(?:m\s*4\s*a|em\s*4\s*a|m4a['’]?ya)\b/gi, 'm4a'],
    [/\bvidyo(yu|lar|ları|lari|da)?\b/gi, 'video$1'],
    [/\b(?:tamekran|tam\s*ektan|tam\s*ekren|tam\s*ekrna)\b/gi, 'tam ekran'],
    [/\b(?:ekrana\s*kapla|ekran\s*kapla|ekran[ıi]\s*kalpla|ekran[ıi]\s*kalpa)\b/gi, 'ekranı kapla'],
    [/\b(?:yatay\s*mot|yataya\s*mod|yatay\s*modda|yata[ğg][ıi]\s*moda)\b/gi, 'yatay moda'],
    [/\b(?:dikey\s*mot|dikeye\s*mod|dikey\s*modda)\b/gi, 'dikey moda'],
    [/\b(?:ileri\s*zar)\b/gi, 'ileri sar'],
    [/\b(?:geri\s*zar)\b/gi, 'geri sar'],
    [/\b(?:dur\s+dur)\b/gi, 'durdur'],
    [/\b(?:sesi\s*kapad|sesi\s*kapa)\b/gi, 'sesi kapat'],
    [/\b(?:ad\s*blok|et\s*blok|ed\s*blok)\b/gi, 'adblock'],
    [/\b(?:sponsor\s*blok|siponsor(?:\s*blok)?)\b/gi, 'sponsorblock'],
    [/\b(?:faster\s*veb|fester\s*web)\b/gi, 'faster web'],
    [/\b(?:abone\s*lik\s*ler[ıi]?)\b/gi, 'geçmişi'],
    [/\b(?:s[ıi]k\s*kullan[ıi]lar[ıi]?|s[ıi]k[ıi]\s*kullan[ıi]lan(?:lar[ıi]?)?)\b/gi, 'sık kullanılanları'],
    [/\b(?:kitap\s*l[ıi][ğg][ıi]|kitab\s*l[ıi][ğg][ıi])\b/gi, 'kitaplığı'],
    [/\b(?:ayar\s+lar[ıi]?|ayalar[ıi]?)\b/gi, 'ayarları'],
    [/\b(?:gec\s*misi|ge[çc]mi[şs]\s*i)\b/gi, 'geçmişi'],
    [/\b(?:b[öo]l[üu]m[üu]?\s+(?:a[şs]|at)|b[öo]l[üu]m\s+a[çc])\b/gi, 'bölümü aç'],
    [/\b(?:you\s*tube|yutup|yutub|yu\s*tup|yut[üu]p|yutube|yotube)(?=['’]?(?:da|de|ta|te|dan|den|tan|ten|nun|un)?(?:\s|$))/gi, 'YouTube'],
    [/\bYouTube(?:'?(?:nun|un))?\s+d[ıi][şs][ıi]ndan\b/gi, 'YouTube dışından'],
    [/\bYouTube(?:'?(?:nun|un))?\s+d[ıi][şs][ıi]nda\b/gi, 'YouTube dışında'],
    [/\bYouTube(?:'?(?:nun|un))?\s+d[ıi][şs][ıi]\b/gi, 'YouTube dışı'],
  ];

  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  // Fix final "aş" / "at" ASR mishearings when preceded by a command word
  text = text.replace(
    /\b(ayarlar[ıi]|tam\s+ekran|ekran[ıi]\s+kapla|sesi|kitapl[ıi][ğg][ıi]|ge[çc]mi[şs]i|b[öo]l[üu]m[üu]?)\s+a[şs]$/i,
    '$1 aç'
  );

  text = text.replace(/\s+/g, ' ').trim();
  return {
    corrected: text,
    wasCorrected: normalizeTr(text) !== normalizeTr(before),
  };
}

function findFuzzyCanonicalCommand(normInput: string): string | null {
  if (!normInput || normInput.length < 4 || normInput.split(' ').length > 5) {
    return null;
  }

  let bestCmd: string | null = null;
  let bestScore = 0;

  for (const candidate of CANONICAL_APP_COMMANDS) {
    const normCandidate = normalizeTr(candidate);
    const maxLen = Math.max(normInput.length, normCandidate.length);
    const dist = damerauLevenshtein(normInput, normCandidate);
    const maxAllowedDist = maxLen >= 10 ? 3 : maxLen >= 7 ? 2 : 1;
    if (dist > maxAllowedDist) continue;

    const similarity = 1 - dist / maxLen;
    if (similarity >= 0.76 && similarity > bestScore) {
      bestScore = similarity;
      bestCmd = candidate;
    }
  }

  return bestCmd;
}

function extractSeconds(norm: string, defaultSec = 10): number {
  const numMatch = norm.match(/\b(\d{1,4})\b/);
  let base = numMatch ? Number(numMatch[1]) : 0;

  if (!base) {
    if (/\bon\s+bes\b/.test(norm)) base = 15;
    else if (/\bkirk\s+bes\b/.test(norm)) base = 45;
    else {
      for (const [word, val] of Object.entries(NUMBER_WORDS)) {
        if (new RegExp(`\\b${word}\\b`).test(norm)) {
          base = val;
          break;
        }
      }
    }
  }

  if (!base) return defaultSec;
  if (/\b(dakika|dk|minute|min)\b/.test(norm)) {
    return Math.min(3600, base * 60);
  }
  return Math.min(3600, base);
}

function extractOrdinalIndex(norm: string): number | null {
  for (const [re, idx] of ORDINAL_MAP) {
    if (re.test(norm)) {
      return idx;
    }
  }
  const digitMatch = norm.match(/\b([1-9]\d?)\b/);
  if (digitMatch) {
    return Number(digitMatch[1]);
  }
  return null;
}

function parseQuality(norm: string): { quality: VideoQuality; label: string } | null {
  if (/\b(1080p?|full hd|fhd|bin seksen)\b/.test(norm)) {
    return { quality: 'hd1080', label: '1080p' };
  }
  if (/\b(720p?|hd|yedi yuz yirmi)\b/.test(norm)) {
    return { quality: 'hd720', label: '720p' };
  }
  if (/\b(480p?|dort yuz seksen)\b/.test(norm)) {
    return { quality: 'large', label: '480p' };
  }
  if (/\b(360p?|uc yuz altmis)\b/.test(norm)) {
    return { quality: 'medium', label: '360p' };
  }
  if (/\b(otomatik kalite|kaliteyi otomatik|otomatik|auto quality)\b/.test(norm)) {
    return { quality: 'default', label: 'Otomatik' };
  }
  return null;
}

export function qualityDisplayLabel(q: VideoQuality): string {
  switch (q) {
    case 'hd1080':
      return '1080p';
    case 'hd720':
      return '720p';
    case 'large':
      return '480p';
    case 'medium':
      return '360p';
    default:
      return 'Otomatik';
  }
}

function isFullLengthMediaQuery(norm: string): boolean {
  return /\b(bolum\w*|sezon\w*|dizi\w*|film\w*|sinema|tek\s+parca|full\s+bolum|tum\s+bolum|fragman\w*|teaser\w*|kesit\w*|sahne\w*)\b/.test(
    norm
  );
}

function cleanMediaTitleQuery(rawQuery: string): string {
  return rawQuery
    .replace(/(?:^|\s)bölümü(?:nü)?(?=\s|$)/gi, ' bölüm')
    .replace(/(?:^|\s)bolumu(?:nu)?(?=\s|$)/gi, ' bölüm')
    .replace(/(?:^|\s)filmi(?:ni)?(?=\s|$)/gi, ' film')
    .replace(/(?:^|\s)dizisi(?:ni)?(?=\s|$)/gi, ' dizi')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractVoiceSearchProvider(rawText: string): {
  cleanedQuery: string;
  providerFilter?: MediaProviderFilter;
} {
  const text = rawText.trim();
  if (!text) return { cleanedQuery: '' };

  if (/\byoutube\s*non\s*stop\b/i.test(text)) {
    return { cleanedQuery: text };
  }

  const nonYtRe =
    /(?:^|\s)(?:youtube(?:'?(?:nun|un))?\s+(?:d[ıi][şs][ıi]ndan|d[ıi][şs][ıi]nda|d[ıi][şs][ıi]|haricinde|harici|olmadan)|youtube\s*d[ıi][şs][ıi](?:nda|ndan)?)(?=$|\s|[,.!?])/gi;
  if (nonYtRe.test(text)) {
    nonYtRe.lastIndex = 0;
    const stripped = text
      .replace(nonYtRe, ' ')
      .replace(/(?:^|\s)(?:üzerinden|uzerinden|kaynaklarından|kaynaklarindan|kaynaktan)(?=$|\s)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      cleanedQuery: stripped,
      providerFilter: 'non_youtube',
    };
  }

  const ytRe =
    /(?:^|\s)youtube(?:'?(?:da|de|ta|te|dan|den|tan|ten|a|e|u|ü|yu|yü)|(?:\s+(?:i[çc]inden|i[çc]inde|i[çc]i|[üu]zerinden|kayna[ğg][ıi]ndan)))?(?=$|\s|[,.!?])/gi;
  if (ytRe.test(text)) {
    ytRe.lastIndex = 0;
    const stripped = text.replace(ytRe, ' ').replace(/\s+/g, ' ').trim();
    return {
      cleanedQuery: stripped,
      providerFilter: 'youtube',
    };
  }

  const repoRe =
    /(?:^|\s)(?:repolarda|repolar\s+i[çc]inde|repoda|repo\s+i[çc]inde|eklenen\s+repolarda|repolardan)(?=$|\s|[,.!?])/gi;
  if (repoRe.test(text)) {
    repoRe.lastIndex = 0;
    const stripped = text.replace(repoRe, ' ').replace(/\s+/g, ' ').trim();
    return {
      cleanedQuery: stripped,
      providerFilter: 'non_youtube',
    };
  }

  return { cleanedQuery: text };
}

export function providerBadgeReplyNote(providerFilter?: MediaProviderFilter): string {
  if (providerFilter === 'youtube') return ' (Sadece YouTube)';
  if (providerFilter === 'non_youtube') return ' (Repolar)';
  if (providerFilter === 'external_sites') return ' (Repolar ve Harici Siteler)';
  return '';
}

export function detectVoiceProviderCompletion(
  rawText: string
): 'tamam' | 'non_youtube' | 'youtube' | null {
  if (endsWithTamamPhrase(rawText)) return 'tamam';
  const { corrected } = autoCorrectTurkishSpeech(rawText);
  const trimmed = corrected.trim();
  if (!trimmed || /\byoutube\s*non\s*stop\b/i.test(trimmed)) return null;

  const trailingAction = '(?:\\s+(?:a[çc]|ac|oynat|izle|ara|bul|getir|listele))?[\\s,.:!-]*$';
  const nonYtTailRe = new RegExp(
    `(?:^|\\s)(?:youtube(?:'?(?:nun|un))?\\s+(?:d[ıi][şs][ıi]ndan|d[ıi][şs][ıi]nda|d[ıi][şs][ıi]|haricinde|harici|olmadan))${trailingAction}`,
    'i'
  );
  if (nonYtTailRe.test(trimmed)) return 'non_youtube';

  const ytTailRe = new RegExp(
    `(?:^|\\s)youtube(?:'?(?:da|de|ta|te|dan|den|tan|ten)|\\s+(?:i[çc]inden|i[çc]inde|i[çc]i|[üu]zerinden))?${trailingAction}`,
    'i'
  );
  if (ytTailRe.test(trimmed)) return 'youtube';

  return null;
}

export interface AgentResult extends AssistantCommandResponse {
  speakRepliesToggle?: boolean;
  closeAssistant?: boolean;
  expectingFollowUp?: boolean;
  nextPendingIntent?: PendingAgentIntent | null;
  nextPendingClarifyText?: string | null;
  endedWithTamam?: boolean;
  correctedFrom?: string;
  correctedTo?: string;
}

/**
 * Matches deterministic app, settings, library, history, player, and interactive Q&A triggers.
 * Returns null if the utterance does not match a deterministic command so callers can handle
 * multi-turn pending intents or media search cleanly.
 */
function matchDeterministicCommand(
  cleanedRaw: string,
  norm: string,
  ctx: AgentContext
): AgentResult | null {
  // 1. Direct URL or YouTube ID
  const urlToken = cleanedRaw
    .split(/\s+/)
    .find((part) => isDirectMediaUrl(part) || extractYouTubeVideoId(part) !== null);
  if (
    urlToken &&
    (cleanedRaw.includes('http') ||
      cleanedRaw.includes('youtu') ||
      /^[a-zA-Z0-9_-]{11}$/.test(cleanedRaw))
  ) {
    return {
      actionType: 'play_url',
      url: urlToken,
      reply: 'Bağlantıyı açıyorum.',
    };
  }

  // 2. Assistant close / polite exit
  if (
    /\b(asistani kapat|pencereyi kapat|kapat asistan|hoscakal|gorusuruz|tesekkur|sag ol|tamamdir|gerek yok)\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'answer_only',
      reply: 'Rica ederim, iyi seyirler dilerim.',
      closeAssistant: true,
      expectingFollowUp: false,
      nextPendingIntent: null,
    };
  }

  if (/\b(sesli yaniti kapat|sessiz konus|sesli cevabi kapat|sus)\b/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Sesli yanıtlar kapatıldı.',
      speakRepliesToggle: false,
    };
  }

  if (/\b(sesli yaniti ac|sesli konus|sesli cevabi ac)\b/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Sesli yanıtlar açıldı. Size nasıl yardımcı olabilirim?',
      speakRepliesToggle: true,
      expectingFollowUp: true,
      nextPendingIntent: 'conversation',
    };
  }

  // Voice style switch ("yabancı kadın sesi", "türkçe kadın sesi")
  if (/\b(yabanci.*ses\w*|yabanci kadin|narin ses\w*|aksanli ses)\b/.test(norm)) {
    return {
      actionType: 'update_setting',
      settingKey: 'voiceStyle',
      settingVoiceStyle: 'yabanci_narin',
      reply: 'Yabancı kaynak narin kadın sesi seçildi.',
    };
  }

  if (/\b(turkce.*ses\w*|turkce kadin|yerli ses)\b/.test(norm)) {
    return {
      actionType: 'update_setting',
      settingKey: 'voiceStyle',
      settingVoiceStyle: 'turkce_kadin',
      reply: 'Türkçe kadın sesi seçildi.',
    };
  }

  // Wake word toggles & custom wake word change
  const activeWake = sanitizeWakeWord(ctx.settings.wakeWord);
  const activeWakeNorm = normalizeTr(activeWake);

  const changeWakeMatch = cleanedRaw.match(
    /^(?:asistan\s+)?(?:seslenme|uyand[ıi]rma|hitap)\s+(?:kelimesini|s[öo]z[üu]n[üu]|ad[ıi]n[ıi])\s+(.+?)\s+(?:olarak\s+)?(?:de[ğg]i[şs]tir|ayarla|yap)$/i
  );
  if (changeWakeMatch && changeWakeMatch[1].trim()) {
    const nextWake = sanitizeWakeWord(changeWakeMatch[1]);
    return {
      actionType: 'update_setting',
      settingKey: 'wakeWord',
      settingWakeWord: nextWake,
      reply: `Asistan seslenme kelimesi "${nextWake}" olarak değiştirildi.`,
    };
  }

  const mentionsWakeWord =
    /\b(hey|seslenme|uyandirma)\b/.test(norm) ||
    (activeWakeNorm.length >= 2 && norm.includes(activeWakeNorm));

  if (
    /\b(hey dinlemeyi kapat|hey uyandirmayi kapat|sesli uyandirmayi kapat|uyandirmayi kapat|dinlemeyi kapat)\b/.test(
      norm
    ) ||
    (mentionsWakeWord && /\b(dinleme\w*|uyandirma\w*)\b/.test(norm) && /\b(kapat|durdur|iptal|pasif)\b/.test(norm))
  ) {
    return {
      actionType: 'update_setting',
      settingKey: 'wakeWordEnabled',
      settingBool: false,
      reply: `"${activeWake}" sesli uyandırma kapatıldı.`,
    };
  }

  if (
    /\b(hey dinlemeyi ac|hey uyandirmayi ac|sesli uyandirmayi ac|uyandirmayi ac|dinlemeyi ac)\b/.test(
      norm
    ) ||
    (mentionsWakeWord && /\b(dinleme\w*|uyandirma\w*)\b/.test(norm) && /\b(ac|baslat|etkin|aktif)\b/.test(norm))
  ) {
    return {
      actionType: 'update_setting',
      settingKey: 'wakeWordEnabled',
      settingBool: true,
      reply: `"${activeWake}" sesli uyandırma açıldı.`,
    };
  }

  // Assistant written chat window toggle ("yazılı pencereyi kapat/aç", "sohbet penceresini aktif/pasif yap")
  if (
    /\b(yazili.*pencere\w*|sohbet pencere\w*|asistan pencere\w*)\b/.test(norm) &&
    /\b(ac|acik|aktif|goster|etkin|kapat|kapali|pasif|gizle)\b/.test(norm)
  ) {
    const val = !/\b(kapat|kapali|pasif|gizle)\b/.test(norm);
    return {
      actionType: 'update_setting',
      settingKey: 'assistantWindowEnabled',
      settingBool: val,
      reply: val
        ? 'Asistan yazılı sohbet penceresi aktif edildi.'
        : 'Asistan yazılı sohbet penceresi pasif edildi.',
    };
  }

  // 2.5 Music & Melody Listening ("müzik ara", "melodi ara", "şarkıyı bul")
  if (
    /^(?:muzik ara|sarki ara|melodi ara|bu sarkiyi bul|hangi sarki|bu muzik ne|muzik dinle bul|sarki dinle bul|sesle sarki bul|sesle muzik bul)$/.test(
      norm
    ) ||
    /\b(melodiden\s+sarki|melodiyle\s+bul|mirildan\w*|sarki\s+dinle\s+bul|muzik\s+tani\w*|sarki\s+tani\w*)\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'music_listen',
      reply: 'Sizi dinliyorum. Şarkının sözlerini söyleyin veya melodisini mırıldanın.',
      expectingFollowUp: false,
      nextPendingIntent: 'listen_music_audio',
    };
  }

  const inlineMusicMatch = cleanedRaw.match(
    /^(?:müzik\s+ara|muzik\s+ara|şarkı\s+ara|sarki\s+ara|melodi\s+ara)\s+(.+)$/i
  );
  if (inlineMusicMatch && inlineMusicMatch[1].trim().length >= 2) {
    const songQuery = inlineMusicMatch[1]
      .replace(/^(?:dinle|bul|çal|cal|aç|ac)\s+/i, '')
      .trim();
    if (!songQuery || /^(?:dinle|bul|beni|sesimi|melodi)$/i.test(songQuery)) {
      return {
        actionType: 'music_listen',
        reply: 'Sizi dinliyorum. Şarkının sözlerini söyleyin veya melodisini mırıldanın.',
        expectingFollowUp: false,
        nextPendingIntent: 'listen_music_audio',
      };
    }
    return {
      actionType: 'play_query',
      query: `${songQuery} official music video klip`,
      reply: `"${songQuery}" müzik klibi aranıp açılıyor.`,
    };
  }

  // 2.6 CloudStream / External Repositories Search & Add ("repo ara", "repoyu ekle")
  const explicitRepoUrl = cleanedRaw.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (
    explicitRepoUrl &&
    (/\b(repo|repoyu|repolari|cloudstream|ekle|yukle|kur|dahil et|ac)\b/.test(norm) ||
      /(?:repo\.json|plugins\.json|github\.com\/)/i.test(explicitRepoUrl))
  ) {
    return {
      actionType: 'repo_add',
      url: explicitRepoUrl,
      reply: 'Harici repo bağlantısı uygulama içine ekleniyor ve aramalara dahil ediliyor.',
    };
  }

  if (
    /\b(repo(?:yu|lari|lar)?)\b/.test(norm) &&
    /\b(ekle|kur|yukle|dahil\s*et|aktif\s*et|sec|al|bagla)\b/.test(norm)
  ) {
    const idx = extractOrdinalIndex(norm);
    if (idx !== null) {
      return {
        actionType: 'repo_add',
        index: idx,
        reply: `${idx}. sıradaki repo uygulama içine eklenip aramalarda aktif ediliyor.`,
      };
    }
    const repoCount = ctx.repoSearchCount ?? 0;
    if (repoCount === 1) {
      return {
        actionType: 'repo_add',
        index: 1,
        reply: 'Bulunan repo uygulama içine eklenip aramalarda aktif ediliyor.',
      };
    }
    if (repoCount > 1) {
      return {
        actionType: 'answer_only',
        reply: `Listede ${repoCount} repo var. Kaçıncı sıradaki repoyu eklememi istersiniz? (Örneğin: "1. repoyu ekle")`,
        expectingFollowUp: true,
        nextPendingIntent: 'choose_repo_to_add',
      };
    }
    return {
      actionType: 'repo_add',
      index: 1,
      reply: 'Önce uygun repolar getiriliyor veya seçili repo ekleniyor.',
    };
  }

  if (
    /\b(repo(?:lari|lar)?|cloudstream\s+repo\w*)\b/.test(norm) &&
    (/\b(ara|bul|listele|goster|getir|tara)\b/.test(norm) || /^(?:cloudstream\s+)?repolari?$/.test(norm))
  ) {
    const extractedTopic = cleanedRaw
      .replace(/\b(?:cloudstream|harici|dış|dis)\b/gi, ' ')
      .replace(/\b(?:repoları|repolari|repoyu|repolar|repo)\b/gi, ' ')
      .replace(/\b(?:ara|bul|listele|göster|goster|getir|tara)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      actionType: 'repo_search',
      query: extractedTopic || undefined,
      reply: extractedTopic
        ? `"${extractedTopic}" için CloudStream ve harici repolar aranıp listeleniyor.`
        : 'Harici medya ve CloudStream repoları aranıp listeleniyor.',
    };
  }

  // Turkish dubbing & Subtitle off toggles
  if (/\b(altyazi\w*)\b/.test(norm) && /\b(ac|acik|goster|aktif|kapat|kapali|pasif|gizle|kaldir)\b/.test(norm)) {
    const disableSubtitles = !/\b(ac|acik|goster|aktif)\b/.test(norm);
    return {
      actionType: 'update_setting',
      settingKey: 'subtitlesDisabled',
      settingBool: disableSubtitles,
      reply: disableSubtitles
        ? 'Altyazılar tüm videolarda otomatik kapalı tutuldu.'
        : 'Altyazılar açıldı.',
    };
  }

  if (/\b(turkce dublaj\w*|dublaj\w*)\b/.test(norm) && /\b(ac|acik|aktif|etkin|kapat|kapali|pasif)\b/.test(norm)) {
    const enableDub = !/\b(kapat|kapali|pasif)\b/.test(norm);
    return {
      actionType: 'update_setting',
      settingKey: 'turkishDubbedEnabled',
      settingBool: enableDub,
      reply: enableDub
        ? 'Tüm videolarda Türkçe dublaj önceliği etkinleştirildi.'
        : 'Türkçe dublaj önceliği kapatıldı.',
    };
  }

  // Conversational status & greetings (engage Q&A loop)
  if (/^(merhaba|selam|slm|gunaydin|iyi aksamlar|iyi geceler)$/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Merhaba! Ne izlemek istersiniz, yoksa bir ayar mı değiştirelim?',
      expectingFollowUp: true,
      nextPendingIntent: 'conversation',
    };
  }

  if (/\b(nasilsin|ne haber|kimsin|adin ne|konusalim|sohbet edelim|benimle konus)\b/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply:
        'Çok iyiyim, teşekkür ederim. Ben YILMAZTUBE sesli asistanınızım. Bugün hangi diziyi, filmi veya müziği açmamı istersiniz?',
      expectingFollowUp: true,
      nextPendingIntent: 'play_topic',
    };
  }

  if (/\b(ne izliyorum|hangi video|bu video ne|calan ne|oynatilan ne|video adi)\b/.test(norm)) {
    if (ctx.currentVideo) {
      return {
        actionType: 'answer_only',
        reply: `Şu anda ${ctx.currentVideo.channel} kanalından "${ctx.currentVideo.title}" videosunu ${qualityDisplayLabel(ctx.settings.preferredQuality)} ayarında izliyorsunuz. Başka bir şey yapmamı ister misiniz?`,
        expectingFollowUp: true,
        nextPendingIntent: 'conversation',
      };
    }
    return {
      actionType: 'answer_only',
      reply: 'Şu anda açık bir video yok. Hangi videoyu veya diziyi açmamı istersiniz?',
      expectingFollowUp: true,
      nextPendingIntent: 'play_topic',
    };
  }

  if (/\b(kac video|kitaplikta ne var|gecmiste ne var|durum ne|ayarlarim)\b/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: `Sık kullanılanlarınızda ${ctx.libraryCount} video, geçmişinizde ${ctx.historyCount} kayıt var. Kalite ${qualityDisplayLabel(ctx.settings.preferredQuality)}, indirme biçimi ${ctx.settings.downloadFormat.toUpperCase()}. Değiştirmek istediğiniz bir şey var mı?`,
      expectingFollowUp: true,
      nextPendingIntent: 'conversation',
    };
  }

  if (/\b(neler yapabilirsin|yardim|komutlar|ne diyebilirim|nasil kullanilir)\b/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply:
        'Ana sayfa, kitaplık, geçmiş, sık kullanılanlar, kullanıcı profilleri ve ayarlar arasında gezinebilirim; medya açıp oynatabilir, favorilere ekleyebilir, arayabilir, oynatmayı ve desteklenen ayarları yönetebilirim. Silme ve temizleme işlemlerinde önce onayınızı alırım. Bu uygulamada klasör yönetimi, şarkı tanıma veya çevrimiçi hesap girişi bulunmuyor.',
      expectingFollowUp: true,
      nextPendingIntent: 'conversation',
    };
  }

  // 3. Clear History & Clear Library (MUST precede navigation rules!)
  if (
    /\b(kitaplik(?:tan|ta).*?(?:medya|video|ses|kayit).*?(?:sil|kaldir|cikar)|(?:medya|video|ses|kayit).*?(?:kitaplik(?:tan|ta)).*(?:sil|kaldir|cikar))\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'remove_media',
      index: extractOrdinalIndex(norm) ?? undefined,
      reply: 'Medya kitaplıktan kaldırılmak üzere.',
    };
  }

  if (
    /\b(gecmisten|izleme gecmisinden)\b/.test(norm) &&
    /\b(sil|kaldir|cikar)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'remove_history',
      index: extractOrdinalIndex(norm) ?? undefined,
      reply: 'Geçmiş kaydını kaldırmak üzereyim.',
    };
  }

  if (
    /\b(gecmis\w*|izleme gecmis\w*|izlediklerim\w*)\b/.test(norm) &&
    /\b(temizle|sil|sifirla|bosalt|kaldir|yok et)\b/.test(norm) &&
    !/\b(gecmisten|izleme gecmisinden)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'clear_history',
      reply: 'İzleme geçmişiniz temizleniyor.',
    };
  }

  if (
    /\b(sik kullanilan\w*|favori\w*)\b/.test(norm) &&
    /\b(temizle|sifirla|bosalt)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'clear_favorites',
      reply: 'Sık kullanılanlar listeniz temizleniyor.',
    };
  }

  if (/\b(tum\s+favorileri\s+sil|tum\s+sik\s+kullanilanlari\s+sil)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'clear_favorites',
      reply: 'Sık kullanılanlar listeniz temizleniyor.',
    };
  }

  if (
    /\b(kitaplik\w*|kitaplig\w*|yerel medyalar\w*|ekledigim medyalar\w*)\b/.test(norm) &&
    /\b(temizle|sil|sifirla|bosalt|kaldir|yok et)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'clear_library',
      reply: 'Kitaplıktaki yerel medya kaldırılmak üzere.',
    };
  }

  if (/\b(medya ekle|medya ac|dosya sec|dosya ac|video ekle|ses dosyasi ekle)\b/.test(norm)) {
    return {
      actionType: 'open_file_picker',
      reply: 'Medya seçicisi açılıyor.',
    };
  }

  if (
    /\b(gecmisten|izleme gecmisinden)\b/.test(norm) &&
    /\b(sil|kaldir|cikar)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'remove_history',
      index: extractOrdinalIndex(norm) ?? undefined,
      reply: 'Geçmiş kaydını kaldırmak üzereyim.',
    };
  }

  // 3.5 Library Folder commands (create, rename/change, delete, place video into folder)
  const createFolderTail = cleanedRaw.match(
    /^(?:yeni\s+)?klas[öo]r(?:\s+(?:olu[şs]tur|ekle|a[çc]|yap))?\s+(.+)$/i
  );
  const createFolderLead = cleanedRaw.match(
    /^(.+?)\s+(?:ad[ıi]nda\s+)?klas[öo]r(?:[üu]n[üu]?|[üu]|u)?\s+(?:olu[şs]tur|ekle|yap)$/i
  );
  const rawCreatedFolder = (createFolderLead?.[1] || createFolderTail?.[1] || '').trim();
  const createdFolderName = /^(?:yeni|oluştur|olustur|ekle|aç|ac|yap|sil|değiştir|degistir|düzenle|duzenle|adını|adini|rengini|adlandır|adlandir)$/i.test(
    rawCreatedFolder
  )
    ? ''
    : rawCreatedFolder;
  if (createdFolderName) {
    return {
      actionType: 'library_folder',
      folderAction: 'create',
      folderName: createdFolderName,
      reply: `"${createdFolderName}" klasörü oluşturuluyor.`,
    };
  }

  const renameFolderMatch = cleanedRaw.match(
    /^(.+?)\s+klas[öo]r[üu]n[üu]?\s+(?:ad[ıi]n[ıi]\s+)?(.+?)\s+(?:olarak\s+)?(?:de[ğg]i[şs]tir|yeniden\s+adland[ıi]r|yap)$/i
  );
  if (renameFolderMatch && renameFolderMatch[1].trim() && renameFolderMatch[2].trim()) {
    return {
      actionType: 'library_folder',
      folderAction: 'rename',
      folderName: renameFolderMatch[1].trim(),
      newFolderName: renameFolderMatch[2].trim(),
      reply: `"${renameFolderMatch[1].trim()}" klasörü "${renameFolderMatch[2].trim()}" olarak değiştiriliyor.`,
    };
  }

  const deleteFolderMatch = cleanedRaw.match(
    /^(.+?)\s+klas[öo]r[üu]n[üu]?\s+(?:sil|kald[ıi]r)$/i
  );
  if (
    deleteFolderMatch &&
    deleteFolderMatch[1].trim() &&
    !/^(?:bu|su|şu|mevcut|secili|seçili)$/i.test(deleteFolderMatch[1].trim())
  ) {
    return {
      actionType: 'library_folder',
      folderAction: 'delete',
      folderName: deleteFolderMatch[1].trim(),
      reply: `"${deleteFolderMatch[1].trim()}" klasörü siliniyor.`,
    };
  }

  const moveOrdinalVideoToFolderMatch = cleanedRaw.match(
    /^(.+?)\s+videoyu\s+(.+?)\s+klas[öo]r[üu]ne\s+(?:ekle|yerle[şs]tir|ta[şs][ıi]|kaydet|koy|al)$/i
  );
  if (moveOrdinalVideoToFolderMatch) {
    const idx = extractOrdinalIndex(normalizeTr(moveOrdinalVideoToFolderMatch[1]));
    const targetFolder = moveOrdinalVideoToFolderMatch[2].trim();
    if (idx !== null && targetFolder) {
      return {
        actionType: 'library_folder',
        folderAction: 'move_video',
        folderName: targetFolder,
        videoIndex: idx,
        reply: `${idx}. video "${targetFolder}" klasörüne yerleştiriliyor.`,
      };
    }
  }

  const moveVideoToFolderMatch = cleanedRaw.match(
    /^(?:(?:bu\s+)?videoyu\s+)?(.+?)\s+klas[öo]r[üu]ne\s+(?:ekle|yerle[şs]tir|ta[şs][ıi]|kaydet|koy|al)$/i
  );
  if (moveVideoToFolderMatch && moveVideoToFolderMatch[1].trim()) {
    const targetFolder = moveVideoToFolderMatch[1]
      .replace(/^(?:bu\s+)?videoyu\s+/i, '')
      .trim();
    if (targetFolder) {
      return {
        actionType: 'library_folder',
        folderAction: 'move_video',
        folderName: targetFolder,
        reply: `Video "${targetFolder}" klasörüne yerleştiriliyor.`,
      };
    }
  }

  const openFolderMatch = cleanedRaw.match(
    /^(.+?)\s+klas[öo]r[üu]n[üu]?\s+(?:a[çc]|g[öo]ster|se[çc]|gir)$/i
  );
  if (openFolderMatch && openFolderMatch[1].trim()) {
    return {
      actionType: 'library_folder',
      folderAction: 'open_folder',
      folderName: openFolderMatch[1].trim(),
      reply: `"${openFolderMatch[1].trim()}" klasörü açılıyor.`,
    };
  }

  // 4. Save / Remove from Favorites (works inside player OR on listed cards; asks Q&A if ambiguous)
  if (
    /\b(kitapliktan.*(?:medya|video|ses|kayit).*?(?:sil|kaldir|cikar)|(?:medya|video|ses|kayit).*(?:kitapliktan).*(?:sil|kaldir|cikar))\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'remove_media',
      index: extractOrdinalIndex(norm) ?? undefined,
      reply: 'Medya kitaplıktan kaldırılmak üzere.',
    };
  }

  if (
    /\b(sik kullanilanlara ekle|sik kullanilanlara al|sik kullanilanlara kaydet|favorilere ekle|favoriye ekle|favoriye al|kitapliga ekle|kitapliga kaydet|begen|videoyu kaydet)\b/.test(
      norm
    )
  ) {
    const explicitIdx = extractOrdinalIndex(norm);
    if (explicitIdx !== null) {
      return {
        actionType: 'player_control',
        playerCommand: 'save_library',
        index: explicitIdx,
        reply: `${explicitIdx}. video sık kullanılanlara ekleniyor.`,
      };
    }
    if (!ctx.currentVideo) {
      if (ctx.visibleVideos.length > 0) {
        return {
          actionType: 'answer_only',
          reply:
            'Şu anda açık bir video yok. Listedeki kaçıncı videoyu sık kullanılanlara eklememi istersiniz?',
          expectingFollowUp: true,
          nextPendingIntent: 'choose_video_to_save',
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Sık kullanılanlara eklemek için önce bir video açmalıyız. Hangi videoyu açayım?',
        expectingFollowUp: true,
        nextPendingIntent: 'play_topic',
      };
    }
    return {
      actionType: 'player_control',
      playerCommand: 'save_library',
      reply: 'Video sık kullanılanlara ekleniyor.',
    };
  }

  if (
    /\b(kitapliktan cikar|kitapliktan sil|kaydi sil|favorilerden cikar|favoriden cikar|sik kullanilanlardan cikar|sik kullanilanlardan sil|sik kullanilanlardan kaldir)\b/.test(
      norm
    )
  ) {
    const explicitIdx = extractOrdinalIndex(norm);
    if (explicitIdx !== null) {
      return {
        actionType: 'player_control',
        playerCommand: 'remove_library',
        index: explicitIdx,
        reply: `${explicitIdx}. video sık kullanılanlardan çıkarılıyor.`,
      };
    }
    if (!ctx.currentVideo) {
      return {
        actionType: 'answer_only',
        reply: 'Şu anda açık bir video yok. Listedeki hangi videoyu çıkarmamızı istersiniz?',
        expectingFollowUp: true,
        nextPendingIntent: 'conversation',
      };
    }
    return {
      actionType: 'player_control',
      playerCommand: 'remove_library',
      reply: 'Video sık kullanılanlardan çıkarılıyor.',
    };
  }

  // 5. Local user profile commands
  const createProfileMatch =
    cleanedRaw.match(/^(?:yeni\s+)?(?:profil|kullan[ıi]c[ıi])\s+(?:olu[şs]tur|ekle|yarat)\s+(.+)$/i) ??
    cleanedRaw.match(/^(.+?)\s+(?:adlı\s+)?(?:profil|kullan[ıi]c[ıi])(?:i|ı|u|ü)?\s+(?:olu[şs]tur|ekle|yarat)$/i);
  if (createProfileMatch?.[1]?.trim()) {
    const accountName = createProfileMatch[1].trim();
    return {
      actionType: 'account',
      accountAction: 'create_profile',
      accountName,
      reply: `"${accountName}" profili oluşturuluyor.`,
    };
  }

  const selectProfileMatch =
    cleanedRaw.match(/^(?:profil|kullan[ıi]c[ıi])\s+(.+?)\s+(?:se[çc]|aktif et|kullan)$/i) ??
    cleanedRaw.match(/^(.+?)\s+(?:profilini|profil|kullan[ıi]c[ıi]s[ıi]n[ıi])\s+(?:se[çc]|aktif et|kullan)$/i);
  if (selectProfileMatch?.[1]?.trim()) {
    const accountName = selectProfileMatch[1].trim();
    return {
      actionType: 'account',
      accountAction: 'select_profile',
      accountName,
      reply: `"${accountName}" profili seçiliyor.`,
    };
  }

  const deleteProfileMatch =
    cleanedRaw.match(/^(?:profil|kullan[ıi]c[ıi])\s+(.+?)\s+(?:sil|kald[ıi]r)$/i) ??
    cleanedRaw.match(/^(.+?)\s+(?:profilini|profil|kullan[ıi]c[ıi]s[ıi]n[ıi])\s+(?:sil|kald[ıi]r)$/i);
  if (deleteProfileMatch?.[1]?.trim()) {
    const accountName = deleteProfileMatch[1].trim();
    return {
      actionType: 'account',
      accountAction: 'delete_profile',
      accountName,
      reply: `"${accountName}" profilini silmek istiyor.`,
    };
  }

  // The app has local profiles, not an online sign-in session.
  if (
    /\b(kullanici girisi|giris yap|oturum ac|hesap girisi|hesap ac|profil ac|profili goster|kullanici hesabi|hesabim|oturumum)\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'account',
      accountAction: 'open_profile',
      reply: 'Yerel profiller açılıyor.',
    };
  }

  if (/\b(cikis yap|oturumu kapat|hesaptan cik|kullanici cikisi)\b/.test(norm)) {
    return {
      actionType: 'account',
      accountAction: 'logout',
      reply: 'Oturum kapatılıyor.',
    };
  }

  // 6. Engine Settings commands (must be checked BEFORE generic navigation so "reklam engelleyici ayarını kapat" never opens Settings instead!)
  const wantsEnable = /\b(ac|acik|etkin|etkinlestir|aktif|baslat|engelle)\b/.test(norm);
  const wantsDisable = /\b(kapat|kapali|devre disi|durdur|iptal|kaldir|pasif)\b/.test(norm);

  if (/\b(kirmizi|blue|mavi|violet|mor|gold|altin|tema)\b/.test(norm) && /\b(tema|temayi|tema yap|temaya|metalik)\b/.test(norm)) {
    const theme = /\bmavi\b/.test(norm) || /\bblue\b/.test(norm)
      ? 'blue-metal'
      : /\bmor\b/.test(norm) || /\bviolet\b/.test(norm)
        ? 'violet-metal'
        : /\baltin\b/.test(norm) || /\bgold\b/.test(norm)
          ? 'gold-metal'
          : 'red-metal';
    const label = theme === 'blue-metal'
      ? 'Mavi Metal'
      : theme === 'violet-metal'
        ? 'Mor Metal'
        : theme === 'gold-metal'
          ? 'Altın Metal'
          : 'Kırmızı Metal';
    return {
      actionType: 'update_setting',
      settingKey: 'theme',
      settingTheme: theme,
      reply: `${label} teması seçildi.`,
    };
  }

  if (/\b(reklam|adblock)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'adblockEnabled',
      settingBool: val,
      reply: `Reklam engelleyici ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(ses koruma\w*|audio guard|otomatik ses)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'audioGuardEnabled',
      settingBool: val,
      reply: `Ses koruması ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(sponsor|sponsorblock)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'sponsorBlockEnabled',
      settingBool: val,
      reply: `SponsorBlock otomatik atlama ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(nonstop|kesintisiz)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'nonStopEnabled',
      settingBool: val,
      reply: `YouTube NonStop ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(faster web|hizli ag|hizli web|on yukleme)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'fasterWebEnabled',
      settingBool: val,
      reply: `Hızlı ağ motoru ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(menu kilid\w*|sol menu\w*|odak kilid\w*|gizli kategoriler\w*)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const unlockIntent =
      /\b(goster|serbest|kaldir|kilidini ac|kilidi ac|kilidini kapat|kilidi kapat)\b/.test(norm);
    const val = unlockIntent ? false : !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'menuLockEnabled',
      settingBool: val,
      reply: val
        ? 'Sol menü odak kilidi etkinleştirildi.'
        : 'Sol menü kilidi açıldı, tüm kategoriler görünür.',
    };
  }

  if (/\b(otomatik tam ekran\w*|tv tam ekran\w*)\b/.test(norm)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'tvAutoFullscreenEnabled',
      settingBool: val,
      reply: `TV Box otomatik tam ekran ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(ornek medy\w*|demo medy\w*)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'showDemoItems',
      settingBool: val,
      reply: `Örnek medya ${val ? 'gösterilecek' : 'gizlenecek'}.`,
    };
  }

  if (/\b(oynatmaya devam|kaldigim yerden devam|izlemeye devam)\b/.test(norm) && (wantsEnable || wantsDisable)) {
    const val = !wantsDisable;
    return {
      actionType: 'update_setting',
      settingKey: 'resumePlayback',
      settingBool: val,
      reply: `Kaldığınız yerden devam etme ${val ? 'açıldı' : 'kapatıldı'}.`,
    };
  }

  if (/\b(splash|acilis ekrani)\b/.test(norm)) {
    const seconds = extractSeconds(norm, 2);
    const durationMs = /\b(kapat|kapali|iptal)\b/.test(norm) ? 0 : Math.min(seconds, 10) * 1000;
    return {
      actionType: 'update_setting',
      settingKey: 'splashDurationMs',
      settingNumber: durationMs,
      reply: durationMs === 0
        ? 'Açılış ekranı kapatılıyor.'
        : `Açılış ekranı ${durationMs / 1000} saniyeye ayarlanıyor.`,
    };
  }

  // 7. App-wide Section Navigation (after clear/save/settings rules)
  if (
    /\b(oynatici ayarlar\w*|oynatici tercihler\w*)\b/.test(norm) ||
    (/\b(oynatici)\b/.test(norm) && /\b(ayar|tercih|sekme|ac)\b/.test(norm))
  ) {
    return {
      actionType: 'navigate',
      section: 'settings',
      settingsTab: 'player',
      reply: 'Oynatıcı ayarları açılıyor.',
    };
  }

  if (
    /\b(asistan ayarlar\w*|asistan tercih\w*|sesli asistan ayarlar\w*)\b/.test(norm) ||
    (/\b(asistan)\b/.test(norm) && /\b(ayar|tercih|sekme)\b/.test(norm))
  ) {
    return {
      actionType: 'navigate',
      section: 'settings',
      settingsTab: 'assistant',
      reply: 'Asistan ayarları açılıyor.',
    };
  }

  if (
    /\b(ayar|ayarlar|ayarlari|ayarlara|ayarlarim|motor ayar\w*|tercihler\w*)\b/.test(norm) &&
    !/\b(reklam|ses koruma|sponsor|nonstop|menu kilid|kalite|indirme|uyandirma|tam ekran|faster)\b/.test(
      norm
    )
  ) {
    return {
      actionType: 'navigate',
      section: 'settings',
      reply: 'Ayarlar açılıyor.',
    };
  }

  if (
    /\b(youtube\w*|youtube\s+(?:uygulama\w*|sayfa\w*|tv|ana sayfa\w*))\b/.test(norm) &&
    /\b(ac|acil|baslat|goster|giris|uygulama\w*|sayfa\w*)\b/.test(norm) &&
    !/\b(ara|bul|indir|kanal|video)\b/.test(norm)
  ) {
    return {
      actionType: 'open_youtube',
      reply: 'YouTube açılıyor.',
    };
  }

  if (
    /\b(sik kullanilan\w*|favori\w*)\b/.test(norm) &&
    !/\b(kaydet|ekle|al|cikar|sil|temizle|bosalt|sifirla|begen)\b/.test(norm)
  ) {
    return {
      actionType: 'navigate',
      section: 'favorites',
      reply: 'Sık kullanılanlar açılıyor.',
    };
  }

  if (
    /\b(kitaplik\w*|kitaplig\w*|kaydedilen\w*|begenilen\w*|izleme liste\w*)\b/.test(norm) &&
    !/\b(kaydet|ekle|al|cikar|sil|temizle|bosalt|sifirla|begen)\b/.test(norm)
  ) {
    return {
      actionType: 'navigate',
      section: 'library',
      reply: 'Kitaplık açılıyor.',
    };
  }

  if (
    /\b(kullanici\w*|kullanicilar\w*|profiller\w*|hesaplar\w*)\b/.test(norm) &&
    !/\b(giris|yap|cikis|sil|ekle|kaydet|degistir)\b/.test(norm) &&
    !/\b(ayarlar|tercihler)\b/.test(norm)
  ) {
    return {
      actionType: 'navigate',
      section: 'users',
      reply: 'Kullanıcılar açılıyor.',
    };
  }

  if (
    /\b(abonelik\w*|son izlenen\w*|gecmis\w*|izleme gecmis\w*|izlediklerim\w*)\b/.test(norm) &&
    !/\b(sil|temizle|bosalt|sifirla)\b/.test(norm)
  ) {
    return {
      actionType: 'navigate',
      section: 'history',
      reply: 'Geçmiş açılıyor.',
    };
  }

  if (
    /^(ana|ana sayfa|ana ekran)\b/.test(norm) ||
    /\b(ana sayfa\w*|ana ekran\w*|anasayfa\w*|baslangic ekran\w*)\b/.test(norm)
  ) {
    if (/\b(yenile|tazele|guncelle)\b/.test(norm)) {
      return {
        actionType: 'player_control',
        playerCommand: 'refresh_home',
        reply: 'Ana ekran yenileniyor.',
      };
    }
    return { actionType: 'navigate', section: 'home', reply: 'Ana ekrana geçiliyor.' };
  }

  if (/\b(arama ekrani\w*|arama sayfasi\w*|aramayi ac)\b/.test(norm)) {
    return { actionType: 'navigate', section: 'search', reply: 'Arama ekranına geçiliyor.' };
  }

  if (
    /\b(dizi ve film|dizi film|diziler bolum\w*|filmler bolum\w*|dizileri ac|filmleri ac|dizi bolum\w*|film bolum\w*|sinema bolum\w*)\b/.test(
      norm
    ) ||
    /^(dizi|diziler|film|filmler|sinema|dizi film)$/.test(norm)
  ) {
    return {
      actionType: 'navigate',
      section: 'series_movies',
      reply:
        'Dizi ve Film bölümü açılıyor. YouTube ve eklediğiniz repolardan yalnızca Türkçe dublajlı tam içerikleri getirebilirim.',
    };
  }

  if (
    /\b(muzik bolum\w*|muzik sayfasi\w*|muzikleri goster|muzikleri ac)\b/.test(norm) ||
    (/^(muzik|muzikler)$/.test(norm))
  ) {
    return { actionType: 'navigate', section: 'music', reply: 'Müzik bölümü açılıyor.' };
  }

  if (
    /\b(canli yayinlar\w*|canli tv\w*|canli bolum\w*)\b/.test(norm) ||
    (/^(canli|canli yayin)$/.test(norm))
  ) {
    return { actionType: 'navigate', section: 'live', reply: 'Canlı yayınlar açılıyor.' };
  }

  if (
    /\b(oyun bolum\w*|oyun sayfasi\w*|oyunlari goster|oyunlari ac)\b/.test(norm) ||
    (/^(oyun|oyunlar)$/.test(norm))
  ) {
    return { actionType: 'navigate', section: 'gaming', reply: 'Oyun bölümü açılıyor.' };
  }

  if (
    /\b(haberler\w*|haber bolum\w*|haberleri goster|haberleri ac)\b/.test(norm) ||
    (/^(haber|haberler)$/.test(norm))
  ) {
    return { actionType: 'navigate', section: 'news', reply: 'Haberler açılıyor.' };
  }

  if (
    /\b(spor bolum\w*|spor sayfasi\w*|sporu goster|sporu ac|sporlari goster)\b/.test(norm) ||
    (/^(spor)$/.test(norm))
  ) {
    return { actionType: 'navigate', section: 'sports', reply: 'Spor bölümü açılıyor.' };
  }

  // 8. Fullscreen, Orientation & Fill Screen
  if (
    /\b(tam ekrandan cik|tam ekran kapat|normal ekrana don|kucuk ekran)\b/.test(norm) ||
    (/\b(tam ekran)\b/.test(norm) && /\b(cik|kapat|iptal|birak)\b/.test(norm))
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'fullscreen_exit',
      reply: 'Tam ekrandan çıkılıyor.',
    };
  }

  if (/\b(tam ekran|fullscreen)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'fullscreen_enter',
      reply: 'Tam ekran moduna geçiliyor.',
    };
  }

  if (
    /\b(ekrani kaplamayi kapat|normal gorunum|normal boyut|kenarliklari goster|sinema modundan cik)\b/.test(
      norm
    ) ||
    (/\b(ekrani kapla)\b/.test(norm) && /\b(kapat|cik|iptal)\b/.test(norm))
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'fill_screen_exit',
      reply: 'Normal görünüme dönülüyor.',
    };
  }

  if (/\b(ekrani kapla|tum ekrani kapla|kenarsiz yap|sinema modu|ekrana sigdir|bosluksuz)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'fill_screen_enter',
      reply: 'Ekranı kaplama modu açılıyor.',
    };
  }

  if (/\b(yatay mod[au]?|yatay ekran[ia]?|yataya cevir|yatay yap|yatay getir|landscape)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'orientation_landscape',
      reply: 'Yatay moda geçiliyor.',
    };
  }

  if (/\b(dikey mod[au]?|dikey ekran[ia]?|dikeye cevir|dikey yap|dikey getir|portrait)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'orientation_portrait',
      reply: 'Dikey moda geçiliyor.',
    };
  }

  if (/\b(otomatik yon|ekran yonunu sifirla|otomatik dondur)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'orientation_auto',
      reply: 'Ekran yönü otomatiğe alınıyor.',
    };
  }

  // 9. Download format & immediate download
  const downloadFormatMatch: DownloadFormat | null = /\bmp3\b/.test(norm)
    ? 'mp3'
    : /\bm4a\b/.test(norm)
      ? 'm4a'
      : /\bmp4\b/.test(norm)
        ? 'mp4'
        : null;

  if (downloadFormatMatch && /\b(indir|download|yukle|kaydet)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'download',
      downloadFormat: downloadFormatMatch,
      reply: `Video ${downloadFormatMatch.toUpperCase()} olarak indiriliyor.`,
    };
  }

  if (downloadFormatMatch && /\b(mod|format|bicim|yap|ayarla|sec)\b/.test(norm)) {
    return {
      actionType: 'update_setting',
      settingKey: 'downloadFormat',
      settingDownloadFormat: downloadFormatMatch,
      reply: `İndirme biçimi ${downloadFormatMatch.toUpperCase()} olarak ayarlandı.`,
    };
  }

  if (/^(videoyu indir|bunu indir|indir|indirme yap)$/.test(norm)) {
    if (!ctx.currentVideo) {
      return {
        actionType: 'answer_only',
        reply: 'İndirmek için önce hangi videoyu açalım? Adını söyleyebilirsiniz.',
        expectingFollowUp: true,
        nextPendingIntent: 'play_topic',
      };
    }
    return {
      actionType: 'answer_only',
      reply: 'Videoyu MP3 ses olarak mı yoksa MP4 video olarak mı indireyim?',
      expectingFollowUp: true,
      nextPendingIntent: 'choose_download_format',
    };
  }

  if (/\bses olarak indir\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'download',
      downloadFormat: 'mp3',
      reply: 'Video MP3 olarak indiriliyor.',
    };
  }

  // 10. Video Quality (including Q&A prompt if quality unspecified)
  const qualityMatch = parseQuality(norm);
  if (qualityMatch) {
    const rawStripped = cleanedRaw
      .replace(/(?:^|\s)(?:1080p?|720p?|480p?|360p?|full\s*hd|fhd|otomatik)(?=\s|$)/gi, ' ')
      .replace(
        /(?:^|\s)(?:olarak|kalitede|kalitesinde|çözünürlükte|cozunurlukte|aç|ac|oynat|izle|getir|yap|ayarla|seç|sec|videoyu|kalite|kaliteyi|olsun)(?=\s|$)/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    const { cleanedQuery: strippedQuery, providerFilter } = extractVoiceSearchProvider(rawStripped);

    if (
      strippedQuery.length >= 3 &&
      !/^(bu|su|mevcut|video|kalite|kaliteyi|varsayilan)$/i.test(strippedQuery)
    ) {
      const fullIntent = isFullLengthMediaQuery(normalizeTr(strippedQuery));
      const finalQuery = fullIntent ? cleanMediaTitleQuery(strippedQuery) : strippedQuery;
      return {
        actionType: 'play_query',
        query: finalQuery,
        quality: qualityMatch.quality,
        preferFullLength: fullIntent,
        providerFilter,
        reply: `"${finalQuery}" ${qualityMatch.label} kalitesinde açılıyor${providerBadgeReplyNote(providerFilter)}.`,
      };
    }

    return {
      actionType: 'player_control',
      playerCommand: 'set_quality',
      quality: qualityMatch.quality,
      reply: `Video kalitesi ${qualityMatch.label} olarak ayarlanıyor.`,
    };
  }

  if (/^(kalite|kaliteyi ayarla|kaliteyi degistir|kalite sec|cozunurluk|cozunurlugu degistir)$/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Hangi kaliteyi tercih edersiniz? 1080p, 720p, 480p veya 360p diyebilirsiniz.',
      expectingFollowUp: true,
      nextPendingIntent: 'choose_quality',
    };
  }

  // 11. Remote Dock & Refresh controls
  if (/\b(kumandayi ac|kumanda cubugunu ac|kumandayi goster|dock ac|kontrol cubugu\w* ac|menuyu ac)\b/.test(norm)) {
    return {
      actionType: 'toggle_dock',
      dockOpen: true,
      reply: 'Kumanda çubuğu açıldı.',
    };
  }
  if (/\b(kumandayi kapat|kumanda cubugunu kapat|kumandayi gizle|dock kapat|menuyu kapat)\b/.test(norm)) {
    return {
      actionType: 'toggle_dock',
      dockOpen: false,
      reply: 'Kumanda çubuğu kapatıldı.',
    };
  }
  if (/\b(sayfayi yenile|ekrani yenile|videolari yenile|yenile)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'refresh_home',
      reply: 'Liste yenileniyor.',
    };
  }

  // 12. Playback & Playlist Navigation controls
  if (/\b(sonraki video\w*|siradaki video\w*|diger video\w*)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'next_video',
      reply: 'Sonraki videoya geçiliyor.',
    };
  }

  if (/\b(onceki video\w*)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'prev_video',
      reply: 'Önceki videoya dönülüyor.',
    };
  }

  if (/\b(basa sar|basina don|en basa)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'seek_backward',
      seconds: 99999,
      reply: 'Video başa sarılıyor.',
    };
  }

  if (/\b(ileri sar|ileri al|ileri git|atla)\b/.test(norm)) {
    const seconds = extractSeconds(norm, 10);
    return {
      actionType: 'player_control',
      playerCommand: 'seek_forward',
      seconds,
      reply: `${seconds} saniye ileri sarılıyor.`,
    };
  }

  if (/\b(geri sar|geri al|geri git)\b/.test(norm)) {
    const seconds = extractSeconds(norm, 10);
    return {
      actionType: 'player_control',
      playerCommand: 'seek_backward',
      seconds,
      reply: `${seconds} saniye geri sarılıyor.`,
    };
  }

  if (/\b(resim icinde resim|kucuk pencere|pip)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'pip',
      reply: 'Resim içinde resim modu tetikleniyor.',
    };
  }

  if (/\b(sesi kapat|sessize al|sustur|mute)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'mute',
      reply: 'Ses kapatıldı.',
    };
  }

  if (/\b(sesi ac|sesi geri ac|ses ver|unmute)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'unmute',
      reply: 'Ses açıldı.',
    };
  }

  if (
    /^(dur|durdur|duraklat|beklet|pause)$/.test(norm) ||
    /\b(videoyu durdur|yayini durdur|duraklat)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'pause',
      reply: 'Video duraklatıldı.',
    };
  }

  if (
    /^(oynat|devam et|baslat|surdur|play)$/.test(norm) ||
    /\b(videoyu oynat|devam et|oynatmaya devam)\b/.test(norm)
  ) {
    return {
      actionType: 'player_control',
      playerCommand: 'play',
      reply: 'Video oynatılıyor.',
    };
  }

  if (/\b(geri don|listeye don|videodan cik|onceki sayfa)\b/.test(norm)) {
    return {
      actionType: 'player_control',
      playerCommand: 'back',
      reply: 'Geri dönülüyor.',
    };
  }

  // 13. Play by ordinal index (skip bare ordinals when answering choose_video_to_save Q&A)
  const isEpisodeOrTitleRef = /\b(bolum\w*|sezon\w*|part|kisim|dizi\w*|film\w*|parca)\b/.test(norm);
  const answeringSaveSelection =
    ctx.pendingIntent === 'choose_video_to_save' &&
    !/\b(ac|oynat|izle|cal|baslat|tikla)\b/.test(norm);
  if (!isEpisodeOrTitleRef && !answeringSaveSelection) {
    if (
      /\b(son|sonuncu|sonuncuyu)\b/.test(norm) &&
      /\b(video\w*|sira\w*|ac|oynat|izle|cal|baslat|sec|tikla)\b/.test(norm)
    ) {
      const lastIdx = Math.max(1, ctx.visibleVideos.length);
      return {
        actionType: 'play_index',
        index: lastIdx,
        reply: `${lastIdx}. video açılıyor.`,
      };
    }

    const explicitListItemTarget = /\b(video\w*|sira\w*|numara\w*|siradaki\w*|en ustteki|en bastaki|birinci\w*|ikinci\w*|ucuncu\w*|dorduncu\w*|besinci\w*|altinci\w*|yedinci\w*|sekizinci\w*|dokuzuncu\w*|onuncu\w*|ilk\w*)\b/.test(
      norm
    );

    if (explicitListItemTarget) {
      for (const [re, idx] of ORDINAL_MAP) {
        if (re.test(norm)) {
          return {
            actionType: 'play_index',
            index: idx,
            reply: `${idx}. sıradaki video açılıyor.`,
          };
        }
      }
    }
  }

  // 14. Underspecified "video aç" / "dizi aç" / "ara" prompts -> interactive Q&A
  if (/^(video ac|bir video ac|dizi ac|film ac|muzik ac|sarki ac|bir sey ac)$/.test(norm)) {
    const noun = norm.includes('dizi')
      ? 'diziyi'
      : norm.includes('film')
        ? 'filmi'
        : norm.includes('muzik') || norm.includes('sarki')
          ? 'şarkıyı'
          : 'videoyu';
    return {
      actionType: 'answer_only',
      reply: `Elbette, hangi ${noun} açmamı istersiniz?`,
      expectingFollowUp: true,
      nextPendingIntent: 'play_topic',
    };
  }

  if (/^(ara|arama yap|video ara|bul)$/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Memnuniyetle, ne aramamı istersiniz?',
      expectingFollowUp: true,
      nextPendingIntent: 'search_topic',
    };
  }

  return null;
}

function handlePendingFollowUp(
  cleanedRaw: string,
  norm: string,
  ctx: AgentContext
): AgentResult | null {
  const pending = ctx.pendingIntent;
  if (!pending) return null;

  // Cancel / finish conversation cleanly
  if (/^(yok|hayir|iptal|vazgec|gerek yok|tamam|oldu|kapat)$/.test(norm)) {
    return {
      actionType: 'answer_only',
      reply: 'Tamam, başka bir arzunuz olursa buradayım.',
      closeAssistant: true,
      expectingFollowUp: false,
      nextPendingIntent: null,
    };
  }

  switch (pending) {
    case 'choose_quality': {
      const q = parseQuality(norm);
      if (q) {
        return {
          actionType: 'player_control',
          playerCommand: 'set_quality',
          quality: q.quality,
          reply: `Harika, video kalitesi ${q.label} olarak ayarlanıyor.`,
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Tam anlayamadım. 1080p, 720p, 480p veya 360p arasından hangisini seçelim?',
        expectingFollowUp: true,
        nextPendingIntent: 'choose_quality',
      };
    }

    case 'choose_download_format': {
      const fmt: DownloadFormat | null = /\bmp3|ses\b/.test(norm)
        ? 'mp3'
        : /\bm4a\b/.test(norm)
          ? 'm4a'
          : /\bmp4|video\b/.test(norm)
            ? 'mp4'
            : null;
      if (fmt) {
        return {
          actionType: 'player_control',
          playerCommand: 'download',
          downloadFormat: fmt,
          reply: `Hemen ${fmt.toUpperCase()} olarak indiriyorum.`,
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'MP3 ses dosyası mı yoksa MP4 video olarak mı indireyim?',
        expectingFollowUp: true,
        nextPendingIntent: 'choose_download_format',
      };
    }

    case 'choose_video_to_save': {
      const idx = extractOrdinalIndex(norm);
      if (idx !== null) {
        return {
          actionType: 'player_control',
          playerCommand: 'save_library',
          index: idx,
          reply: `${idx}. videoyu sık kullanılanlara ekliyorum.`,
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Kaçıncı sıradaki videoyu sık kullanılanlara ekleyeyim? Örneğin birinci diyebilirsiniz.',
        expectingFollowUp: true,
        nextPendingIntent: 'choose_video_to_save',
      };
    }

    case 'choose_repo_to_add': {
      const explicitUrl = cleanedRaw.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
      if (explicitUrl) {
        return {
          actionType: 'repo_add',
          url: explicitUrl,
          reply: 'Belirttiğiniz repo adresi uygulama içine ekleniyor.',
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      const idx = extractOrdinalIndex(norm);
      if (idx !== null) {
        return {
          actionType: 'repo_add',
          index: idx,
          reply: `${idx}. sıradaki repo uygulama içine ekleniyor ve aramalarda aktif ediliyor.`,
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      if (/^(?:evet|bunu|ilkini|repoyu ekle|ekle)$/.test(norm)) {
        return {
          actionType: 'repo_add',
          index: 1,
          reply: '1. sıradaki repo uygulama içine ekleniyor.',
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Hangi sıradaki repoyu eklemek istersiniz? "1. repoyu ekle" veya sadece "2" diyebilirsiniz.',
        expectingFollowUp: true,
        nextPendingIntent: 'choose_repo_to_add',
      };
    }

    case 'choose_repo_result_to_play': {
      const choices = ctx.repoChoices || [];
      if (choices.length === 0) {
        return null;
      }
      // Let a brand new "... ara" search break out cleanly
      if (/\b(?:ara|bul|listele)\s*$/.test(norm)) {
        return null;
      }
      const matched = matchRepoResultChoice(norm, choices);
      if (matched) {
        return {
          actionType: 'play_index',
          index: matched.index,
          reply: `"${matched.repoName}" reposundan "${matched.title}" açılıp oynatılıyor.`,
          expectingFollowUp: false,
          nextPendingIntent: null,
        };
      }
      const repoListText = Array.from(new Set(choices.map((c) => c.repoName)))
        .slice(0, 5)
        .join(', ');
      return {
        actionType: 'answer_only',
        reply: `Tam anlayamadım. ${repoListText} repolarından hangisi açılsın? Repo ismini veya sıra numarasını söyleyebilirsiniz.`,
        expectingFollowUp: true,
        nextPendingIntent: 'choose_repo_result_to_play',
      };
    }

    case 'choose_search_result': {
      const choices = ctx.searchChoices || [];
      if (choices.length === 0) {
        return null;
      }
      // Let explicit new searches, navigation, or settings commands break out cleanly
      if (
        /\b(?:ara|bul|listele)\s*$/.test(norm) ||
        /\b(ayar\w*|gecmis\w*|kitaplik\w*|sik kullanilan\w*|ana sayfa|dizi ve film|reklam\w*|sponsor\w*|muzik bolum|haber|spor|oyun|canli)\b/.test(
          norm
        )
      ) {
        return null;
      }

      // Check explicit ordinal ("ikinci video", "2", "ilkini", "sonuncuyu")
      if (/\b(sonuncu|en son|son video)\b/.test(norm)) {
        const last = choices[choices.length - 1];
        return {
          actionType: 'answer_only',
          selectVideoIndex: last.index,
          reply: `"${last.title}" seçildi. Türkçe dublaj mı, Türkçe altyazılı mı açılacak?`,
          expectingFollowUp: true,
          nextPendingIntent: 'choose_audio_variant',
        };
      }

      const cleanedOrdinal = norm
        .replace(/\b(video|videoyu|siradaki|siradakini|sonuc|sonucu|sec|ac|oynat|izle|olani|olan)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const idxOnlyRe =
        /^(?:1|2|3|4|5|6|7|8|9|10|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|birinci|birinciyi|ikinci|ikinciyi|ucuncu|ucuncuyu|dorduncu|dorduncuyu|besinci|besinciyi|altinci|altinciyi|yedinci|yedinciyi|sekizinci|sekizinciyi|dokuzuncu|dokuzuncuyu|onuncu|onuncuyu|ilk|ilki|ilkini|en ustteki|en bastaki)$/;
      if (idxOnlyRe.test(cleanedOrdinal || norm)) {
        const idx = extractOrdinalIndex(cleanedOrdinal || norm);
        if (idx !== null) {
          const picked = choices.find((c) => c.index === idx);
          if (picked) {
            return {
              actionType: 'answer_only',
              selectVideoIndex: picked.index,
              reply: `${picked.index}. video "${picked.title}" seçildi. Türkçe dublaj mı, Türkçe altyazılı mı açılacak?`,
              expectingFollowUp: true,
              nextPendingIntent: 'choose_audio_variant',
            };
          }
          return {
            actionType: 'answer_only',
            reply: `Listede ${choices.length} video var. 1 ile ${choices.length} arasında bir sıra veya video adı söyleyebilirsiniz.`,
            expectingFollowUp: true,
            nextPendingIntent: 'choose_search_result',
          };
        }
      }

      // Match by spoken video title / partial title
      const asVideoItems = choices.map((c) => ({
        id: String(c.index),
        title: c.title,
        channel: c.channel || '',
        thumbnail: '',
        url: '',
        source: 'youtube' as const,
      }));
      const matchedIdx = findMatchingVideoIndexInList(norm, asVideoItems);
      if (matchedIdx !== null) {
        const picked = choices[matchedIdx - 1];
        if (picked) {
          return {
            actionType: 'answer_only',
            selectVideoIndex: picked.index,
            reply: `"${picked.title}" seçildi. Türkçe dublaj mı, Türkçe altyazılı mı açılacak?`,
            expectingFollowUp: true,
            nextPendingIntent: 'choose_audio_variant',
          };
        }
      }

      return {
        actionType: 'answer_only',
        reply: `Hangisi açılacak? "Birinci video", "ikinci video" gibi sıra numarasını veya videonun adını söyleyebilirsiniz.`,
        expectingFollowUp: true,
        nextPendingIntent: 'choose_search_result',
      };
    }

    case 'choose_audio_variant': {
      // Let explicit new searches, navigation, or settings commands break out cleanly
      if (
        /\b(?:ara|bul|listele)\s*$/.test(norm) ||
        /\b(ayar\w*|gecmis\w*|kitaplik\w*|sik kullanilan\w*|ana sayfa|reklam\w*|sponsor\w*)\b/.test(norm)
      ) {
        return null;
      }
      const titleLabel = ctx.pendingSelectedVideo?.title
        ? `"${ctx.pendingSelectedVideo.title}"`
        : 'Seçilen video';

      const wantsDub = /\b(dublaj\w*|turkce dublaj\w*|tr dublaj\w*|turkce ses\w*|seslendirme\w*)\b/.test(
        norm
      );
      const wantsSub = /\b(altyazi\w*|turkce altyazi\w*|tr altyazi\w*|orijinal\w*|yabanci ses\w*|sub\w*)\b/.test(
        norm
      );
      const wantsAny = /\b(fark etmez|oldugu gibi|direkt|hemen ac|hemen oynat|videoyu ac|ac|oynat|izle|baslat)\b/.test(
        norm
      );

      if (wantsDub || wantsSub || wantsAny) {
        const audioChoice: 'dub' | 'sub' | 'any' = wantsDub ? 'dub' : wantsSub ? 'sub' : 'any';
        const modeLabel =
          audioChoice === 'dub'
            ? 'Türkçe dublaj'
            : audioChoice === 'sub'
              ? 'Türkçe altyazılı / orijinal ses'
              : 'mevcut ses';
        const immediateOpen = wantsAny && !wantsDub && !wantsSub;
        return {
          actionType: 'answer_only',
          audioChoice,
          confirmOpen: immediateOpen,
          reply: immediateOpen
            ? `${titleLabel} oynatıcıda açılıyor. Asistanı kapatmak için "tamam" diyebilirsiniz.`
            : `${titleLabel} (${modeLabel}) olarak hazırlandı. Videoyu açmak için "videoyu aç", açıp asistanı kapatmak için "tamam" deyin.`,
          expectingFollowUp: true,
          nextPendingIntent: 'confirm_open_video',
        };
      }

      return {
        actionType: 'answer_only',
        reply: `${titleLabel} Türkçe dublaj mı, Türkçe altyazılı mı açılacak?`,
        expectingFollowUp: true,
        nextPendingIntent: 'choose_audio_variant',
      };
    }

    case 'confirm_open_video': {
      // Allow changing audio choice before opening
      const wantsDub = /\b(dublaj\w*|turkce dublaj\w*|tr dublaj\w*)\b/.test(norm);
      const wantsSub = /\b(altyazi\w*|turkce altyazi\w*|orijinal\w*|yabanci ses\w*)\b/.test(norm);
      if (wantsDub || wantsSub) {
        const audioChoice: 'dub' | 'sub' = wantsDub ? 'dub' : 'sub';
        const titleLabel = ctx.pendingSelectedVideo?.title
          ? `"${ctx.pendingSelectedVideo.title}"`
          : 'Seçilen video';
        return {
          actionType: 'answer_only',
          audioChoice,
          reply: `${titleLabel} ${audioChoice === 'dub' ? 'Türkçe dublaj' : 'Türkçe altyazılı / orijinal ses'} olarak güncellendi. Açıp kapatmak için "tamam" deyin.`,
          expectingFollowUp: true,
          nextPendingIntent: 'confirm_open_video',
        };
      }

      if (/\b(videoyu ac|hemen ac|ac|oynat|baslat|izle|evet|olur|tabii)\b/.test(norm)) {
        const titleLabel = ctx.pendingSelectedVideo?.title
          ? `"${ctx.pendingSelectedVideo.title}"`
          : 'Video';
        return {
          actionType: 'answer_only',
          confirmOpen: true,
          reply: `${titleLabel} oynatıcıda açıldı. Bitirmek için "tamam" deyin.`,
          expectingFollowUp: true,
          nextPendingIntent: 'conversation',
        };
      }

      return null;
    }

    case 'search_topic': {
      const { cleanedQuery, providerFilter } = extractVoiceSearchProvider(cleanedRaw);
      if (!cleanedQuery) {
        return {
          actionType: 'answer_only',
          reply: `${providerFilter === 'non_youtube' ? 'YouTube dışı kaynaklarda' : "YouTube'da"} ne aramamı istersiniz?`,
          expectingFollowUp: true,
          nextPendingIntent: 'search_topic',
        };
      }
      const fullIntent = isFullLengthMediaQuery(normalizeTr(cleanedQuery));
      const query = fullIntent ? cleanMediaTitleQuery(cleanedQuery) : cleanedQuery;
      return {
        actionType: 'search',
        query,
        preferFullLength: fullIntent,
        providerFilter,
        reply: `"${query}" için arama sonuçlarını getiriyorum${providerBadgeReplyNote(providerFilter)}.`,
        expectingFollowUp: false,
        nextPendingIntent: null,
      };
    }

    case 'create_folder_name': {
      const folderName = cleanedRaw
        .replace(/^(?:adi|ad[ıi]|klas[öo]r\s+ad[ıi])\s*/i, '')
        .replace(/\s+(?:olsun|yap|oluştur|olustur)$/i, '')
        .trim();
      if (!folderName) {
        return {
          actionType: 'answer_only',
          reply: 'Yeni klasörün adı ne olsun?',
          expectingFollowUp: true,
          nextPendingIntent: 'create_folder_name',
        };
      }
      return {
        actionType: 'library_folder',
        folderAction: 'create',
        folderName,
        reply: `"${folderName}" klasörü oluşturuluyor.`,
        expectingFollowUp: false,
        nextPendingIntent: null,
      };
    }

    case 'rename_active_folder': {
      const folders = ctx.libraryFolders || [];
      const activeFolder = folders.find((f) => f.id === ctx.selectedLibraryFolder);
      const nextName = cleanedRaw
        .replace(/^(?:yeni\s+ad[ıi]|ad[ıi])\s*/i, '')
        .replace(/\s+(?:olsun|yap|değiştir|degistir)$/i, '')
        .trim();
      if (!activeFolder || !nextName) {
        return {
          actionType: 'answer_only',
          reply: activeFolder
            ? `"${activeFolder.name}" klasörünün yeni adı ne olsun?`
            : 'Önce adını değiştirmek istediğiniz klasörü seçin.',
          expectingFollowUp: Boolean(activeFolder),
          nextPendingIntent: activeFolder ? 'rename_active_folder' : null,
        };
      }
      return {
        actionType: 'library_folder',
        folderAction: 'rename',
        folderName: activeFolder.name,
        newFolderName: nextName,
        reply: `"${activeFolder.name}" klasörü "${nextName}" olarak değiştiriliyor.`,
        expectingFollowUp: false,
        nextPendingIntent: null,
      };
    }

    case 'clarify_intent': {
      const saved = (ctx.pendingClarifyText || '').trim();
      const savedNorm = normalizeTr(saved);
      const folders = ctx.libraryFolders || [];
      const activeFolder = folders.find((f) => f.id === ctx.selectedLibraryFolder);

      // Let brand-new explicit settings / app commands pass right through
      if (
        /\b(turkce dublaj|dublaj\w*|altyazi\w*|reklam\w*|tam ekran|ekrani kapla|seslenme\w*|sponsorblock|audio guard|nonstop|kalite|indirme|cikis yap|giris yap|kitapligi ac|gecmisi ac|gecmisi temizle|ana sayfa)\b/.test(
          norm
        )
      ) {
        return null;
      }

      if (/^(bilmem|sey|ne|anlamadim|emin degilim)$/.test(norm)) {
        return {
          actionType: 'answer_only',
          reply: saved
            ? `"${saved}" için şunu söyleyebilirsiniz: "video ara", "oynat", "klasör oluştur", "adını değiştir" veya "ayarları aç".`
            : 'Video aramamı mı, bir şey oynatmamı mı, yoksa klasör veya ayar işlemi mi yapmamı istersiniz?',
          expectingFollowUp: true,
          nextPendingIntent: 'clarify_intent',
          nextPendingClarifyText: saved || null,
        };
      }

      if (/\b(ara|arama|video ara|arayip goster|bul|listele|sonuc|sonuclari)\b/.test(norm)) {
        const { cleanedQuery: savedClean, providerFilter: savedProv } = extractVoiceSearchProvider(saved);
        const { providerFilter: answerProv } = extractVoiceSearchProvider(cleanedRaw);
        const effectiveProv = answerProv || savedProv;
        const target = savedClean || saved;
        if (target && target.length > 1 && !/^(bunu|sunu|onu|ayar|ayarlar|klasor|klasorler|duzenle|degistir|sil|ekle|tasi|yap|ac|kapat)$/.test(normalizeTr(target))) {
          const fullIntent = isFullLengthMediaQuery(normalizeTr(target));
          const query = fullIntent ? cleanMediaTitleQuery(target) : target;
          return {
            actionType: 'search',
            query,
            preferFullLength: fullIntent,
            providerFilter: effectiveProv,
            reply: `"${query}" için video araması yapılıyor${providerBadgeReplyNote(effectiveProv)}.`,
            expectingFollowUp: false,
            nextPendingIntent: null,
            nextPendingClarifyText: null,
          };
        }
        return {
          actionType: 'answer_only',
          reply: 'Hangi videoyu veya konuyu aramamı istersiniz?',
          expectingFollowUp: true,
          nextPendingIntent: 'search_topic',
          nextPendingClarifyText: null,
        };
      }

      if (/\b(oynat|izle|cal|baslat|video ac|evet oynat|ac)\b/.test(norm) && !/\b(ayar|kitaplik|gecmis|klasor)\b/.test(norm)) {
        const { cleanedQuery: savedClean, providerFilter: savedProv } = extractVoiceSearchProvider(saved);
        const { providerFilter: answerProv } = extractVoiceSearchProvider(cleanedRaw);
        const effectiveProv = answerProv || savedProv;
        const target = savedClean || saved;
        if (target && target.length > 1 && !/^(bunu|sunu|onu|ayar|ayarlar|klasor|klasorler|duzenle|degistir|sil|ekle|tasi|yap|ac|kapat)$/.test(normalizeTr(target))) {
          const fullIntent = isFullLengthMediaQuery(normalizeTr(target));
          const query = fullIntent ? cleanMediaTitleQuery(target) : target;
          return {
            actionType: 'play_query',
            query,
            preferFullLength: fullIntent,
            providerFilter: effectiveProv,
            reply: `"${query}" aranıp oynatılıyor${providerBadgeReplyNote(effectiveProv)}.`,
            expectingFollowUp: false,
            nextPendingIntent: null,
            nextPendingClarifyText: null,
          };
        }
        return {
          actionType: 'answer_only',
          reply: 'Hangi videoyu oynatmamı istersiniz?',
          expectingFollowUp: true,
          nextPendingIntent: 'play_topic',
          nextPendingClarifyText: null,
        };
      }

      if (/\b(yeni klasor|klasor olustur|klasor ekle|klasor yap|klasor)\b/.test(norm)) {
        const genericSaved = !saved || /^(klasor|klasorler|yeni|bunu|sunu|onu|ayar|duzenle|degistir|ekle|sil|tasi|yap)$/.test(savedNorm);
        if (!genericSaved) {
          return {
            actionType: 'library_folder',
            folderAction: 'create',
            folderName: saved,
            reply: `"${saved}" adında yeni klasör oluşturuluyor.`,
            expectingFollowUp: false,
            nextPendingIntent: null,
            nextPendingClarifyText: null,
          };
        }
        return {
          actionType: 'answer_only',
          reply: 'Yeni klasörün adı ne olsun?',
          expectingFollowUp: true,
          nextPendingIntent: 'create_folder_name',
          nextPendingClarifyText: null,
        };
      }

      if (/\b(adini degistir|ismini degistir|yeniden adlandir|ad degistir)\b/.test(norm)) {
        if (activeFolder) {
          const genericSaved = !saved || /^(klasor|klasorler|bunu|sunu|onu|ayar|duzenle|degistir|ekle|sil|tasi|yap)$/.test(savedNorm);
          if (!genericSaved && normalizeTr(activeFolder.name) !== savedNorm) {
            return {
              actionType: 'library_folder',
              folderAction: 'rename',
              folderName: activeFolder.name,
              newFolderName: saved,
              reply: `"${activeFolder.name}" klasörünün adı "${saved}" olarak değiştiriliyor.`,
              expectingFollowUp: false,
              nextPendingIntent: null,
              nextPendingClarifyText: null,
            };
          }
          return {
            actionType: 'answer_only',
            reply: `"${activeFolder.name}" klasörünün yeni adı ne olsun?`,
            expectingFollowUp: true,
            nextPendingIntent: 'rename_active_folder',
            nextPendingClarifyText: null,
          };
        }
        return {
          actionType: 'answer_only',
          reply: 'Önce adını değiştirmek istediğiniz klasörü seçin.',
          expectingFollowUp: false,
          nextPendingIntent: null,
          nextPendingClarifyText: null,
        };
      }

      if (/\b(sil|kaldir)\b/.test(norm)) {
        const matchedFolder = folders.find((f) => normalizeTr(f.name) === savedNorm);
        if (matchedFolder) {
          return {
            actionType: 'library_folder',
            folderAction: 'delete',
            folderName: matchedFolder.name,
            reply: `"${matchedFolder.name}" klasörü siliniyor.`,
            expectingFollowUp: false,
            nextPendingIntent: null,
            nextPendingClarifyText: null,
          };
        }
        return {
          actionType: 'answer_only',
          reply: 'Neyi silmemi istersiniz? Klasör adını veya listedeki video sırasını söyleyebilirsiniz.',
          expectingFollowUp: true,
          nextPendingIntent: 'clarify_intent',
          nextPendingClarifyText: null,
        };
      }

      if (/\b(ayar|ayarlar|ayarlari ac)\b/.test(norm)) {
        return {
          actionType: 'navigate',
          section: 'settings',
          reply: 'Ayarlar açılıyor. Türkçe dublaj, altyazı, reklam engelleyici, kalite veya seslenme kelimesini değiştirebilirsiniz.',
          expectingFollowUp: false,
          nextPendingIntent: null,
          nextPendingClarifyText: null,
        };
      }

      // If the user gave a fresh multi-word topic instead of answering with an action verb, let normal routing handle it
      if (norm.split(' ').length >= 2) {
        return null;
      }

      return {
        actionType: 'answer_only',
        reply: saved
          ? `"${saved}" ile ne yapmak istiyorsunuz? "Ara", "oynat", "klasör oluştur" veya "ayar" diyebilirsiniz.`
          : 'Tam anlayamadım; video aramamı mı, oynatmamı mı, yoksa klasör veya ayar işlemi mi yapmamı istersiniz?',
        expectingFollowUp: true,
        nextPendingIntent: 'clarify_intent',
        nextPendingClarifyText: saved || null,
      };
    }

    case 'play_topic':
    case 'conversation': {
      if (/^(evet|olur|tabii)$/.test(norm)) {
        return {
          actionType: 'answer_only',
          reply: 'Neyi açmamı veya hangi işlemi yapmamı istersiniz?',
          expectingFollowUp: true,
          nextPendingIntent: 'play_topic',
        };
      }
      const { cleanedQuery, providerFilter } = extractVoiceSearchProvider(cleanedRaw);
      const cleanedTopic = cleanedQuery
        .replace(/\s+(?:aç|ac|oynat|çal|cal|izle|dinle|olsun|istiyorum)$/i, '')
        .trim();
      const topic = cleanedTopic;
      if (!topic) {
        return {
          actionType: 'answer_only',
          reply: `${providerFilter === 'non_youtube' ? 'YouTube dışı kaynaklarda' : "YouTube'da"} hangi video veya diziyi açmamı istersiniz?`,
          expectingFollowUp: true,
          nextPendingIntent: 'play_topic',
        };
      }
      const fullIntent = isFullLengthMediaQuery(normalizeTr(topic));
      const finalQuery = fullIntent ? cleanMediaTitleQuery(topic) : topic;
      return {
        actionType: 'play_query',
        query: finalQuery,
        preferFullLength: fullIntent,
        providerFilter,
        reply: fullIntent
          ? `"${finalQuery}" tam bölüm olarak aranıp açılıyor${providerBadgeReplyNote(providerFilter)}.`
          : `"${finalQuery}" açılıyor${providerBadgeReplyNote(providerFilter)}.`,
        expectingFollowUp: false,
        nextPendingIntent: null,
      };
    }

    default:
      return null;
  }
}

function matchRepoResultChoice(
  norm: string,
  choices: RepoResultChoice[]
): RepoResultChoice | null {
  if (!norm || choices.length === 0) return null;

  const cleaned = norm
    .replace(
      /\b(?:reposundan|reposunu|reposu|repondan|repodan|repo|kaynagindan|kaynaktan|olan|olani|sec|ac|oynat|izle|cal|baslat|getir|lutfen|ile|dan|den)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  // Check explicit ordinal / index first when user speaks a short selection
  const isOrdinalOnly =
    /^(?:1|2|3|4|5|6|7|8|9|10|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|birinci|birinciyi|ikinci|ikinciyi|ucuncu|ucuncuyu|dorduncu|dorduncuyu|besinci|besinciyi|altinci|altinciyi|yedinci|yedinciyi|sekizinci|sekizinciyi|dokuzuncu|dokuzuncuyu|onuncu|onuncuyu|ilk|ilki|ilkini|en ustteki|en bastaki)(?:\s+(?:siradaki|siradakini|sonuc|sonucu|video|videoyu))?$/.test(
      cleaned || norm
    );
  if (isOrdinalOnly) {
    const idx = extractOrdinalIndex(cleaned || norm);
    if (idx !== null) {
      const byIdx = choices.find((c) => c.index === idx);
      if (byIdx) return byIdx;
    }
  }

  const target = cleaned || norm;
  if (!target) return null;
  const targetCompact = target.replace(/\s+/g, '');
  const targetTokens = target.split(' ').filter((t) => t.length >= 2);

  let best: RepoResultChoice | null = null;
  let bestScore = 0;

  for (const choice of choices) {
    const repoNorm = normalizeTr(choice.repoName);
    const provNorm = normalizeTr((choice.provider || '').replace(/^(?:Repo|Harici)\s*·\s*/i, ''));
    const titleNorm = normalizeTr(choice.title);
    const repoCompact = repoNorm.replace(/\s+/g, '');
    const provCompact = provNorm.replace(/\s+/g, '');

    let score = 0;
    if (repoNorm === target || (provNorm && provNorm === target)) {
      score = 200;
    } else if (
      repoCompact.length >= 3 &&
      targetCompact.length >= 3 &&
      (repoCompact === targetCompact || repoCompact.includes(targetCompact) || targetCompact.includes(repoCompact))
    ) {
      score = 150 + Math.min(repoCompact.length, targetCompact.length);
    } else if (
      provCompact.length >= 3 &&
      targetCompact.length >= 3 &&
      (provCompact.includes(targetCompact) || targetCompact.includes(provCompact))
    ) {
      score = 135 + Math.min(provCompact.length, targetCompact.length);
    } else if (targetTokens.length > 0) {
      const repoHits = targetTokens.filter((t) => repoNorm.includes(t) || provNorm.includes(t)).length;
      const titleHits = targetTokens.filter((t) => titleNorm.includes(t)).length;
      if (repoHits > 0) {
        score = 80 + (repoHits / targetTokens.length) * 60;
      } else if (titleHits >= Math.max(1, Math.ceil(targetTokens.length * 0.6))) {
        score = 40 + (titleHits / targetTokens.length) * 35;
      } else if (target.length >= 4 && repoNorm.length >= 4) {
        const dist = damerauLevenshtein(targetCompact, repoCompact);
        if (dist <= (Math.max(targetCompact.length, repoCompact.length) >= 8 ? 2 : 1)) {
          score = 110 - dist * 15;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = choice;
    }
  }

  return bestScore >= 40 ? best : null;
}

function findMatchingVideoIndexInList(normQuery: string, videos: VideoItem[]): number | null {
  if (!normQuery || videos.length === 0) return null;
  const cleanTokens = normQuery
    .replace(/\b(ac|oynat|izle|cal|baslat|bul|ara|goster|videoyu|video)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length >= 2);
  if (cleanTokens.length === 0) return null;

  const targetPhrase = cleanTokens.join(' ');
  let bestIdx: number | null = null;
  let bestScore = 0;

  videos.forEach((v, i) => {
    const titleNorm = normalizeTr(v.title);
    const channelNorm = normalizeTr(v.channel);
    const hay = `${titleNorm} ${channelNorm}`;
    if (titleNorm.includes(targetPhrase)) {
      const score = 100 + targetPhrase.length;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i + 1;
      }
      return;
    }
    let matchedWords = 0;
    for (const token of cleanTokens) {
      if (hay.includes(token)) matchedWords++;
    }
    const ratio = matchedWords / cleanTokens.length;
    if (matchedWords > 0 && ratio >= 0.5 && ratio > bestScore) {
      bestScore = ratio;
      bestIdx = i + 1;
    }
  });

  return bestIdx;
}

function parseFolderColorChoice(norm: string): { color: FolderColor; label: string } | null {
  if (/\b(mavi|blue)\b/.test(norm)) return { color: 'blue', label: 'Mavi' };
  if (/\b(yesil|green)\b/.test(norm)) return { color: 'green', label: 'Yeşil' };
  if (/\b(turuncu|sari|amber|orange)\b/.test(norm)) return { color: 'amber', label: 'Turuncu' };
  if (/\b(mor|violet|purple)\b/.test(norm)) return { color: 'violet', label: 'Mor' };
  if (/\b(kirmizi|pembe|rose|red)\b/.test(norm)) return { color: 'rose', label: 'Kırmızı' };
  return null;
}

/**
 * Handles commands strictly inside the currently open section (Kitaplık, Geçmiş, Ayarlar, Kategoriler)
 * so in-section commands NEVER leak out as YouTube video searches.
 */
function handleSectionScopedCommand(
  cleanedRaw: string,
  norm: string,
  ctx: AgentContext
): AgentResult | null {
  // Explicit opt-out if user literally says "YouTube", "YouTube dışı", or "genel arama yap X"
  if (
    extractVoiceSearchProvider(cleanedRaw).providerFilter !== undefined ||
    /\b(youtube\s*da|genel arama|internette)\b/.test(norm)
  ) {
    return null;
  }

  // 1. Inside Kitaplık (Library)
  if (ctx.activeSection === 'library') {
    const folders = ctx.libraryFolders || [];
    const activeFolder = folders.find((f) => f.id === ctx.selectedLibraryFolder);

    // Filter tabs inside Library ("tümü", "klasörsüz", or matching folder name)
    if (/^(tumu|tumunu goster|hepsi|hepsini goster|tum videolar)$/.test(norm)) {
      return {
        actionType: 'library_folder',
        folderAction: 'open_folder',
        folderName: '__all__',
        reply: 'Kitaplıktaki tüm videolar gösteriliyor.',
      };
    }

    if (/^(klasorsuz|klasorsuzler|klasorsuzleri goster|genel|genel liste)$/.test(norm)) {
      return {
        actionType: 'library_folder',
        folderAction: 'open_folder',
        folderName: '__uncategorized__',
        reply: 'Klasörsüz videolar gösteriliyor.',
      };
    }

    // Underspecified create folder ("yeni klasör", "klasör oluştur", "klasör ekle")
    if (/^(yeni klasor|klasor olustur|yeni klasor olustur|klasor ekle|klasor ac)$/.test(norm)) {
      return {
        actionType: 'answer_only',
        reply: 'Yeni klasörün adı ne olsun?',
        expectingFollowUp: true,
        nextPendingIntent: 'create_folder_name',
      };
    }

    // Rename active folder only when explicit rename wording is used so video/settings commands never collide
    const renameActiveMatch = cleanedRaw.match(
      /^(?:(?:bu\s+)?klas[öo]r[üu]n?\s+)?(?:ad[ıi]n[ıi]\s+|ismini\s+)(.+?)\s+(?:olarak\s+)?(?:de[ğg]i[şs]tir|yeniden\s+adland[ıi]r|yap)$/i
    );
    const renamePrefixMatch = cleanedRaw.match(
      /^(?:yeniden\s+adland[ıi]r|ad[ıi]n[ıi]\s+de[ğg]i[şs]tir|ismini\s+de[ğg]i[şs]tir)\s+(.+)$/i
    );
    const quickNewName = (renamePrefixMatch?.[1] || renameActiveMatch?.[1] || '')
      .replace(/^(?:ad[ıi]n[ıi]|ismini|klas[öo]r[üu]n?\s+ad[ıi]n[ıi]|klas[öo]r[üu]?)\s*/i, '')
      .trim();
    if (
      quickNewName &&
      !/^(?:renk|rengini|ad[ıi]n[ıi]|klas[öo]r[üu]?|videoyu)$/i.test(quickNewName) &&
      (renamePrefixMatch || renameActiveMatch)
    ) {
      if (activeFolder) {
        return {
          actionType: 'library_folder',
          folderAction: 'rename',
          folderName: activeFolder.name,
          newFolderName: quickNewName,
          reply: `"${activeFolder.name}" klasörü "${quickNewName}" olarak değiştiriliyor.`,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Önce adını değiştirmek istediğiniz klasörü seçin.',
      };
    }

    // Underspecified rename ("yeniden adlandır", "adını değiştir", "klasörü değiştir")
    if (/^(yeniden adlandir|adini degistir|ismini degistir|klasor adini degistir|klasoru degistir|klasoru duzenle)$/.test(norm)) {
      if (activeFolder) {
        return {
          actionType: 'answer_only',
          reply: `"${activeFolder.name}" klasörünün yeni adı ne olsun?`,
          expectingFollowUp: true,
          nextPendingIntent: 'rename_active_folder',
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Önce düzenlemek istediğiniz klasörün adını söyleyin veya klasörü seçin.',
      };
    }

    // Change active folder color ("rengini yeşil yap", "yeşil renk yap")
    const colorChoice = parseFolderColorChoice(norm);
    if (colorChoice && /\b(renk|rengi|rengini|yap|sec|degistir|klasor)\b/.test(norm)) {
      if (activeFolder) {
        return {
          actionType: 'library_folder',
          folderAction: 'recolor',
          folderName: activeFolder.name,
          folderColor: colorChoice.color,
          reply: `"${activeFolder.name}" klasörünün rengi ${colorChoice.label} olarak değiştiriliyor.`,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Rengini değiştirmek için önce bir klasör seçin.',
      };
    }

    // Delete currently active folder ("klasörü sil", "bu klasörü sil", "sil")
    if (/^(klasoru sil|bu klasoru sil|secili klasoru sil|klasoru kaldir)$/.test(norm)) {
      if (activeFolder) {
        return {
          actionType: 'library_folder',
          folderAction: 'delete',
          folderName: activeFolder.name,
          reply: `"${activeFolder.name}" klasörü siliniyor.`,
        };
      }
      return {
        actionType: 'answer_only',
        reply: 'Silmek istediğiniz klasörün adını söyleyebilir veya önce klasörü seçebilirsiniz.',
      };
    }

    // Remove Nth video inside Library ("2. videoyu sil", "ilk videoyu kaldır")
    if (/\b(sil|kaldir|cikar)\b/.test(norm)) {
      const idx = extractOrdinalIndex(norm);
      if (idx !== null) {
        return {
          actionType: 'player_control',
          playerCommand: 'remove_library',
          index: idx,
          reply: `${idx}. video kitaplıktan çıkarılıyor.`,
        };
      }
    }

    // Open an existing folder by saying its name (e.g. "Filmler", "Filmler'i aç")
    const strippedFolderQuery = norm
      .replace(/\b(klasoru|klasorunu|klasorune|ac|goster|sec|gir|listele)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const matchedFolder = folders.find(
      (f) =>
        normalizeTr(f.name) === strippedFolderQuery ||
        normalizeTr(f.name) === norm
    );
    if (matchedFolder) {
      return {
        actionType: 'library_folder',
        folderAction: 'open_folder',
        folderName: matchedFolder.name,
        reply: `"${matchedFolder.name}" klasörü açılıyor.`,
      };
    }

    // Play Nth video inside Library ONLY on explicit ordinal selection (avoid hijacking "bir şey", "güzel bir film" etc.)
    const isExplicitOrdinalPlay =
      /^(?:1|2|3|4|5|6|7|8|9|10|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|birinci|birinciyi|ikinci|ikinciyi|ucuncu|ucuncuyu|dorduncu|dorduncuyu|besinci|besinciyi|altinci|altinciyi|yedinci|yedinciyi|sekizinci|sekizinciyi|dokuzuncu|dokuzuncuyu|onuncu|onuncuyu|ilk|ilki|ilkini|en ustteki|en bastaki)(?:\s+(?:video|videoyu|siradaki|siradakini|sonuc|sonucu|ac|oynat|izle|cal|goster)){0,2}$/.test(
        norm
      );
    const ordinalIdx = isExplicitOrdinalPlay ? extractOrdinalIndex(norm) : null;
    if (ordinalIdx !== null && !/\b(bolum|sezon)\b/.test(norm)) {
      return {
        actionType: 'play_index',
        index: ordinalIdx,
        reply: `Kitaplıktaki ${ordinalIdx}. video açılıyor.`,
      };
    }

    // Search/open ONLY within saved Library videos
    const localVideoIdx = findMatchingVideoIndexInList(norm, ctx.visibleVideos);
    if (localVideoIdx !== null) {
      const matchedVid = ctx.visibleVideos[localVideoIdx - 1];
      return {
        actionType: 'play_index',
        index: localVideoIdx,
        reply: `Kitaplıktan "${matchedVid?.title || localVideoIdx + '. video'}" açılıyor.`,
      };
    }

    // Do NOT block global search, play, settings, or app commands inside Kitaplık!
    // Return null so all commands work seamlessly together from anywhere; ambiguous ones ask for clarification.
    return null;
  }

  // 2. Inside Geçmiş (Watch History)
  if (ctx.activeSection === 'subscriptions') {
    if (/^(temizle|hepsini temizle|hepsini sil|listeyi temizle|sifirla)$/.test(norm)) {
      return {
        actionType: 'player_control',
        playerCommand: 'clear_history',
        reply: 'İzleme geçmişiniz temizleniyor.',
      };
    }

    const isExplicitOrdinalPlay =
      /^(?:1|2|3|4|5|6|7|8|9|10|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|birinci|birinciyi|ikinci|ikinciyi|ucuncu|ucuncuyu|dorduncu|dorduncuyu|besinci|besinciyi|altinci|altinciyi|yedinci|yedinciyi|sekizinci|sekizinciyi|dokuzuncu|dokuzuncuyu|onuncu|onuncuyu|ilk|ilki|ilkini|en ustteki|en bastaki)(?:\s+(?:video|videoyu|siradaki|siradakini|sonuc|sonucu|ac|oynat|izle|cal|goster)){0,2}$/.test(
        norm
      );
    const ordinalIdx = isExplicitOrdinalPlay ? extractOrdinalIndex(norm) : null;
    if (ordinalIdx !== null && !/\b(bolum|sezon)\b/.test(norm)) {
      return {
        actionType: 'play_index',
        index: ordinalIdx,
        reply: `Geçmişteki ${ordinalIdx}. video açılıyor.`,
      };
    }

    const localVideoIdx = findMatchingVideoIndexInList(norm, ctx.visibleVideos);
    if (localVideoIdx !== null) {
      const matchedVid = ctx.visibleVideos[localVideoIdx - 1];
      return {
        actionType: 'play_index',
        index: localVideoIdx,
        reply: `Geçmişten "${matchedVid?.title || localVideoIdx + '. video'}" açılıyor.`,
      };
    }

    return null;
  }

  // 3. Inside Ayarlar (Settings): allow video search, play, folder, and app commands seamlessly
  if (ctx.activeSection === 'settings') {
    return null;
  }

  // 4. Inside Category Sections (Müzik, Canlı, Oyun, Haberler, Spor)
  const isExplicitOrdinalPlay =
    /^(?:1|2|3|4|5|6|7|8|9|10|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|birinci|birinciyi|ikinci|ikinciyi|ucuncu|ucuncuyu|dorduncu|dorduncuyu|besinci|besinciyi|altinci|altinciyi|yedinci|yedinciyi|sekizinci|sekizinciyi|dokuzuncu|dokuzuncuyu|onuncu|onuncuyu|ilk|ilki|ilkini|en ustteki|en bastaki)(?:\s+(?:video|videoyu|siradaki|siradakini|sonuc|sonucu|ac|oynat|izle|cal|goster)){0,2}$/.test(
      norm
    );
  const ordinalIdx = isExplicitOrdinalPlay ? extractOrdinalIndex(norm) : null;
  if (ordinalIdx !== null && !/\b(bolum|sezon)\b/.test(norm)) {
    return {
      actionType: 'play_index',
      index: ordinalIdx,
      reply: `Listedeki ${ordinalIdx}. video açılıyor.`,
    };
  }

  const localCategoryIdx = findMatchingVideoIndexInList(norm, ctx.visibleVideos);
  if (localCategoryIdx !== null) {
    const matchedVid = ctx.visibleVideos[localCategoryIdx - 1];
    return {
      actionType: 'play_index',
      index: localCategoryIdx,
      reply: `"${matchedVid?.title || localCategoryIdx + '. video'}" açılıyor.`,
    };
  }

  return null;
}

const VAGUE_SINGLE_WORDS = new Set([
  'klasor',
  'klasorler',
  'ayar',
  'ayarlar',
  'duzenle',
  'degistir',
  'ekle',
  'sil',
  'kaldir',
  'tasi',
  'yerlestir',
  'yap',
  'ac',
  'kapat',
  'bunu',
  'sunu',
  'onu',
  'renk',
  'rengi',
  'dublaj',
  'altyazi',
  'kalite',
  'indirme',
  'indir',
  'video',
  'videoyu',
  'liste',
  'listeyi',
  'sey',
  'bilmem',
  'ne',
  'nasil',
  'temizle',
  'goster',
  'sec',
]);

function detectAmbiguousOrUnclearCommand(
  cleanedRaw: string,
  norm: string,
  ctx: AgentContext
): AgentResult | null {
  const words = norm.split(' ').filter(Boolean);
  if (words.length === 0) return null;

  // Missing-target or vague action phrases anywhere in the app
  if (
    /^(bunu|sunu|onu|videoyu|klasoru|ayari)\s+(degistir|duzenle|yap|ekle|tasi|yerlestir|sil|kaldir|ayarla|duzelt|guncelle)$/.test(
      norm
    ) ||
    /^(klasore ekle|klasore tasi|klasore yerlestir|rengini degistir|kaliteyi degistir|dublaj yap|altyazi ayarla)$/.test(
      norm
    )
  ) {
    return {
      actionType: 'answer_only',
      reply: `"${cleanedRaw}" ile tam olarak hangi işlemi yapmak istiyorsunuz? Adını veya hedefini söylerseniz hemen uygulayayım.`,
      expectingFollowUp: true,
      nextPendingIntent: 'clarify_intent',
      nextPendingClarifyText: cleanedRaw,
    };
  }

  // Single vague or very short word -> ask before guessing a YouTube search
  if (
    words.length === 1 &&
    (VAGUE_SINGLE_WORDS.has(words[0]) || words[0].length <= 2)
  ) {
    return {
      actionType: 'answer_only',
      reply: `"${cleanedRaw}" dediniz; tam olarak ne yapmak istiyorsunuz? Video aramamı mı, oynatmamı mı, yoksa bir klasör veya ayar işlemi mi yapmamı istersiniz?`,
      expectingFollowUp: true,
      nextPendingIntent: 'clarify_intent',
      nextPendingClarifyText: cleanedRaw,
    };
  }

  // Inside Library/History/Settings, if an utterance doesn't clearly look like a video/media query,
  // ask first instead of blindly guessing YouTube search or refusing.
  const looksLikeMediaQuery =
    isFullLengthMediaQuery(norm) ||
    /\b(film|filmi|dizi|bolum|belgesel|konser|sarki|muzik|mac|ozet|haber|canli|video|youtube|fragman|klip|podcast|tarif|ders)\b/.test(
      norm
    );
  if (
    (ctx.activeSection === 'library' ||
      ctx.activeSection === 'subscriptions' ||
      ctx.activeSection === 'settings') &&
    !looksLikeMediaQuery
  ) {
    return {
      actionType: 'answer_only',
      reply: `"${cleanedRaw}" ile ne demek istediğinizi tam anlayamadım. Video olarak aramamı mı, oynatmamı mı, yoksa bir klasör veya ayar işlemi mi yapmamı istersiniz?`,
      expectingFollowUp: true,
      nextPendingIntent: 'clarify_intent',
      nextPendingClarifyText: cleanedRaw,
    };
  }

  return null;
}

function interpretNormalizedCommand(
  cleanedRaw: string,
  norm: string,
  ctx: AgentContext
): AgentResult {
  // When answering a clarifying question or choosing a repo result to play,
  // resolve it BEFORE generic deterministic prompts so repo names or short answers work immediately!
  if (
    ctx.pendingIntent === 'clarify_intent' ||
    ctx.pendingIntent === 'choose_repo_result_to_play' ||
    ctx.pendingIntent === 'choose_search_result' ||
    ctx.pendingIntent === 'choose_audio_variant' ||
    ctx.pendingIntent === 'confirm_open_video'
  ) {
    if (
      (ctx.pendingIntent === 'choose_repo_result_to_play' ||
        ctx.pendingIntent === 'choose_search_result' ||
        ctx.pendingIntent === 'choose_audio_variant' ||
        ctx.pendingIntent === 'confirm_open_video') &&
      /\b(asistani kapat|hoscakal|gorusuruz|tesekkur|sag ol|tamamdir|vazgec|iptal|kapat)\b/.test(norm)
    ) {
      return {
        actionType: 'answer_only',
        reply: 'Tamam, başka bir arzunuz olursa buradayım.',
        closeAssistant: true,
        expectingFollowUp: false,
        nextPendingIntent: null,
      };
    }
    const followAnswer = handlePendingFollowUp(cleanedRaw, norm, ctx);
    if (followAnswer) {
      return followAnswer;
    }
  }

  // First check deterministic app/player/settings/folder/clear/save commands (work everywhere!)
  const deterministic = matchDeterministicCommand(cleanedRaw, norm, ctx);
  if (deterministic) {
    return deterministic;
  }

  // If waiting on any other multi-turn Q&A answer, resolve against pendingIntent
  if (ctx.pendingIntent && ctx.pendingIntent !== 'clarify_intent') {
    const followUp = handlePendingFollowUp(cleanedRaw, norm, ctx);
    if (followUp) {
      return followUp;
    }
  }

  // Fuzzy command rescue for 1-3 character ASR typos on known app commands before search
  const fuzzyCanonical = findFuzzyCanonicalCommand(norm);
  if (fuzzyCanonical) {
    const rescued = matchDeterministicCommand(fuzzyCanonical, normalizeTr(fuzzyCanonical), ctx);
    if (rescued) {
      return {
        ...rescued,
        correctedFrom: cleanedRaw,
        correctedTo: fuzzyCanonical,
      };
    }
  }

  // Check section-local shortcuts first (folder names, saved videos, ordinals, etc.)
  // without blocking global search, play, settings, or app commands from working inside any section!
  if (ctx.activeSection !== 'home' && ctx.activeSection !== 'search') {
    const scoped = handleSectionScopedCommand(cleanedRaw, norm, ctx);
    if (scoped) {
      return scoped;
    }
  }

  const { cleanedQuery: queryWithoutProvider, providerFilter } =
    extractVoiceSearchProvider(cleanedRaw);
  const effectiveRaw = providerFilter ? queryWithoutProvider : cleanedRaw;
  const effectiveNorm = normalizeTr(effectiveRaw);

  if (providerFilter && !effectiveRaw) {
    return {
      actionType: 'answer_only',
      reply:
        providerFilter === 'non_youtube'
          ? 'YouTube dışı kaynaklarda hangi video, dizi veya filmi aramamı istersiniz?'
          : "YouTube'da hangi video, dizi veya filmi aramamı istersiniz?",
      expectingFollowUp: true,
      nextPendingIntent: 'search_topic',
    };
  }

  // Play query ("X aç / oynat / çal / izle / dinle [YouTube | YouTube dışı]") — works everywhere including inside folders
  const playTailMatch = effectiveRaw.match(
    /^(.+?)\s+(?:aç|ac|oynat|çal|cal|izle|dinle|başlat|baslat|getir)$/i
  );
  if (playTailMatch && playTailMatch[1].trim().length > 1) {
    const rawQuery = playTailMatch[1].trim();
    const fullIntent = isFullLengthMediaQuery(normalizeTr(rawQuery));
    const query = fullIntent ? cleanMediaTitleQuery(rawQuery) : rawQuery;
    return {
      actionType: 'play_query',
      query,
      preferFullLength: fullIntent,
      providerFilter,
      reply: fullIntent
        ? `"${query}" tam bölüm olarak aranıp açılıyor${providerBadgeReplyNote(providerFilter)}.`
        : `"${query}" aranıp ilk sonuç oynatılıyor${providerBadgeReplyNote(providerFilter)}.`,
    };
  }

  // Explicit Search ("X ara / bul / listele / göster")
  // Commands ending with "ara" search inside added repos, display results, and ask "Hangisi açılsın?"
  const searchTailMatch = effectiveRaw.match(/^(.+?)\s+(?:ara|bul|listele|göster|goster)$/i);
  if (searchTailMatch && searchTailMatch[1].trim().length > 1) {
    const rawQuery = searchTailMatch[1].trim();
    const endsWithAra = /\s+ara$/i.test(effectiveRaw);
    const fullIntent = isFullLengthMediaQuery(normalizeTr(rawQuery));
    const query = fullIntent ? cleanMediaTitleQuery(rawQuery) : rawQuery;
    const onlyList = /\b(listele|goster)\b/.test(effectiveNorm);
    if (endsWithAra) {
      const targetProvider: MediaProviderFilter = providerFilter ?? 'all';
      return {
        actionType: 'search',
        query,
        preferFullLength: isFullLengthMediaQuery(normalizeTr(rawQuery)),
        providerFilter: targetProvider,
        askWhichToOpen: true,
        reply: `"${query}" için ${
          targetProvider === 'youtube'
            ? "YouTube'da"
            : targetProvider === 'non_youtube'
              ? 'repolarda'
              : 'YouTube ve repolarda'
        } arama yapılıyor...`,
      };
    }
    return {
      actionType: fullIntent && !onlyList ? 'play_query' : 'search',
      query,
      preferFullLength: fullIntent,
      providerFilter,
      reply:
        fullIntent && !onlyList
          ? `"${query}" doğrudan bulunup açılıyor${providerBadgeReplyNote(providerFilter)}.`
          : `"${query}" için sonuçlar getiriliyor${providerBadgeReplyNote(providerFilter)}.`,
    };
  }

  // If intent is unclear or ambiguous (and user didn't specify a search provider), ask first instead of guessing
  if (!providerFilter) {
    const clarify = detectAmbiguousOrUnclearCommand(cleanedRaw, norm, ctx);
    if (clarify) {
      return clarify;
    }
  }

  // Default fallback for clear multi-word topics or explicit YouTube / YouTube dışı query: search directly inside YILMAZTUBE
  const fullIntent = isFullLengthMediaQuery(effectiveNorm);
  const finalQuery = fullIntent ? cleanMediaTitleQuery(effectiveRaw) : effectiveRaw;
  return {
    actionType: fullIntent ? 'play_query' : 'search',
    query: finalQuery,
    preferFullLength: fullIntent,
    providerFilter,
    reply: fullIntent
      ? `"${finalQuery}" tam bölüm olarak açılıyor${providerBadgeReplyNote(providerFilter)}.`
      : `"${finalQuery}" için sonuçlar getiriliyor${providerBadgeReplyNote(providerFilter)}.`,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips the leading configured wake word (default "Hey") while keeping any remaining command intact.
 */
function smartStripWakeWord(raw: string, wakeWord?: string): { text: string; strippedWake: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { text: '', strippedWake: false };

  const activeWake = sanitizeWakeWord(wakeWord);
  const wakeNormWords = normalizeTr(activeWake).split(' ').filter(Boolean);
  const rawWords = trimmed.split(/\s+/).filter(Boolean);

  if (wakeNormWords.length > 0 && rawWords.length >= wakeNormWords.length) {
    let matches = true;
    for (let i = 0; i < wakeNormWords.length; i++) {
      const rwNorm = normalizeTr(rawWords[i] ?? '');
      const ww = wakeNormWords[i];
      if (rwNorm === ww) continue;
      if (ww === 'hey' && /^he+y+$/.test(rwNorm)) continue;
      matches = false;
      break;
    }
    if (matches) {
      return { text: rawWords.slice(wakeNormWords.length).join(' ').trim(), strippedWake: true };
    }
  }

  const escaped = escapeRegex(activeWake);
  const leadingRe = new RegExp(`^${escaped}(?:[\\s,.:!-]+(.*))?$`, 'i');
  const match = trimmed.match(leadingRe);
  if (match) {
    return { text: (match[1] || '').trim(), strippedWake: true };
  }

  const leadingHey = trimmed.match(/^(?:hey+|heey)(?:[\s,.:!-]+(.*))?$/i);
  if (leadingHey) {
    return { text: (leadingHey[1] || '').trim(), strippedWake: true };
  }

  return { text: trimmed, strippedWake: false };
}

/**
 * Detects a trailing "tamam" / "tamamdır" / "bitti" / "bu kadar" phrase to end the sequential voice session.
 */
export function extractTrailingTamam(rawText: string): {
  commandText: string;
  endedWithTamam: boolean;
} {
  const trimmed = rawText.trim();
  const standaloneTamam = /^(?:tamam(?:d[ıi]r)?|tamamdir|bitti|bu\s+kadar)(?:\s+(?:teşekkür(?:ler)?|tesekkur(?:ler)?|sağ\s*ol|sag\s*ol))?[\s,.:!-]*$/i;
  if (standaloneTamam.test(trimmed)) {
    return { commandText: '', endedWithTamam: true };
  }

  const trailingTamam = /^(.+?)(?:[\s,.:!-]+)(?:tamam(?:d[ıi]r)?|tamamdir|bitti|bu\s+kadar)[\s,.:!-]*$/i;
  const match = trimmed.match(trailingTamam);
  if (match && match[1]) {
    return { commandText: match[1].trim(), endedWithTamam: true };
  }

  return { commandText: trimmed, endedWithTamam: false };
}

export function endsWithTamamPhrase(rawText: string): boolean {
  return extractTrailingTamam(rawText).endedWithTamam;
}

/**
 * Splits a multi-command voice utterance (e.g. "kitaplığı aç yeni klasör oluştur Filmler tamam")
 * into ordered single-command clauses so chained instructions execute in context sequentially.
 */
export function splitVoiceCommandChain(
  rawText: string,
  wakeWord?: string
): {
  clauses: string[];
  endedWithTamam: boolean;
} {
  const { text: withoutWake } = smartStripWakeWord(rawText.trim(), wakeWord);
  const { commandText, endedWithTamam } = extractTrailingTamam(withoutWake);
  if (!commandText) {
    return { clauses: [], endedWithTamam };
  }

  const splitBoundary = commandText
    .replace(/\s+(?:sonra|ardından|ardindan|ve\s+ardından)\s+/gi, ' | ')
    .replace(/[,;]+/g, ' | ')
    .replace(
      /\b(aç|ac|ara|bul|oynat|izle|çal|cal|göster|goster|gir|yap|kapat|ekle|oluştur|olustur|sil|temizle|indir|değiştir|degistir|yerleştir|yerlestir|taşı|tasi)\s+(?=(?:ayarlar[ıi]|kitapl[ıi][ğg][ıi]|ge[çc]mi[şs]i|ana\s+sayfa|arama\s+ekran|yeni\s+klas[öo]r|klas[öo]r\s+olu[şs]tur|reklam|t[üu]rk[çc]e\s+dublaj|altyaz[ıi]|tam\s+ekran|ekran[ıi]\s+kapla|kullan[ıi]c[ıi]\s+giri[şs]i|s[ıi]k\s+kullan[ıi]lan|seslenme))/gi,
      '$1 | '
    );

  const clauses = splitBoundary
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return {
    clauses: clauses.length > 0 ? clauses : [commandText],
    endedWithTamam,
  };
}

/**
 * Local, zero-cost, offline-capable Turkish Voice & Command Agent for YILMAZTUBE.
 * Automatically corrects ASR speech errors, supports custom wake word, and chains commands until "tamam".
 */
export function runLocalVoiceAgent(rawUtterance: string, ctx: AgentContext): AgentResult {
  const raw = rawUtterance.trim();
  const { text: withoutWake } = smartStripWakeWord(raw, ctx.settings.wakeWord);
  const { commandText, endedWithTamam } = extractTrailingTamam(withoutWake);

  if (endedWithTamam && !commandText) {
    if (
      ctx.pendingSelectedVideo &&
      (ctx.pendingIntent === 'choose_audio_variant' || ctx.pendingIntent === 'confirm_open_video')
    ) {
      return {
        actionType: 'answer_only',
        confirmOpen: true,
        openAndClose: true,
        reply: `"${ctx.pendingSelectedVideo.title}" oynatıcıda açılıyor. İyi seyirler!`,
        closeAssistant: true,
        expectingFollowUp: false,
        nextPendingIntent: null,
        endedWithTamam: true,
      };
    }
    return {
      actionType: 'answer_only',
      reply: 'Tamam, iyi seyirler dilerim.',
      closeAssistant: true,
      expectingFollowUp: false,
      nextPendingIntent: null,
      endedWithTamam: true,
    };
  }

  const { corrected, wasCorrected } = autoCorrectTurkishSpeech(commandText);
  const norm = normalizeTr(corrected);

  if (!norm) {
    return {
      actionType: 'answer_only',
      reply: 'Buyurun, sizi dinliyorum. Komutlarınızı sırayla söyleyebilirsiniz; işiniz bitince tamam demeniz yeterli.',
      expectingFollowUp: true,
      nextPendingIntent: ctx.pendingIntent ?? 'conversation',
    };
  }

  let result = interpretNormalizedCommand(corrected, norm, ctx);

  if (wasCorrected && !result.correctedTo && result.actionType !== 'search') {
    result = {
      ...result,
      correctedFrom: commandText,
      correctedTo: corrected,
    };
  }

  // User explicitly ended this command with "tamam" -> apply and close,
  // UNLESS the assistant needs to ask a clarifying question to finish the command.
  if (endedWithTamam) {
    const hasStagedOpen =
      Boolean(result.audioChoice || result.confirmOpen) ||
      Boolean(
        ctx.pendingSelectedVideo &&
          (ctx.pendingIntent === 'choose_audio_variant' || ctx.pendingIntent === 'confirm_open_video')
      );
    if (hasStagedOpen && result.nextPendingIntent !== 'choose_search_result') {
      return {
        ...result,
        confirmOpen: true,
        openAndClose: true,
        closeAssistant: true,
        expectingFollowUp: false,
        nextPendingIntent: null,
        nextPendingClarifyText: null,
        endedWithTamam: true,
        reply: ctx.pendingSelectedVideo
          ? `"${ctx.pendingSelectedVideo.title}" oynatıcıda açılıyor. İyi seyirler!`
          : `${result.reply}`,
      };
    }
    if (result.expectingFollowUp && result.nextPendingIntent && result.nextPendingIntent === 'clarify_intent') {
      return {
        ...result,
        closeAssistant: false,
        expectingFollowUp: true,
        endedWithTamam: false,
      };
    }
    return {
      ...result,
      closeAssistant: true,
      expectingFollowUp: false,
      nextPendingIntent: null,
      nextPendingClarifyText: null,
      endedWithTamam: true,
    };
  }

  // Inside an active sequential voice session, keep listening after each action until "tamam"
  if (
    ctx.keepSessionOpen &&
    !result.closeAssistant &&
    result.speakRepliesToggle !== false
  ) {
    const alreadyQuestion = result.expectingFollowUp && result.reply.trim().endsWith('?');
    return {
      ...result,
      closeAssistant: false,
      expectingFollowUp: true,
      nextPendingIntent: result.nextPendingIntent ?? 'conversation',
      endedWithTamam: false,
      reply: alreadyQuestion ? result.reply : `${result.reply} Sıradaki komutunuz?`,
    };
  }

  return result;
}

/**
 * Evaluates multiple Web Speech API recognition alternatives (maxAlternatives = 5)
 * and picks the highest-confidence command match rather than blindly trusting alt[0].
 */
export function pickBestVoiceCommand(
  alternatives: string[],
  ctx: AgentContext
): AgentResult & { chosenUtterance: string } {
  const unique = Array.from(
    new Set(alternatives.map((s) => s.trim()).filter((s) => s.length > 0))
  );
  if (unique.length === 0) {
    return {
      ...runLocalVoiceAgent('', ctx),
      chosenUtterance: '',
    };
  }

  const evaluated = unique.map((utt) => ({
    utt,
    res: runLocalVoiceAgent(utt, ctx),
  }));

  const scoreResult = (res: AgentResult, idx: number): number => {
    let base = 0;
    if (
      res.actionType === 'account' ||
      res.actionType === 'navigate' ||
      res.actionType === 'open_youtube' ||
      res.actionType === 'player_control' ||
      res.actionType === 'update_setting' ||
      res.actionType === 'toggle_dock' ||
      res.actionType === 'library_folder' ||
      res.actionType === 'play_url' ||
      res.actionType === 'play_index' ||
      res.actionType === 'music_listen' ||
      res.actionType === 'repo_search' ||
      res.actionType === 'repo_add'
    ) {
      base = res.correctedTo ? 90 : 110;
    } else if (res.actionType === 'search' && res.askWhichToOpen) {
      base = 95;
    } else if (res.actionType === 'play_query') {
      base = res.preferFullLength ? 85 : 65;
    } else if (res.actionType === 'answer_only') {
      base = res.expectingFollowUp ? 60 : 50;
    } else {
      base = 20;
    }
    if (res.providerFilter === 'non_youtube' || res.providerFilter === 'youtube') {
      base += 15;
    }
    return base - idx * 2;
  };

  evaluated.sort((a, b) => scoreResult(b.res, evaluated.indexOf(b)) - scoreResult(a.res, evaluated.indexOf(a)));
  const best = evaluated[0];
  return {
    ...best.res,
    chosenUtterance: best.utt,
  };
}
