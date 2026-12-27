import {
  ADS,
  AD_PATHS,
  SPONSOR_CATEGORIES,
  extractYouTubeVideoId,
  isBlockedUrl,
  isSafeHttpUrl,
  stripAdsDeep,
} from './tvEngine';
import type { CatalogItem, ExternalSearchSite, VideoItem } from '../types';

interface NativeHttpResponse {
  ok: boolean;
  status: number;
  finalUrl?: string;
  contentType?: string;
  text?: string;
  error?: string;
}

interface YilmazNativeHttpBridge {
  request(
    requestId: string,
    url: string,
    method: string,
    headersJson: string,
    body: string
  ): void;
}

type BridgeWindow = Window & {
  YilmazNativeHttp?: YilmazNativeHttpBridge;
  __yilmazNativeHttpResolve?: (requestId: string, payload: NativeHttpResponse) => void;
};

let seq = 1;
const pendingRequests = new Map<string, (res: NativeHttpResponse) => void>();
const searchCache = new Map<string, { expiresAt: number; payload: unknown }>();

function getBridgeWindow(): BridgeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as BridgeWindow;
}

export function hasNativeHttpBridge(): boolean {
  const win = getBridgeWindow();
  if (!win?.YilmazNativeHttp) return false;
  try {
    return typeof win.YilmazNativeHttp.request === 'function';
  } catch {
    return false;
  }
}

function nativeFetchText(
  url: string,
  options?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
): Promise<NativeHttpResponse> {
  const win = getBridgeWindow();
  if (!win?.YilmazNativeHttp) {
    return Promise.resolve({ ok: false, status: 0, error: 'Bridge unavailable' });
  }

  const requestId = `req_${Date.now()}_${seq++}`;
  const method = options?.method || 'GET';
  const headersJson = options?.headers ? JSON.stringify(options.headers) : '';
  const body = options?.body || '';
  const timeoutMs = options?.timeoutMs ?? 13000;

  return new Promise<NativeHttpResponse>((resolve) => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      resolve({ ok: false, status: 0, error: 'Request timeout' });
    }, timeoutMs);

    pendingRequests.set(requestId, (payload) => {
      window.clearTimeout(timer);
      resolve(payload);
    });

    try {
      win.YilmazNativeHttp!.request(requestId, url, method, headersJson, body);
    } catch {
      window.clearTimeout(timer);
      pendingRequests.delete(requestId);
      resolve({ ok: false, status: 0, error: 'Bridge call failed' });
    }
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function normalizeTr(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x2F;/gi, '/');
}

function readYtText(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const rec = obj as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) {
    return rec.runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

function collectYouTubeVideos(node: unknown, out: VideoItem[], seen: Set<string>, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 28 || out.length >= 36) return;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectYouTubeVideos(child, out, seen, depth + 1);
      if (out.length >= 36) break;
    }
    return;
  }

  const rec = node as Record<string, unknown>;
  if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
    const vr = rec.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
      const title = readYtText(vr.title).trim();
      const channel =
        readYtText(vr.ownerText).trim() || readYtText(vr.longBylineText).trim() || 'YouTube';
      const duration = readYtText(vr.lengthText).trim() || undefined;
      const views =
        readYtText(vr.shortViewCountText).trim() || readYtText(vr.viewCountText).trim() || undefined;
      const thumbs = (vr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
      const rawThumb =
        Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url || '' : '';
      const thumbnail =
        rawThumb && rawThumb.startsWith('https://')
          ? rawThumb
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      if (title) {
        seen.add(videoId);
        const normT = normalizeTr(title);
        out.push({
          id: videoId,
          title,
          channel,
          duration,
          views,
          thumbnail,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          source: 'youtube',
          provider: 'YouTube',
          isFullLength: /\b(full|tam bolum|tek parca)\b/.test(normT),
          isTurkishDubbed: /\b(turkce dublaj|dublaj|yerli|turkce)\b/.test(normT),
        });
      }
    }
    return;
  }

  for (const key of Object.keys(rec)) {
    if (key === 'responseContext' || key === 'trackingParams') continue;
    collectYouTubeVideos(rec[key], out, seen, depth + 1);
    if (out.length >= 36) break;
  }
}

async function searchYouTubeNative(query: string, applyAdblock: boolean): Promise<VideoItem[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=tr&gl=TR`;
  const r = await nativeFetchText(url);
  if (!r.ok || !r.text) return [];
  const match =
    r.text.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s) ||
    r.text.match(/ytInitialData\s*=\s*(\{.+?\});/s);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    const cleaned = applyAdblock ? stripAdsDeep(parsed) : parsed;
    const results: VideoItem[] = [];
    collectYouTubeVideos(cleaned, results, new Set<string>());
    return results;
  } catch {
    return [];
  }
}

function buildSiteSearchUrl(template: string, query: string): string | null {
  const trimmed = template.trim();
  if (!trimmed) return null;
  if (/\{query\}|%s/i.test(trimmed)) {
    const replaced = trimmed.replace(/\{query\}|%s/gi, encodeURIComponent(query));
    return isSafeHttpUrl(replaced) ? replaced : null;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (/\.(json|m3u8?|txt)$/i.test(u.pathname)) return u.toString();
    u.searchParams.set('s', query);
    return u.toString();
  } catch {
    return null;
  }
}

async function searchExternalSitesNative(
  query: string,
  sites: ExternalSearchSite[]
): Promise<VideoItem[]> {
  const normTokens = normalizeTr(query)
    .split(' ')
    .filter((t) => t.length >= 2);
  const out: VideoItem[] = [];
  const activeSites = sites.filter((s) => s.enabled && s.url).slice(0, 16);

  const settled = await Promise.allSettled(
    activeSites.map(async (site): Promise<VideoItem[]> => {
      const targetUrl = buildSiteSearchUrl(site.url, query);
      if (!targetUrl) return [];
      const r = await nativeFetchText(targetUrl, { timeoutMs: 8000 });
      if (!r.ok || !r.text) return [];
      const label = site.name || 'Repo';

      // Direct M3U / M3U8 listing match
      if (r.text.includes('#EXTINF')) {
        const lines = r.text.split(/\r?\n/);
        const hits: VideoItem[] = [];
        for (let i = 0; i < lines.length && hits.length < 6; i++) {
          const line = lines[i].trim();
          if (!line.startsWith('#EXTINF')) continue;
          const title = line.split(',').slice(1).join(',').trim() || label;
          const logo = line.match(/tvg-logo=["']([^"']+)["']/i)?.[1];
          const next = (lines[i + 1] || '').trim();
          if (!next || next.startsWith('#') || !isSafeHttpUrl(next)) continue;
          const normT = normalizeTr(title);
          if (normTokens.length === 0 || normTokens.some((tok) => normT.includes(tok))) {
            hits.push({
              id: next,
              title,
              channel: label,
              thumbnail: logo && isSafeHttpUrl(logo) ? logo : '/icon.png',
              url: next,
              source: 'direct',
              provider: `Repo · ${label}`,
              isFullLength: true,
              isRepo: true,
              repoName: label,
              streamType: /\.m3u8(\?|$)/i.test(next) ? 'hls' : 'mp4',
            });
          }
        }
        return hits;
      }

      // HTML search results extraction
      const hits: VideoItem[] = [];
      const seen = new Set<string>();
      const anchorRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{1,180}?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = anchorRe.exec(r.text)) !== null && hits.length < 6) {
        try {
          const abs = new URL(m[1], r.finalUrl || targetUrl).toString();
          if (!isSafeHttpUrl(abs) || seen.has(abs)) continue;
          const text = decodeHtml(stripHtmlTags(m[2]));
          if (text.length < 4 || text.length > 140) continue;
          const normT = normalizeTr(text);
          if (normTokens.length > 0 && !normTokens.some((tok) => normT.includes(tok))) continue;
          seen.add(abs);
          hits.push({
            id: abs,
            title: text,
            channel: label,
            thumbnail: '/icon.png',
            url: abs,
            source: 'direct',
            provider: `Repo · ${label}`,
            isFullLength: true,
            isExternalSite: true,
            isRepo: true,
            repoName: label,
            requiresExtract: !/\.(m3u8|mp4|webm)(\?|$)/i.test(abs),
            streamType: /\.m3u8(\?|$)/i.test(abs)
              ? 'hls'
              : /\.(mp4|webm)(\?|$)/i.test(abs)
                ? 'mp4'
                : undefined,
          });
        } catch {
          // Skip invalid href
        }
      }
      return hits;
    })
  );

  for (const s of settled) {
    if (s.status === 'fulfilled') out.push(...s.value);
  }
  return out;
}

async function handleStandaloneSearch(
  url: URL,
  method: string,
  rawBody?: string
): Promise<Response> {
  let query = (url.searchParams.get('q') || '').trim();
  let applyAdblock = url.searchParams.get('adblock') !== '0';
  let mode = url.searchParams.get('mode') || 'all';
  let provider = url.searchParams.get('provider') || 'all';
  let preferTurkishDub = url.searchParams.get('dub') !== '0';
  let externalSites: ExternalSearchSite[] = [];

  if (method === 'POST' && rawBody) {
    try {
      const b = JSON.parse(rawBody) as Record<string, unknown>;
      if (typeof b.q === 'string') query = b.q.trim();
      if (b.adblock === false || b.adblock === '0') applyAdblock = false;
      if (b.dub === false || b.dub === '0') preferTurkishDub = false;
      if (typeof b.mode === 'string') mode = b.mode;
      if (typeof b.provider === 'string') provider = b.provider;
      if (Array.isArray(b.externalSites)) {
        externalSites = b.externalSites
          .filter((s): s is ExternalSearchSite => Boolean(s && typeof s === 'object' && typeof (s as ExternalSearchSite).url === 'string'))
          .slice(0, 48);
      }
    } catch {
      return jsonResponse({ query, results: [], error: 'Geçersiz arama isteği.' }, 400);
    }
  }

  if (!query) {
    return jsonResponse({ query, results: [], error: 'Geçerli bir arama sorgusu girin.' }, 400);
  }

  const cacheKey = `${provider}|${mode}|${preferTurkishDub ? 1 : 0}|${normalizeTr(query)}|${externalSites.map((s) => s.url).join(',')}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return jsonResponse(cached.payload);
  }

  const normQ = normalizeTr(query);
  const ytQuery =
    mode === 'movies' && !/dublaj|turkce|film/.test(normQ)
      ? `${query} türkçe dublaj full film`
      : mode === 'series' && !/bolum|sezon/.test(normQ)
        ? `${query} full bölüm`
        : query;

  let results: VideoItem[] = [];
  if (provider === 'non_youtube' || provider === 'external_sites') {
    results = await searchExternalSitesNative(query, externalSites);
  } else if (provider === 'youtube') {
    results = await searchYouTubeNative(ytQuery, applyAdblock);
  } else {
    results = await searchYouTubeNative(ytQuery, applyAdblock);
    if (results.length === 0 && externalSites.length > 0) {
      results = await searchExternalSitesNative(query, externalSites);
    }
  }

  const payload = {
    query,
    resolvedQuery: query,
    mode,
    provider,
    results,
  };
  searchCache.set(cacheKey, { expiresAt: Date.now() + 4 * 60 * 1000, payload });
  if (searchCache.size > 120) {
    const oldest = searchCache.keys().next().value;
    if (oldest) searchCache.delete(oldest);
  }
  return jsonResponse(payload);
}

async function handleCatalogSearch(url: URL): Promise<Response> {
  const query = (url.searchParams.get('q') || '').trim();
  const type = url.searchParams.get('type') || 'all';
  if (!query) return jsonResponse({ query, items: [] });

  const tasks: Array<Promise<CatalogItem[]>> = [];
  if (type === 'all' || type === 'series') {
    tasks.push(
      (async () => {
        const r = await nativeFetchText(
          `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`,
          { timeoutMs: 8000 }
        );
        if (!r.ok || !r.text) return [];
        const raw = JSON.parse(r.text) as Array<{
          show?: {
            id?: number;
            name?: string;
            premiered?: string;
            rating?: { average?: number };
            language?: string;
            genres?: string[];
            summary?: string;
            image?: { medium?: string; original?: string };
            officialSite?: string;
            url?: string;
          };
        }>;
        return (raw || [])
          .filter((row) => row.show && typeof row.show.id === 'number' && row.show.name)
          .slice(0, 12)
          .map((row): CatalogItem => {
            const s = row.show!;
            const poster = s.image?.medium || s.image?.original || '/icon.png';
            return {
              id: `tvmaze-${s.id}`,
              type: 'series',
              title: s.name!,
              year: s.premiered?.slice(0, 4),
              rating: typeof s.rating?.average === 'number' ? s.rating.average.toFixed(1) : undefined,
              language: s.language,
              genres: Array.isArray(s.genres) ? s.genres.slice(0, 3) : [],
              summary: s.summary ? stripHtmlTags(s.summary).slice(0, 260) : undefined,
              poster: poster.startsWith('https://') ? poster : '/icon.png',
              sourceDb: 'tvmaze',
              officialUrl: s.officialSite || s.url,
              tvmazeId: s.id,
            };
          });
      })()
    );
  }

  if (type === 'all' || type === 'movies') {
    tasks.push(
      (async () => {
        const r = await nativeFetchText(
          `https://tr.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
            `${query} film`
          )}&gsrlimit=6&prop=pageimages|extracts&exintro=1&explaintext=1&exchars=240&piprop=thumbnail&pithumbsize=400&format=json`,
          { timeoutMs: 8000 }
        );
        if (!r.ok || !r.text) return [];
        const data = JSON.parse(r.text) as {
          query?: {
            pages?: Record<
              string,
              { pageid?: number; title?: string; extract?: string; thumbnail?: { source?: string } }
            >;
          };
        };
        return Object.values(data.query?.pages || {})
          .filter((p) => Boolean(p.title))
          .map((p): CatalogItem => {
            const extract = (p.extract || '').trim();
            return {
              id: `wiki-${p.pageid ?? p.title}`,
              type: 'movie',
              title: p.title!,
              year: extract.match(/\b(19\d{2}|20\d{2})\b/)?.[1],
              genres: ['Film / Ansiklopedi'],
              summary: extract || undefined,
              poster:
                p.thumbnail?.source && p.thumbnail.source.startsWith('https://')
                  ? p.thumbnail.source
                  : '/icon.png',
              sourceDb: 'wikipedia',
              officialUrl: `https://tr.wikipedia.org/wiki/${encodeURIComponent(
                p.title!.replace(/\s+/g, '_')
              )}`,
            };
          });
      })()
    );
  }

  const settled = await Promise.allSettled(tasks);
  const items: CatalogItem[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') items.push(...s.value);
  }
  return jsonResponse({ query, items });
}

async function handleCatalogEpisodes(url: URL): Promise<Response> {
  const showId = Number(url.searchParams.get('showId'));
  if (!Number.isInteger(showId) || showId <= 0) {
    return jsonResponse({ episodes: [] }, 400);
  }
  const r = await nativeFetchText(`https://api.tvmaze.com/shows/${showId}/episodes`, {
    timeoutMs: 9000,
  });
  if (!r.ok || !r.text) return jsonResponse({ showId, episodes: [] });
  try {
    const raw = JSON.parse(r.text) as Array<{
      id?: number;
      season?: number;
      number?: number;
      name?: string;
      airdate?: string;
      runtime?: number;
      summary?: string;
      image?: { medium?: string };
    }>;
    const episodes = (Array.isArray(raw) ? raw : [])
      .filter((ep) => typeof ep.id === 'number' && typeof ep.season === 'number' && typeof ep.number === 'number')
      .slice(0, 300)
      .map((ep) => ({
        id: ep.id!,
        season: ep.season!,
        number: ep.number!,
        name: ep.name || `${ep.number}. Bölüm`,
        airdate: ep.airdate,
        runtime: ep.runtime,
        summary: ep.summary ? stripHtmlTags(ep.summary).slice(0, 180) : undefined,
        image: ep.image?.medium?.startsWith('https://') ? ep.image.medium : undefined,
      }));
    return jsonResponse({ showId, episodes });
  } catch {
    return jsonResponse({ showId, episodes: [] });
  }
}

async function handleOembed(url: URL): Promise<Response> {
  const raw = (url.searchParams.get('url') || '').trim();
  const videoId = extractYouTubeVideoId(raw);
  if (!videoId) return jsonResponse({ error: 'Geçerli bir YouTube bağlantısı girin.' }, 400);
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallback = {
    id: videoId,
    title: `YouTube Video (${videoId})`,
    channel: 'YouTube',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: canonicalUrl,
    source: 'youtube',
  };
  const r = await nativeFetchText(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
    { timeoutMs: 6000 }
  );
  if (!r.ok || !r.text) return jsonResponse(fallback);
  try {
    const data = JSON.parse(r.text) as { title?: string; author_name?: string; thumbnail_url?: string };
    return jsonResponse({
      ...fallback,
      title: data.title || fallback.title,
      channel: data.author_name || fallback.channel,
      thumbnail:
        data.thumbnail_url && data.thumbnail_url.startsWith('https://')
          ? data.thumbnail_url
          : fallback.thumbnail,
    });
  } catch {
    return jsonResponse(fallback);
  }
}

async function handleSponsorBlock(url: URL): Promise<Response> {
  const videoId = (url.searchParams.get('videoId') || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return jsonResponse({ videoId, segments: [] }, 400);
  const cats = encodeURIComponent(JSON.stringify(SPONSOR_CATEGORIES));
  const r = await nativeFetchText(
    `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${cats}`,
    { timeoutMs: 5000 }
  );
  if (!r.ok || !r.text) return jsonResponse({ videoId, segments: [] });
  try {
    const raw = JSON.parse(r.text) as Array<{ segment?: [number, number]; category?: string }>;
    const segments = (Array.isArray(raw) ? raw : [])
      .filter((x) => Array.isArray(x.segment) && x.segment.length === 2)
      .map((x) => ({
        start: Number(x.segment![0]),
        end: Number(x.segment![1]),
        category: String(x.category || 'sponsor'),
      }))
      .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
    return jsonResponse({ videoId, segments });
  } catch {
    return jsonResponse({ videoId, segments: [] });
  }
}

async function handleExtractStream(rawBody?: string): Promise<Response> {
  let target = '';
  try {
    target = String((JSON.parse(rawBody || '{}') as { url?: string }).url || '').trim();
  } catch {
    return jsonResponse({ error: 'Geçersiz istek.' }, 400);
  }
  if (!isSafeHttpUrl(target)) return jsonResponse({ error: 'Geçersiz URL.' }, 400);
  if (/\.(m3u8|mp4|webm|m4v)(\?|$)/i.test(target)) {
    return jsonResponse({
      ok: true,
      streamUrl: target,
      streamType: /\.m3u8(\?|$)/i.test(target) ? 'hls' : 'mp4',
      referer: new URL(target).origin,
    });
  }
  const ytId = extractYouTubeVideoId(target);
  if (ytId) {
    return jsonResponse({ ok: false, youtubeId: ytId, streamType: 'youtube', error: 'YouTube bağlantısı doğrudan açılmalı.' });
  }
  const r = await nativeFetchText(target, { timeoutMs: 10000 });
  if (!r.ok || !r.text) {
    return jsonResponse({ ok: false, error: 'Sayfa akışı alınamadı.' }, 502);
  }
  const html = r.text;
  const m3u8 = html.match(/https?:\/\/[^"'\\\s]+\.m3u8(?:\?[^"'\\\s]*)?/i)?.[0];
  if (m3u8 && isSafeHttpUrl(m3u8)) {
    return jsonResponse({
      ok: true,
      streamUrl: m3u8.replace(/\\/g, ''),
      streamType: 'hls',
      referer: new URL(r.finalUrl || target).origin,
    });
  }
  const mp4 = html.match(/https?:\/\/[^"'\\\s]+\.mp4(?:\?[^"'\\\s]*)?/i)?.[0];
  if (mp4 && isSafeHttpUrl(mp4)) {
    return jsonResponse({
      ok: true,
      streamUrl: mp4.replace(/\\/g, ''),
      streamType: 'mp4',
      referer: new URL(r.finalUrl || target).origin,
    });
  }
  return jsonResponse({ ok: false, error: 'Bu sayfada doğrudan oynatılabilir video akışı bulunamadı.' }, 404);
}

async function handleReposSearch(url: URL, method: string, rawBody?: string): Promise<Response> {
  let q = (url.searchParams.get('q') || '').trim();
  if (method === 'POST' && rawBody) {
    try {
      q = String((JSON.parse(rawBody) as { q?: string }).q || '').trim();
    } catch {
      // Ignore
    }
  }
  const ghQuery = q ? `${q} cloudstream OR repo.json OR plugins.json` : 'cloudstream turkish repo';
  const r = await nativeFetchText(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(ghQuery)}&sort=stars&order=desc&per_page=10`,
    {
      timeoutMs: 9000,
      headers: { Accept: 'application/vnd.github+json' },
    }
  );
  if (!r.ok || !r.text) return jsonResponse({ query: q, repos: [] });
  try {
    const data = JSON.parse(r.text) as {
      items?: Array<{
        id?: number;
        name?: string;
        full_name?: string;
        description?: string;
        html_url?: string;
        stargazers_count?: number;
        language?: string;
      }>;
    };
    const repos = (data.items || [])
      .filter((it) => Boolean(it.html_url))
      .map((it) => ({
        id: String(it.id || it.full_name || it.name),
        name: it.name || it.full_name || 'Repo',
        fullName: it.full_name,
        description: it.description || '',
        url: it.html_url!,
        stars: it.stargazers_count || 0,
        language: it.language || undefined,
        kind: 'cloudstream',
      }));
    return jsonResponse({ ok: true, query: q, repos });
  } catch {
    return jsonResponse({ query: q, repos: [] });
  }
}

async function handleReposImport(rawBody?: string): Promise<Response> {
  let rawUrl = '';
  let customName = '';
  try {
    const parsed = JSON.parse(rawBody || '{}') as { url?: string; name?: string };
    rawUrl = String(parsed.url || '').trim();
    customName = String(parsed.name || '').trim();
  } catch {
    return jsonResponse({ error: 'Geçersiz istek.' }, 400);
  }
  if (!isSafeHttpUrl(rawUrl)) return jsonResponse({ error: 'Geçerli bir repo URL girin.' }, 400);

  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return jsonResponse({ error: 'Geçerli bir repo URL girin.' }, 400);
  }

  let payloadText = '';
  let manifestUrl = u.toString();
  let repoName = customName || u.hostname.replace(/^www\./i, '');
  let repoDesc = '';

  const ghMatch = /^(?:www\.)?github\.com$/i.test(u.hostname)
    ? u.pathname.match(/^\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git|\/.*)?$/)
    : null;

  if (ghMatch) {
    repoName = customName || ghMatch[2];
    outer: for (const br of ['builds', 'main', 'master']) {
      for (const file of ['repo.json', 'plugins.json']) {
        const probe = `https://raw.githubusercontent.com/${encodeURIComponent(ghMatch[1])}/${encodeURIComponent(ghMatch[2])}/${br}/${file}`;
        const r = await nativeFetchText(probe, { timeoutMs: 8000 });
        if (r.ok && r.text && (r.text.trim().startsWith('{') || r.text.trim().startsWith('['))) {
          payloadText = r.text;
          manifestUrl = probe;
          break outer;
        }
      }
    }
  } else {
    const r = await nativeFetchText(u.toString(), { timeoutMs: 9000 });
    if (r.ok && r.text) payloadText = r.text;
  }

  const providers: Array<{
    id: string;
    name: string;
    url: string;
    siteUrl?: string;
    language?: string;
    description?: string;
  }> = [];

  if (payloadText) {
    try {
      const json = JSON.parse(payloadText) as Record<string, unknown> | Array<Record<string, unknown>>;
      if (!Array.isArray(json) && typeof json.name === 'string' && !customName) {
        repoName = json.name;
      }
      if (!Array.isArray(json) && typeof json.description === 'string') {
        repoDesc = json.description;
      }
      const list = Array.isArray(json)
        ? json
        : Array.isArray(json.pluginLists)
          ? []
          : Array.isArray(json.plugins)
            ? (json.plugins as Array<Record<string, unknown>>)
            : [];
      for (const item of list.slice(0, 60)) {
        const pName = String(item.name || item.internalName || '').trim();
        const pUrl = String(item.url || item.siteUrl || manifestUrl).trim();
        if (pName && isSafeHttpUrl(pUrl)) {
          providers.push({
            id: `${repoName}-${providers.length + 1}`,
            name: pName,
            url: pUrl,
            siteUrl: typeof item.siteUrl === 'string' && isSafeHttpUrl(item.siteUrl) ? item.siteUrl : undefined,
            language: typeof item.language === 'string' ? item.language : undefined,
            description: typeof item.description === 'string' ? item.description : undefined,
          });
        }
      }
    } catch {
      // Non-JSON repo URL — register directly as searchable repo source
    }
  }

  return jsonResponse({
    ok: true,
    repo: {
      id: `repo-${Date.now()}`,
      name: repoName,
      description: repoDesc,
      url: rawUrl,
      manifestUrl,
      enabled: true,
      providers:
        providers.length > 0
          ? providers
          : [{ id: `src-${Date.now()}`, name: repoName, url: manifestUrl }],
      addedAt: new Date().toISOString(),
    },
  });
}

async function handlePlaylistImport(rawBody?: string): Promise<Response> {
  let rawUrl = '';
  try {
    rawUrl = String((JSON.parse(rawBody || '{}') as { url?: string }).url || '').trim();
  } catch {
    return jsonResponse({ error: 'Geçersiz istek.' }, 400);
  }
  if (!isSafeHttpUrl(rawUrl)) return jsonResponse({ error: 'Geçerli bir M3U/URL girin.' }, 400);
  const r = await nativeFetchText(rawUrl, { timeoutMs: 10000 });
  if (!r.ok || !r.text) {
    return jsonResponse({ ok: false, error: 'M3U bağlantısına şu an ulaşılamıyor.' }, 502);
  }
  return jsonResponse({ ok: true, url: r.finalUrl || rawUrl, content: r.text });
}

async function handleMusicMatch(rawBody?: string): Promise<Response> {
  let query = '';
  try {
    const b = JSON.parse(rawBody || '{}') as { transcript?: string; query?: string };
    query = String(b.transcript || b.query || '').trim();
  } catch {
    return jsonResponse({ ok: false, error: 'Geçersiz istek.' }, 400);
  }
  if (!query) {
    return jsonResponse({ ok: false, error: 'Şarkı adı veya sözü algılanamadı.' }, 400);
  }
  const results = await searchYouTubeNative(`${query} official music video`, true);
  const top = results[0];
  if (!top) {
    return jsonResponse({ ok: false, error: 'Eşleşen müzik klibi bulunamadı.' }, 404);
  }
  return jsonResponse({
    ok: true,
    matchedTitle: top.title,
    matchedArtist: top.channel,
    matchMethod: 'lyrics',
    video: top,
    matches: results.slice(0, 6),
  });
}

async function routeStandaloneApi(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const parsed = new URL(urlStr, 'https://appassets.androidplatform.net');
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const body =
    typeof init?.body === 'string'
      ? init.body
      : input instanceof Request && method === 'POST'
        ? await input.clone().text().catch(() => '')
        : undefined;

  const p = parsed.pathname;
  if (p === '/api/search') return handleStandaloneSearch(parsed, method, body);
  if (p === '/api/catalog/search') return handleCatalogSearch(parsed);
  if (p === '/api/catalog/episodes') return handleCatalogEpisodes(parsed);
  if (p === '/api/oembed') return handleOembed(parsed);
  if (p === '/api/sponsorblock') return handleSponsorBlock(parsed);
  if (p === '/api/extract-stream') return handleExtractStream(body);
  if (p === '/api/repos/search') return handleReposSearch(parsed, method, body);
  if (p === '/api/repos/import') return handleReposImport(body);
  if (p === '/api/playlist/import') return handlePlaylistImport(body);
  if (p === '/api/music/match') return handleMusicMatch(body);
  if (p === '/api/rules') {
    return jsonResponse({
      ads: ADS,
      adPaths: AD_PATHS,
      sponsorCategories: SPONSOR_CATEGORIES,
    });
  }
  if (p === '/api/rules/check') {
    let checkUrl = '';
    try {
      checkUrl = String((JSON.parse(body || '{}') as { url?: string }).url || '');
    } catch {
      // Ignore
    }
    return jsonResponse({
      url: checkUrl,
      blocked: isBlockedUrl(checkUrl),
    });
  }
  if (p === '/api/download') {
    return jsonResponse(
      { ok: false, error: 'İndirme özelliği masaüstü Linux sürümünde desteklenir.' },
      501
    );
  }
  return jsonResponse({ error: 'API bulunamadı.' }, 404);
}

export function installAndroidStandaloneApi(): void {
  const win = getBridgeWindow();
  if (!win || !hasNativeHttpBridge()) return;

  win.__yilmazNativeHttpResolve = (requestId: string, payload: NativeHttpResponse) => {
    const fn = pendingRequests.get(requestId);
    if (!fn) return;
    pendingRequests.delete(requestId);
    fn(payload);
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const isLocalApi =
      raw.startsWith('/api/') ||
      raw.startsWith('https://appassets.androidplatform.net/api/');

    if (!isLocalApi) {
      return originalFetch(input, init);
    }

    return routeStandaloneApi(input, init).catch(() =>
      jsonResponse({ error: 'Ağ bağlantısı şu an kurulamadı.' }, 502)
    );
  };
}
