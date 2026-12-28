import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.resolve(process.cwd(), 'downloads');

function extractYouTubeId(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }
    if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
      return null;
    }
    if (parsed.pathname === '/watch') return parsed.searchParams.get('v');
    const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'yilmaztube', assistant: 'local' });
  });

  app.post('/api/download', async (req, res) => {
    const rawFormat = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : '';
    const format: 'mp4' | 'mp3' | 'm4a' =
      rawFormat === 'mp3' ? 'mp3' : rawFormat === 'm4a' || req.body?.mode === 'audio' ? 'm4a' : 'mp4';
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const videoId = extractYouTubeId(rawUrl);
    if (!videoId) {
      res.status(400).json({ ok: false, error: 'YouTube bağlantısı gerekli' });
      return;
    }

    try {
      await execFileAsync('which', ['yt-dlp']);
    } catch {
      res.status(501).json({ ok: false, error: 'yt-dlp kurulu değil' });
      return;
    }

    try {
      const dir = path.resolve(DOWNLOAD_DIR);
      fs.mkdirSync(dir, { recursive: true });
      const url = `https://www.youtube.com/watch?v=${videoId}`;
      const args =
        format === 'mp3'
          ? ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '--no-playlist', '-q', '-o', path.join(dir, '%(id)s.%(ext)s'), '--', url]
          : format === 'm4a'
            ? ['-f', 'bestaudio[ext=m4a]/bestaudio/best', '--no-playlist', '-q', '-o', path.join(dir, '%(id)s.%(ext)s'), '--', url]
            : ['-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best', '--no-playlist', '-q', '-o', path.join(dir, '%(id)s.%(ext)s'), '--', url];
      await execFileAsync('yt-dlp', args, { timeout: 120000 });
      res.json({ ok: true, message: `${format.toUpperCase()} indirildi`, format });
    } catch {
      res.status(500).json({ ok: false, error: 'İndirilemedi' });
    }
  });

  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`YILMAZTUBE listening on http://${HOST}:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start YILMAZTUBE:', err);
  process.exit(1);
});
