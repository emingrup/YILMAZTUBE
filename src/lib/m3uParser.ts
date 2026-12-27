import { extractYouTubeVideoId, isSafeHttpUrl } from './tvEngine';
import type { CustomPlaylistItem } from '../types';

function extractAttr(extinfLine: string, attrName: string): string {
  const re = new RegExp(`${attrName}="([^"]*)"`, 'i');
  const m = extinfLine.match(re);
  return m?.[1]?.trim() || '';
}

/**
 * Parses standard M3U / M3U8 playlists (or plain newline URL lists) into playable NovaTV items.
 * Safely validates every stream URL as http/https and auto-detects YouTube vs Direct streams.
 */
export function parseM3uPlaylist(
  rawText: string,
  playlistName = 'Özel Liste',
  maxItems = 400
): CustomPlaylistItem[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const now = new Date().toISOString();
  const out: CustomPlaylistItem[] = [];
  const seen = new Set<string>();

  let pendingTitle = '';
  let pendingGroup = '';
  let pendingLogo = '';

  for (const line of lines) {
    if (out.length >= maxItems) break;

    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.lastIndexOf(',');
      pendingTitle = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : '';
      pendingGroup = extractAttr(line, 'group-title') || 'Genel';
      pendingLogo = extractAttr(line, 'tvg-logo');
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      const grp = line.slice(8).trim();
      if (grp) pendingGroup = grp;
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (!isSafeHttpUrl(line)) {
      pendingTitle = '';
      pendingGroup = '';
      pendingLogo = '';
      continue;
    }

    const ytId = extractYouTubeVideoId(line);
    const source: CustomPlaylistItem['source'] = ytId ? 'youtube' : 'direct';

    const id = ytId || line;
    const dedupeKey = `${source}:${id}`;
    if (seen.has(dedupeKey)) {
      pendingTitle = '';
      pendingGroup = '';
      pendingLogo = '';
      continue;
    }
    seen.add(dedupeKey);

    let fallbackTitle = playlistName;
    try {
      const u = new URL(line);
      fallbackTitle = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname);
    } catch {
      fallbackTitle = line.slice(0, 48);
    }

    const title = pendingTitle || fallbackTitle;
    const safeThumb =
      pendingLogo && isSafeHttpUrl(pendingLogo)
        ? pendingLogo
        : ytId
          ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
          : '/icon.png';

    const provider = source === 'youtube' ? 'YouTube' : playlistName;

    out.push({
      id,
      title,
      channel: pendingGroup || playlistName,
      thumbnail: safeThumb,
      url: line,
      source,
      provider,
      group: pendingGroup || 'Genel',
      playlistName,
      addedAt: now,
    });

    pendingTitle = '';
    pendingGroup = '';
    pendingLogo = '';
  }

  return out;
}
