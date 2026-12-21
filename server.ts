import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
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

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const SPONSORBLOCK_API_URL = (process.env.SPONSORBLOCK_API_URL || 'https://sponsor.ajay.app').replace(/\/+$/, '');
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.resolve(process.cwd(), 'downloads');

interface SearchVideo {
  id: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
  url: string;
  source: 'youtube';
}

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

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as Record<string, unknown>;
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? (r as Record<string, string>).text : ''))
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

      out.push({
        id: videoId,
        title: extractText(vr.title) || videoId,
        channel: extractText(vr.ownerText) || extractText(vr.longBylineText) || 'YouTube',
        duration: extractText(vr.lengthText) || undefined,
        views: extractText(vr.shortViewCountText) || extractText(vr.viewCountText) || undefined,
        thumbnail: thumbUrl.startsWith('https://') ? thumbUrl : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        source: 'youtube',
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

  // Search YouTube public results & strip ad renderers using the ported stripAdsDeep engine
  app.get('/api/search', async (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const applyAdblock = req.query.adblock !== '0';
    if (!query || query.length > 160) {
      res.status(400).json({ query, results: [], error: 'Geçerli bir arama sorgusu girin.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=tr&gl=TR`;
      const response = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });

      if (!response.ok) {
        res.status(502).json({ query, results: [], error: `Arama servisi HTTP ${response.status} döndürdü.` });
        return;
      }

      const html = await response.text();
      const match =
        html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s) ||
        html.match(/ytInitialData\s*=\s*(\{.+?\});/s);

      if (!match) {
        res.json({ query, results: [], error: 'Arama verisi ayrıştırılamadı.' });
        return;
      }

      const parsed = JSON.parse(match[1]) as unknown;
      const payload = applyAdblock ? stripAdsDeep(parsed) : parsed;
      const results: SearchVideo[] = [];
      collectVideoRenderers(payload, results, new Set<string>());
      res.json({ query, results });
    } catch {
      res.status(502).json({
        query,
        results: [],
        error: 'Canlı arama şu an erişilemiyor. Doğrudan bir YouTube veya MP4 bağlantısı yapıştırabilirsiniz.',
      });
    } finally {
      clearTimeout(timeout);
    }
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
    const mode = req.body?.mode === 'audio' ? 'audio' : 'video';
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
        error: 'yt-dlp bu sunucu ortamında kurulu değil. İndirme özelliği yerel/Android derlemesinde çalışır.',
      });
      return;
    }

    try {
      const resolvedDownloadDir = path.resolve(DOWNLOAD_DIR);
      fs.mkdirSync(resolvedDownloadDir, { recursive: true });
      const fmt =
        mode === 'audio'
          ? 'bestaudio[ext=m4a]/bestaudio/best'
          : 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best';
      await execFileAsync(
        'yt-dlp',
        [
          '-f',
          fmt,
          '--no-playlist',
          '-q',
          '-o',
          path.join(resolvedDownloadDir, '%(id)s.%(ext)s'),
          '--',
          canonicalUrl,
        ],
        { timeout: 120000 }
      );
      res.json({ ok: true, message: 'İndi', mode });
    } catch {
      res.status(500).json({ ok: false, error: 'İndirme sırasında bir hata oluştu.' });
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
  });
}

createApp().catch((err) => {
  console.error('Failed to start NovaTV Stream server:', err);
  process.exit(1);
});
