import { useEffect, useState } from 'react';
import type { EngineSettings, UserAccount, VideoQuality } from '../types';

export interface MediaItem {
  id: string;
  title: string;
  kind: 'video' | 'audio';
  format: string;
  duration: string;
  description?: string;
  demo?: boolean;
  accent: string;
  addedAt: string;
  /** Object URL or remote URL for media opened during this session. */
  url?: string;
}

export interface PlayerSettings extends EngineSettings {
  speakReplies: boolean;
  showDemoItems: boolean;
  resumePlayback: boolean;
}

export interface HistoryEntry {
  id: string;
  itemId: string;
  title: string;
  kind: 'video' | 'audio';
  format: string;
  watchedAt: number;
}

export interface UserProfile extends UserAccount {
  id: string;
  color: string;
  active?: boolean;
}

export const ACCENT_GRADIENTS: string[] = [
  'linear-gradient(135deg, #ff453a 0%, #7f1d1d 55%, #1c1c1e 100%)',
  'linear-gradient(135deg, #0a84ff 0%, #1e3a8a 55%, #101014 100%)',
  'linear-gradient(135deg, #bf5af2 0%, #4c1d95 55%, #101014 100%)',
  'linear-gradient(135deg, #30d158 0%, #14532d 55%, #101014 100%)',
  'linear-gradient(135deg, #ff9f0a 0%, #7c2d12 55%, #101014 100%)',
  'linear-gradient(135deg, #64d2ff 0%, #0e7490 55%, #101014 100%)',
];

export function pickAccent(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return ACCENT_GRADIENTS[hash % ACCENT_GRADIENTS.length];
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  adblockEnabled: true,
  audioGuardEnabled: true,
  nonStopEnabled: false,
  fasterWebEnabled: true,
  sponsorBlockEnabled: true,
  menuLockEnabled: false,
  wakeWordEnabled: false,
  wakeWord: 'Hey',
  assistantWindowEnabled: true,
  tvAutoFullscreenEnabled: true,
  turkishDubbedEnabled: false,
  subtitlesDisabled: false,
  voiceStyle: 'turkce_kadin',
  preferredQuality: 'hd1080',
  downloadFormat: 'mp4',
  downloadMode: 'video',
  speakReplies: true,
  showDemoItems: true,
  resumePlayback: true,
};

export const DEMO_MEDIA: MediaItem[] = [
  {
    id: 'demo-1',
    title: 'NovaTV Tanıtım Filmi',
    kind: 'video',
    format: '4K · MP4',
    duration: '02:40',
    description: 'Yeni çoklu medya oynatıcının arayüz turu.',
    demo: true,
    accent: ACCENT_GRADIENTS[0],
    addedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'demo-2',
    title: 'Gece Sürüşü',
    kind: 'video',
    format: '1080p · WebM',
    duration: '08:15',
    description: 'Şehir ışıklarıyla sakin bir yolculuk.',
    demo: true,
    accent: ACCENT_GRADIENTS[1],
    addedAt: '2026-12-02T10:00:00.000Z',
  },
  {
    id: 'demo-3',
    title: 'Odak Müzikleri',
    kind: 'audio',
    format: 'FLAC · 24-bit',
    duration: '32:10',
    description: 'Çalışırken dinlemek için enstrümantal set.',
    demo: true,
    accent: ACCENT_GRADIENTS[2],
    addedAt: '2026-12-03T10:00:00.000Z',
  },
  {
    id: 'demo-4',
    title: 'Anadolu: Işık ve Taş',
    kind: 'video',
    format: '4K · MKV',
    duration: '14:52',
    description: 'Taş sokaklar ve gün batımı üzerine kısa belgesel.',
    demo: true,
    accent: ACCENT_GRADIENTS[4],
    addedAt: '2026-12-04T10:00:00.000Z',
  },
  {
    id: 'demo-5',
    title: 'Lo-fi Çalışma Odası',
    kind: 'audio',
    format: 'MP3 · 320 kbps',
    duration: '21:04',
    description: 'Yumuşak ritimlerle sakin bir oda.',
    demo: true,
    accent: ACCENT_GRADIENTS[5],
    addedAt: '2026-12-05T10:00:00.000Z',
  },
  {
    id: 'demo-6',
    title: 'Aile Albümü',
    kind: 'video',
    format: '1080p · MOV',
    duration: '05:30',
    description: 'Tatil anılarından kısa bir seçki.',
    demo: true,
    accent: ACCENT_GRADIENTS[3],
    addedAt: '2026-12-06T10:00:00.000Z',
  },
];

export const DEFAULT_USER: UserProfile = {
  id: 'user-host',
  name: 'Ana Kullanıcı',
  color: '#0a84ff',
  signedInAt: new Date().toISOString(),
};

export const USER_COLORS = ['#0a84ff', '#bf5af2', '#ff453a', '#30d158', '#ff9f0a', '#64d2ff'];

export function loadStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...(fallback as object), ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

export function loadStoredArray<T>(key: string, fallback: T[]): T[] {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function usePersistentState<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => loadStored(key, initial));
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota and private-mode storage errors
    }
  }, [key, value]);
  return [value, setValue];
}

export function usePersistentArray<T>(key: string, initial: T[]): [T[], React.Dispatch<React.SetStateAction<T[]>>] {
  const [value, setValue] = useState<T[]>(() => loadStoredArray(key, initial));
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota and private-mode storage errors
    }
  }, [key, value]);
  return [value, setValue];
}

export function useClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function loadSettings(): PlayerSettings {
  return loadStored<PlayerSettings>('novatv.player.v2.settings', DEFAULT_SETTINGS);
}

export function useStoredSettings(): [PlayerSettings, React.Dispatch<React.SetStateAction<PlayerSettings>>] {
  const [settings, setSettings] = useState<PlayerSettings>(loadSettings);
  useEffect(() => {
    try {
      window.localStorage.setItem('novatv.player.v2.settings', JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);
  return [settings, setSettings];
}

export function qualityLabel(q: VideoQuality): string {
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

