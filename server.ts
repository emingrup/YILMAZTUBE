import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import dns from 'dns';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  ADS,
  AD_PATHS,
  AD_KEYS,
  TV_UA,
  TV_URL,
  SPONSOR_CATEGORIES,
  isSafeHttpUrl,
  isBlockedUrl,
  stripAdsDeep,
  extractYouTubeVideoId,
} from './src/lib/tvEngine.ts';
import {
  SAFE_SEARCH_BLOCK_MESSAGE,
  filterSafeItems,
  isAdultContent,
  isAdultQuery,
  isAdultUrl,
} from './src/lib/safeSearch.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const SPONSORBLOCK_API_URL = (process.env.SPONSORBLOCK_API_URL || 'https://sponsor.ajay.app').replace(/\/+$/, '');
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.resolve(process.cwd(), 'downloads');
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface SearchVideo {
  id: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
  url: string;
  source: 'youtube' | 'direct';
  provider: string;
  isFullLength?: boolean;
  isTurkishDubbed?: boolean;
  isSubtitled?: boolean;
  streamReferer?: string;
  streamType?: 'hls' | 'mp4';
  isExternalSite?: boolean;
  isRepo?: boolean;
  repoName?: string;
  requiresExtract?: boolean;
}

interface ExternalSiteInput {
  url: string;
  name?: string;
  isRepo?: boolean;
  repoName?: string;
}

type SearchMode = 'all' | 'series' | 'movies';
type ProviderFilter =
  | 'all'
  | 'youtube'
  | 'non_youtube'
  | 'puhutv'
  | 'external_sites';

const VLC_UA = 'VLC/3.0.20 LibVLC/3.0.20';

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxSize) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

const ytEmbedCache = new Map<string, { expiresAt: number; embeddable: boolean }>();
const externalSiteSearchCache = new Map<string, { expiresAt: number; items: SearchVideo[] }>();
const searchResponseCache = new Map<
  string,
  {
    expiresAt: number;
    payload: {
      query: string;
      resolvedQuery?: string;
      mode: SearchMode;
      provider: ProviderFilter;
      results: SearchVideo[];
    };
  }
>();

function isAllowedYouTubeHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'youtube.com' ||
    h === 'www.youtube.com' ||
    h === 'm.youtube.com' ||
    h === 'youtu.be' ||
    h === 'www.youtu.be'
  );
}

// Block SSRF targets (loopback, private RFC1918, CGNAT, link-local, metadata endpoints)
function isPrivateIp(rawIp: string): boolean {
  let ip = rawIp.toLowerCase().trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (
    ip === '::1' ||
    ip === '::' ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe80:')
  ) {
    return true;
  }
  const ipv4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === '0.0.0.0' ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  return isPrivateIp(h);
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2048 || !isSafeHttpUrl(rawUrl)) {
    throw Object.assign(new Error('Geçerli bir http:// veya https:// bağlantısı girin.'), { statusCode: 400 });
  }
  const parsed = new URL(rawUrl);
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw Object.assign(new Error('Yerel veya özel ağ adreslerine erişim engellendi.'), { statusCode: 403 });
  }
  try {
    const resolved = await dns.promises.lookup(parsed.hostname, { all: true });
    if (resolved.some((r) => isPrivateIp(r.address))) {
      throw Object.assign(new Error('Yerel veya özel ağ adreslerine erişim engellendi.'), { statusCode: 403 });
    }
  } catch (err) {
    if ((err as { statusCode?: number })?.statusCode === 403) throw err;
  }
  return parsed;
}

type FetchHeaderMode =
  | 'default'
  | 'self_referer_no_origin'
  | 'self_referer_with_origin'
  | 'tv_ua'
  | 'vlc_ua'
  | 'no_referer';

async function safeFetchWithBrowserHeaders(
  rawUrl: string,
  opts: {
    signal: AbortSignal;
    accept?: string;
    referer?: string;
    range?: string;
    maxRedirects?: number;
  }
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = (await assertSafePublicUrl(rawUrl)).toString();
  const maxRedirects = opts.maxRedirects ?? 4;

  const buildHeaders = (targetUrl: URL, mode: FetchHeaderMode): Record<string, string> => {
    const headers: Record<string, string> = {
      'User-Agent': mode === 'tv_ua' ? TV_UA : mode === 'vlc_ua' ? VLC_UA : BROWSER_UA,
      Accept: opts.accept || '*/*',
      'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
    };
    if (opts.range) {
      headers.Range = opts.range;
    }
    if (mode === 'self_referer_no_origin' || mode === 'tv_ua') {
      headers.Referer = `${targetUrl.origin}/`;
    } else if (mode === 'self_referer_with_origin') {
      headers.Referer = `${targetUrl.origin}/`;
      headers.Origin = targetUrl.origin;
    } else if (mode === 'default' && opts.referer && isSafeHttpUrl(opts.referer)) {
      const refParsed = new URL(opts.referer);
      if (!isPrivateOrBlockedHost(refParsed.hostname)) {
        headers.Referer = opts.referer;
      }
    }
    return headers;
  };

  const retryModes: FetchHeaderMode[] = [
    'default',
    'self_referer_no_origin',
    'self_referer_with_origin',
    'tv_ua',
    'vlc_ua',
    'no_referer',
  ];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = await assertSafePublicUrl(currentUrl);
    let res = await fetch(parsed.toString(), {
      signal: opts.signal,
      redirect: 'manual',
      headers: buildHeaders(parsed, retryModes[0]),
    });

    if (res.status === 403 || res.status === 401) {
      for (let i = 1; i < retryModes.length; i++) {
        void res.body?.cancel().catch(() => {});
        res = await fetch(parsed.toString(), {
          signal: opts.signal,
          redirect: 'manual',
          headers: buildHeaders(parsed, retryModes[i]),
        });
        if (res.status !== 403 && res.status !== 401) {
          break;
        }
      }
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      void res.body?.cancel().catch(() => {});
      if (!location) {
        return { response: res, finalUrl: parsed.toString() };
      }
      currentUrl = new URL(location, parsed.toString()).toString();
      continue;
    }

    return { response: res, finalUrl: parsed.toString() };
  }

  throw Object.assign(new Error('Çok fazla yönlendirme algılandı.'), { statusCode: 502 });
}

async function isReachablePublicStream(
  rawUrl: string,
  parentSignal: AbortSignal,
  referer?: string
): Promise<boolean> {
  const probeController = new AbortController();
  const onParentAbort = () => probeController.abort();
  if (parentSignal.aborted) return false;
  parentSignal.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => probeController.abort(), 1800);
  try {
    const { response } = await safeFetchWithBrowserHeaders(rawUrl, {
      signal: probeController.signal,
      referer,
      range: 'bytes=0-1023',
      maxRedirects: 3,
    });
    void response.body?.cancel().catch(() => {});
    return response.ok || response.status === 206;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function filterEmbeddableYouTubeItems(
  items: SearchVideo[],
  parentSignal: AbortSignal
): Promise<SearchVideo[]> {
  const ytItems = items.filter((it) => it.source === 'youtube').slice(0, 6);
  if (ytItems.length === 0) return items;

  const now = Date.now();
  const blockedIds = new Set<string>();
  const toCheck: SearchVideo[] = [];

  for (const it of ytItems) {
    const cached = ytEmbedCache.get(it.id);
    if (cached && cached.expiresAt > now) {
      if (!cached.embeddable) blockedIds.add(it.id);
    } else {
      toCheck.push(it);
    }
  }

  if (toCheck.length > 0) {
    await Promise.allSettled(
      toCheck.map(async (it) => {
        const c = new AbortController();
        const onAbort = () => c.abort();
        if (parentSignal.aborted) return;
        parentSignal.addEventListener('abort', onAbort, { once: true });
        const timer = setTimeout(() => c.abort(), 950);
        try {
          const res = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(
              `https://www.youtube.com/watch?v=${it.id}`
            )}&format=json`,
            { signal: c.signal, headers: { 'User-Agent': BROWSER_UA } }
          );
          void res.body?.cancel().catch(() => {});
          const embeddable = res.status !== 401 && res.status !== 403 && res.status !== 404;
          setBoundedCache(
            ytEmbedCache,
            it.id,
            { expiresAt: Date.now() + 15 * 60 * 1000, embeddable },
            600
          );
          if (!embeddable) {
            blockedIds.add(it.id);
          }
        } catch {
          // Keep optimistically on network timeout
        } finally {
          clearTimeout(timer);
          parentSignal.removeEventListener('abort', onAbort);
        }
      })
    );
  }

  if (blockedIds.size === 0) return items;
  return items.filter((it) => it.source !== 'youtube' || !blockedIds.has(it.id));
}

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as Record<string, unknown>;
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, string>).text
          : ''
      )
      .join('');
  }
  return '';
}

function collectVideoRenderers(node: unknown, out: SearchVideo[], seen: Set<string>, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 22 || out.length >= 24) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, seen, depth + 1);
      if (out.length >= 24) return;
    }
    return;
  }

  const rec = node as Record<string, unknown>;
  if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
    const vr = rec.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
      seen.add(videoId);
      const thumbs = (vr.thumbnail as Record<string, unknown> | undefined)?.thumbnails;
      const thumbUrl =
        Array.isArray(thumbs) && thumbs.length > 0
          ? String((thumbs[thumbs.length - 1] as Record<string, unknown>).url || '')
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const title = extractText(vr.title) || videoId;
      const channel = extractText(vr.ownerText) || extractText(vr.longBylineText) || 'YouTube';
      const isPuhu = /puhutv|puhu\s*tv/i.test(`${channel} ${title}`);
      out.push({
        id: videoId,
        title,
        channel,
        duration: extractText(vr.lengthText) || undefined,
        views: extractText(vr.shortViewCountText) || extractText(vr.viewCountText) || undefined,
        thumbnail: thumbUrl.startsWith('https://')
          ? thumbUrl
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        source: 'youtube',
        provider: isPuhu ? 'puhutv' : 'YouTube',
      });
    }
    return;
  }

  for (const key of Object.keys(rec)) {
    if (AD_KEYS.has(key)) continue;
    collectVideoRenderers(rec[key], out, seen, depth + 1);
    if (out.length >= 24) return;
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Return ported AdBlock / engine rules from original main.py
  app.get('/api/rules', (_req: Request, res: Response) => {
    res.json({
      tvUrl: TV_URL,
      userAgent: TV_UA,
      ads: ADS,
      adPaths: AD_PATHS,
      adKeys: Array.from(AD_KEYS),
      sponsorCategories: SPONSOR_CATEGORIES,
    });
  });

  app.post('/api/rules/check', (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048 || !isSafeHttpUrl(rawUrl)) {
      res.status(400).json({ error: 'Geçerli bir http:// veya https:// URL girin.' });
      return;
    }
    res.json({ url: rawUrl, blocked: isBlockedUrl(rawUrl) });
  });

function normalizeTrServer(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function stripHtmlTags(raw?: string | null): string {
  return typeof raw === 'string'
    ? raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    : '';
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 31 && code < 65535 ? String.fromCharCode(code) : ' ';
    });
}

function extractStreamCandidatesFromHtml(html: string, baseUrl: string): string[] {
  const unescaped = html
    .replace(/\\\//g, '/')
    .replace(/\\u002F/gi, '/')
    .replace(/&amp;/g, '&');

  const rawMatches: string[] = [];
  const absRe = /https?:\/\/[^\s"'<>\\)]+\.(?:m3u8|mp4|webm|m4v)(?:\?[^\s"'<>\\)]*)?/gi;
  let m: RegExpExecArray | null;
  while ((m = absRe.exec(unescaped)) !== null && rawMatches.length < 40) {
    rawMatches.push(m[0]);
  }

  const attrRe = /(?:src|file|hlsUrl|streamUrl|source|contentUrl|content)["'\s:=]+["']([^"'<>]+\.(?:m3u8|mp4|webm)(?:\?[^"'<>]*)?)["']/gi;
  while ((m = attrRe.exec(unescaped)) !== null && rawMatches.length < 60) {
    try {
      rawMatches.push(new URL(m[1], baseUrl).toString());
    } catch {
      // Ignore malformed relative match
    }
  }

  const ogVideo = unescaped.match(/<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i)?.[1];
  if (ogVideo && isSafeHttpUrl(ogVideo) && /\.(m3u8|mp4|webm)(\?|$)/i.test(ogVideo)) {
    rawMatches.unshift(ogVideo);
  }

  const deduped = Array.from(new Set(rawMatches))
    .filter((u) => isSafeHttpUrl(u) && !isBlockedUrl(u))
    .filter((u) => !/(sample|preview|teaser|ad_|ads_|trailer)\./i.test(u));

  // Prefer master/index HLS .m3u8 playlists first, then regular .m3u8, then .mp4
  return deduped.sort((a, b) => {
    const score = (u: string) => {
      if (/master\.m3u8|playlist\.m3u8|index\.m3u8/i.test(u)) return 4;
      if (/\.m3u8(\?|$)/i.test(u)) return 3;
      if (/\.mp4(\?|$)/i.test(u)) return 2;
      return 1;
    };
    return score(b) - score(a);
  });
}

function parseDurationSeconds(duration?: string): number {
  if (!duration) return 0;
  const parts = duration
    .trim()
    .split(':')
    .map((p) => Number(p.replace(/[^\d]/g, '')));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

function formatDurationFromSeconds(totalSeconds: number): string | undefined {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return undefined;
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function enrichVideoFlags(item: SearchVideo): SearchVideo {
  const norm = normalizeTrServer(`${item.title} ${item.channel}`);
  const sec = parseDurationSeconds(item.duration);
  const isFullLength =
    sec >= 1200 ||
    /\b(tam bolum|tek parca|full bolum|tum bolum|full film|full hd|tamami)\b/.test(norm);
  const isTurkishDubbed =
    /\b(turkce dublaj\w*|tr dublaj\w*|dublajli|turkce seslendirme|turkce konusma)\b/.test(norm) ||
    (/\bturkce\b/.test(norm) && /\bdublaj\b/.test(norm));
  const isSubtitled =
    !isTurkishDubbed &&
    (SUBTITLE_ONLY_RE.test(norm) || /\b(orijinal\s*ses|original\s*audio|sub|subs)\b/.test(norm));
  return {
    ...item,
    isFullLength,
    isTurkishDubbed,
    isSubtitled,
  };
}

const SUMMARY_NOISE_RE =
  /\b(ozet\w*|dizi ozet\w*|film ozet\w*|bolum ozet\w*|kisa ozet\w*|sesli anlatim\w*|sesli kitap\w*|anlatim\w*|konusu ne|ne oldu|neler oldu|ne anlat\w*|inceleme\w*|analiz\w*|elestiri\w*|tepki\w*|reaksiyon\w*|reaction\w*|recap\w*|summary|explained|review\w*|breakdown|spoiler\w*|fragman\w*|teaser\w*|tanitim\w*|on izleme|kamera arkasi|set arkasi|roportaj\w*|soylesi\w*|podcast\w*|soundtrack|jenerik\w*|kesit\w*|shorts?|#shorts)\b/;

const CLIP_SNIPPET_RE =
  /\b(fragman\w*|teaser\w*|on\s*izleme|son\s*sahne\w*|orta\s*sahne\w*|ortasindan|sonundan|sahne\w*|kesit\w*|kisa\s*video|final\s*sahne\w*|trailer|clip|ending)\b/;

const SUBTITLE_ONLY_RE =
  /\b(altyazi\w*|turkce altyazi\w*|tr altyazi\w*|eng sub|english sub|subtitled?|indo sub|sub esp)\b/;

const FOREIGN_NON_TR_RE =
  /[\u0600-\u06FF\u0400-\u04FF\u4E00-\u9FFF\u0900-\u097F]|\b(hindi dubbed|dubbed in hindi|full movie in english|english audio|full movie spanish|pelicula completa|en espanol|indonesia sub)\b/;

const GENERIC_QUERY_MODIFIERS = new Set([
  'tam',
  'bolum',
  'bolumu',
  'bolumunu',
  'sezon',
  'full',
  'film',
  'filmi',
  'filmini',
  'dizi',
  'dizisi',
  'turkce',
  'dublaj',
  'tek',
  'parca',
  'izle',
  'ac',
  'oynat',
  'getir',
  'ara',
  'bul',
  '1080p',
  '720p',
  '480p',
  'hd',
  'yeni',
  'son',
  'orta',
  'ortasi',
  'ortasindan',
  'sonu',
  'sonundan',
  'fragman',
  'fragmani',
  'teaser',
  'kesit',
  'kesiti',
  'sahne',
  'sahnesi',
  'ozet',
  'ozeti',
  'trailer',
  'clip',
  'kisim',
  'part',
  'video',
  'videoyu',
]);

function stripClipAndNoiseModifiers(rawQuery: string): string {
  return rawQuery
    .replace(
      /(?:^|\s)(?:fragman[ıi]?n?[ıi]?|teaser|ön\s*izleme|on\s*izleme|son\s+sahne(?:si|sini)?|orta\s+sahne(?:si|sini)?|ortas[ıi]ndan|sonundan|k[ıi]sa\s+kesit|kesit(?:i|leri)?|sahne(?:si|sini)?|trailer|clip|ending|özet(?:i)?|ozet(?:i)?)(?=$|\s|[.,!?])/gi,
      ' '
    )
    .replace(/["'“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCanonicalTitleFromClipResult(clipTitle: string, clipChannel: string): string | null {
  let clean = stripHtmlTags(decodeHtmlEntities(clipTitle))
    .replace(/\[[^\]]*(?:fragman|teaser|trailer|official|hd|4k)[^\]]*\]/gi, ' ')
    .replace(/\([^)]*(?:fragman|teaser|trailer|official|hd|4k)[^)]*\)/gi, ' ')
    .replace(/\s*[-|•/]\s*(?:kanal\s*d|trt\s*1|trt|atv|show\s*tv|star\s*tv|now|fox|tv8|netflix|puhutv|official|youtube).*$/i, '')
    .replace(/\b\d+\s*\.?\s*(?:fragman[ıi]?|teaser|tan[ıi]t[ıi]m)\b/gi, ' ')
    .replace(/\b(?:fragman[ıi]?|teaser|ön\s*izleme|son\s*sahne|sahne|kesit|trailer|clip|resmi\s*fragman)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Preserve clear show + episode pattern when present
  const epMatch = clean.match(/^(.{2,60}?\b\d{1,4}\s*\.?\s*b[öo]l[üu]m)\b/i);
  if (epMatch?.[1]) {
    clean = epMatch[1].trim();
  }

  if (clean.length >= 3) return clean;
  const fallbackChan = stripHtmlTags(clipChannel).trim();
  return fallbackChan.length >= 3 ? fallbackChan : null;
}

function extractCoreTokens(query: string): string[] {
  const norm = normalizeTrServer(query)
    .replace(/['’](?:i|ı|u|ü|nin|nın|nun|nün|yi|yı|da|de|ta|te)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');
  return Array.from(
    new Set(
      norm
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !GENERIC_QUERY_MODIFIERS.has(t))
    )
  );
}

function tokenMatchesText(text: string, tok: string): boolean {
  if (tok.length <= 3 || /^\d+$/.test(tok)) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
  }
  return text.includes(tok);
}

function hasAcceptableRelevance(
  item: SearchVideo,
  coreTokens: string[]
): boolean {
  if (coreTokens.length === 0) return true;
  const normTitle = normalizeTrServer(item.title);
  const normChannel = normalizeTrServer(item.channel);
  const hay = `${normTitle} ${normChannel}`;

  let titleHits = 0;
  let anyHits = 0;
  for (const tok of coreTokens) {
    if (tokenMatchesText(normTitle, tok)) {
      titleHits += 1;
      anyHits += 1;
    } else if (tokenMatchesText(hay, tok)) {
      anyHits += 1;
    }
  }

  if (coreTokens.length === 1) {
    return anyHits >= 1;
  }
  if (coreTokens.length === 2) {
    return titleHits >= 1 && anyHits >= 2;
  }
  const minRequired = Math.max(2, Math.ceil(coreTokens.length * 0.6));
  return titleHits >= 1 && anyHits >= minRequired;
}

function isDisallowedNonTurkishDub(
  item: SearchVideo,
  normQuery: string,
  preferTurkishDub: boolean
): boolean {
  if (!preferTurkishDub) return false;
  const asksSubtitles = /\b(altyazi\w*|subtitled?|eng\s*sub)\b/.test(normQuery);
  const normTitle = normalizeTrServer(item.title);
  const normChannel = normalizeTrServer(item.channel);
  const combined = `${normTitle} ${normChannel}`;

  if (FOREIGN_NON_TR_RE.test(combined)) return true;
  if (!asksSubtitles && SUBTITLE_ONLY_RE.test(combined) && !/\bdublaj\b/.test(combined)) {
    return true;
  }

  if (item.isTurkishDubbed) return false;

  // Reject clearly foreign non-Turkish uploads when user expects Turkish dubbed audio
  const hasTurkishCharsOrWord =
    /[çğışöüÇĞİŞÖÜ]/.test(`${item.title} ${item.channel}`) ||
    /\b(turkce|dublaj|bolum|sezon|film|dizi|tek parca|yerli|puhutv|kanal|trt|atv|show|star|tv8|klip|sarki|muzik|haber|belgesel|oyun|spor|canli)\b/.test(
      combined
    );
  const looksPureEnglishOrForeign =
    /\b(official\s+trailer|full\s+movie|episode\s+\d+|season\s+\d+|hd\s+movie|english|spanish|hindi|french|german)\b/.test(
      combined
    );
  if (!hasTurkishCharsOrWord && looksPureEnglishOrForeign) {
    return true;
  }

  return false;
}

function isNoiseSummaryOrClip(
  item: SearchVideo,
  normQuery: string,
  mode: SearchMode,
  preferFull: boolean
): boolean {
  const isMusicQuery = /\b(muzik|sarki|akustik|konser|melodi|klip)\b/.test(normQuery);
  const normTitle = normalizeTrServer(item.title);
  const normChannel = normalizeTrServer(item.channel);
  const combined = `${normTitle} ${normChannel}`;

  if (SUMMARY_NOISE_RE.test(normTitle)) return true;
  if (!isMusicQuery && /\bklip\b/.test(normTitle) && (mode === 'series' || mode === 'movies' || preferFull)) {
    return true;
  }
  if (/\b(ozet|sesli anlatim|film anlat|sinema ozet|fragman)\b/.test(normChannel)) return true;
  if (/^#shorts\b|\s#shorts\b/.test(combined)) return true;

  const sec = parseDurationSeconds(item.duration);
  if (item.source !== 'direct' && sec > 0) {
    if (mode === 'movies' && sec < 1200) return true;
    if ((mode === 'series' || preferFull) && sec < 480) return true;
  }

  return false;
}

function rankSearchResults(
  items: SearchVideo[],
  query: string,
  options: {
    preferFull: boolean;
    preferTurkishDub: boolean;
    mode: SearchMode;
    alternateRelevanceTokens?: string[];
  }
): SearchVideo[] {
  const normQuery = normalizeTrServer(query);
  const epMatch = normQuery.match(/\b(\d{1,4})\s*\.?\s*bolum\b|\bbolum\s*(\d{1,4})\b/);
  const seasonMatch = normQuery.match(/\b(\d{1,2})\s*\.?\s*sezon\b|\bsezon\s*(\d{1,2})\b/);
  const requestedEp = epMatch ? epMatch[1] || epMatch[2] : null;
  const requestedSeason = seasonMatch ? seasonMatch[1] || seasonMatch[2] : null;

  const primaryTokens = extractCoreTokens(query);
  const altTokens = options.alternateRelevanceTokens || [];
  const activeTokens = primaryTokens.length > 0 ? primaryTokens : altTokens;

  // Hard filter: remove ALL noise/summaries/trailers/short clips, non-Turkish/subtitled items, and unrelated items
  const filteredPool = items
    .map((raw) => enrichVideoFlags(raw))
    .filter((item) => !isNoiseSummaryOrClip(item, normQuery, options.mode, options.preferFull))
    .filter((item) => !isDisallowedNonTurkishDub(item, normQuery, options.preferTurkishDub))
    .filter((item) => {
      if (hasAcceptableRelevance(item, activeTokens)) return true;
      if (altTokens.length > 0 && hasAcceptableRelevance(item, altTokens)) return true;
      return false;
    });

  if (filteredPool.length === 0) return [];

  // When an explicit episode number was requested and matching-episode results exist, drop mismatched episode numbers
  const epMatchedItems = requestedEp
    ? filteredPool.filter((it) => {
        const nt = normalizeTrServer(it.title);
        const epExactRe = new RegExp(`\\b${requestedEp}\\s*\\.?\\s*bolum\\b|\\bbolum\\s*${requestedEp}\\b`);
        return epExactRe.test(nt);
      })
    : [];
  const finalPool = epMatchedItems.length > 0 ? epMatchedItems : filteredPool;

  return finalPool
    .map((item, idx) => {
      const normTitle = normalizeTrServer(item.title);
      const normHay = `${normTitle} ${normalizeTrServer(item.channel)}`;
      const sec = parseDurationSeconds(item.duration);
      let score = finalPool.length - idx;

      if (activeTokens.length > 0) {
        let matched = 0;
        for (const tok of activeTokens) {
          if (normTitle.includes(tok)) matched += 1;
          else if (normHay.includes(tok)) matched += 0.5;
        }
        score += Math.round((matched / activeTokens.length) * 200);
        if (normTitle.includes(activeTokens.join(' '))) {
          score += 110;
        }
        if (item.isExternalSite) {
          score += 120;
        }
      }

      if (item.source === 'direct') {
        score += 35;
      }
      if (item.provider === 'puhutv') {
        score += 30;
      }

      if (options.preferFull || options.mode === 'series' || options.mode === 'movies') {
        if (options.mode === 'movies') {
          if (sec >= 3600) score += 260;
          else if (sec >= 2400) score += 170;
        } else {
          if (sec >= 2400) score += 230;
          else if (sec >= 1200) score += 140;
        }

        if (/\b(tek parca|full bolum|tam bolum|tum bolum|full film|full hd|tamami)\b/.test(normTitle)) {
          score += 65;
        }

        if (requestedEp) {
          const epExactRe = new RegExp(`\\b${requestedEp}\\s*\\.?\\s*bolum\\b|\\bbolum\\s*${requestedEp}\\b`);
          if (epExactRe.test(normTitle)) {
            score += 160;
          }
        }

        if (requestedSeason) {
          const sExactRe = new RegExp(`\\b${requestedSeason}\\s*\\.?\\s*sezon\\b|\\bsezon\\s*${requestedSeason}\\b`);
          if (sExactRe.test(normTitle)) {
            score += 80;
          }
        }
      }

      if (options.preferTurkishDub) {
        if (item.isTurkishDubbed) {
          score += 260;
        } else if (/\bturkce\b/.test(normTitle) || /[çğışöüÇĞİŞÖÜ]/.test(item.title)) {
          score += 75;
        }
      }

      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

async function fetchYouTubeSearchItems(
  searchQuery: string,
  applyAdblock: boolean,
  signal: AbortSignal,
  longOnly = false
): Promise<SearchVideo[]> {
  const spParam = longOnly ? '&sp=EgIYAg%253D%253D' : '';
  const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}${spParam}&hl=tr&gl=TR&safe=active`;
  const response = await fetch(targetUrl, {
    signal,
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
      Cookie: 'PREF=f2=8000000',
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP_${response.status}`);
  }

  const html = await response.text();
  const match =
    html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s) ||
    html.match(/ytInitialData\s*=\s*(\{.+?\});/s);

  if (!match) return [];

  const parsed = JSON.parse(match[1]) as unknown;
  const payload = applyAdblock ? stripAdsDeep(parsed) : parsed;
  const results: SearchVideo[] = [];
  collectVideoRenderers(payload, results, new Set<string>());
  return results;
}

async function resolveExternalPagePlayableStream(
  pageUrl: string,
  siteLabel: string,
  fallbackTitle: string,
  fallbackThumb: string,
  signal: AbortSignal,
  meta?: { isRepo?: boolean; repoName?: string }
): Promise<SearchVideo> {
  const baseThumb = fallbackThumb && isSafeHttpUrl(fallbackThumb) ? fallbackThumb : '/icon.png';
  const isRepo = Boolean(meta?.isRepo);
  const resolvedRepoName = isRepo ? (meta?.repoName?.trim() || siteLabel) : undefined;
  const providerTag = isRepo ? `Repo · ${siteLabel}` : `Harici · ${siteLabel}`;
  const fallbackItem: SearchVideo = {
    id: pageUrl,
    title: fallbackTitle,
    channel: siteLabel,
    thumbnail: baseThumb,
    url: pageUrl,
    source: 'direct',
    provider: providerTag,
    isFullLength: true,
    isExternalSite: true,
    isRepo,
    repoName: resolvedRepoName,
    requiresExtract: true,
  };

  try {
    if (/\.(m3u8|mp4|webm|m4v)(\?|$)/i.test(pageUrl)) {
      return {
        ...fallbackItem,
        requiresExtract: false,
        streamType: /\.m3u8(\?|$)/i.test(pageUrl) ? 'hls' : 'mp4',
        streamReferer: new URL(pageUrl).origin,
      };
    }

    const { response, finalUrl } = await safeFetchWithBrowserHeaders(pageUrl, {
      signal,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return fallbackItem;
    }

    const ctype = (response.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('mpegurl') || ctype.includes('video/')) {
      void response.body?.cancel().catch(() => {});
      return {
        ...fallbackItem,
        id: finalUrl,
        url: finalUrl,
        requiresExtract: false,
        streamType: ctype.includes('mpegurl') ? 'hls' : 'mp4',
        streamReferer: new URL(finalUrl).origin,
      };
    }

    const html = (await response.text()).slice(0, 700_000);
    const ogTitle = decodeHtmlEntities(
      stripHtmlTags(
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] || ''
      )
    );
    const ogThumb = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const resolvedTitle = ogTitle && ogTitle.length >= 3 ? ogTitle.slice(0, 120) : fallbackTitle;
    const resolvedThumb = ogThumb && isSafeHttpUrl(ogThumb) ? ogThumb : baseThumb;

    let candidates = extractStreamCandidatesFromHtml(html, finalUrl);
    if (candidates.length === 0) {
      const iframeRe = /<iframe[^>]+src=["']([^"']+)["']/gi;
      const iframeUrls: string[] = [];
      let im: RegExpExecArray | null;
      while ((im = iframeRe.exec(html)) !== null && iframeUrls.length < 2) {
        try {
          const absIframe = new URL(im[1], finalUrl).toString();
          if (isSafeHttpUrl(absIframe) && !isBlockedUrl(absIframe)) {
            iframeUrls.push(absIframe);
          }
        } catch {
          // Ignore malformed iframe URL
        }
      }
      for (const iframeUrl of iframeUrls) {
        try {
          const sub = await safeFetchWithBrowserHeaders(iframeUrl, {
            signal,
            referer: finalUrl,
            accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          });
          if (sub.response.ok) {
            const subHtml = (await sub.response.text()).slice(0, 500_000);
            candidates = [...candidates, ...extractStreamCandidatesFromHtml(subHtml, sub.finalUrl)];
          } else {
            void sub.response.body?.cancel().catch(() => {});
          }
        } catch {
          // Ignore inaccessible sub-iframe
        }
      }
      candidates = Array.from(new Set(candidates));
    }

    if (candidates.length > 0) {
      const streamUrl = candidates[0];
      return {
        id: streamUrl,
        title: resolvedTitle,
        channel: siteLabel,
        thumbnail: resolvedThumb,
        url: streamUrl,
        source: 'direct',
        provider: providerTag,
        isFullLength: true,
        isExternalSite: true,
        isRepo,
        repoName: resolvedRepoName,
        requiresExtract: false,
        streamType: /\.m3u8(\?|$)/i.test(streamUrl) ? 'hls' : 'mp4',
        streamReferer: finalUrl,
      };
    }

    return {
      ...fallbackItem,
      title: resolvedTitle,
      thumbnail: resolvedThumb,
      url: finalUrl,
      id: finalUrl,
    };
  } catch {
    return fallbackItem;
  }
}

async function fetchExternalSitesSearchItems(
  query: string,
  mode: SearchMode,
  externalSites: ExternalSiteInput[],
  parentSignal: AbortSignal,
  preferTurkishDub = false
): Promise<SearchVideo[]> {
  if (externalSites.length === 0) return [];

  const normQuery = normalizeTrServer(query);
  const meaningfulTokens = extractCoreTokens(query);
  const dubAwareQuery =
    normQuery.includes('dublaj') || normQuery.includes('turkce')
      ? query
      : `${query} türkçe dublaj`;
  const subAwareQuery =
    normQuery.includes('altyazi')
      ? query
      : `${query} altyazılı`;

  const encQ = encodeURIComponent(preferTurkishDub ? dubAwareQuery : query);
  const encDubQ = encodeURIComponent(dubAwareQuery);
  const encSubQ = encodeURIComponent(subAwareQuery);
  const encCleanQ = encodeURIComponent(query);
  const cappedSites = externalSites.slice(0, 48);
  const now = Date.now();

  const perSiteResults = await Promise.allSettled(
    cappedSites.map(async (site): Promise<SearchVideo[]> => {
      const isRepo = Boolean(site.isRepo);
      const siteCacheKey = `${isRepo ? 'R' : 'S'}|${site.url}|${site.repoName || ''}|${normQuery}|${mode}|${preferTurkishDub ? 1 : 0}`;
      const cached = externalSiteSearchCache.get(siteCacheKey);
      if (cached && cached.expiresAt > now) {
        return cached.items;
      }

      const siteController = new AbortController();
      const onParentAbort = () => siteController.abort();
      if (parentSignal.aborted) return [];
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
      const timer = setTimeout(() => siteController.abort(), 5500);

      try {
        const rawUrl = site.url.trim();
        const hasTemplate = /\{query\}|%s/i.test(rawUrl);
        const testTemplateUrl = hasTemplate ? rawUrl.replace(/\{query\}|%s/gi, 'test') : rawUrl;
        const baseParsed = await assertSafePublicUrl(testTemplateUrl);
        const siteLabel =
          (site.name && site.name.trim()) || baseParsed.hostname.replace(/^www\./i, '');
        const resolvedRepoName = isRepo ? (site.repoName?.trim() || siteLabel) : undefined;
        const providerTag = isRepo ? `Repo · ${siteLabel}` : `Harici · ${siteLabel}`;

        const probeUrls: string[] = [];
        if (hasTemplate) {
          probeUrls.push(rawUrl.replace(/\{query\}|%s/gi, preferTurkishDub ? encDubQ : encCleanQ));
        } else if (/\.(m3u8?|txt|json)(\?|$)/i.test(baseParsed.pathname)) {
          probeUrls.push(baseParsed.toString());
        } else if (baseParsed.search && baseParsed.search.length > 1) {
          probeUrls.push(baseParsed.toString());
        } else {
          const origin = baseParsed.origin;
          if (baseParsed.pathname === '/' || baseParsed.pathname === '') {
            probeUrls.push(`${origin}/?s=${encCleanQ}`);
            probeUrls.push(`${origin}/search?q=${encCleanQ}`);
            probeUrls.push(`${origin}/ara?q=${encCleanQ}`);
            if (preferTurkishDub && encDubQ !== encCleanQ) {
              probeUrls.push(`${origin}/?s=${encDubQ}`);
            } else if (!preferTurkishDub && encSubQ !== encCleanQ) {
              probeUrls.push(`${origin}/?s=${encSubQ}`);
            }
          } else {
            probeUrls.push(baseParsed.toString());
            probeUrls.push(`${origin}/?s=${encCleanQ}`);
            if (preferTurkishDub && encDubQ !== encCleanQ) {
              probeUrls.push(`${origin}/?s=${encDubQ}`);
            }
          }
        }

        const uniqueProbeUrls = Array.from(new Set(probeUrls)).slice(0, 5);
        const pageResponses = await Promise.allSettled(
          uniqueProbeUrls.map(async (u) => {
            await assertSafePublicUrl(u);
            return safeFetchWithBrowserHeaders(u, {
              signal: siteController.signal,
              accept:
                'text/html,application/xhtml+xml,application/xml;q=0.9,application/vnd.apple.mpegurl,audio/x-mpegurl,application/json;q=0.7,*/*;q=0.8',
            });
          })
        );

        const directStreamResults: SearchVideo[] = [];
        const matchedAnchors = new Map<
          string,
          { url: string; title: string; thumbnail: string; score: number }
        >();
        let looksLikePeerTube = false;

        for (const pr of pageResponses) {
          if (pr.status !== 'fulfilled') continue;
          const { response, finalUrl } = pr.value;
          if (!response.ok) {
            void response.body?.cancel().catch(() => {});
            continue;
          }

          const ctype = (response.headers.get('content-type') || '').toLowerCase();
          const finalParsed = new URL(finalUrl);

          if (ctype.includes('video/')) {
            void response.body?.cancel().catch(() => {});
            directStreamResults.push({
              id: finalUrl,
              title: query,
              channel: siteLabel,
              thumbnail: '/icon.png',
              url: finalUrl,
              source: 'direct',
              provider: providerTag,
              isFullLength: true,
              isExternalSite: true,
              isRepo,
              repoName: resolvedRepoName,
              streamType: 'mp4',
              streamReferer: finalParsed.origin,
            });
            continue;
          }

          const bodyText = (await response.text()).slice(0, 900_000);
          if (/peertube|my-peertube/i.test(bodyText)) {
            looksLikePeerTube = true;
          }

          // M3U / M3U8 playlist handling
          if (
            ctype.includes('mpegurl') ||
            /^\s*#EXTM3U/i.test(bodyText) ||
            /\.m3u8?(\?|$)/i.test(finalParsed.pathname)
          ) {
            if (!/#EXTINF/i.test(bodyText) && /\.m3u8(\?|$)/i.test(finalParsed.pathname)) {
              directStreamResults.push({
                id: finalUrl,
                title: decodeURIComponent(finalParsed.pathname.split('/').pop() || siteLabel),
                channel: siteLabel,
                thumbnail: '/icon.png',
                url: finalUrl,
                source: 'direct',
                provider: providerTag,
                isFullLength: true,
                isExternalSite: true,
                isRepo,
                repoName: resolvedRepoName,
                streamType: 'hls',
                streamReferer: finalParsed.origin,
              });
              continue;
            }

            const lines = bodyText.replace(/\r\n/g, '\n').split('\n');
            let itemTitle = '';
            let itemGroup = siteLabel;
            let itemLogo = '/icon.png';
            const m3uScored: Array<{ item: SearchVideo; sc: number }> = [];
            const m3uFallback: SearchVideo[] = [];
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line) continue;
              if (line.startsWith('#EXTINF')) {
                const comma = line.lastIndexOf(',');
                itemTitle = comma !== -1 ? line.slice(comma + 1).trim() : '';
                itemGroup = line.match(/group-title="([^"]*)"/i)?.[1]?.trim() || siteLabel;
                const rawLogo = line.match(/tvg-logo="([^"]*)"/i)?.[1]?.trim() || '';
                itemLogo = rawLogo && isSafeHttpUrl(rawLogo) ? rawLogo : '/icon.png';
                continue;
              }
              if (line.startsWith('#')) continue;
              try {
                const streamAbs = new URL(line, finalUrl).toString();
                if (!isSafeHttpUrl(streamAbs) || isPrivateOrBlockedHost(new URL(streamAbs).hostname)) {
                  continue;
                }
                const title = itemTitle || decodeURIComponent(new URL(streamAbs).pathname.split('/').pop() || siteLabel);
                const normHay = normalizeTrServer(`${title} ${itemGroup}`);
                let sc = meaningfulTokens.length === 0 ? 5 : 0;
                for (const tok of meaningfulTokens) {
                  if (normHay.includes(tok)) sc += 20;
                  else if (tok.length >= 4 && normHay.includes(tok.slice(0, tok.length - 1))) sc += 10;
                }
                const builtItem: SearchVideo = {
                  id: streamAbs,
                  title,
                  channel: itemGroup,
                  thumbnail: itemLogo,
                  url: streamAbs,
                  source: 'direct',
                  provider: providerTag,
                  isFullLength: true,
                  isExternalSite: true,
                  isRepo,
                  repoName: resolvedRepoName,
                  streamType: /\.m3u8(\?|$)/i.test(streamAbs) ? 'hls' : 'mp4',
                  streamReferer: finalParsed.origin,
                };
                if (sc > 0) {
                  m3uScored.push({ sc, item: builtItem });
                } else if (m3uFallback.length < 8) {
                  m3uFallback.push(builtItem);
                }
              } catch {
                // Ignore malformed playlist line
              } finally {
                itemTitle = '';
                itemGroup = siteLabel;
                itemLogo = '/icon.png';
              }
            }
            m3uScored.sort((a, b) => b.sc - a.sc);
            directStreamResults.push(
              ...(m3uScored.length > 0
                ? m3uScored.slice(0, 10).map((x) => x.item)
                : meaningfulTokens.length === 0
                  ? m3uFallback
                  : [])
            );
            continue;
          }

          // Generic JSON catalog / repo manifest handling
          const trimmedBody = bodyText.trim();
          if (
            ctype.includes('json') ||
            /\.json(\?|$)/i.test(finalParsed.pathname) ||
            trimmedBody.startsWith('{') ||
            trimmedBody.startsWith('[')
          ) {
            try {
              const parsedJson = JSON.parse(trimmedBody) as unknown;
              const arr: unknown[] = Array.isArray(parsedJson)
                ? parsedJson
                : parsedJson && typeof parsedJson === 'object'
                  ? (
                      ((parsedJson as Record<string, unknown>).results as unknown[]) ||
                      ((parsedJson as Record<string, unknown>).items as unknown[]) ||
                      ((parsedJson as Record<string, unknown>).data as unknown[]) ||
                      ((parsedJson as Record<string, unknown>).streams as unknown[]) ||
                      ((parsedJson as Record<string, unknown>).plugins as unknown[]) ||
                      []
                    )
                  : [];
              if (Array.isArray(arr) && arr.length > 0) {
                for (const rawEntry of arr.slice(0, 80)) {
                  if (!rawEntry || typeof rawEntry !== 'object') continue;
                  const entry = rawEntry as Record<string, unknown>;
                  const entryTitle = String(
                    entry.title || entry.name || entry.label || entry.internalName || ''
                  ).trim();
                  const entryUrl = String(
                    entry.url || entry.link || entry.streamUrl || entry.file || entry.href || ''
                  ).trim();
                  if (!entryTitle || !entryUrl || !isSafeHttpUrl(entryUrl)) continue;
                  const normEntry = normalizeTrServer(`${entryTitle} ${String(entry.description || '')}`);
                  const matches =
                    meaningfulTokens.length === 0 ||
                    meaningfulTokens.some(
                      (tok) =>
                        normEntry.includes(tok) ||
                        (tok.length >= 4 && normEntry.includes(tok.slice(0, tok.length - 1)))
                    );
                  if (!matches) continue;
                  const thumbRaw = String(entry.thumbnail || entry.poster || entry.image || entry.iconUrl || '').trim();
                  const thumb = thumbRaw && isSafeHttpUrl(thumbRaw) ? thumbRaw : '/icon.png';
                  const isDirect = /\.(m3u8|mp4|webm)(\?|$)/i.test(entryUrl);
                  if (isDirect) {
                    directStreamResults.push({
                      id: entryUrl,
                      title: entryTitle,
                      channel: siteLabel,
                      thumbnail: thumb,
                      url: entryUrl,
                      source: 'direct',
                      provider: providerTag,
                      isFullLength: true,
                      isExternalSite: true,
                      isRepo,
                      repoName: resolvedRepoName,
                      streamType: /\.m3u8(\?|$)/i.test(entryUrl) ? 'hls' : 'mp4',
                      streamReferer: finalParsed.origin,
                    });
                  } else {
                    matchedAnchors.set(entryUrl, {
                      url: entryUrl,
                      title: entryTitle,
                      thumbnail: thumb,
                      score: 85,
                    });
                  }
                }
                if (directStreamResults.length > 0 || matchedAnchors.size > 0) {
                  continue;
                }
              }
            } catch {
              // Not valid JSON; continue to RSS/HTML parsing
            }
          }

          // RSS / Atom feed fallback if returned directly
          if (ctype.includes('xml') || /^\s*<\?xml/i.test(bodyText) || /<rss\b/i.test(bodyText)) {
            const itemRe = /<item\b[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/gi;
            let rm: RegExpExecArray | null;
            let rssCount = 0;
            while ((rm = itemRe.exec(bodyText)) !== null && rssCount < 30) {
              rssCount++;
              const rTitle = decodeHtmlEntities(stripHtmlTags(rm[1].replace(/<!\[CDATA\[|\]\]>/g, '')));
              const rLink = rm[2].replace(/<!\[CDATA\[|\]\]>/g, '').trim();
              if (!rTitle || !isSafeHttpUrl(rLink) || isPrivateOrBlockedHost(new URL(rLink).hostname)) continue;
              const normRss = normalizeTrServer(rTitle);
              if (meaningfulTokens.length === 0 || meaningfulTokens.some((tok) => normRss.includes(tok))) {
                matchedAnchors.set(rLink, {
                  url: rLink,
                  title: rTitle,
                  thumbnail: '/icon.png',
                  score: 60,
                });
              }
            }
          }

          // Check outer page for direct embedded streams first
          const outerStreams = extractStreamCandidatesFromHtml(bodyText, finalUrl);
          const pageTitle = decodeHtmlEntities(
            stripHtmlTags(
              bodyText.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
                bodyText.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
                ''
            )
          );
          const pageThumb = bodyText.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';

          if (outerStreams.length > 0 && hasTemplate) {
            directStreamResults.push({
              id: outerStreams[0],
              title: pageTitle || query,
              channel: siteLabel,
              thumbnail: pageThumb && isSafeHttpUrl(pageThumb) ? pageThumb : '/icon.png',
              url: outerStreams[0],
              source: 'direct',
              provider: providerTag,
              isFullLength: true,
              isExternalSite: true,
              isRepo,
              repoName: resolvedRepoName,
              streamType: /\.m3u8(\?|$)/i.test(outerStreams[0]) ? 'hls' : 'mp4',
              streamReferer: finalUrl,
            });
          }

          // Parse result links from HTML
          const anchorRe = /<a\b([^>]*)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
          let am: RegExpExecArray | null;
          let anchorCount = 0;
          const baseRootDomain = baseParsed.hostname.replace(/^www\./i, '');

          while ((am = anchorRe.exec(bodyText)) !== null && anchorCount < 1500) {
            anchorCount++;
            const attrs = `${am[1]} ${am[3]}`;
            const rawHref = am[2].trim();
            const innerHtml = am[4];
            if (
              !rawHref ||
              rawHref.startsWith('#') ||
              rawHref.startsWith('javascript:') ||
              rawHref.startsWith('mailto:')
            ) {
              continue;
            }

            let absUrl: string;
            let parsedHref: URL;
            try {
              parsedHref = new URL(rawHref, finalUrl);
              absUrl = parsedHref.toString();
            } catch {
              continue;
            }

            if (!isSafeHttpUrl(absUrl) || isBlockedUrl(absUrl) || isPrivateOrBlockedHost(parsedHref.hostname)) {
              continue;
            }

            // Keep links within the site's domain/subdomains or direct media links
            const hrefHost = parsedHref.hostname.replace(/^www\./i, '');
            const isSameSite =
              hrefHost === baseRootDomain ||
              hrefHost.endsWith(`.${baseRootDomain}`) ||
              baseRootDomain.endsWith(`.${hrefHost}`);
            const isDirectMedia = /\.(m3u8|mp4|webm)(\?|$)/i.test(parsedHref.pathname);
            if (!isSameSite && !isDirectMedia) continue;

            // Skip generic nav/auth/legal/tag links
            if (
              /\/(login|signin|signup|register|uye|giris|cikis|logout|hakkimizda|about|iletisim|contact|privacy|gizlilik|dmca|kvkk|cookie|cerez|rss|feed|wp-json|wp-content|wp-admin|tag|etiket)\b/i.test(
                parsedHref.pathname
              )
            ) {
              continue;
            }
            if (parsedHref.pathname === '/' && !parsedHref.search) continue;

            const titleAttr = attrs.match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
            const ariaAttr = attrs.match(/\baria-label=["']([^"']+)["']/i)?.[1] || '';
            const imgAlt = innerHtml.match(/<img[^>]+alt=["']([^"']+)["']/i)?.[1] || '';
            const imgSrcRaw =
              innerHtml.match(/<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i)?.[1] || '';

            const textTitle = decodeHtmlEntities(stripHtmlTags(innerHtml));
            const rawTitle =
              (titleAttr && titleAttr.length >= textTitle.length ? decodeHtmlEntities(titleAttr) : textTitle) ||
              decodeHtmlEntities(ariaAttr) ||
              decodeHtmlEntities(imgAlt) ||
              decodeURIComponent(parsedHref.pathname.split('/').filter(Boolean).pop() || '')
                .replace(/[-_]+/g, ' ')
                .trim();

            if (!rawTitle || rawTitle.length < 3 || rawTitle.length > 180) continue;

            const normTitle = normalizeTrServer(rawTitle);
            const normSlug = normalizeTrServer(
              decodeURIComponent(parsedHref.pathname).replace(/[-_/]+/g, ' ')
            );
            const normCombined = `${normTitle} ${normSlug}`;

            if (SUMMARY_NOISE_RE.test(normTitle)) continue;
            // Only skip subtitle-only links when the user explicitly asked for Turkish dubbing
            if (preferTurkishDub && SUBTITLE_ONLY_RE.test(normCombined) && !/\bdublaj\b/.test(normCombined)) continue;

            let sc = 0;
            if (meaningfulTokens.length > 0) {
              let hits = 0;
              for (const tok of meaningfulTokens) {
                if (normTitle.includes(tok)) hits += 2;
                else if (normSlug.includes(tok)) hits += 1.2;
                else if (tok.length >= 4 && normCombined.includes(tok.slice(0, tok.length - 1))) hits += 0.8;
              }
              if (hits === 0) continue;
              sc += Math.round(hits * 25);
              if (normCombined.includes(meaningfulTokens.join(' '))) {
                sc += 60;
              }
            } else {
              sc = 10;
            }

            if (/\b(turkce\s*dublaj|tr\s*dublaj|dublaj\w*)\b/i.test(normCombined)) {
              sc += 85;
            } else if (!preferTurkishDub && SUBTITLE_ONLY_RE.test(normCombined)) {
              sc += 75;
            }
            if (/\b(izle|bolum|film|dizi|watch|video|episode|part)\b/i.test(normCombined)) {
              sc += 18;
            }
            if (mode === 'series' && /\b(bolum|sezon|dizi|episode)\b/i.test(normCombined)) {
              sc += 15;
            } else if (mode === 'movies' && /\b(film|movie|sinema|full)\b/i.test(normCombined)) {
              sc += 15;
            }
            if (isDirectMedia) sc += 40;

            let thumbUrl = '/icon.png';
            if (imgSrcRaw && !imgSrcRaw.startsWith('data:')) {
              try {
                const absImg = new URL(imgSrcRaw, finalUrl).toString();
                if (isSafeHttpUrl(absImg)) thumbUrl = absImg;
              } catch {
                // Ignore malformed thumb URL
              }
            }

            const existing = matchedAnchors.get(absUrl);
            if (!existing || sc > existing.score) {
              matchedAnchors.set(absUrl, {
                url: absUrl,
                title: rawTitle,
                thumbnail: thumbUrl,
                score: sc,
              });
            }
          }
        }

        // Fallback APIs when HTML search yields zero matches (PeerTube SPAs + WordPress REST APIs)
        if (directStreamResults.length === 0 && matchedAnchors.size === 0) {
          const origin = baseParsed.origin;
          const fallbackApis = looksLikePeerTube
            ? [`${origin}/api/v1/search/videos?search=${encQ}&count=5&nsfw=false`]
            : [
                `${origin}/api/v1/search/videos?search=${encQ}&count=5&nsfw=false`,
                `${origin}/wp-json/wp/v2/posts?search=${encQ}&per_page=4&_fields=link,title`,
              ];
          const apiSettled = await Promise.allSettled(
            fallbackApis.map((apiUrl) =>
              safeFetchWithBrowserHeaders(apiUrl, {
                signal: siteController.signal,
                accept: 'application/json',
              })
            )
          );
          for (const ar of apiSettled) {
            if (ar.status !== 'fulfilled') continue;
            const { response, finalUrl } = ar.value;
            if (!response.ok) {
              void response.body?.cancel().catch(() => {});
              continue;
            }
            const ctype = (response.headers.get('content-type') || '').toLowerCase();
            if (!ctype.includes('json')) {
              void response.body?.cancel().catch(() => {});
              continue;
            }
            try {
              const json = (await response.json()) as unknown;
              // PeerTube JSON format
              if (
                json &&
                typeof json === 'object' &&
                Array.isArray((json as { data?: unknown[] }).data)
              ) {
                const ptItems = (json as {
                  data: Array<{
                    uuid?: string;
                    name?: string;
                    url?: string;
                    thumbnailUrl?: string;
                    thumbnailPath?: string;
                    duration?: number;
                  }>;
                }).data;
                for (const it of ptItems.slice(0, 3)) {
                  if (!it.uuid || !it.name) continue;
                  try {
                    const metaRes = await safeFetchWithBrowserHeaders(
                      `${new URL(finalUrl).origin}/api/v1/videos/${encodeURIComponent(it.uuid)}`,
                      { signal: siteController.signal, accept: 'application/json' }
                    );
                    if (!metaRes.response.ok) {
                      void metaRes.response.body?.cancel().catch(() => {});
                      continue;
                    }
                    const meta = (await metaRes.response.json()) as {
                      streamingPlaylists?: Array<{ playlistUrl?: string }>;
                      files?: Array<{ fileUrl?: string }>;
                    };
                    const hlsUrl = meta.streamingPlaylists?.find(
                      (p) => p.playlistUrl && isSafeHttpUrl(p.playlistUrl)
                    )?.playlistUrl;
                    const mp4Url = meta.files?.find((f) => f.fileUrl && isSafeHttpUrl(f.fileUrl))?.fileUrl;
                    const streamUrl = hlsUrl || mp4Url;
                    if (streamUrl && isSafeHttpUrl(streamUrl)) {
                      const thumb = it.thumbnailUrl && isSafeHttpUrl(it.thumbnailUrl)
                        ? it.thumbnailUrl
                        : it.thumbnailPath
                          ? new URL(it.thumbnailPath, origin).toString()
                          : '/icon.png';
                      directStreamResults.push({
                        id: streamUrl,
                        title: it.name,
                        channel: siteLabel,
                        duration: typeof it.duration === 'number' ? formatDurationFromSeconds(it.duration) : undefined,
                        thumbnail: isSafeHttpUrl(thumb) ? thumb : '/icon.png',
                        url: streamUrl,
                        source: 'direct',
                        provider: providerTag,
                        isFullLength: (it.duration ?? 0) >= 1200,
                        isExternalSite: true,
                        isRepo,
                        repoName: resolvedRepoName,
                        streamType: hlsUrl ? 'hls' : 'mp4',
                        streamReferer: origin,
                      });
                    }
                  } catch {
                    // Ignore single PeerTube item error
                  }
                }
              } else if (Array.isArray(json)) {
                // WordPress REST API posts format
                for (const post of json.slice(0, 4)) {
                  const p = post as { link?: string; title?: { rendered?: string } };
                  if (typeof p.link === 'string' && isSafeHttpUrl(p.link)) {
                    const pTitle = decodeHtmlEntities(stripHtmlTags(p.title?.rendered || '')) || query;
                    matchedAnchors.set(p.link, {
                      url: p.link,
                      title: pTitle,
                      thumbnail: '/icon.png',
                      score: 80,
                    });
                  }
                }
              }
            } catch {
              // Ignore invalid JSON
            }
          }
        }

        const topPages = Array.from(matchedAnchors.values())
          .sort((a, b) => b.score - a.score)
          .slice(0, 6);

        const resolvedPages = await Promise.allSettled(
          topPages.map((p) =>
            resolveExternalPagePlayableStream(
              p.url,
              siteLabel,
              p.title,
              p.thumbnail,
              siteController.signal,
              { isRepo, repoName: resolvedRepoName }
            )
          )
        );

        const out: SearchVideo[] = [...directStreamResults];
        for (const r of resolvedPages) {
          if (r.status === 'fulfilled') out.push(r.value);
        }
        const finalOut = out.slice(0, 12);
        setBoundedCache(
          externalSiteSearchCache,
          siteCacheKey,
          { expiresAt: Date.now() + 5 * 60 * 1000, items: finalOut },
          200
        );
        return finalOut;
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    })
  );

  const combined: SearchVideo[] = [];
  const seen = new Set<string>();
  for (const res of perSiteResults) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const k = `${item.source}:${item.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(item);
      }
    }
  }
  return combined;
}

  const sanitizeExternalSites = (raw: unknown): ExternalSiteInput[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: ExternalSiteInput[] = [];
    for (const entry of raw) {
      if (out.length >= 48) break;
      const urlVal =
        typeof entry === 'string'
          ? entry.trim()
          : entry && typeof entry === 'object' && typeof (entry as { url?: unknown }).url === 'string'
            ? ((entry as { url: string }).url || '').trim()
            : '';
      const nameVal =
        entry && typeof entry === 'object' && typeof (entry as { name?: unknown }).name === 'string'
          ? ((entry as { name: string }).name || '').trim().slice(0, 60)
          : undefined;
      const isRepoVal =
        Boolean(entry && typeof entry === 'object' && (entry as { isRepo?: unknown }).isRepo === true);
      const repoNameVal =
        entry && typeof entry === 'object' && typeof (entry as { repoName?: unknown }).repoName === 'string'
          ? ((entry as { repoName: string }).repoName || '').trim().slice(0, 60)
          : undefined;
      if (!urlVal || urlVal.length > 512) continue;
      const testUrl = urlVal.replace(/\{query\}|%s/gi, 'test');
      if (!isSafeHttpUrl(testUrl)) continue;
      try {
        const parsed = new URL(testUrl);
        if (isPrivateOrBlockedHost(parsed.hostname)) continue;
      } catch {
        continue;
      }
      if (seen.has(urlVal)) continue;
      seen.add(urlVal);
      out.push({ url: urlVal, name: nameVal, isRepo: isRepoVal, repoName: repoNameVal });
    }
    return out;
  };

  async function runUnifiedSearchCore(params: {
    query: string;
    applyAdblock: boolean;
    preferTurkishDub: boolean;
    preferFullFlag: boolean;
    mode: SearchMode;
    providerFilter: ProviderFilter;
    externalSites: ExternalSiteInput[];
  }): Promise<{
    status: number;
    payload: {
      query: string;
      resolvedQuery?: string;
      mode?: SearchMode;
      provider?: ProviderFilter;
      results: SearchVideo[];
      error?: string;
    };
  }> {
    const {
      query,
      applyAdblock,
      preferFullFlag,
      mode,
      providerFilter,
      externalSites,
    } = params;

    // Block all +18 / adult queries globally
    if (isAdultQuery(query)) {
      return {
        status: 200,
        payload: {
          query,
          resolvedQuery: query,
          mode,
          provider: providerFilter,
          results: [],
          error: SAFE_SEARCH_BLOCK_MESSAGE,
        },
      };
    }

    const rawNorm = normalizeTrServer(query);
    // Only restrict to Turkish dub when the user explicitly writes/says "türkçe dublaj" (or "tr dublaj") at the end
    const explicitTurkishDub =
      /\b(?:turkce\s+dublaj|tr\s+dublaj)\s*$/.test(rawNorm) ||
      Boolean(params.preferTurkishDub && /\bdublaj\b/.test(rawNorm));
    const preferTurkishDub = explicitTurkishDub;
    const isClipOrSnippetQuery = CLIP_SNIPPET_RE.test(rawNorm);
    const strippedCore = stripClipAndNoiseModifiers(query);
    const effectiveCoreQuery = strippedCore.length >= 2 ? strippedCore : query;
    const normCore = normalizeTrServer(effectiveCoreQuery);

    const preferFull =
      preferFullFlag ||
      isClipOrSnippetQuery ||
      mode === 'series' ||
      mode === 'movies' ||
      /\b(bolum|bolumu|sezon|dizi|film|tek parca)\b/.test(normCore);

    const sitesKey = externalSites.map((s) => `${s.isRepo ? 'R' : 'S'}:${s.url}`).sort().join('|');
    const cacheKey = `${normCore}|${rawNorm}|${preferTurkishDub ? 1 : 0}|${mode}|${providerFilter}|${applyAdblock ? 1 : 0}|${sitesKey}`;
    const cached = searchResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { status: 200, payload: cached.payload };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const skipExtraExpansion =
        /\b(dublaj\w*|altyazi\w*|muzik|sarki|akustik|konser|haber\w*|canli)\b/.test(normCore);

      const dubQueryVariant = explicitTurkishDub
        ? effectiveCoreQuery
        : `${effectiveCoreQuery} türkçe dublaj`.trim();
      const subQueryVariant =
        !explicitTurkishDub && !skipExtraExpansion
          ? `${effectiveCoreQuery} türkçe altyazılı`.trim()
          : '';

      const suffixForMode =
        mode === 'series'
          ? explicitTurkishDub
            ? 'tam bölüm türkçe dublaj'
            : 'tam bölüm'
          : mode === 'movies'
            ? explicitTurkishDub
              ? 'full film türkçe dublaj tek parça'
              : 'full film'
            : isClipOrSnippetQuery
              ? explicitTurkishDub
                ? 'tam bölüm full türkçe dublaj'
                : 'tam bölüm full'
              : '';

      const expandedQuery = suffixForMode ? `${effectiveCoreQuery} ${suffixForMode}`.trim() : effectiveCoreQuery;
      const isYouTubeOnly = providerFilter === 'youtube' || providerFilter === 'puhutv';
      const isReposOnly = providerFilter === 'non_youtube' || providerFilter === 'external_sites';

      let finalResults: SearchVideo[] = [];
      let resolvedFullTitle: string | undefined;

      // PHASE 1: Search YouTube FIRST (unless explicitly filtered to non-YouTube Repos & Sites)
      if (!isReposOnly) {
        const ytController = new AbortController();
        const ytTimeout = setTimeout(() => ytController.abort(), 5500);
        const onMainAbort = () => ytController.abort();
        controller.signal.addEventListener('abort', onMainAbort, { once: true });

        try {
          const ytTasks: Array<Promise<SearchVideo[]>> = [];
          if (providerFilter === 'puhutv') {
            ytTasks.push(fetchYouTubeSearchItems(`puhutv ${effectiveCoreQuery} tam bölüm`, applyAdblock, ytController.signal, true));
            ytTasks.push(fetchYouTubeSearchItems(`puhutv ${effectiveCoreQuery}`, applyAdblock, ytController.signal));
          } else if (explicitTurkishDub) {
            ytTasks.push(fetchYouTubeSearchItems(expandedQuery, applyAdblock, ytController.signal));
            if (preferFull) {
              ytTasks.push(fetchYouTubeSearchItems(expandedQuery, applyAdblock, ytController.signal, true));
            }
            if (expandedQuery !== effectiveCoreQuery) {
              ytTasks.push(fetchYouTubeSearchItems(effectiveCoreQuery, applyAdblock, ytController.signal, false));
            }
          } else {
            // Default: search RAW (original audio/all) + Turkish Dub + Turkish Subtitled in parallel!
            ytTasks.push(fetchYouTubeSearchItems(effectiveCoreQuery, applyAdblock, ytController.signal, false));
            if (expandedQuery !== effectiveCoreQuery) {
              ytTasks.push(fetchYouTubeSearchItems(expandedQuery, applyAdblock, ytController.signal, preferFull));
            }
            if (!skipExtraExpansion) {
              ytTasks.push(fetchYouTubeSearchItems(dubQueryVariant, applyAdblock, ytController.signal, false));
              if (subQueryVariant) {
                ytTasks.push(fetchYouTubeSearchItems(subQueryVariant, applyAdblock, ytController.signal, false));
              }
            }
          }

          if (isClipOrSnippetQuery && query !== effectiveCoreQuery) {
            ytTasks.push(fetchYouTubeSearchItems(query, applyAdblock, ytController.signal));
          }

          const ytSettled = await Promise.allSettled(ytTasks);
          const ytAll: SearchVideo[] = [];
          const seenYt = new Set<string>();
          let topClipMatch: SearchVideo | null = null;

          for (const s of ytSettled) {
            if (s.status !== 'fulfilled' || !Array.isArray(s.value)) continue;
            for (const item of s.value) {
              if (providerFilter === 'puhutv' && item.provider !== 'puhutv') {
                if (!/puhutv|puhu\s*tv/i.test(`${item.channel} ${item.title}`)) continue;
              }
              if (!topClipMatch) topClipMatch = item;
              const k = `${item.source}:${item.id}`;
              if (!seenYt.has(k)) {
                seenYt.add(k);
                ytAll.push(item);
              }
            }
          }

          let rankedYt = rankSearchResults(ytAll, effectiveCoreQuery, {
            preferFull,
            preferTurkishDub,
            mode,
          });

          // Middle/End Clip-to-Full Resolution: ONLY if a clip actually matched the user's query tokens,
          // trace that matched clip's canonical title/episode and fetch the FULL video directly (never fall back to unrelated results).
          if (rankedYt.length === 0 && ytAll.length > 0) {
            const coreTokens = extractCoreTokens(effectiveCoreQuery);
            const clipSource =
              coreTokens.length > 0
                ? ytAll.find((it) => hasAcceptableRelevance(it, coreTokens))
                : undefined;
            if (clipSource) {
              const canonical = extractCanonicalTitleFromClipResult(clipSource.title, clipSource.channel);
              if (canonical && normalizeTrServer(canonical) !== normCore) {
                resolvedFullTitle = canonical;
                const canonicalTokens = extractCoreTokens(canonical);
                const fullQuery =
                  mode === 'movies'
                    ? `${canonical} full film türkçe dublaj tek parça`
                    : `${canonical} tam bölüm türkçe dublaj`;

                const fullFollowUp = await Promise.allSettled([
                  fetchYouTubeSearchItems(fullQuery, applyAdblock, ytController.signal, true),
                  fetchYouTubeSearchItems(fullQuery, applyAdblock, ytController.signal, false),
                ]);

                const tracePool: SearchVideo[] = [];
                const traceSeen = new Set<string>();
                for (const fs of fullFollowUp) {
                  if (fs.status !== 'fulfilled') continue;
                  for (const item of fs.value) {
                    const k = `${item.source}:${item.id}`;
                    if (!traceSeen.has(k)) {
                      traceSeen.add(k);
                      tracePool.push(item);
                    }
                  }
                }

                rankedYt = rankSearchResults(tracePool, canonical, {
                  preferFull: true,
                  preferTurkishDub,
                  mode,
                  alternateRelevanceTokens: canonicalTokens,
                });
              }
            }
          }

          if (rankedYt.length === 0 && ytAll.length > 0) {
            const coreTokens = extractCoreTokens(effectiveCoreQuery);
            const enrichedYt = ytAll
              .map((raw) => enrichVideoFlags(raw))
              .filter((it) => !isDisallowedNonTurkishDub(it, normCore, preferTurkishDub));
            const tokenMatched =
              coreTokens.length > 0
                ? enrichedYt.filter((it) => {
                    const hay = normalizeTrServer(`${it.title} ${it.channel}`);
                    return coreTokens.some((tok) => hay.includes(tok));
                  })
                : enrichedYt;
            rankedYt = tokenMatched.length > 0 ? tokenMatched : preferTurkishDub ? [] : enrichedYt;
          }

          if (rankedYt.length > 0) {
            const embeddable = await filterEmbeddableYouTubeItems(rankedYt, controller.signal);
            finalResults = (embeddable.length > 0 ? embeddable : rankedYt).slice(0, 36);
          }
        } finally {
          clearTimeout(ytTimeout);
          controller.signal.removeEventListener('abort', onMainAbort);
        }
      }

      // PHASE 2: If YouTube returned zero results (or user explicitly requested non_youtube / external_sites),
      // search inside Added Repos (external_sites also includes manual sites).
      if (finalResults.length === 0 && !isYouTubeOnly) {
        const targetSites =
          providerFilter === 'external_sites'
            ? externalSites
            : externalSites.filter((s) => s.isRepo);

        if (targetSites.length > 0) {
          const extQuery = resolvedFullTitle || effectiveCoreQuery;
          const extItems = await fetchExternalSitesSearchItems(
            extQuery,
            mode,
            targetSites,
            controller.signal,
            preferTurkishDub
          );
          let rankedExt = rankSearchResults(extItems, extQuery, {
            preferFull,
            preferTurkishDub,
            mode,
          });
          if (rankedExt.length === 0 && extItems.length > 0) {
            const extTokens = extractCoreTokens(extQuery);
            const enrichedExt = extItems.map((raw) => enrichVideoFlags(raw));
            const dubFiltered = preferTurkishDub
              ? enrichedExt.filter((it) => it.isTurkishDubbed)
              : enrichedExt;
            const pool = dubFiltered.length > 0 ? dubFiltered : enrichedExt;
            const tokenMatched =
              extTokens.length > 0
                ? pool.filter((it) => {
                    const hay = normalizeTrServer(`${it.title} ${it.channel}`);
                    return extTokens.some((tok) => hay.includes(tok));
                  })
                : pool;
            rankedExt = tokenMatched.length > 0 ? tokenMatched : pool;
          }
          finalResults = rankedExt.slice(0, 36);
        } else if (isReposOnly) {
          return {
            status: 200,
            payload: {
              query,
              mode,
              provider: providerFilter,
              results: [],
              error:
                providerFilter === 'external_sites'
                  ? 'Eklediğiniz site veya repo yok. Ayarlar > Harici Repolar bölümünden ekleyin.'
                  : 'Repolarda arama yapmak için Ayarlar > Harici Repolar bölümünden en az bir repo ekleyin.',
            },
          };
        }
      }

      const safeResults = filterSafeItems(finalResults);
      if (safeResults.length === 0) {
        return {
          status: 200,
          payload: {
            query,
            resolvedQuery: resolvedFullTitle,
            mode,
            provider: providerFilter,
            results: [],
            error: explicitTurkishDub
              ? isReposOnly
                ? 'Eklediğiniz repolarda bu aramayla eşleşen Türkçe dublajlı içerik bulunamadı. Altyazılı/orijinal ses sonuçları için sonuna "Türkçe dublaj" yazmadan arayın.'
                : 'YouTube ve eklenen repolarda bu aramayla eşleşen Türkçe dublajlı içerik bulunamadı. Altyazılı/orijinal ses sonuçları için sonuna "Türkçe dublaj" yazmadan arayın.'
              : isReposOnly
                ? providerFilter === 'external_sites'
                  ? 'Eklediğiniz repo ve sitelerde bu aramayla eşleşen güvenli içerik bulunamadı.'
                  : 'Eklediğiniz repolarda bu aramayla eşleşen güvenli içerik bulunamadı. Ayarlar > Harici Repolar bölümünden kaynak adreslerini kontrol edin.'
                : 'Aradığınız içerik için YouTube ve eklenen repolarda eşleşen güvenli dublajlı veya altyazılı video bulunamadı.',
          },
        };
      }

      const payload = {
        query,
        resolvedQuery: resolvedFullTitle,
        mode,
        provider: providerFilter,
        results: safeResults,
      };
      setBoundedCache(
        searchResponseCache,
        cacheKey,
        { expiresAt: Date.now() + 5 * 60 * 1000, payload },
        250
      );
      return { status: 200, payload };
    } finally {
      clearTimeout(timeout);
    }
  }

  const handleUnifiedSearch = async (
    params: {
      query: string;
      applyAdblock: boolean;
      preferTurkishDub: boolean;
      preferFullFlag: boolean;
      mode: SearchMode;
      providerFilter: ProviderFilter;
      externalSites: ExternalSiteInput[];
    },
    res: Response
  ) => {
    if (!params.query || params.query.length > 160) {
      res.status(400).json({ query: params.query, results: [], error: 'Geçerli bir arama sorgusu girin.' });
      return;
    }

    try {
      const outcome = await runUnifiedSearchCore(params);
      res.status(outcome.status).json(outcome.payload);
    } catch {
      res.status(502).json({
        query: params.query,
        results: [],
        error: 'Canlı arama şu an erişilemiyor. Doğrudan bir web sayfası, M3U8 veya MP4 bağlantısı yapıştırabilirsiniz.',
      });
    }
  };

  const parseProviderFilter = (raw: unknown): ProviderFilter => {
    const val = typeof raw === 'string' ? raw : 'all';
    if (
      val === 'youtube' ||
      val === 'non_youtube' ||
      val === 'puhutv' ||
      val === 'external_sites'
    ) {
      return val;
    }
    return 'all';
  };

  const parseSearchMode = (raw: unknown): SearchMode =>
    raw === 'series' ? 'series' : raw === 'movies' ? 'movies' : 'all';

  app.get('/api/search', async (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const applyAdblock = req.query.adblock !== '0';
    const preferTurkishDub = req.query.dub === '1' || req.query.dub === 'true';
    const preferFullFlag = req.query.full === '1';
    const mode = parseSearchMode(req.query.mode);
    const providerFilter = parseProviderFilter(req.query.provider);
    let externalSites: ExternalSiteInput[] = [];
    if (typeof req.query.sites === 'string' && req.query.sites.trim()) {
      externalSites = sanitizeExternalSites(
        req.query.sites.split(',').map((s) => s.trim()).filter(Boolean)
      );
    }
    await handleUnifiedSearch(
      {
        query,
        applyAdblock,
        preferTurkishDub,
        preferFullFlag,
        mode,
        providerFilter,
        externalSites,
      },
      res
    );
  });

  app.post('/api/search', async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const query = typeof body.q === 'string' ? body.q.trim() : '';
    const applyAdblock = body.adblock !== false && body.adblock !== '0';
    const preferTurkishDub = body.dub === true || body.dub === '1' || body.dub === 'true';
    const preferFullFlag = body.full === true || body.full === '1';
    const mode = parseSearchMode(body.mode);
    const providerFilter = parseProviderFilter(body.provider);
    const externalSites = sanitizeExternalSites(body.externalSites);

    await handleUnifiedSearch(
      {
        query,
        applyAdblock,
        preferTurkishDub,
        preferFullFlag,
        mode,
        providerFilter,
        externalSites,
      },
      res
    );
  });

  // Resolve real YouTube video metadata via oEmbed
  app.get('/api/oembed', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const videoId = extractYouTubeVideoId(raw);
    if (!videoId) {
      res.status(400).json({ error: 'Geçerli bir YouTube bağlantısı veya video kimliği girin.' });
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: controller.signal }
      );
      if (!oembedRes.ok) {
        res.json({
          id: videoId,
          title: `YouTube Video (${videoId})`,
          channel: 'YouTube',
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: canonicalUrl,
          source: 'youtube',
        });
        return;
      }
      const data = (await oembedRes.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
      const safeThumb =
        typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
          ? data.thumbnail_url
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      res.json({
        id: videoId,
        title: data.title || `YouTube Video (${videoId})`,
        channel: data.author_name || 'YouTube',
        thumbnail: safeThumb,
        url: canonicalUrl,
        source: 'youtube',
      });
    } catch {
      res.json({
        id: videoId,
        title: `YouTube Video (${videoId})`,
        channel: 'YouTube',
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: canonicalUrl,
        source: 'youtube',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Real SponsorBlock proxy matching main.py categories
  app.get('/api/sponsorblock', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.status(400).json({ videoId, segments: [] });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const categories = encodeURIComponent(JSON.stringify(SPONSOR_CATEGORIES));
      const sbUrl = `${SPONSORBLOCK_API_URL}/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`;
      const sbRes = await fetch(sbUrl, { signal: controller.signal });
      if (!sbRes.ok) {
        res.json({ videoId, segments: [] });
        return;
      }
      const raw = (await sbRes.json()) as Array<{ segment?: [number, number]; category?: string }>;
      const segments = Array.isArray(raw)
        ? raw
            .filter((item) => Array.isArray(item.segment) && item.segment.length === 2)
            .map((item) => ({
              start: Number(item.segment![0]),
              end: Number(item.segment![1]),
              category: String(item.category || 'sponsor'),
            }))
            .filter(
              (seg) =>
                Number.isFinite(seg.start) &&
                Number.isFinite(seg.end) &&
                seg.start >= 0 &&
                seg.end > seg.start
            )
        : [];
      res.json({ videoId, segments });
    } catch {
      res.json({ videoId, segments: [] });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Background download endpoint mirroring start_bg_download from main.py
  app.post('/api/download', async (req: Request, res: Response) => {
    const rawFormat = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : '';
    const format: 'mp4' | 'mp3' | 'm4a' =
      rawFormat === 'mp3'
        ? 'mp3'
        : rawFormat === 'm4a'
          ? 'm4a'
          : req.body?.mode === 'audio'
            ? 'm4a'
            : 'mp4';
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ ok: false, error: 'Geçerli bir video URL adresi gerekli.' });
      return;
    }

    if (parsedUrl.protocol !== 'https:' || !isAllowedYouTubeHost(parsedUrl.hostname)) {
      res.status(400).json({ ok: false, error: 'Yalnızca YouTube HTTPS bağlantıları desteklenir.' });
      return;
    }

    const videoId = extractYouTubeVideoId(parsedUrl.toString());
    if (!videoId) {
      res.status(400).json({ ok: false, error: 'Geçerli bir YouTube video kimliği bulunamadı.' });
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    try {
      await execFileAsync('which', ['yt-dlp']);
    } catch {
      res.status(501).json({
        ok: false,
        status: 'unavailable',
        error: `yt-dlp bu sunucu ortamında kurulu değil. ${format.toUpperCase()} indirme özelliği yerel/Android derlemesinde çalışır.`,
      });
      return;
    }

    try {
      const resolvedDownloadDir = path.resolve(DOWNLOAD_DIR);
      fs.mkdirSync(resolvedDownloadDir, { recursive: true });
      const args =
        format === 'mp3'
          ? [
              '-x',
              '--audio-format',
              'mp3',
              '--audio-quality',
              '0',
              '--no-playlist',
              '-q',
              '-o',
              path.join(resolvedDownloadDir, '%(id)s.%(ext)s'),
              '--',
              canonicalUrl,
            ]
          : format === 'm4a'
            ? [
                '-f',
                'bestaudio[ext=m4a]/bestaudio/best',
                '--no-playlist',
                '-q',
                '-o',
                path.join(resolvedDownloadDir, '%(id)s.%(ext)s'),
                '--',
                canonicalUrl,
              ]
            : [
                '-f',
                'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
                '--no-playlist',
                '-q',
                '-o',
                path.join(resolvedDownloadDir, '%(id)s.%(ext)s'),
                '--',
                canonicalUrl,
              ];
      await execFileAsync('yt-dlp', args, { timeout: 120000 });
      res.json({ ok: true, message: `${format.toUpperCase()} indirildi`, format });
    } catch {
      res.status(500).json({ ok: false, error: 'İndirme sırasında bir hata oluştu.' });
    }
  });

  // Public Dizi & Film catalog metadata search (TVmaze + Turkish Wikipedia) — zero API keys, zero pirated sites
  app.get('/api/catalog/search', async (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const typeFilter =
      req.query.type === 'series'
        ? 'series'
        : req.query.type === 'movies'
          ? 'movies'
          : 'all';

    if (!query || query.length > 140) {
      res.status(400).json({ query, items: [], error: 'Geçerli bir dizi veya film adı girin.' });
      return;
    }
    if (isAdultQuery(query)) {
      res.json({ query, items: [], error: SAFE_SEARCH_BLOCK_MESSAGE });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      interface CatalogOut {
        id: string;
        type: 'series' | 'movie';
        title: string;
        year?: string;
        rating?: string;
        language?: string;
        genres: string[];
        summary?: string;
        poster: string;
        sourceDb: 'tvmaze' | 'wikipedia';
        officialUrl?: string;
        tvmazeId?: number;
      }

      const tasks: Array<Promise<CatalogOut[]>> = [];

      if (typeFilter === 'all' || typeFilter === 'series') {
        tasks.push(
          (async () => {
            const r = await fetch(
              `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`,
              { signal: controller.signal }
            );
            if (!r.ok) return [];
            const data = (await r.json()) as Array<{
              show?: {
                id?: number;
                name?: string;
                language?: string;
                genres?: string[];
                premiered?: string;
                rating?: { average?: number | null };
                summary?: string;
                officialSite?: string;
                url?: string;
                image?: { medium?: string; original?: string };
              };
            }>;
            if (!Array.isArray(data)) return [];
            return data
              .filter((row) => row.show && typeof row.show.id === 'number' && typeof row.show.name === 'string')
              .slice(0, 12)
              .map((row): CatalogOut => {
                const s = row.show!;
                const poster =
                  s.image?.medium?.startsWith('https://')
                    ? s.image.medium
                    : s.image?.original?.startsWith('https://')
                      ? s.image.original
                      : '/icon.png';
                const official =
                  typeof s.officialSite === 'string' && isSafeHttpUrl(s.officialSite)
                    ? s.officialSite
                    : typeof s.url === 'string' && isSafeHttpUrl(s.url)
                      ? s.url
                      : undefined;
                return {
                  id: `tvmaze-${s.id}`,
                  type: 'series',
                  title: s.name!,
                  year: typeof s.premiered === 'string' && s.premiered.length >= 4 ? s.premiered.slice(0, 4) : undefined,
                  rating: typeof s.rating?.average === 'number' ? s.rating.average.toFixed(1) : undefined,
                  language: typeof s.language === 'string' ? s.language : undefined,
                  genres: Array.isArray(s.genres) ? s.genres.slice(0, 3) : [],
                  summary: stripHtmlTags(s.summary).slice(0, 260) || undefined,
                  poster,
                  sourceDb: 'tvmaze',
                  officialUrl: official,
                  tvmazeId: s.id,
                };
              });
          })()
        );
      }

      if (typeFilter === 'all' || typeFilter === 'movies') {
        tasks.push(
          (async () => {
            const r = await fetch(
              `https://tr.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
                `${query} film`
              )}&gsrlimit=6&prop=pageimages|extracts&exintro=1&explaintext=1&exchars=240&piprop=thumbnail&pithumbsize=400&format=json`,
              {
                signal: controller.signal,
                headers: { 'User-Agent': 'NovaTVStream/1.0 (https://novatv.local)' },
              }
            );
            if (!r.ok) return [];
            const data = (await r.json()) as {
              query?: {
                pages?: Record<
                  string,
                  {
                    pageid?: number;
                    title?: string;
                    extract?: string;
                    thumbnail?: { source?: string };
                  }
                >;
              };
            };
            const pages = Object.values(data.query?.pages || {});
            return pages
              .filter((p) => typeof p.title === 'string' && p.title.trim())
              .map((p): CatalogOut => {
                const title = p.title!;
                const extract = typeof p.extract === 'string' ? p.extract.trim() : '';
                const yrMatch = extract.match(/\b(19\d{2}|20\d{2})\b/);
                const thumb =
                  typeof p.thumbnail?.source === 'string' && p.thumbnail.source.startsWith('https://')
                    ? p.thumbnail.source
                    : '/icon.png';
                return {
                  id: `wiki-${p.pageid ?? title}`,
                  type: 'movie',
                  title,
                  year: yrMatch?.[1],
                  genres: ['Film / Ansiklopedi'],
                  summary: extract || undefined,
                  poster: thumb,
                  sourceDb: 'wikipedia',
                  officialUrl: `https://tr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
                };
              });
          })()
        );
      }

      const settled = await Promise.allSettled(tasks);
      const items: CatalogOut[] = [];
      for (const s of settled) {
        if (s.status === 'fulfilled') items.push(...s.value);
      }
      res.json({ query, items: filterSafeItems(items) });
    } catch {
      res.status(502).json({ query, items: [], error: 'Katalog servisine şu an ulaşılamıyor.' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Real season & episode listing from TVmaze public API
  app.get('/api/catalog/episodes', async (req: Request, res: Response) => {
    const showId = Number(req.query.showId);
    if (!Number.isInteger(showId) || showId <= 0 || showId > 10_000_000) {
      res.status(400).json({ episodes: [], error: 'Geçerli bir dizi kimliği gerekli.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const r = await fetch(`https://api.tvmaze.com/shows/${showId}/episodes`, {
        signal: controller.signal,
      });
      if (!r.ok) {
        res.json({ showId, episodes: [] });
        return;
      }
      const raw = (await r.json()) as Array<{
        id?: number;
        season?: number;
        number?: number;
        name?: string;
        airdate?: string;
        runtime?: number;
        summary?: string;
        image?: { medium?: string };
      }>;
      const episodes = Array.isArray(raw)
        ? raw
            .filter((ep) => typeof ep.id === 'number' && typeof ep.season === 'number' && typeof ep.number === 'number')
            .slice(0, 300)
            .map((ep) => ({
              id: ep.id!,
              season: ep.season!,
              number: ep.number!,
              name: ep.name || `${ep.number}. Bölüm`,
              airdate: ep.airdate || undefined,
              runtime: typeof ep.runtime === 'number' ? ep.runtime : undefined,
              summary: stripHtmlTags(ep.summary).slice(0, 180) || undefined,
              image: ep.image?.medium?.startsWith('https://') ? ep.image.medium : undefined,
            }))
        : [];
      res.json({ showId, episodes });
    } catch {
      res.status(502).json({ showId, episodes: [], error: 'Bölüm listesi şu an alınamıyor.' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Extract direct .m3u8 (HLS) / .mp4 streams from any public web page (using top-level extractStreamCandidatesFromHtml)

  app.post('/api/extract-stream', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 11000);
    try {
      const parsed = await assertSafePublicUrl(rawUrl);
      if (isAdultUrl(parsed.toString())) {
        res.status(403).json({ ok: false, error: SAFE_SEARCH_BLOCK_MESSAGE });
        return;
      }

      // Already a direct HLS/MP4 URL
      if (/\.(m3u8|mp4|webm|m4v|ogg|mov)(\?|$)/i.test(parsed.pathname)) {
        res.json({
          ok: true,
          streamUrl: parsed.toString(),
          streamType: /\.m3u8(\?|$)/i.test(parsed.pathname) ? 'hls' : 'mp4',
          title: decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname),
          channel: parsed.hostname,
          referer: parsed.origin,
          candidates: [parsed.toString()],
        });
        return;
      }

      const { response, finalUrl } = await safeFetchWithBrowserHeaders(parsed.toString(), {
        signal: controller.signal,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      });

      if (!response.ok) {
        res.status(502).json({
          ok: false,
          error: `Web sayfası şu an akışa izin vermedi (HTTP ${response.status}).`,
        });
        return;
      }

      const ctype = (response.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('mpegurl') || ctype.includes('video/')) {
        res.json({
          ok: true,
          streamUrl: finalUrl,
          streamType: ctype.includes('mpegurl') ? 'hls' : 'mp4',
          title: new URL(finalUrl).hostname,
          channel: new URL(finalUrl).hostname,
          referer: finalUrl,
          candidates: [finalUrl],
        });
        return;
      }

      const html = (await response.text()).slice(0, 1_500_000);
      const titleMatch =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
        new URL(finalUrl).hostname;
      const thumbMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];

      let candidates = extractStreamCandidatesFromHtml(html, finalUrl);

      // Inspect up to 2 embedded player iframes if no direct .m3u8/.mp4 was on the outer page
      if (candidates.length === 0) {
        const iframeUrls: string[] = [];
        const iframeRe = /<iframe[^>]+src=["']([^"']+)["']/gi;
        let im: RegExpExecArray | null;
        while ((im = iframeRe.exec(html)) !== null && iframeUrls.length < 3) {
          try {
            const absIframe = new URL(im[1], finalUrl).toString();
            if (isSafeHttpUrl(absIframe) && !isBlockedUrl(absIframe)) {
              iframeUrls.push(absIframe);
            }
          } catch {
            // Ignore bad iframe src
          }
        }
        for (const iframeUrl of iframeUrls.slice(0, 2)) {
          try {
            const sub = await safeFetchWithBrowserHeaders(iframeUrl, {
              signal: controller.signal,
              referer: finalUrl,
              accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
            });
            if (sub.response.ok) {
              const subHtml = (await sub.response.text()).slice(0, 1_000_000);
              const subCandidates = extractStreamCandidatesFromHtml(subHtml, sub.finalUrl);
              candidates = [...candidates, ...subCandidates];
            }
          } catch {
            // Ignore unreachable sub-iframe
          }
        }
        candidates = Array.from(new Set(candidates));
      }

      if (candidates.length === 0) {
        res.status(404).json({
          ok: false,
          error: 'Bu sayfada doğrudan oynatılabilir .m3u8 veya .mp4 akış bağlantısı bulunamadı.',
        });
        return;
      }

      const probePool = candidates.slice(0, 4);
      const reachability = await Promise.all(
        probePool.map((c) => isReachablePublicStream(c, controller.signal, finalUrl))
      );
      const bestIdx = reachability.findIndex(Boolean);
      const best = bestIdx !== -1 ? probePool[bestIdx] : candidates[0];
      res.json({
        ok: true,
        streamUrl: best,
        streamType: /\.m3u8(\?|$)/i.test(best) ? 'hls' : 'mp4',
        title: stripHtmlTags(titleMatch).slice(0, 120) || new URL(finalUrl).hostname,
        thumbnail: thumbMatch && isSafeHttpUrl(thumbMatch) ? thumbMatch : '/icon.png',
        channel: new URL(finalUrl).hostname,
        referer: finalUrl,
        candidates: candidates.slice(0, 10),
      });
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode || 502;
      const msg = (err as Error)?.message || 'Sayfadan akış bağlantısı yakalanamadı.';
      res.status(code).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Zero-403 SSRF-safe HLS (.m3u8) & Direct Media (.ts/.m4s/.mp4/.key) Stream Proxy
  app.get('/api/stream-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : undefined;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14000);
    try {
      const { response, finalUrl } = await safeFetchWithBrowserHeaders(rawUrl, {
        signal: controller.signal,
        referer: rawRef,
        range: rangeHeader,
      });

      if (!response.ok) {
        res.status(response.status === 403 ? 502 : response.status).json({
          ok: false,
          error: `Akış kaynağı şu an erişilebilir değil (HTTP ${response.status}).`,
        });
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isPlaylist =
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegurl') ||
        /\.m3u8(\?|$)/i.test(finalUrl);

      if (isPlaylist) {
        const rawText = await response.text();
        if (rawText.length > 2 * 1024 * 1024) {
          res.status(413).json({ ok: false, error: 'Oynatma listesi boyutu sınırı aşıldı.' });
          return;
        }

        const refForChildren = rawRef && isSafeHttpUrl(rawRef) ? rawRef : new URL(finalUrl).origin;
        const makeProxyUrl = (candidate: string): string => {
          try {
            const abs = new URL(candidate, finalUrl).toString();
            if (!isSafeHttpUrl(abs)) return candidate;
            return `/api/stream-proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(refForChildren)}`;
          } catch {
            return candidate;
          }
        };

        const rewritten = rawText
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/gi, (_m, uri: string) => `URI="${makeProxyUrl(uri)}"`);
            }
            return makeProxyUrl(trimmed);
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(rewritten);
        return;
      }

      res.status(response.status === 206 ? 206 : 200);
      if (contentType) res.setHeader('Content-Type', contentType);
      const cl = response.headers.get('content-length');
      const cr = response.headers.get('content-range');
      const ar = response.headers.get('accept-ranges');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);
      if (ar) res.setHeader('Accept-Ranges', ar);
      res.setHeader('Cache-Control', 'no-store');

      const reader = response.body?.getReader();
      if (!reader) {
        res.end();
        return;
      }

      const MAX_SEGMENT_BYTES = 150 * 1024 * 1024;
      let sent = 0;
      req.on('close', () => {
        controller.abort();
        void reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          sent += value.byteLength;
          if (sent > MAX_SEGMENT_BYTES) {
            await reader.cancel();
            break;
          }
          if (!res.writableEnded) {
            res.write(Buffer.from(value));
          }
        }
      }
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) {
        const code = (err as { statusCode?: number })?.statusCode || 502;
        res.status(code).json({
          ok: false,
          error: (err as Error)?.message || 'Akış proxy üzerinden yüklenemedi.',
        });
      }
    } finally {
      clearTimeout(timeout);
    }
  });

  // SSRF-safe proxy to fetch user-provided M3U/M3U8 playlists with browser headers (zero 403)
  app.post('/api/playlist/import', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const { response } = await safeFetchWithBrowserHeaders(rawUrl, {
        signal: controller.signal,
        accept: 'audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*',
      });
      if (!response.ok) {
        res.status(502).json({ ok: false, error: `Liste indirilemedi (HTTP ${response.status}).` });
        return;
      }
      const reader = response.body?.getReader();
      if (!reader) {
        res.status(502).json({ ok: false, error: 'Liste içeriği okunamadı.' });
        return;
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      const MAX_BYTES = 2 * 1024 * 1024;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_BYTES) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
      const content = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
      res.json({ ok: true, content, truncated: total > MAX_BYTES });
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode || 502;
      res.status(code).json({
        ok: false,
        error: (err as Error)?.message || 'M3U bağlantısına şu an ulaşılamıyor.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // ---------------------------------------------------------------------------
  // Music & Melody Recognition (/api/music/match)
  // ---------------------------------------------------------------------------
  interface MelodyFingerprint {
    artist: string;
    title: string;
    contour: string;
    aliases?: string[];
  }

  const MELODY_FINGERPRINTS: MelodyFingerprint[] = [
    { artist: 'Tarkan', title: 'Şımarık', contour: 'UDUDUDDUUUDDUD', aliases: ['simarik', 'kuzu', 'opucuk'] },
    { artist: 'Tarkan', title: 'Dudu', contour: 'UUDDUUDDUUDD', aliases: ['dudu'] },
    { artist: 'Sezen Aksu', title: 'Gidiyorum', contour: 'UDDDUUDDDUD', aliases: ['gidiyorum'] },
    { artist: 'Sezen Aksu', title: 'Gülümse', contour: 'UUDDDUDDUU', aliases: ['gulumse', 'belki ustumuzden'] },
    { artist: 'Barış Manço', title: 'Dağlar Dağlar', contour: 'UUDUDDDUUUDD', aliases: ['daglar daglar'] },
    { artist: 'Barış Manço', title: 'Gülpembe', contour: 'UDDUUDDUUDD', aliases: ['gulpembe'] },
    { artist: 'Müslüm Gürses', title: 'Nilüfer', contour: 'UUDDDDUDDU', aliases: ['nilufer'] },
    { artist: 'İbrahim Tatlıses', title: 'Mavi Mavi', contour: 'UUUDDDUDUD', aliases: ['mavi mavi'] },
    { artist: 'Duman', title: 'Senden Daha Güzel', contour: 'UUDUDDUUDD', aliases: ['senden daha guzel'] },
    { artist: 'Mor ve Ötesi', title: 'Bir Derdim Var', contour: 'UDDUUUDDDD', aliases: ['bir derdim var'] },
    { artist: 'maNga', title: 'We Could Be The Same', contour: 'UDUDUUDDUD', aliases: ['we could be the same'] },
    { artist: 'Sertab Erener', title: 'Everyway That I Can', contour: 'UUDUDUDUDD', aliases: ['everyway that i can'] },
    { artist: 'Mabel Matiz', title: 'Antidepresan', contour: 'UUDDUUDDUUD', aliases: ['antidepresan'] },
    { artist: 'Semicenk', title: 'Canın Sağ Olsun', contour: 'UDDUDUUDDD', aliases: ['canin sag olsun'] },
    { artist: 'Hadise', title: 'Düm Tek Tek', contour: 'UDUDUUDUDD', aliases: ['dum tek tek'] },
    { artist: 'Kenan Doğulu', title: 'Çakkıdı', contour: 'UDDUUDUDUU', aliases: ['cakkidi'] },
    { artist: 'Teoman', title: 'Paramparça', contour: 'UUDDDDUUDD', aliases: ['paramparca'] },
    { artist: 'Yıldız Tilbe', title: 'Delikanlım', contour: 'UDUDDUDUDD', aliases: ['delikanlim'] },
    { artist: 'Beethoven', title: 'Für Elise', contour: 'UDUDUDDUUDUD', aliases: ['fur elise', 'elise'] },
    { artist: 'Mozart', title: 'Turkish March', contour: 'DUDUDUUDUD', aliases: ['turkish march'] },
    { artist: 'Queen', title: 'We Will Rock You', contour: 'DDUDUDDUD', aliases: ['we will rock you'] },
    { artist: 'Michael Jackson', title: 'Billie Jean', contour: 'UDUDUDUDUD', aliases: ['billie jean'] },
    { artist: 'The Weeknd', title: 'Blinding Lights', contour: 'DUUDUDDDUU', aliases: ['blinding lights'] },
    { artist: 'Adele', title: 'Rolling in the Deep', contour: 'UUDDDUDUDD', aliases: ['rolling in the deep'] },
    { artist: 'Ed Sheeran', title: 'Shape of You', contour: 'UDUUDDUUDU', aliases: ['shape of you'] },
    { artist: 'Luis Fonsi', title: 'Despacito', contour: 'DDDUDUUDDD', aliases: ['despacito'] },
    { artist: 'Coldplay', title: 'Viva La Vida', contour: 'RRDDRRUDDR', aliases: ['viva la vida'] },
  ];

  const levenshteinSimple = (a: string, b: string): number => {
    const m = a.length;
    const n = b.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  };

  const scoreParsonsContour = (input: string, reference: string): number => {
    if (!input || !reference) return 0;
    if (input.length <= reference.length) {
      const dist = levenshteinSimple(input, reference);
      return Math.max(0, 1 - dist / Math.max(input.length, reference.length));
    }
    let best = 0;
    const winLen = reference.length;
    for (let i = 0; i <= input.length - winLen; i++) {
      const slice = input.slice(i, i + winLen);
      const dist = levenshteinSimple(slice, reference);
      const sim = 1 - dist / winLen;
      if (sim > best) best = sim;
    }
    return best;
  };

  const scoreMusicClipCandidates = (
    items: SearchVideo[],
    targetTitle: string,
    targetArtist: string
  ): SearchVideo[] => {
    const normTitleTarget = normalizeTrServer(targetTitle);
    const normArtistTarget = normalizeTrServer(targetArtist);
    return items
      .filter((it) => {
        const nt = normalizeTrServer(it.title);
        return !/\b(#?shorts|karaoke|instrumental only|piano tutorial|guitar lesson|reaction|inceleme)\b/.test(nt);
      })
      .sort((a, b) => {
        const calc = (v: SearchVideo): number => {
          const nt = normalizeTrServer(v.title);
          const nc = normalizeTrServer(v.channel);
          let s = 0;
          if (normTitleTarget && nt.includes(normTitleTarget)) s += 120;
          if (normArtistTarget && (nt.includes(normArtistTarget) || nc.includes(normArtistTarget))) s += 100;
          if (/\b(official\s*music\s*video|official\s*video|resmi\s*klip|muzik\s*klip|klip)\b/.test(nt)) s += 110;
          if (/\b(netd|vevo|official|records|muzik)\b/.test(nc)) s += 65;
          if (/\b(cover|remix|slowed|reverb|8d|nightcore|lyrics\s*only)\b/.test(nt)) s -= 45;
          return s;
        };
        return calc(b) - calc(a);
      });
  };

  app.post('/api/music/match', async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawTranscript = typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 240) : '';
    const rawContour =
      typeof body.contour === 'string'
        ? body.contour
            .toUpperCase()
            .replace(/[^UDR]/g, '')
            .slice(0, 48)
        : '';

    const cleanTranscript = rawTranscript
      .replace(
        /\b(?:müzik\s*ara|muzik\s*ara|şarkı\s*ara|sarki\s*ara|melodi\s*ara|bu\s*şarkıyı\s*bul|hangi\s*şarkı|tamam)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanTranscript.length < 2 && rawContour.length < 4) {
      res.status(400).json({
        ok: false,
        error: 'Şarkı sözü veya melodi algılanamadı. Lütfen şarkının bir kısmını söyleyin ya da mırıldanın.',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 11000);
    try {
      let matchedArtist = '';
      let matchedTitle = '';
      let matchMethod: 'lyrics' | 'melody' | 'lyrics_and_melody' = 'lyrics';
      let confidence = 0.65;

      // 1. Check built-in Turkish & International song fingerprints first if lyrics or contour match
      if (cleanTranscript.length >= 3) {
        const normLyrics = normalizeTrServer(cleanTranscript);
        const directFp = MELODY_FINGERPRINTS.find((fp) => {
          const tNorm = normalizeTrServer(fp.title);
          const aNorm = normalizeTrServer(fp.artist);
          if (normLyrics.includes(tNorm) || (normLyrics.includes(aNorm) && normLyrics.split(' ').length >= 2)) {
            return true;
          }
          return Boolean(fp.aliases?.some((al) => normLyrics.includes(al)));
        });
        if (directFp) {
          matchedArtist = directFp.artist;
          matchedTitle = directFp.title;
          confidence = 0.92;
        }

        // Query free iTunes Search API (Turkey storefront first, then global fallback) for real lyric/song lookup
        if (!matchedTitle) {
          for (const country of ['TR', 'US']) {
            try {
              const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanTranscript)}&media=music&entity=song&country=${country}&limit=5`;
              const ir = await fetch(itunesUrl, {
                signal: controller.signal,
                headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
              });
              if (ir.ok) {
                const iData = (await ir.json()) as {
                  results?: Array<{ artistName?: string; trackName?: string }>;
                };
                const top = iData.results?.find((r) => r.trackName && r.artistName);
                if (top?.trackName && top?.artistName) {
                  matchedArtist = top.artistName.trim();
                  matchedTitle = top.trackName.trim();
                  confidence = 0.88;
                  break;
                }
              }
            } catch {
              // Non-fatal; fallback to YouTube clip search directly
            }
          }
        }

        matchMethod = rawContour.length >= 4 ? 'lyrics_and_melody' : 'lyrics';
      } else {
        // Pure melody / humming recognition via Parsons contour matching
        let bestFp: MelodyFingerprint | null = null;
        let bestSim = 0;
        for (const fp of MELODY_FINGERPRINTS) {
          const sim = scoreParsonsContour(rawContour, fp.contour);
          if (sim > bestSim) {
            bestSim = sim;
            bestFp = fp;
          }
        }
        if (bestFp && bestSim >= 0.42) {
          matchedArtist = bestFp.artist;
          matchedTitle = bestFp.title;
          matchMethod = 'melody';
          confidence = Number(bestSim.toFixed(2));
        }
      }

      const ytSearchQuery = matchedTitle
        ? `${matchedArtist} ${matchedTitle} official music video klip`.trim()
        : `${cleanTranscript} official music video klip`.trim();

      const ytRaw = await fetchYouTubeSearchItems(ytSearchQuery, true, controller.signal).catch(() => []);
      const rankedClips = scoreMusicClipCandidates(ytRaw, matchedTitle || cleanTranscript, matchedArtist);
      const embeddable = await filterEmbeddableYouTubeItems(rankedClips, controller.signal);

      const safeClips = filterSafeItems(embeddable);
      const chosenVideo: SearchVideo | null = safeClips[0] || null;
      if (!chosenVideo) {
        res.status(404).json({
          ok: false,
          error: 'Bu şarkı veya melodi için oynatılabilir müzik klibi bulunamadı. Birkaç kelime daha söylemeyi deneyin.',
        });
        return;
      }

      res.json({
        ok: true,
        matchedTitle: matchedTitle || chosenVideo.title,
        matchedArtist: matchedArtist || chosenVideo.channel,
        matchMethod,
        confidence,
        video: chosenVideo,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Müzik tanıma servisine şu an ulaşılamıyor.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // ---------------------------------------------------------------------------
  // CloudStream / External Repositories Search & Import
  // ---------------------------------------------------------------------------
  interface RepoProviderEntry {
    id: string;
    name: string;
    internalName?: string;
    url: string;
    siteUrl?: string;
    language?: string;
    tvTypes?: string[];
    description?: string;
    iconUrl?: string;
    status?: number;
  }

  interface RepoCandidateEntry {
    id: string;
    name: string;
    fullName?: string;
    description?: string;
    url: string;
    manifestUrl?: string;
    stars?: number;
    language?: string;
    providerCount?: number;
    kind?: 'cloudstream' | 'github' | 'm3u';
  }

  const CURATED_PUBLIC_REPOS: RepoCandidateEntry[] = [
    {
      id: 'recloudstream/TestPlugins',
      name: 'ReCloudStream TestPlugins',
      fullName: 'recloudstream/TestPlugins',
      description: 'CloudStream resmi örnek eklenti ve sağlayıcı test deposu (repo.json)',
      url: 'https://github.com/recloudstream/TestPlugins',
      manifestUrl: 'https://raw.githubusercontent.com/recloudstream/TestPlugins/master/repo.json',
      language: 'Kotlin',
      kind: 'cloudstream',
    },
    {
      id: 'keyiflerolsun/Kekik-cloudstream',
      name: 'Kekik CloudStream',
      fullName: 'keyiflerolsun/Kekik-cloudstream',
      description: 'Türkçe film, dizi ve anime sağlayıcıları içeren CloudStream eklenti deposu',
      url: 'https://github.com/keyiflerolsun/Kekik-cloudstream',
      manifestUrl: 'https://raw.githubusercontent.com/keyiflerolsun/Kekik-cloudstream/builds/repo.json',
      language: 'Kotlin',
      kind: 'cloudstream',
    },
    {
      id: 'iptv-org/iptv',
      name: 'IPTV-org Açık TV & Sinema',
      fullName: 'iptv-org/iptv',
      description: 'Türkçe ve uluslararası ücretsiz M3U8 canlı TV ve film akış deposu',
      url: 'https://iptv-org.github.io/iptv/countries/tr.m3u',
      manifestUrl: 'https://iptv-org.github.io/iptv/countries/tr.m3u',
      language: 'M3U8',
      kind: 'm3u',
    },
  ];

  const handleRepoSearch = async (rawQuery: string, res: Response) => {
    const query = rawQuery.trim().slice(0, 120);
    const normQ = normalizeTrServer(query);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const candidates: RepoCandidateEntry[] = [];
      const seenUrls = new Set<string>();

      const pushCandidate = (entry: RepoCandidateEntry) => {
        const cleanUrl = entry.url.trim();
        if (!cleanUrl || !isSafeHttpUrl(cleanUrl)) return;
        const key = cleanUrl.toLowerCase();
        if (seenUrls.has(key)) return;
        seenUrls.add(key);
        candidates.push(entry);
      };

      // Filter or seed curated repos first so offline/rate-limited GitHub calls still succeed cleanly
      for (const cur of CURATED_PUBLIC_REPOS) {
        if (!normQ || /cloudstream|repo|dizi|film|turk|turkce|cs3|iptv|sinema/.test(normQ)) {
          pushCandidate(cur);
        } else {
          const hay = normalizeTrServer(`${cur.name} ${cur.description || ''} ${cur.fullName || ''}`);
          if (normQ.split(' ').some((tok) => tok.length >= 2 && hay.includes(tok))) {
            pushCandidate(cur);
          }
        }
      }

      const ghQuery = query
        ? `${query} cloudstream OR cs3 OR repo.json`
        : 'cloudstream repo.json OR cs3';
      try {
        const ghUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
          ghQuery
        )}&sort=stars&order=desc&per_page=8`;
        const ghRes = await fetch(ghUrl, {
          signal: controller.signal,
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'NovaTVStream/1.0',
          },
        });
        if (ghRes.ok) {
          const ghData = (await ghRes.json()) as {
            items?: Array<{
              id?: number;
              name?: string;
              full_name?: string;
              description?: string | null;
              html_url?: string;
              stargazers_count?: number;
              language?: string | null;
              default_branch?: string;
            }>;
          };
          for (const item of ghData.items || []) {
            if (!item.html_url || !item.name || !item.full_name) continue;
            if (!isSafeHttpUrl(item.html_url)) continue;
            pushCandidate({
              id: String(item.full_name),
              name: item.name,
              fullName: item.full_name,
              description: item.description ? stripHtmlTags(item.description).slice(0, 140) : undefined,
              url: item.html_url,
              stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : undefined,
              language: item.language || undefined,
              kind: 'cloudstream',
            });
          }
        }
      } catch {
        // Ignore GitHub rate limit / network blip when curated repos already populated
      }

      res.json({
        ok: true,
        query,
        repos: filterSafeItems(candidates).slice(0, 12),
      });
    } catch {
      res.status(502).json({ ok: false, repos: [], error: 'Repo araması şu an yapılamadı.' });
    } finally {
      clearTimeout(timeout);
    }
  };

  app.get('/api/repos/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    await handleRepoSearch(q, res);
  });

  app.post('/api/repos/search', async (req: Request, res: Response) => {
    const q = typeof req.body?.q === 'string' ? req.body.q : '';
    await handleRepoSearch(q, res);
  });

  const safeFetchBoundedText = async (
    targetUrl: string,
    signal: AbortSignal,
    maxBytes = 1024 * 1024
  ): Promise<{ text: string; finalUrl: string; ok: boolean; status: number }> => {
    const { response, finalUrl } = await safeFetchWithBrowserHeaders(targetUrl, {
      signal,
      accept: 'application/json, text/plain, */*',
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return { text: '', finalUrl, ok: false, status: response.status };
    }
    const reader = response.body?.getReader();
    if (!reader) {
      return { text: '', finalUrl, ok: false, status: 502 };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    return {
      text: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'),
      finalUrl,
      ok: true,
      status: response.status,
    };
  };

  const sanitizeProviderUrl = (candidate: unknown): string | undefined => {
    if (typeof candidate !== 'string') return undefined;
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.length > 512 || !isSafeHttpUrl(trimmed)) return undefined;
    try {
      const u = new URL(trimmed);
      if (isPrivateOrBlockedHost(u.hostname)) return undefined;
      return u.toString();
    } catch {
      return undefined;
    }
  };

  app.post('/api/repos/import', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const customName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 11000);

    try {
      const parsedInput = await assertSafePublicUrl(rawUrl);
      if (isAdultUrl(parsedInput.toString()) || isAdultContent({ name: customName, url: parsedInput.toString() })) {
        res.status(403).json({ ok: false, error: SAFE_SEARCH_BLOCK_MESSAGE });
        return;
      }
      const ghMatch = parsedInput.hostname.toLowerCase().match(/^(?:www\.)?github\.com$/i)
        ? parsedInput.pathname.match(/^\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git|\/.*)?$/)
        : null;

      let repoName = customName || parsedInput.hostname.replace(/^www\./i, '');
      let repoDesc = '';
      let manifestUrl = parsedInput.toString();
      let payloadText = '';
      let githubOwner = ghMatch?.[1] || '';
      let githubRepo = ghMatch?.[2] || '';
      let githubBranch = 'main';

      if (githubOwner && githubRepo) {
        repoName = customName || githubRepo;
        const candidateBranches = ['builds', 'main', 'master'];
        const candidateFiles = ['repo.json', 'plugins.json'];

        outer: for (const br of candidateBranches) {
          for (const file of candidateFiles) {
            const probeUrl = `https://raw.githubusercontent.com/${encodeURIComponent(
              githubOwner
            )}/${encodeURIComponent(githubRepo)}/${br}/${file}`;
            try {
              const r = await safeFetchBoundedText(probeUrl, controller.signal);
              if (r.ok && r.text.trim().startsWith('{') || (r.ok && r.text.trim().startsWith('['))) {
                payloadText = r.text;
                manifestUrl = probeUrl;
                githubBranch = br;
                break outer;
              }
            } catch {
              // Probe next candidate
            }
          }
        }

        if (!payloadText) {
          const apiRepo = await safeFetchBoundedText(
            `https://api.github.com/repos/${encodeURIComponent(githubOwner)}/${encodeURIComponent(githubRepo)}`,
            controller.signal
          ).catch(() => ({ ok: false, text: '', finalUrl: '', status: 404 }));
          if (apiRepo.ok) {
            try {
              const meta = JSON.parse(apiRepo.text) as {
                default_branch?: string;
                description?: string;
                name?: string;
              };
              if (meta.default_branch) githubBranch = meta.default_branch;
              if (meta.description) repoDesc = stripHtmlTags(meta.description).slice(0, 160);
              if (!customName && meta.name) repoName = meta.name;
              for (const file of ['repo.json', 'plugins.json']) {
                const probeUrl = `https://raw.githubusercontent.com/${encodeURIComponent(
                  githubOwner
                )}/${encodeURIComponent(githubRepo)}/${encodeURIComponent(githubBranch)}/${file}`;
                const r = await safeFetchBoundedText(probeUrl, controller.signal).catch(() => ({
                  ok: false,
                  text: '',
                  finalUrl: '',
                  status: 404,
                }));
                if (r.ok && (r.text.trim().startsWith('{') || r.text.trim().startsWith('['))) {
                  payloadText = r.text;
                  manifestUrl = probeUrl;
                  break;
                }
              }
            } catch {
              // Ignore metadata JSON parse error
            }
          }
        }
      } else {
        const fetched = await safeFetchBoundedText(parsedInput.toString(), controller.signal);
        if (!fetched.ok) {
          res.status(502).json({
            ok: false,
            error: `Repo dosyası alınamadı (HTTP ${fetched.status}).`,
          });
          return;
        }
        payloadText = fetched.text;
        manifestUrl = fetched.finalUrl;

        const rawGh = manifestUrl.match(
          /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\//i
        );
        if (rawGh) {
          githubOwner = rawGh[1];
          githubRepo = rawGh[2];
          githubBranch = rawGh[3];
        }
      }

      if (!payloadText.trim()) {
        res.status(404).json({
          ok: false,
          error: 'Bu adreste geçerli bir CloudStream repo.json, plugins.json, JSON veya M3U deposu bulunamadı.',
        });
        return;
      }

      const providers: RepoProviderEntry[] = [];
      const seenProviderKeys = new Set<string>();

      const addProvider = (p: RepoProviderEntry) => {
        if (providers.length >= 40) return;
        const key = `${(p.internalName || p.name).toLowerCase()}|${p.siteUrl || p.url}`;
        if (seenProviderKeys.has(key)) return;
        seenProviderKeys.add(key);
        providers.push(p);
      };

      const trimmedPayload = payloadText.trim();
      if (trimmedPayload.startsWith('#EXTM3U') || /^#EXTINF/im.test(trimmedPayload)) {
        addProvider({
          id: `m3u-${Date.now()}`,
          name: repoName || 'M3U Deposu',
          url: manifestUrl,
          siteUrl: manifestUrl,
          language: 'tr',
          description: 'M3U / M3U8 yayın ve VOD listesi',
        });
      } else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmedPayload);
        } catch {
          res.status(400).json({
            ok: false,
            error: 'Repo içeriği geçerli bir JSON veya M3U formatında değil.',
          });
          return;
        }

        const pluginItemsRaw: Array<Record<string, unknown>> = [];

        if (Array.isArray(parsed)) {
          for (const it of parsed) {
            if (it && typeof it === 'object') pluginItemsRaw.push(it as Record<string, unknown>);
          }
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.name === 'string' && obj.name.trim() && !customName) {
            repoName = stripHtmlTags(obj.name).trim().slice(0, 80);
          }
          if (typeof obj.description === 'string' && obj.description.trim()) {
            repoDesc = stripHtmlTags(obj.description).trim().slice(0, 180);
          }

          // Standard CloudStream repo.json: pluginLists array pointing to plugins.json files
          if (Array.isArray(obj.pluginLists)) {
            const listUrls = obj.pluginLists
              .filter((u): u is string => typeof u === 'string' && isSafeHttpUrl(u.trim()))
              .slice(0, 3);
            const listSettled = await Promise.allSettled(
              listUrls.map((u) => safeFetchBoundedText(u.trim(), controller.signal))
            );
            for (const lr of listSettled) {
              if (lr.status !== 'fulfilled' || !lr.value.ok) continue;
              try {
                const subJson = JSON.parse(lr.value.text) as unknown;
                if (Array.isArray(subJson)) {
                  for (const it of subJson) {
                    if (it && typeof it === 'object') {
                      pluginItemsRaw.push(it as Record<string, unknown>);
                    }
                  }
                }
              } catch {
                // Ignore invalid nested plugin list JSON
              }
            }
          }

          // Custom provider/site lists inside JSON
          for (const key of ['providers', 'sites', 'plugins', 'items']) {
            const arr = obj[key];
            if (Array.isArray(arr)) {
              for (const it of arr) {
                if (it && typeof it === 'object') {
                  pluginItemsRaw.push(it as Record<string, unknown>);
                }
              }
            }
          }
        }

        for (let i = 0; i < pluginItemsRaw.length && providers.length < 40; i++) {
          const it = pluginItemsRaw[i];
          const pName =
            typeof it.name === 'string' && it.name.trim()
              ? stripHtmlTags(it.name).trim().slice(0, 60)
              : typeof it.internalName === 'string'
                ? it.internalName.trim().slice(0, 60)
                : '';
          if (!pName) continue;

          const explicitSite =
            sanitizeProviderUrl(it.siteUrl) ||
            sanitizeProviderUrl(it.mainUrl) ||
            sanitizeProviderUrl(it.baseUrl) ||
            (Array.isArray(it.domains) ? sanitizeProviderUrl(it.domains[0]) : undefined);

          const rawEntryUrl = sanitizeProviderUrl(it.url);
          const safeUrl =
            explicitSite ||
            (rawEntryUrl && !/\.cs3(\?|$)/i.test(rawEntryUrl) ? rawEntryUrl : undefined) ||
            rawEntryUrl;
          if (!safeUrl) continue;

          const safeSiteUrl =
            explicitSite ||
            (rawEntryUrl && !/\.cs3(\?|$)/i.test(rawEntryUrl) ? rawEntryUrl : undefined);

          const iconUrl = sanitizeProviderUrl(it.iconUrl);
          const tvTypes = Array.isArray(it.tvTypes)
            ? it.tvTypes.filter((t): t is string => typeof t === 'string').slice(0, 6)
            : undefined;

          addProvider({
            id: `prov-${i}-${pName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
            name: pName,
            internalName: typeof it.internalName === 'string' ? it.internalName.trim() : undefined,
            url: safeUrl,
            siteUrl: safeSiteUrl,
            language: typeof it.language === 'string' ? it.language.trim() : undefined,
            tvTypes,
            description:
              typeof it.description === 'string'
                ? stripHtmlTags(it.description).trim().slice(0, 120)
                : undefined,
            iconUrl,
            status: typeof it.status === 'number' ? it.status : 1,
          });
        }

        // If CloudStream plugins.json entries only listed .cs3 binaries without siteUrl,
        // inspect GitHub repo Kotlin source files safely via regex to map mainUrl web domains!
        const needsSiteUrls = providers.filter((p) => !p.siteUrl);
        if (githubOwner && githubRepo && needsSiteUrls.length > 0) {
          try {
            const sourceBranches = Array.from(new Set(['main', 'master', githubBranch]));
            let foundTreeBranch = '';
            let treeItems: Array<{ path?: string; type?: string }> = [];

            for (const srcBranch of sourceBranches) {
              const treeUrl = `https://api.github.com/repos/${encodeURIComponent(
                githubOwner
              )}/${encodeURIComponent(githubRepo)}/git/trees/${encodeURIComponent(srcBranch)}?recursive=1`;
              const treeRes = await safeFetchBoundedText(treeUrl, controller.signal, 512 * 1024).catch(
                () => ({ ok: false, text: '', finalUrl: '', status: 404 })
              );
              if (!treeRes.ok) continue;
              const treeJson = JSON.parse(treeRes.text) as {
                tree?: Array<{ path?: string; type?: string }>;
              };
              const kts = (treeJson.tree || []).filter(
                (f) => f.type === 'blob' && typeof f.path === 'string' && /\.kt$/i.test(f.path)
              );
              if (kts.length > 0) {
                foundTreeBranch = srcBranch;
                treeItems = kts;
                break;
              }
            }

            if (foundTreeBranch && treeItems.length > 0) {
              const providerNormSet = new Set(
                needsSiteUrls.flatMap((p) => [
                  normalizeTrServer(p.name),
                  normalizeTrServer(p.internalName || ''),
                ]).filter(Boolean)
              );

              const ktFiles = treeItems
                .filter((f) => {
                  const base = (f.path?.split('/').pop() || '').replace(/\.kt$/i, '');
                  const normBase = normalizeTrServer(base);
                  if (/(?:models|utils|extractor|settings)$/i.test(base)) return false;
                  return (
                    /(?:Provider|Site|Api)$/i.test(base) ||
                    providerNormSet.has(normBase)
                  );
                })
                .slice(0, 10);

              const ktTexts = await Promise.allSettled(
                ktFiles.map((kf) =>
                  safeFetchBoundedText(
                    `https://raw.githubusercontent.com/${encodeURIComponent(
                      githubOwner
                    )}/${encodeURIComponent(githubRepo)}/${encodeURIComponent(foundTreeBranch)}/${kf.path!}`,
                    controller.signal,
                    128 * 1024
                  )
                )
              );

              for (let k = 0; k < ktTexts.length; k++) {
                const ktRes = ktTexts[k];
                if (ktRes.status !== 'fulfilled' || !ktRes.value.ok) continue;
                const code = ktRes.value.text;
                const mainUrlMatch = code.match(
                  /\b(?:override\s+)?var\s+mainUrl\s*=\s*"(https?:\/\/[^"]+)"/i
                );
                const extractedUrl = sanitizeProviderUrl(mainUrlMatch?.[1]);
                if (!extractedUrl) continue;
                const nameMatch = code.match(/\b(?:override\s+)?var\s+name\s*=\s*"([^"]+)"/i);
                const fileName = ktFiles[k].path?.split('/').pop()?.replace(/\.kt$/i, '') || '';
                const targetNorm = normalizeTrServer(nameMatch?.[1] || fileName);
                const targetProvider = providers.find(
                  (p) =>
                    !p.siteUrl &&
                    (normalizeTrServer(p.name) === targetNorm ||
                      normalizeTrServer(p.internalName || '') === targetNorm ||
                      normalizeTrServer(fileName).includes(normalizeTrServer(p.name)))
                );
                if (targetProvider) {
                  targetProvider.siteUrl = extractedUrl;
                }
              }
            }
          } catch {
            // Best-effort Kotlin mainUrl extraction
          }
        }
      }

      res.json({
        ok: true,
        repo: {
          id: `repo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: repoName,
          description: repoDesc || undefined,
          url: parsedInput.toString(),
          manifestUrl,
          enabled: true,
          providers,
          addedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode || 502;
      res.status(code).json({
        ok: false,
        error: (err as Error)?.message || 'Repo içe aktarılırken bağlantı hatası oluştu.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Ensure unknown /api routes return JSON 404 instead of SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API uç noktası bulunamadı.' });
  });

  // Handle malformed JSON bodies cleanly without leaking stack traces
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err.type === 'entity.parse.failed' || err.status === 400) {
      res.status(400).json({ error: 'Geçersiz JSON isteği.' });
      return;
    }
    next(err);
  });

  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`NovaTV Stream listening on http://${HOST}:${PORT}`);
    // Non-blocking startup warm-up for instant 0ms initial load
    void Promise.allSettled([
      runUnifiedSearchCore({
        query: 'türkçe belgesel 4k',
        applyAdblock: true,
        preferTurkishDub: true,
        preferFullFlag: false,
        mode: 'all',
        providerFilter: 'all',
        externalSites: [],
      }),
      runUnifiedSearchCore({
        query: 'türkçe dublaj full film tek parça',
        applyAdblock: true,
        preferTurkishDub: true,
        preferFullFlag: true,
        mode: 'movies',
        providerFilter: 'all',
        externalSites: [],
      }),
    ]);
  });
}

createApp().catch((err) => {
  console.error('Failed to start NovaTV Stream server:', err);
  process.exit(1);
});
