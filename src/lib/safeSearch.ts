// Shared +18 / Adult Content Blocker (used across server, Android APK standalone API, and UI)

export const SAFE_SEARCH_BLOCK_MESSAGE =
  '+18 ve yetişkin içerikler uygulama genelinde engellenmiştir.';

const ADULT_DOMAINS: readonly string[] = [
  'pornhub.com',
  'xvideos.com',
  'xnxx.com',
  'xhamster.com',
  'redtube.com',
  'youporn.com',
  'tube8.com',
  'spankbang.com',
  'eporner.com',
  'brazzers.com',
  'onlyfans.com',
  'chaturbate.com',
  'stripchat.com',
  'bongacams.com',
  'cam4.com',
  'livejasmin.com',
  'myfreecams.com',
  'camsoda.com',
  'manyvids.com',
  'fansly.com',
  'beeg.com',
  'motherless.com',
  'hentaihaven.xxx',
  'hanime.tv',
  'nhentai.net',
  'rule34.xxx',
  'e-hentai.org',
  'gelbooru.com',
  'danbooru.donmai.us',
  'playboy.com',
  'penthouse.com',
  'bangbros.com',
  'realitykings.com',
  'naughtyamerica.com',
  'javhd.com',
  'missav.com',
  'jable.tv',
  'txxx.com',
  'hqporner.com',
  'tnaflix.com',
  'daftsex.com',
  'sxyprn.com',
  'erothots.co',
  'coomer.party',
  'kemono.party',
  'fapello.com',
];

const ADULT_AGE_MARKER_RE =
  /(?:^|[\s(\[{.,;:/_-])(?:\+\s*18|18\s*\+|21\s*\+|r\s*-?\s*18|nc\s*-?\s*17|18\s*(?:plus|yas\s*ustu|ustu))(?=$|[\s)\]}.,;:/_-])/i;

const ADULT_WORD_RE =
  /\b(?:porn\w*|porno\w*|erotik\w*|erotic\w*|erotica|nsfw|xxx|hentai|ecchi|rule34|onlyfans|fansly|chaturbate|stripchat|bongacams|livejasmin|camgirl\w*|camsoda|myfreecams|brazzers|bangbros|playboy|penthouse|yetiskin\s*(?:film|video|icerik|kanal|yayin|dizi|site|sohbet)\w*|yetiskinlere\s*ozel|adult\s*(?:only|video|content|movie|film|site|channel|cam|xxx)\w*|sex\s*(?:tape|video|scene|film|movie|chat|cam|clip|toy|shop)\w*|seks\s*(?:film|video|sahne|sohbet|hikaye|klip)\w*|seks[iı]\s*(?:video|dans|klip|sahne|film)|ciplak\w*|nudes?|nudity|escort\w*|eskort\w*|fetish\w*|fetis\w*|bdsm|milf|kamasutra|striptiz\w*|striptease|stripper\w*|masturb\w*|orgasm\w*|orgazm\w*|blowjob|handjob|creampie|gangbang|deepthroat|threesome|bukkake|dildo|vibrator|siki[sş]\w*|amcik\w*|yarrak\w*|got\s*ac\w*|jav\b|javhd|xvideos|xnxx|xhamster|pornhub|redtube|youporn|spankbang|eporner|missav)\b/i;

export function normalizeSafeText(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9+\s._:/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAdultUrl(rawUrl?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    if (ADULT_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    if (host.endsWith('.xxx') || host.endsWith('.porn') || host.endsWith('.adult') || host.endsWith('.sex')) {
      return true;
    }
    const decodedPath = normalizeSafeText(decodeURIComponent(`${parsed.hostname}${parsed.pathname}${parsed.search}`));
    if (ADULT_AGE_MARKER_RE.test(decodedPath) || ADULT_WORD_RE.test(decodedPath)) {
      return true;
    }
  } catch {
    const norm = normalizeSafeText(trimmed);
    return ADULT_AGE_MARKER_RE.test(norm) || ADULT_WORD_RE.test(norm);
  }
  return false;
}

export function isAdultQuery(rawQuery: string): boolean {
  if (!rawQuery || typeof rawQuery !== 'string') return false;
  const norm = normalizeSafeText(rawQuery);
  if (!norm) return false;
  if (ADULT_AGE_MARKER_RE.test(norm) || ADULT_WORD_RE.test(norm)) {
    return true;
  }
  if (/\b(?:yetiskin|adult|sex|seks|porno|porn|nsfw|erotik|18\+)\b/i.test(norm)) {
    return true;
  }
  return false;
}

export function isAdultContent(item: {
  title?: string;
  channel?: string;
  url?: string;
  provider?: string;
  repoName?: string;
  summary?: string;
  description?: string;
  name?: string;
}): boolean {
  if (item.url && isAdultUrl(item.url)) return true;

  const combined = normalizeSafeText(
    [
      item.title,
      item.name,
      item.channel,
      item.provider,
      item.repoName,
      item.summary,
      item.description,
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (!combined) return false;
  if (ADULT_AGE_MARKER_RE.test(combined)) return true;
  if (ADULT_WORD_RE.test(combined)) return true;
  return false;
}

export function filterSafeItems<
  T extends {
    title?: string;
    channel?: string;
    url?: string;
    provider?: string;
    repoName?: string;
    summary?: string;
    description?: string;
    name?: string;
  },
>(items: T[]): T[] {
  return items.filter((item) => !isAdultContent(item));
}
