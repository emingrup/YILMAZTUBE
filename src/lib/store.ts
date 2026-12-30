import { useEffect, useState } from 'react';
import type { EngineSettings, UserAccount, VideoQuality } from '../types';

export interface MediaItem {
  id: string;
  title: string;
  kind: 'video' | 'audio';
  format: string;
  duration: string;
  demo?: boolean;
  accent: string;
  addedAt: string;
  /** Object URL or remote URL for media opened during this session. */
  url?: string;
  youtubeVideoId?: string;
}

export interface PlayerSettings extends EngineSettings {
  speakReplies: boolean;
  showDemoItems: boolean;
  resumePlayback: boolean;
  splashDurationMs: number;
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
  passwordSalt?: string;
  passwordHash?: string;
}

export interface UserMediaData {
  library: MediaItem[];
  favorites: string[];
  history: HistoryEntry[];
}

export type UserMediaDataMap = Record<string, UserMediaData>;

export interface ProfilePassword {
  salt: string;
  hash: string;
}

export const ACCENT_GRADIENTS: string[] = [
  'linear-gradient(135deg, #6e6e73 0%, #2e2e31 55%, #111112 100%)',
  'linear-gradient(135deg, #4c4c50 0%, #262628 55%, #0e0e0f 100%)',
  'linear-gradient(135deg, #7c7c82 0%, #343438 55%, #121213 100%)',
  'linear-gradient(135deg, #59595d 0%, #212123 55%, #0d0d0e 100%)',
  'linear-gradient(135deg, #68686c 0%, #303033 55%, #111112 100%)',
  'linear-gradient(135deg, #525256 0%, #272729 55%, #0f0f10 100%)',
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
  theme: 'red-metal',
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
  splashDurationMs: 2000,
};

export const DEMO_MEDIA: MediaItem[] = [
  {
    id: 'demo-1',
    title: 'YILMAZTUBE Tanıtım Filmi',
    kind: 'video',
    format: '4K · MP4',
    duration: '02:40',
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
    demo: true,
    accent: ACCENT_GRADIENTS[3],
    addedAt: '2026-12-06T10:00:00.000Z',
  },
];

export const DEFAULT_USER: UserProfile = {
  id: 'user-host',
  name: 'Ana Kullanıcı',
  color: '#9a9aa0',
  signedInAt: new Date().toISOString(),
};

export const USER_COLORS = ['#8e8e93', '#a1a1a6', '#6e6e73', '#b4b4b9', '#7c7c82', '#9a9aa0'];

export function loadStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (fallback !== null) {
      if (typeof fallback === 'object') {
        if (
          parsed === null ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed) !== Array.isArray(fallback)
        ) {
          return fallback;
        }
      } else if (typeof parsed !== typeof fallback) {
        return fallback;
      }
    }
    if (
      fallback !== null &&
      typeof fallback === 'object' &&
      !Array.isArray(fallback) &&
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      return { ...(fallback as object), ...(parsed as object) } as T;
    }
    return parsed;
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

export function loadUserMediaData(activeProfileId: string): UserMediaDataMap {
  const emptyData: UserMediaData = { library: [], favorites: [], history: [] };
  if (typeof window === 'undefined') return { [activeProfileId]: emptyData };
  try {
    const stored = window.localStorage.getItem('yilmaztube.v1.userMedia');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as UserMediaDataMap;
      }
    }
    return {
      [activeProfileId]: {
        library: loadStoredArray<MediaItem>('yilmaztube.v1.library', []),
        favorites: loadStoredArray<string>('yilmaztube.v1.favorites', []),
        history: loadStoredArray<HistoryEntry>('yilmaztube.v1.history', []),
      },
    };
  } catch {
    return { [activeProfileId]: emptyData };
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function deriveProfilePasswordHash(
  password: string,
  salt: Uint8Array<ArrayBuffer>
): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Şifre koruması bu tarayıcıda kullanılamıyor.');
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 120_000, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function createProfilePassword(password: string): Promise<ProfilePassword> {
  if (!password.trim()) throw new Error('Şifre boş olamaz.');
  if (!globalThis.crypto?.subtle) {
    throw new Error('Şifre koruması bu tarayıcıda kullanılamıyor.');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  return {
    salt: bytesToHex(salt),
    hash: await deriveProfilePasswordHash(password, salt),
  };
}

export async function verifyProfilePassword(
  password: string,
  saltHex: string,
  expectedHash: string
): Promise<boolean> {
  const actualHash = await deriveProfilePasswordHash(password, hexToBytes(saltHex));
  if (actualHash.length !== expectedHash.length) return false;
  let difference = 0;
  for (let index = 0; index < actualHash.length; index += 1) {
    difference |= actualHash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  }
  return difference === 0;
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
  return loadStored<PlayerSettings>('yilmaztube.v1.settings', DEFAULT_SETTINGS);
}

export function useStoredSettings(): [PlayerSettings, React.Dispatch<React.SetStateAction<PlayerSettings>>] {
  const [settings, setSettings] = useState<PlayerSettings>(loadSettings);
  useEffect(() => {
    try {
      window.localStorage.setItem('yilmaztube.v1.settings', JSON.stringify(settings));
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

