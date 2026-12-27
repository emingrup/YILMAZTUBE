// Ported constants & helpers from NovaTV Stream main.py

export const TV_URL = 'https://www.youtube.com/tv';

export const TV_UA =
  'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36';

export const ADS: readonly string[] = [
  'doubleclick.net',
  'googlesyndication.com',
  'google-analytics.com',
  'googleadservices.com',
  'taboola.com',
  'outbrain.com',
  'criteo.com',
  'adnxs.com',
  'hotjar.com',
  'popads.net',
];

export const AD_PATHS: readonly string[] = [
  '/pagead/',
  '/api/stats/ads',
  '/ptracking',
  '/get_midroll_info',
  '/ad_break',
  '/youtubei/v1/player/ad_break',
  '/pcs/activeview',
];

export const AD_KEYS = new Set<string>([
  'adPlacements',
  'playerAds',
  'adSlots',
  'adBreakHeartbeatParams',
  'adBreakParams',
  'masthead',
  'tvMasthead',
  'adSafetyReason',
  'instreamVideoAdRenderer',
  'actionCompanionAdRenderer',
  'adSlotRenderer',
]);

export const HIDE_MENU_RE =
  /Müzik|Canlı|Oyun|Haberler|Spor|Ayarlar|Music|Live|Gaming|News|Sports|Settings/i;

export const SPONSOR_CATEGORIES = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'preview',
] as const;

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isBlockedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    return (
      ADS.some((domain) => host === domain || host.endsWith(`.${domain}`)) ||
      AD_PATHS.some((adPath) => path.includes(adPath))
    );
  } catch {
    return false;
  }
}

export function stripAdsDeep<T>(obj: T, depth = 0): T {
  if (!obj || typeof obj !== 'object' || depth > 14) return obj;
  if (Array.isArray(obj)) {
    for (let i = obj.length - 1; i >= 0; i--) {
      const item = obj[i] as Record<string, unknown> | null;
      if (
        item &&
        typeof item === 'object' &&
        (item.adSlotRenderer || item.instreamVideoAdRenderer || item.adBreakServiceRenderer)
      ) {
        obj.splice(i, 1);
      } else {
        stripAdsDeep(item, depth + 1);
      }
    }
  } else {
    const rec = obj as Record<string, unknown>;
    for (const key of Object.keys(rec)) {
      if (AD_KEYS.has(key)) {
        delete rec[key];
      } else {
        stripAdsDeep(rec[key], depth + 1);
      }
    }
  }
  return obj;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const isYouTubeHost =
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com');
    if (isYouTubeHost) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      // Support YouTube TV hash routes like /tv#/watch?v=VIDEO_ID
      if (url.hash.includes('v=')) {
        const hashQuery = url.hash.includes('?') ? url.hash.split('?')[1] : url.hash.slice(1);
        const hv = new URLSearchParams(hashQuery).get('v');
        if (hv && /^[a-zA-Z0-9_-]{11}$/.test(hv)) return hv;
      }

      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex(
        (p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v'
      );
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isDirectMediaUrl(input: string): boolean {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    return /\.(mp4|webm|m4v|ogg|mov|m3u8)$/i.test(url.pathname);
  } catch {
    return false;
  }
}
