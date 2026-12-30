import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, ChevronDown, Clock3, LockKeyhole, Mic, Users as UsersIcon } from 'lucide-react';
import type {
  AssistantCommandResponse,
  AssistantMessage,
  DownloadFormat,
  PendingAgentIntent,
  SidebarSection,
  VideoItem,
} from './types';
import type { AgentContext, AgentResult } from './lib/voiceAgent';
import {
  normalizeTr,
  pickBestVoiceCommand,
  sanitizeWakeWord,
  splitVoiceCommandChain,
} from './lib/voiceAgent';
import { useWakeWord } from './lib/useWakeWord';
import { speakGentleTurkish } from './lib/voiceSynthesis';
import {
  exitNativeApp,
  openNativeYoutubeTv,
  openNativeYoutubeWeb,
  registerOverlayBackHandler,
  registerRemoteVoiceTrigger,
  setNativeOverlayOpen,
  setNativeSplashDuration,
} from './lib/nativeVoiceBridge';
import { isRemoteMicrophoneEvent, moveSpatialFocus, type NavDirection } from './lib/tvSpatialNav';
import {
  DEFAULT_USER,
  DEMO_MEDIA,
  createProfilePassword,
  loadUserMediaData,
  pickAccent,
  qualityLabel,
  useClock,
  usePersistentArray,
  usePersistentState,
  useStoredSettings,
  verifyProfilePassword,
} from './lib/store';
import type {
  HistoryEntry,
  MediaItem,
  PlayerSettings,
  UserMediaData,
  UserMediaDataMap,
  UserProfile,
} from './lib/store';
import type { SectionKey, SettingsTab, OpenMenuKey } from './lib/nav';
import { SECTION_TITLES, SETTINGS_TITLES } from './lib/nav';
import { Sidebar } from './components/Sidebar';
import { PlayerOverlay, type PlayerHandle } from './components/PlayerOverlay';
import { AssistantPanel } from './components/AssistantPanel';
import { HomeView } from './components/views/HomeView';
import { LibraryView } from './components/views/LibraryView';
import { FavoritesView, HistoryView, UsersView, nextUserColor } from './components/views/CollectionViews';
import { SettingsView } from './components/views/SettingsView';
import { isDirectMediaUrl } from './lib/tvEngine';

const POSITIONS_KEY = 'yilmaztube.v1.positions';
const EMPTY_USER_MEDIA: UserMediaData = { library: [], favorites: [], history: [] };
const YOUTUBE_TV_RETURN_KEY = 'yilmaztube.youtubeTvReturn';
const YOUTUBE_TV_ROUTES: Partial<Record<SectionKey, string>> = {
  home: 'home',
  library: 'library',
  history: 'history',
  favorites: 'library/liked',
};

function applyStateUpdate<T>(current: T, update: SetStateAction<T>): T {
  return typeof update === 'function'
    ? (update as (previous: T) => T)(current)
    : update;
}

function loadPositions(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(POSITIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  return parts.slice(0, 2).map((p) => p[0]?.toLocaleUpperCase('tr-TR') ?? '').join('');
}

function safeFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'medya';
}

async function downloadMedia(
  item: MediaItem,
  format: DownloadFormat
): Promise<{ ok: boolean; message: string }> {
  if (!item.url) return { ok: false, message: 'Önce medya aç' };
  if (item.url.startsWith('blob:')) {
    const ext =
      item.format.match(/\b(mp4|webm|mkv|mov|m4v|mp3|m4a|wav|flac|ogg)\b/i)?.[1]?.toLowerCase() ??
      format;
    try {
      const a = document.createElement('a');
      a.href = item.url;
      a.download = `${safeFileName(item.title)}.${ext}`;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, message: `${format.toUpperCase()} indiriliyor` };
    } catch {
      return { ok: false, message: 'İndirilemedi' };
    }
  }
  try {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format,
        mode: format === 'mp4' ? 'video' : 'audio',
        url: item.url,
      }),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
    if (res.ok && data?.ok) {
      return { ok: true, message: data.message || `${format.toUpperCase()} indirildi` };
    }
    return { ok: false, message: data?.error || 'İndirme başarısız' };
  } catch {
    try {
      const a = document.createElement('a');
      a.href = item.url;
      a.download = `${safeFileName(item.title)}.${format}`;
      a.rel = 'noopener';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, message: `${format.toUpperCase()} indiriliyor` };
    } catch {
      return { ok: false, message: 'İndirilemedi' };
    }
  }
}

interface AppSnapshot {
  activeSection: SectionKey;
  settings: PlayerSettings;
  allItems: MediaItem[];
  favorites: string[];
  history: HistoryEntry[];
  users: UserProfile[];
  playerItem: MediaItem | null;
  assistantOpen: boolean;
  pendingIntent: PendingAgentIntent | null;
  pendingClarify: string | null;
  pendingConfirmation: PendingAssistantConfirmation | null;
}

type PendingAssistantConfirmation =
  | { kind: 'clear_history' }
  | { kind: 'clear_favorites' }
  | { kind: 'clear_library' }
  | { kind: 'remove_media'; itemId: string; title: string }
  | { kind: 'remove_favorite'; itemId: string; title: string }
  | { kind: 'remove_history'; entryId: string; title: string }
  | { kind: 'delete_profile'; userId: string; name: string };

function getVisibleItems(snapshot: AppSnapshot): MediaItem[] {
  if (snapshot.activeSection === 'favorites') {
    return snapshot.allItems.filter((item) => snapshot.favorites.includes(item.id));
  }
  if (snapshot.activeSection === 'history') {
    return snapshot.history.map((entry) => {
      const item = snapshot.allItems.find((candidate) => candidate.id === entry.itemId);
      return item ?? {
        id: entry.itemId,
        title: entry.title,
        kind: entry.kind,
        format: entry.format,
        duration: '—',
        accent: pickAccent(entry.title),
        addedAt: new Date(entry.watchedAt).toISOString(),
      };
    });
  }
  return snapshot.allItems;
}

function confirmationPrompt(action: PendingAssistantConfirmation): string {
  switch (action.kind) {
    case 'clear_history':
      return 'İzleme geçmişinin tamamını silmemi onaylıyor musunuz? "Evet" veya "Hayır" deyin.';
    case 'clear_favorites':
      return 'Tüm sık kullanılanları kaldırmamı onaylıyor musunuz? "Evet" veya "Hayır" deyin.';
    case 'clear_library':
      return 'Kitaplıktaki tüm yerel medyayı kaldırmamı onaylıyor musunuz? "Evet" veya "Hayır" deyin.';
    case 'remove_media':
      return `"${action.title}" medyasını kitaplıktan kaldırmamı onaylıyor musunuz? "Evet" veya "Hayır" deyin.`;
    case 'remove_favorite':
      return `"${action.title}" öğesini sık kullanılanlardan kaldırmamı onaylıyor musunuz? "Evet" veya "Hayır" deyin.`;
    case 'remove_history':
      return `"${action.title}" kaydını geçmişten silmemi onaylıyor musunuz? "Evet" veya "Hayır" deyin.`;
    case 'delete_profile':
      return `"${action.name}" profilini silmemi onaylıyor musunuz? "Evet" veya "Hayır" deyin.`;
  }
}

export default function App() {
  const [settings, setSettings] = useStoredSettings();
  const [activeSection, setActiveSection] = useState<SectionKey>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [openMenu, setOpenMenu] = useState<OpenMenuKey>('youtube');
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const [exitConfirmationOpen, setExitConfirmationOpen] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [filePickerRequest, setFilePickerRequest] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const clock = useClock();

  const [users, setUsers] = usePersistentArray<UserProfile>('yilmaztube.v1.users', [DEFAULT_USER]);
  const [activeUserId, setActiveUserId] = usePersistentState<string | null>(
    'yilmaztube.v1.activeUser',
    DEFAULT_USER.id
  );
  const activeUser = useMemo<UserProfile>(() => {
    const found = users.find((user) => user.id === activeUserId);
    return found ?? users[0] ?? DEFAULT_USER;
  }, [users, activeUserId]);
  const [unlockedUserIds, setUnlockedUserIds] = useState<Set<string>>(() => new Set());
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const activeUserLocked = Boolean(activeUser.passwordHash && !unlockedUserIds.has(activeUser.id));
  const profileLockOpen = pendingUserId !== null || activeUserLocked;
  const [userMediaData, setUserMediaData] = usePersistentState<UserMediaDataMap>(
    'yilmaztube.v1.userMedia',
    loadUserMediaData(activeUser.id)
  );
  const activeUserMedia = userMediaData[activeUser.id] ?? EMPTY_USER_MEDIA;

  const setProfileLibrary = useCallback<Dispatch<SetStateAction<MediaItem[]>>>(
    (update) => {
      setUserMediaData((previous) => {
        const current = previous[activeUser.id] ?? EMPTY_USER_MEDIA;
        return {
          ...previous,
          [activeUser.id]: { ...current, library: applyStateUpdate(current.library, update) },
        };
      });
    },
    [activeUser.id, setUserMediaData]
  );
  const setProfileFavorites = useCallback<Dispatch<SetStateAction<string[]>>>(
    (update) => {
      setUserMediaData((previous) => {
        const current = previous[activeUser.id] ?? EMPTY_USER_MEDIA;
        return {
          ...previous,
          [activeUser.id]: { ...current, favorites: applyStateUpdate(current.favorites, update) },
        };
      });
    },
    [activeUser.id, setUserMediaData]
  );
  const setProfileHistory = useCallback<Dispatch<SetStateAction<HistoryEntry[]>>>(
    (update) => {
      setUserMediaData((previous) => {
        const current = previous[activeUser.id] ?? EMPTY_USER_MEDIA;
        return {
          ...previous,
          [activeUser.id]: { ...current, history: applyStateUpdate(current.history, update) },
        };
      });
    },
    [activeUser.id, setUserMediaData]
  );
  const library = activeUserMedia.library;
  const favorites = activeUserMedia.favorites;
  const history = activeUserMedia.history;
  const setLibrary = setProfileLibrary;
  const setFavorites = setProfileFavorites;
  const setHistory = setProfileHistory;

  const sessionUrlsRef = useRef<Map<string, string>>(new Map());
  const savedPositionsRef = useRef<Record<string, number>>(loadPositions());
  const playerApiRef = useRef<PlayerHandle | null>(null);
  const [playerItem, setPlayerItem] = useState<MediaItem | null>(null);
  const isExitingRef = useRef(false);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantProcessing, setAssistantProcessing] = useState(false);
  const [autoListenTrigger, setAutoListenTrigger] = useState(0);
  const [micKey, setMicKey] = useState(0);
  const [assistantSeed, setAssistantSeed] = useState('');
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [pendingIntent, setPendingIntent] = useState<PendingAgentIntent | null>(null);
  const [pendingClarify, setPendingClarify] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingAssistantConfirmation | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Merhaba. Komut yazın ya da mikrofon tuşuna basın.',
    },
  ]);

  useEffect(() => {
    if (activeSection === 'settings') {
      setOpenMenu('settings');
    } else if (activeSection === 'home') {
      setOpenMenu(null);
    } else {
      setOpenMenu('youtube');
    }
  }, [activeSection]);

  const voiceSessionRef = useRef(false);
  const assistantOpenRef = useRef(false);
  const playerItemRef = useRef<MediaItem | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const lastFocusRef = useRef<HTMLElement | null>(null);

  assistantOpenRef.current = assistantOpen;
  playerItemRef.current = playerItem;

  const allItems = useMemo<MediaItem[]>(() => {
    const userItems = library.map((item) => ({
      ...item,
      url: item.url ?? sessionUrlsRef.current.get(item.id),
    }));
    const demoItems = settings.showDemoItems ? DEMO_MEDIA : [];
    return [...userItems, ...demoItems];
  }, [library, settings.showDemoItems]);

  const stateRef = useRef<AppSnapshot>({
    activeSection,
    settings,
    allItems,
    favorites,
    history,
    users,
    playerItem,
    assistantOpen,
    pendingIntent,
    pendingClarify,
    pendingConfirmation,
  });
  stateRef.current = {
    activeSection,
    settings,
    allItems,
    favorites,
    history,
    users,
    playerItem,
    assistantOpen,
    pendingIntent,
    pendingClarify,
    pendingConfirmation,
  };

  /* ---------------- Toast ---------------- */
  const notify = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* ---------------- Settings ---------------- */
  const updateSettings = useCallback(
    (patch: Partial<PlayerSettings>) => setSettings((prev) => ({ ...prev, ...patch })),
    [setSettings]
  );

  useEffect(() => {
    setNativeSplashDuration(settings.splashDurationMs);
  }, [settings.splashDurationMs]);

  // Sol Menü Odak Kilidi: yalnızca Kitaplık görünür ve odak Kitaplık'ta başlar.
  useEffect(() => {
    if (!settings.menuLockEnabled) return;
    setOpenMenu('youtube');
    setActiveSection('library');
    const id = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('.nv-sidebar .nv-subbtn[data-child="library"]')
        ?.focus();
    }, 180);
    return () => window.clearTimeout(id);
  }, [settings.menuLockEnabled]);

  /* ---------------- YouTube ---------------- */
  const openYoutubeTv = useCallback((route: string) => {
    const url = `https://www.youtube.com/tv#/${route}`;
    if (openNativeYoutubeTv(url)) return;
    try {
      window.sessionStorage.setItem(YOUTUBE_TV_RETURN_KEY, 'true');
    } catch {
      // Session storage can be unavailable in restricted browser contexts.
    }
    window.location.assign(url);
  }, []);

  const openYoutube = useCallback(() => {
    openYoutubeTv(YOUTUBE_TV_ROUTES.home ?? 'home');
  }, [openYoutubeTv]);

  const openYoutubeWeb = useCallback(() => {
    const url = 'https://www.youtube.com/?app=desktop';
    if (openNativeYoutubeWeb(url)) return;
    try {
      window.sessionStorage.setItem(YOUTUBE_TV_RETURN_KEY, 'true');
    } catch {
      // Session storage can be unavailable in restricted browser contexts.
    }
    window.location.assign(url);
  }, []);

  /* ---------------- Player ---------------- */
  const recordHistory = useCallback(
    (item: MediaItem) => {
      setHistory((prev) => [
        {
          id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          itemId: item.id,
          title: item.title,
          kind: item.kind,
          format: item.format,
          watchedAt: Date.now(),
        },
        ...prev.filter((entry) => entry.itemId !== item.id),
      ].slice(0, 40));
    },
    [setHistory]
  );

  const openItem = useCallback(
    (item: MediaItem) => {
      const url = item.url ?? sessionUrlsRef.current.get(item.id);
      const resolved: MediaItem = { ...item, url };
      lastFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPlayerItem(resolved);
      recordHistory(resolved);
      const st = stateRef.current;
      if (st.settings.tvAutoFullscreenEnabled && !document.fullscreenElement) {
        try {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        } catch {
          // TV Box WebView may handle fullscreen itself
        }
      }
    },
    [recordHistory]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const youtubeVideoId = params.get('youtubeVideoId');
    if (!youtubeVideoId || !/^[\w-]{11}$/.test(youtubeVideoId)) return;

    const title = params.get('youtubeVideoTitle')?.trim().slice(0, 200) || 'YouTube video';
    params.delete('youtubeVideoId');
    params.delete('youtubeVideoTitle');
    const remainingSearch = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ''}${window.location.hash}`
    );

    openItem({
      id: `youtube-${youtubeVideoId}`,
      title,
      kind: 'video',
      format: 'YouTube',
      duration: '--:--',
      accent: pickAccent(youtubeVideoId),
      addedAt: new Date().toISOString(),
      youtubeVideoId,
    });
  }, [openItem]);

  const closePlayer = useCallback(() => {
    setPlayerItem(null);
    if (document.fullscreenElement) {
      try {
        void document.exitFullscreen?.().catch(() => {});
      } catch {
        // Ignore fullscreen exit errors
      }
    }
    if (stateRef.current.settings.tvAutoFullscreenEnabled) {
      // Keep the TV experience clean; the page remains full windowed
    }
    window.setTimeout(() => {
      const content = document.querySelector('[data-tv-scope="content"]');
      const first = content?.querySelector<HTMLElement>('[data-tv-focusable="true"]');
      first?.focus();
    }, 60);
  }, []);

  const stepPlayer = useCallback(
    (delta: number) => {
      const st = stateRef.current;
      if (!st.playerItem) return;
      const idx = st.allItems.findIndex((i) => i.id === st.playerItem?.id);
      if (idx === -1) return;
      const next = st.allItems[idx + delta];
      if (!next) return;
      const resolved: MediaItem = { ...next, url: next.url ?? sessionUrlsRef.current.get(next.id) };
      setPlayerItem(resolved);
      recordHistory(resolved);
    },
    [recordHistory]
  );

  const savePosition = useCallback((itemId: string, seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 1) return;
    savedPositionsRef.current = { ...savedPositionsRef.current, [itemId]: seconds };
    try {
      window.localStorage.setItem(POSITIONS_KEY, JSON.stringify(savedPositionsRef.current));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const addFiles = useCallback(
    (files: FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const created: MediaItem[] = [];
      const metas: MediaItem[] = [];
      const stamp = Date.now();
      list.forEach((file, idx) => {
        const isAudio = file.type.startsWith('audio/');
        const ext = (file.name.split('.').pop() || (isAudio ? 'SES' : 'VİDEO')).toUpperCase();
        const sizeMb = file.size / (1024 * 1024);
        const id = `local-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        const url = URL.createObjectURL(file);
        sessionUrlsRef.current.set(id, url);
        const meta: MediaItem = {
          id,
          title: file.name.replace(/\.[^.]+$/, ''),
          kind: isAudio ? 'audio' : 'video',
          format: `${ext} · ${sizeMb >= 1024 ? `${(sizeMb / 1024).toFixed(1)} GB` : `${sizeMb.toFixed(1)} MB`}`,
          duration: '—',
          accent: pickAccent(file.name),
          addedAt: new Date().toISOString(),
        };
        metas.push(meta);
        created.push({ ...meta, url });
      });
      setLibrary((prev) => [...metas, ...prev]);
      notify(`${metas.length} medya eklendi`);
      openItem(created[0]);
    },
    [notify, openItem, setLibrary]
  );

  const toggleFavorite = useCallback(
    (item: MediaItem) => {
      setFavorites((prev) => {
        if (prev.includes(item.id)) {
          notify('Favoriden çıkarıldı');
          return prev.filter((id) => id !== item.id);
        }
        notify('Favoriye eklendi');
        return [...prev, item.id];
      });
    },
    [notify, setFavorites]
  );

  const replayEntry = useCallback(
    (entry: HistoryEntry) => {
      const found = stateRef.current.allItems.find((item) => item.id === entry.itemId);
      if (found) {
        openItem(found);
        return;
      }
      openItem({
        id: entry.itemId,
        title: entry.title,
        kind: entry.kind,
        format: entry.format,
        duration: '—',
        accent: pickAccent(entry.title),
        addedAt: new Date().toISOString(),
      });
    },
    [openItem]
  );

  /* ---------------- Users ---------------- */
  const addUser = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      setUsers((prev) => [
        ...prev,
        {
          id: `user-${Date.now()}`,
          name: clean,
          color: nextUserColor(prev.length),
          signedInAt: new Date().toISOString(),
        },
      ]);
      notify('Kullanıcı eklendi');
    },
    [notify, setUsers]
  );

  const deleteUser = useCallback(
    (id: string) => {
      if (users.length <= 1 || !users.some((user) => user.id === id)) {
        notify(users.length <= 1 ? 'Son kullanıcı profili silinemez' : 'Kullanıcı profili bulunamadı');
        return;
      }
      setUsers((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((u) => u.id !== id);
        if (stateRef.current && activeUser.id === id) {
          setActiveUserId(next[0]?.id ?? null);
        }
        return next;
      });
      notify('Kullanıcı silindi');
    },
    [activeUser.id, notify, setActiveUserId, setUsers, users]
  );

  const selectUser = useCallback(
    (id: string): boolean => {
      const user = users.find((candidate) => candidate.id === id);
      if (!user) {
        setUserPickerOpen(false);
        return false;
      }
      if (user.id === activeUser.id) {
        setUserPickerOpen(false);
        if (user.passwordHash && !unlockedUserIds.has(user.id)) {
          setPendingUserId(user.id);
          setUnlockPassword('');
          return false;
        }
        return true;
      }
      if (user.passwordHash && user.passwordSalt) {
        if (!unlockedUserIds.has(user.id)) {
          setPendingUserId(user.id);
          setUnlockPassword('');
          return false;
        }
      } else if (user.passwordHash || user.passwordSalt) {
        notify('Bu profilin şifre bilgileri eksik; şifreyi güncelleyin.');
        return false;
      }
      setActiveUserId(id);
      setUserPickerOpen(false);
      notify(`Kullanıcı: ${user.name}`);
      return true;
    },
    [activeUser.id, notify, setActiveUserId, unlockedUserIds, users]
  );

  const submitProfileUnlock = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const target = users.find((user) => user.id === pendingUserId) ?? activeUser;
      if (!target.passwordHash || !target.passwordSalt) {
        notify('Bu profil için geçerli bir şifre ayarlanmamış.');
        return;
      }
      try {
        if (!(await verifyProfilePassword(unlockPassword, target.passwordSalt, target.passwordHash))) {
          notify('Şifre yanlış');
          return;
        }
      } catch {
        notify('Şifre doğrulanamadı');
        return;
      }
      setUnlockedUserIds((previous) => new Set(previous).add(target.id));
      if (target.id !== activeUser.id) setActiveUserId(target.id);
      setPendingUserId(null);
      setUnlockPassword('');
      setUserPickerOpen(false);
      notify(`Kullanıcı: ${target.name}`);
    },
    [activeUser, notify, pendingUserId, setActiveUserId, unlockPassword, users]
  );

  const setUserPassword = useCallback(
    async (id: string, password: string | null): Promise<boolean> => {
      let credential: { salt: string; hash: string } | null = null;
      if (password !== null) {
        try {
          credential = await createProfilePassword(password);
        } catch (error) {
          notify(error instanceof Error ? error.message : 'Şifre ayarlanamadı');
          return false;
        }
      }
      setUsers((previous) =>
        previous.map((user) =>
          user.id === id
            ? {
                ...user,
                passwordSalt: credential?.salt,
                passwordHash: credential?.hash,
              }
            : user
        )
      );
      setUnlockedUserIds((previous) => {
        const next = new Set(previous);
        if (password === null) next.delete(id);
        else next.add(id);
        return next;
      });
      notify(password === null ? 'Kullanıcı şifresi kaldırıldı' : 'Kullanıcı şifresi ayarlandı');
      return true;
    },
    [notify, setUsers]
  );

  const executeConfirmedAction = useCallback(
    (action: PendingAssistantConfirmation) => {
      switch (action.kind) {
        case 'clear_history':
          setHistory([]);
          notify('İzleme geçmişi temizlendi');
          return;
        case 'clear_favorites':
          setFavorites([]);
          notify('Sık kullanılanlar temizlendi');
          return;
        case 'clear_library': {
          const removedIds = new Set(library.map((item) => item.id));
          if (playerItem && removedIds.has(playerItem.id)) closePlayer();
          setLibrary([]);
          setFavorites((previous) => previous.filter((id) => !removedIds.has(id)));
          for (const id of removedIds) {
            const url = sessionUrlsRef.current.get(id);
            if (url) URL.revokeObjectURL(url);
            sessionUrlsRef.current.delete(id);
          }
          notify('Kitaplık temizlendi');
          return;
        }
        case 'remove_media': {
          const item = library.find((candidate) => candidate.id === action.itemId);
          if (!item) {
            notify('Medya kitaplıkta artık bulunmuyor');
            return;
          }
          if (playerItem?.id === item.id) closePlayer();
          setLibrary((previous) => previous.filter((candidate) => candidate.id !== item.id));
          setFavorites((previous) => previous.filter((id) => id !== item.id));
          const url = sessionUrlsRef.current.get(item.id);
          if (url) URL.revokeObjectURL(url);
          sessionUrlsRef.current.delete(item.id);
          notify('Medya kitaplıktan kaldırıldı');
          return;
        }
        case 'remove_favorite':
          setFavorites((previous) => previous.filter((id) => id !== action.itemId));
          notify('Sık kullanılanlardan kaldırıldı');
          return;
        case 'remove_history':
          setHistory((previous) => previous.filter((entry) => entry.id !== action.entryId));
          notify('Geçmiş kaydı silindi');
          return;
        case 'delete_profile':
          if (users.length <= 1) {
            notify('Son kullanıcı profili silinemez');
          } else if (users.some((user) => user.id === action.userId)) {
            deleteUser(action.userId);
          } else {
            notify('Kullanıcı profili artık mevcut değil');
          }
          return;
      }
    },
    [closePlayer, deleteUser, library, notify, playerItem, setFavorites, setHistory, setLibrary, users]
  );

  /* ---------------- Assistant core ---------------- */
  const speakAssistantReply = useCallback((text: string, onDone?: () => void) => {
    const st = stateRef.current;
    if (!st.settings.speakReplies || !text.trim()) {
      onDone?.();
      return;
    }
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    setIsAssistantSpeaking(true);
    speakGentleTurkish(text, st.settings.voiceStyle, () => {
      speakingTimerRef.current = window.setTimeout(() => {
        setIsAssistantSpeaking(false);
        speakingTimerRef.current = null;
      }, 180);
      onDone?.();
    });
  }, []);

  const closeVoiceAssistant = useCallback(() => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Ignore speech cancel errors
    }
    setIsAssistantSpeaking(false);
    voiceSessionRef.current = false;
    setPendingIntent(null);
    setPendingClarify(null);
    setPendingConfirmation(null);
    setAssistantSeed('');
    setAssistantOpen(false);
    window.setTimeout(() => {
      const el = lastFocusRef.current;
      if (el && el.isConnected) el.focus();
    }, 60);
  }, []);

  const handleAppBack = useCallback(() => {
    if (profileLockOpen) return true;
    if (exitConfirmationOpen) {
      setExitConfirmationOpen(false);
      return true;
    }
    if (userPickerOpen) {
      setUserPickerOpen(false);
      return true;
    }

    const overlayWasOpen = assistantOpenRef.current || Boolean(playerItemRef.current);
    if (assistantOpenRef.current) closeVoiceAssistant();
    if (playerItemRef.current) closePlayer();

    if (activeSection !== 'home' || overlayWasOpen) {
      setActiveSection('home');
      setSettingsTab('general');
      setOpenMenu(null);
      return true;
    }

    setExitConfirmationOpen(true);
    return true;
  }, [
    activeSection,
    closePlayer,
    closeVoiceAssistant,
    exitConfirmationOpen,
    profileLockOpen,
    userPickerOpen,
  ]);

  const confirmAppExit = useCallback(() => {
    setExitConfirmationOpen(false);
    if (exitNativeApp()) return;

    isExitingRef.current = true;
    window.close();
    window.setTimeout(() => {
      if (window.closed) return;
      if (window.history.length > 2) {
        window.history.go(-2);
      } else {
        isExitingRef.current = false;
        notify('Bu tarayıcı sekmesi otomatik kapatılamıyor.');
      }
    }, 120);
  }, [notify]);

  const openVoiceAssistant = useCallback((autoListen = true, seed = '') => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
    lastFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAssistantSeed(seed);
    voiceSessionRef.current = true;
    setAssistantOpen(true);
    if (autoListen) setAutoListenTrigger((n) => n + 1);
  }, []);

  const applySettingCommand = useCallback(
    (cmd: AssistantCommandResponse): Partial<PlayerSettings> => {
      const patch: Partial<PlayerSettings> = {};
      if (cmd.settingKey === 'voiceStyle' && cmd.settingVoiceStyle) {
        patch.voiceStyle = cmd.settingVoiceStyle;
      } else if (cmd.settingKey === 'wakeWord' && cmd.settingWakeWord) {
        patch.wakeWord = sanitizeWakeWord(cmd.settingWakeWord);
      } else if (cmd.settingKey === 'preferredQuality' && cmd.settingQuality) {
        patch.preferredQuality = cmd.settingQuality;
      } else if (cmd.settingKey === 'downloadFormat' && cmd.settingDownloadFormat) {
        patch.downloadFormat = cmd.settingDownloadFormat;
        patch.downloadMode = cmd.settingDownloadFormat === 'mp4' ? 'video' : 'audio';
      } else if (cmd.settingKey === 'downloadMode' && cmd.settingDownloadMode) {
        patch.downloadMode = cmd.settingDownloadMode;
        patch.downloadFormat = cmd.settingDownloadMode === 'video' ? 'mp4' : 'm4a';
      } else if (cmd.settingKey === 'theme' && cmd.settingTheme) {
        patch.theme = cmd.settingTheme;
      } else if (cmd.settingKey === 'splashDurationMs' && cmd.settingNumber !== undefined) {
        patch.splashDurationMs = Math.max(0, Math.min(10000, cmd.settingNumber));
      } else if (cmd.settingKey && typeof cmd.settingBool === 'boolean') {
        Object.assign(patch, { [cmd.settingKey]: cmd.settingBool });
      }
      return patch;
    },
    []
  );

  const executeAssistantCommand = useCallback(
    async (
      cmd: AssistantCommandResponse
    ): Promise<{ label: string; reply?: string; needsConfirmation?: boolean }> => {
      const st = stateRef.current;
      const visibleItems = getVisibleItems(st);
      const askForConfirmation = (action: PendingAssistantConfirmation) => {
        setPendingConfirmation(action);
        return {
          label: 'Onay bekleniyor',
          reply: confirmationPrompt(action),
          needsConfirmation: true,
        };
      };
      switch (cmd.actionType) {
        case 'open_youtube': {
          setActiveSection('home');
          openYoutube();
          return { label: 'YouTube açıldı' };
        }

        case 'navigate': {
          switch (cmd.section) {
            case 'home':
              setActiveSection('home');
              openYoutube();
              return { label: 'Ana Sayfa' };
            case 'library':
              setActiveSection('library');
              return { label: 'Kitaplık' };
            case 'history':
            case 'subscriptions':
              setActiveSection('history');
              return { label: 'Geçmiş' };
            case 'favorites':
              setActiveSection('favorites');
              return { label: 'Sık Kullanılanlar' };
            case 'users':
              setSettingsTab('users');
              setActiveSection('settings');
              return { label: 'Kullanıcılar' };
            case 'settings':
              setSettingsTab(cmd.settingsTab ?? 'general');
              setActiveSection('settings');
              return { label: `Ayarlar · ${SETTINGS_TITLES[cmd.settingsTab ?? 'general']}` };
            case 'search':
              setActiveSection('library');
              return { label: 'Kitaplık' };
            default:
              return {
                label: '',
                reply: 'Bu bölüm yok',
              };
          }
        }

        case 'search': {
          const q = (cmd.query || '').trim();
          if (!q) return { label: 'Kitaplık', reply: 'Ne aramalıyım?' };
          setLibraryQuery(q);
          setActiveSection('library');
          const count = st.allItems.filter((item) => normalizeTr(item.title).includes(normalizeTr(q))).length;
          return {
            label: `Arama: ${q}`,
            reply: count > 0 ? `${count} sonuç: ${q}` : `Sonuç yok: ${q}`,
          };
        }

        case 'play_query': {
          const q = (cmd.query || '').trim();
          const match = q
            ? visibleItems.find((item) => normalizeTr(item.title).includes(normalizeTr(q))) ??
              st.allItems.find((item) => normalizeTr(item.title).includes(normalizeTr(q)))
            : undefined;
          if (match) {
            openItem(match);
            return { label: `Oynat: ${match.title}`, reply: `"${match.title}" açılıyor` };
          }
          return {
            label: '',
            reply: q ? `Bulunamadı: ${q}` : 'Ne açayım?',
          };
        }

        case 'play_index': {
          const idx = (cmd.index ?? 0) - 1;
          if (st.activeSection === 'history') {
            const entry = st.history[idx];
            if (entry) {
              replayEntry(entry);
              return { label: `Oynat: ${entry.title}`, reply: `"${entry.title}" açılıyor.` };
            }
          }
          const item = visibleItems[idx];
          if (item) {
            openItem(item);
            return { label: `Oynat: ${item.title}`, reply: `"${item.title}" açılıyor.` };
          }
          return { label: '', reply: 'Medya yok' };
        }

        case 'play_url': {
          const rawUrl = cmd.url?.trim() ?? '';
          if (!isDirectMediaUrl(rawUrl)) {
            return { label: '', reply: 'Bu bağlantı doğrudan oynatılabilir bir medya dosyası değil.' };
          }
          const parsed = new URL(rawUrl);
          const fileName = decodeURIComponent(parsed.pathname.split('/').pop() || 'medya');
          const extension = fileName.split('.').pop()?.toLowerCase() || 'mp4';
          const item: MediaItem = {
            id: `url-${Date.now()}`,
            title: fileName.replace(/\.[^.]+$/, ''),
            kind: extension === 'ogg' ? 'audio' : 'video',
            format: extension.toUpperCase(),
            duration: '—',
            accent: pickAccent(fileName),
            addedAt: new Date().toISOString(),
            url: rawUrl,
          };
          openItem(item);
          return { label: `Oynat: ${item.title}`, reply: `"${item.title}" açılıyor.` };
        }

        case 'player_control': {
          const api = playerApiRef.current;
          const noMedia = (): { label: string; reply: string } => ({
            label: '',
            reply: 'Önce medya aç',
          });
          switch (cmd.playerCommand) {
            case 'play':
              if (!api) return noMedia();
              api.play();
              return { label: 'Oynat' };
            case 'pause':
              if (!api) return noMedia();
              api.pause();
              return { label: 'Duraklat' };
            case 'toggle_play':
              if (!api) return noMedia();
              api.togglePlay();
              return { label: 'Oynat / Duraklat' };
            case 'seek_forward':
              if (!api) return noMedia();
              api.seekBy(cmd.seconds ?? 10);
              return { label: `+${cmd.seconds ?? 10} sn` };
            case 'seek_backward':
              if (!api) return noMedia();
              api.seekBy(-(cmd.seconds ?? 10));
              return { label: `-${cmd.seconds ?? 10} sn` };
            case 'mute':
              if (!api) return noMedia();
              api.mute(true);
              return { label: 'Sessiz' };
            case 'unmute':
              if (!api) return noMedia();
              api.mute(false);
              return { label: 'Ses açık' };
            case 'next_video':
              if (!st.playerItem) return noMedia();
              stepPlayer(1);
              return { label: 'Sonraki medya' };
            case 'prev_video':
              if (!st.playerItem) return noMedia();
              stepPlayer(-1);
              return { label: 'Önceki medya' };
            case 'back':
              if (!st.playerItem) {
                setActiveSection('home');
                return { label: 'Ana Sayfa' };
              }
              closePlayer();
              return { label: 'Oynatıcı kapatıldı' };
            case 'fullscreen_enter':
            case 'fullscreen_toggle':
              if (api) api.toggleFullscreen();
              else {
                try {
                  void document.documentElement.requestFullscreen?.().catch(() => {});
                } catch {
                  // Ignore fullscreen errors
                }
              }
              return { label: 'Tam ekran' };
            case 'fullscreen_exit':
              if (document.fullscreenElement) {
                try {
                  void document.exitFullscreen?.().catch(() => {});
                } catch {
                  // Ignore fullscreen errors
                }
              }
              return { label: 'Tam ekrandan çıkıldı' };
            case 'fill_screen_enter':
            case 'fill_screen_exit':
            case 'fill_screen_toggle':
              if (api) api.toggleFullscreen();
              return { label: 'Tam ekran' };
            case 'clear_history':
              if (st.history.length === 0) return { label: '', reply: 'İzleme geçmişi zaten boş.' };
              return askForConfirmation({ kind: 'clear_history' });
            case 'clear_favorites':
              if (st.favorites.length === 0) return { label: '', reply: 'Sık kullanılanlar zaten boş.' };
              return askForConfirmation({ kind: 'clear_favorites' });
            case 'clear_library':
              if (library.length === 0) return { label: '', reply: 'Kitaplık zaten boş.' };
              return askForConfirmation({ kind: 'clear_library' });
            case 'remove_media': {
              const item = cmd.index !== undefined
                ? visibleItems[cmd.index - 1]
                : st.playerItem ?? visibleItems[0];
              if (!item || !library.some((candidate) => candidate.id === item.id)) {
                return { label: '', reply: 'Kaldırılacak yerel medya bulunamadı.' };
              }
              return askForConfirmation({ kind: 'remove_media', itemId: item.id, title: item.title });
            }
            case 'save_library': {
              const item = cmd.index !== undefined
                ? visibleItems[cmd.index - 1]
                : st.playerItem;
              if (!item) return { label: '', reply: 'Önce sık kullanılanlara eklenecek bir medya seçin veya açın.' };
              if (st.favorites.includes(item.id)) {
                return { label: '', reply: `"${item.title}" zaten sık kullanılanlarda.` };
              }
              setFavorites((previous) => [...previous, item.id]);
              return { label: `Favori: ${item.title}`, reply: `"${item.title}" sık kullanılanlara eklendi.` };
            }
            case 'remove_library': {
              const item = cmd.index !== undefined
                ? visibleItems[cmd.index - 1]
                : st.playerItem;
              if (!item || !st.favorites.includes(item.id)) {
                return { label: '', reply: 'Kaldırılacak bir sık kullanılan medya bulunamadı.' };
              }
              return askForConfirmation({
                kind: 'remove_favorite',
                itemId: item.id,
                title: item.title,
              });
            }
            case 'remove_history': {
              const entry = cmd.index !== undefined ? st.history[cmd.index - 1] : st.history[0];
              if (!entry) return { label: '', reply: 'Silinecek geçmiş kaydı bulunamadı.' };
              return askForConfirmation({
                kind: 'remove_history',
                entryId: entry.id,
                title: entry.title,
              });
            }
            case 'pip':
              if (!api) return noMedia();
              try {
                await api.requestPictureInPicture();
                return { label: 'Resim içinde resim' };
              } catch {
                return { label: '', reply: 'Bu cihazda resim içinde resim desteklenmiyor.' };
              }
            case 'orientation_landscape':
            case 'orientation_portrait':
            case 'orientation_auto':
              try {
                const orientation = screen.orientation as ScreenOrientation & {
                  lock?: (value: 'landscape' | 'portrait') => Promise<void>;
                  unlock?: () => void;
                };
                if (
                  cmd.playerCommand !== 'orientation_auto' &&
                  typeof orientation.lock !== 'function'
                ) {
                  return { label: '', reply: 'Bu cihaz ekran yönünü uygulama içinden değiştirmeye izin vermiyor.' };
                }
                if (cmd.playerCommand === 'orientation_auto') {
                  orientation.unlock?.();
                } else {
                  await orientation.lock?.(
                    cmd.playerCommand === 'orientation_landscape' ? 'landscape' : 'portrait'
                  );
                }
                return { label: 'Ekran yönü değiştirildi' };
              } catch {
                return { label: '', reply: 'Bu cihaz ekran yönünü uygulama içinden değiştirmeye izin vermiyor.' };
              }
            case 'refresh_home':
              setActiveSection('home');
              return { label: 'Ana Sayfa' };
            case 'set_quality': {
              const q = cmd.quality ?? 'default';
              updateSettings({ preferredQuality: q });
              const label = qualityLabel(q);
              return { label: `Kalite: ${label}`, reply: `Kalite ${label}` };
            }
            case 'download': {
              if (!st.playerItem) return noMedia();
              const format = cmd.downloadFormat ?? st.settings.downloadFormat;
              const result = await downloadMedia(st.playerItem, format);
              return result.ok
                ? { label: `İndirme: ${format.toUpperCase()}`, reply: result.message }
                : { label: '', reply: result.message };
            }
            default:
              return { label: '', reply: 'Bu komut yok' };
          }
        }

        case 'toggle_dock':
          return { label: '', reply: 'Oynatıcıda kullanılır' };

        case 'account': {
          if (cmd.accountAction === 'logout') {
            return { label: '', reply: 'Bu uygulamada çevrimiçi hesap oturumu yok; yerel profilleri Kullanıcılar bölümünden yönetin.' };
          }
          if (cmd.accountAction === 'create_profile') {
            const name = cmd.accountName?.trim();
            if (!name) return { label: '', reply: 'Yeni profil için bir ad söyleyin.' };
            addUser(name);
            setSettingsTab('users');
            setActiveSection('settings');
            return { label: `Profil oluşturuldu: ${name}`, reply: `"${name}" profili oluşturuldu.` };
          }
          if (cmd.accountAction === 'select_profile') {
            const name = normalizeTr(cmd.accountName ?? '');
            const user = st.users.find((candidate) => normalizeTr(candidate.name) === name);
            if (!user) return { label: '', reply: `"${cmd.accountName ?? ''}" adlı profil bulunamadı.` };
            if (!selectUser(user.id)) {
              return {
                label: '',
                reply: user.passwordHash
                  ? `"${user.name}" profilinin şifresini girerek geçişi tamamlayın.`
                  : 'Kullanıcı değiştirilemedi.',
              };
            }
            setSettingsTab('users');
            setActiveSection('settings');
            return { label: `Profil seçildi: ${user.name}`, reply: `"${user.name}" profili seçildi.` };
          }
          if (cmd.accountAction === 'delete_profile') {
            const name = normalizeTr(cmd.accountName ?? '');
            const user = st.users.find((candidate) => normalizeTr(candidate.name) === name);
            if (!user) return { label: '', reply: `"${cmd.accountName ?? ''}" adlı profil bulunamadı.` };
            if (st.users.length <= 1) return { label: '', reply: 'Son kullanıcı profili silinemez.' };
            return askForConfirmation({ kind: 'delete_profile', userId: user.id, name: user.name });
          }
          setSettingsTab('users');
          setActiveSection('settings');
          return { label: 'Kullanıcılar', reply: 'Yerel profiller açıldı.' };
        }

        case 'open_file_picker':
          setActiveSection('library');
          setFilePickerRequest((request) => request + 1);
          return { label: 'Medya seç', reply: 'Medya seçicisi açılıyor.' };

        case 'update_setting': {
          const patch = applySettingCommand(cmd);
          if (Object.keys(patch).length === 0) {
            return { label: '', reply: 'Ayar yok' };
          }
          updateSettings(patch);
          return { label: 'Ayar güncellendi' };
        }

        case 'library_folder':
          return { label: '', reply: 'Klasör yok' };

        case 'music_listen':
          return { label: '', reply: 'Şarkı tanıma yok' };

        case 'repo_search':
        case 'repo_add':
          return { label: '', reply: 'Repo yok' };

        case 'answer_only':
        default:
          return { label: '' };
      }
    },
    [
      applySettingCommand,
      addUser,
      closePlayer,
      library,
      openItem,
      openYoutube,
      replayEntry,
      selectUser,
      setFavorites,
      setFilePickerRequest,
      setHistory,
      stepPlayer,
      updateSettings,
    ]
  );

  const buildContext = useCallback((keepOpen: boolean): AgentContext => {
    const st = stateRef.current;
    const visibleItems = getVisibleItems(st);
    const currentVideo: VideoItem | null = st.playerItem
      ? {
          id: st.playerItem.id,
          title: st.playerItem.title,
          channel: 'Kitaplık',
          thumbnail: '',
          url: st.playerItem.url || '',
          source: 'direct',
          provider: 'YILMAZTUBE',
        }
      : null;
    return {
      activeSection: st.activeSection as SidebarSection,
      currentVideo,
      isPlaying: playerApiRef.current?.isPlaying() ?? false,
      visibleVideos: visibleItems.map((item) => ({
        id: item.id,
        title: item.title,
        channel: item.kind === 'audio' ? 'Kitaplık · Ses' : 'Kitaplık',
        thumbnail: '',
        url: item.url ?? '',
        source: 'direct',
        provider: 'YILMAZTUBE',
      })),
      settings: st.settings,
      libraryCount: st.allItems.length,
      historyCount: st.history.length,
      pendingIntent: st.pendingIntent,
      pendingClarifyText: st.pendingClarify,
      keepSessionOpen: keepOpen,
    };
  }, []);

  const handleVoiceUtterance = useCallback(
    async (utterance: string, alternatives: string[], source: 'voice' | 'text') => {
      const clean = utterance.trim();
      if (!clean) return;
      if (followUpTimerRef.current !== null) {
        window.clearTimeout(followUpTimerRef.current);
        followUpTimerRef.current = null;
      }
      setAssistantSeed('');
      setAssistantProcessing(true);
      const st = stateRef.current;
      const keepOpen = voiceSessionRef.current || st.assistantOpen;

      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', text: clean },
      ]);

      try {
        let finalResult: AgentResult;
        let finalLabel = '';
        let endedWithTamam = false;
        let confirmationRequested = false;
        const pending = st.pendingConfirmation;
        const confirmationReply = normalizeTr(clean);
        const affirmative = /^(evet|onayla|onayliyorum|islemi onayla|tamam onayliyorum|yes)$/.test(
          confirmationReply
        );
        const negative = /^(hayir|iptal|vazgec|onaylama|no)$/.test(confirmationReply);

        if (pending && affirmative) {
          setPendingConfirmation(null);
          executeConfirmedAction(pending);
          finalResult = {
            actionType: 'answer_only',
            reply: 'Onaylandı, istek uygulandı.',
          };
          finalLabel = 'İşlem onaylandı';
        } else if (pending && negative) {
          setPendingConfirmation(null);
          finalResult = {
            actionType: 'answer_only',
            reply: 'İşlem iptal edildi; hiçbir değişiklik yapılmadı.',
          };
          finalLabel = 'İşlem iptal edildi';
        } else {
          if (pending) setPendingConfirmation(null);
          const { clauses, endedWithTamam: commandEndedWithTamam } = splitVoiceCommandChain(
            clean,
            st.settings.wakeWord
          );
          endedWithTamam = commandEndedWithTamam;
          if (clauses.length > 1) {
            const workingCtx = buildContext(false);
            const replies: string[] = [];
            const labels: string[] = [];
            let last: AgentResult | null = null;
            for (const clause of clauses) {
              const res = pickBestVoiceCommand([clause], workingCtx);
              last = res;
              const execution = await executeAssistantCommand(res);
              if (execution.label) labels.push(execution.label);
              replies.push(execution.reply ?? res.reply);
              if (res.actionType === 'navigate' && res.section) workingCtx.activeSection = res.section;
              if (res.actionType === 'open_youtube') workingCtx.activeSection = 'home';
              if (execution.needsConfirmation) {
                confirmationRequested = true;
                break;
              }
            }
            const base: AgentResult = last ?? {
              actionType: 'answer_only',
              reply: 'Komut anlaşılamadı.',
            };
            finalResult = {
              ...base,
              reply: replies.join(' '),
              closeAssistant: Boolean(!confirmationRequested && (endedWithTamam || base.closeAssistant)),
            };
            finalLabel = labels.join(' · ');
          } else {
            const res = pickBestVoiceCommand(
              alternatives.length > 0 ? alternatives : [clean],
              buildContext(keepOpen && source === 'voice')
            );
            const execution = await executeAssistantCommand(res);
            finalResult = { ...res, reply: execution.reply ?? res.reply };
            finalLabel = execution.label;
            confirmationRequested = Boolean(execution.needsConfirmation);
          }
          if (pending) {
            finalResult = {
              ...finalResult,
              reply: `Önceki onay bekleyen işlem iptal edildi. ${finalResult.reply}`,
            };
          }
        }

        if (finalResult.speakRepliesToggle !== undefined) {
          updateSettings({ speakReplies: finalResult.speakRepliesToggle });
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            text: finalResult.reply,
            actionLabel: finalLabel || undefined,
          },
        ]);
        setPendingIntent(finalResult.nextPendingIntent ?? null);
        setPendingClarify(finalResult.nextPendingClarifyText ?? null);

        const shouldClose = Boolean(!confirmationRequested && (finalResult.closeAssistant || endedWithTamam));
        if (shouldClose) {
          speakAssistantReply(finalResult.reply, () => closeVoiceAssistant());
        } else {
          const continueListening = source === 'voice' && keepOpen && voiceSessionRef.current;
          speakAssistantReply(finalResult.reply, () => {
            if (continueListening && assistantOpenRef.current && voiceSessionRef.current) {
              followUpTimerRef.current = window.setTimeout(() => {
                followUpTimerRef.current = null;
                setAutoListenTrigger((n) => n + 1);
              }, 150);
            }
          });
        }
      } finally {
        setAssistantProcessing(false);
      }
    },
    [
      buildContext,
      closeVoiceAssistant,
      executeConfirmedAction,
      executeAssistantCommand,
      speakAssistantReply,
      updateSettings,
    ]
  );

  /* ---------------- Wake word ---------------- */
  const activeWakeWord = sanitizeWakeWord(settings.wakeWord);
  useWakeWord({
    enabled: settings.wakeWordEnabled,
    wakeWord: activeWakeWord,
    paused: assistantOpen || isAssistantSpeaking,
    onWakeOnly: () => {
      openVoiceAssistant(false);
      speakAssistantReply(
        'Buyurun, dinliyorum. Bitirmek için tamam deyin.',
        () => {
          followUpTimerRef.current = window.setTimeout(() => {
            followUpTimerRef.current = null;
            setAutoListenTrigger((n) => n + 1);
          }, 220);
        }
      );
    },
    onWakePartial: (partialCommand) => {
      openVoiceAssistant(true, partialCommand);
    },
    onWakeCommand: (commandText) => {
      voiceSessionRef.current = true;
      openVoiceAssistant(false);
      void handleVoiceUtterance(commandText, [commandText], 'voice');
    },
  });

  /* ---------------- Remote mic trigger (Android bridge) ---------------- */
  useEffect(() => {
    return registerRemoteVoiceTrigger(() => {
      if (assistantOpenRef.current) setMicKey((k) => k + 1);
      else openVoiceAssistant(true);
    });
  }, [openVoiceAssistant]);

  /* ---------------- App-wide Back handling ---------------- */
  const appBackHandlerRef = useRef(handleAppBack);
  appBackHandlerRef.current = handleAppBack;

  useEffect(() => {
    const unregisterBackHandler = registerOverlayBackHandler(() => appBackHandlerRef.current());
    const onPopState = () => {
      if (isExitingRef.current) return;
      try {
        if (window.sessionStorage.getItem(YOUTUBE_TV_RETURN_KEY) === 'true') {
          window.sessionStorage.removeItem(YOUTUBE_TV_RETURN_KEY);
          setActiveSection('home');
          setSettingsTab('general');
          setOpenMenu(null);
          window.history.pushState({ yilmaztubeApp: true }, '', window.location.href);
          return;
        }
      } catch {
        // Continue with the normal app Back behavior.
      }
      appBackHandlerRef.current();
      window.history.pushState({ yilmaztubeApp: true }, '', window.location.href);
    };

    setNativeOverlayOpen(true);
    window.history.pushState({ yilmaztubeApp: true }, '', window.location.href);
    window.addEventListener('popstate', onPopState);
    return () => {
      unregisterBackHandler();
      setNativeOverlayOpen(false);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  /* ---------------- Global TV remote keys + D-pad ---------------- */
  useEffect(() => {
    const dirs: Record<string, NavDirection> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inputType = target instanceof HTMLInputElement ? target.type : '';
      const isTextInput = Boolean(
        target &&
          ((target.tagName === 'INPUT' && inputType !== 'range') ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
      );

      // Remote microphone / search / assist hardware keys always open the in-app assistant
      if (isRemoteMicrophoneEvent(e, isTextInput)) {
        e.preventDefault();
        e.stopPropagation();
        if (document.querySelector('[data-tv-scope="profile-lock"]')) return;
        if (assistantOpenRef.current) setMicKey((k) => k + 1);
        else openVoiceAssistant(true);
        return;
      }

      if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') {
        e.preventDefault();
        appBackHandlerRef.current();
        return;
      }

      const dir = dirs[e.key];
      if (!dir) return;
      if (isTextInput || inputType === 'range') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      const sidebarActive = Boolean(document.activeElement?.closest('.nv-sidebar'));
      const profileLockActive = Boolean(document.querySelector('[data-tv-scope="profile-lock"]'));
      const exitConfirmationActive = Boolean(document.querySelector('[data-tv-scope="exit-confirm"]'));
      const scope =
        profileLockActive
          ? '[data-tv-scope="profile-lock"]'
          : exitConfirmationActive
            ? '[data-tv-scope="exit-confirm"]'
            : (dir === 'up' || dir === 'down') && sidebarActive
              ? '.nv-sidebar'
              : assistantOpenRef.current
                ? '[data-tv-scope="assistant"]'
                : playerItemRef.current
                  ? '[data-tv-scope="player"]'
                  : undefined;
      if (moveSpatialFocus(dir, scope)) e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openVoiceAssistant]);

  /* ---------------- Focus content on section change ---------------- */
  useEffect(() => {
    if (assistantOpen || playerItem) return;
    const id = window.setTimeout(() => {
      const content = document.querySelector('[data-tv-scope="content"]');
      const first = content?.querySelector<HTMLElement>('[data-tv-focusable="true"]');
      first?.focus();
    }, 70);
    return () => window.clearTimeout(id);
  }, [activeSection, settingsTab, assistantOpen, playerItem]);

  /* ---------------- Derived UI data ---------------- */
  const historyCount = history.length;
  const favoriteCount = favorites.filter((id) => allItems.some((item) => item.id === id)).length;
  const playerIndex = playerItem ? allItems.findIndex((item) => item.id === playerItem.id) : -1;
  const hasPrev = playerIndex > 0;
  const hasNext = playerIndex >= 0 && playerIndex < allItems.length - 1;
  const pageTitle =
    activeSection === 'settings' ? `Ayarlar · ${SETTINGS_TITLES[settingsTab]}` : SECTION_TITLES[activeSection];
  const breadcrumb =
    activeSection === 'settings'
      ? `Ayarlar / ${SETTINGS_TITLES[settingsTab]}`
      : `YouTube / ${SECTION_TITLES[activeSection]}`;

  const handleYouTubeChild = useCallback(
    (section: Exclude<SectionKey, 'settings'>) => {
      if (section === 'users') {
        setSettingsTab('users');
        setActiveSection('settings');
        setOpenMenu('settings');
        return;
      }
      if (section === 'home') {
        setActiveSection('home');
        setOpenMenu(null);
        return;
      }
      const route = YOUTUBE_TV_ROUTES[section];
      if (route) {
        setOpenMenu('youtube');
        openYoutubeTv(route);
      }
    },
    [openYoutubeTv]
  );

  const handleSettingsChild = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setActiveSection('settings');
    setOpenMenu('settings');
  }, []);

  const handleNavigate = useCallback((section: SectionKey) => {
    if (section === 'users') {
      setSettingsTab('users');
      setActiveSection('settings');
    } else {
      if (section === 'settings') setSettingsTab('general');
      setActiveSection(section);
    }
    setOpenMenu(
      section === 'settings' || section === 'users'
        ? 'settings'
        : section === 'home'
          ? null
          : 'youtube'
    );
  }, []);
  const profileLockTarget = users.find((user) => user.id === pendingUserId) ?? activeUser;

  return (
    <div
      className={`nv-app nv-app-menu-closed ${activeSection === 'home' ? 'nv-app-home' : ''}`}
      data-theme={settings.theme}
    >
      {activeSection !== 'home' ? (
        <Sidebar
          activeSection={activeSection}
          settingsTab={settingsTab}
          openMenu={openMenu}
          menuLockEnabled={settings.menuLockEnabled}
          locked={activeUserLocked}
          onOpenMenu={setOpenMenu}
          onSelectYouTubeChild={handleYouTubeChild}
          onSelectSettingsChild={handleSettingsChild}
        />
      ) : null}

      <main className="nv-content" aria-hidden={activeUserLocked || undefined} inert={activeUserLocked}>
        <header className="nv-header">
          <div style={{ minWidth: 0 }}>
            <div className="nv-breadcrumb">{breadcrumb}</div>
            <h1 className="nv-page-title">{pageTitle}</h1>
          </div>
          <div className="nv-header-right">
            <span className="nv-pill" aria-label={`Saat ${clock}`}>
              <Clock3 size={14} /> {clock}
            </span>
            <div className="nv-profile-switch">
              <button
                type="button"
                data-tv-focusable="true"
                className="nv-pill nv-profile-switch-trigger"
                aria-label={`Kullanıcı değiştir. Geçerli kullanıcı: ${activeUser.name}`}
                aria-expanded={userPickerOpen}
                onClick={() => setUserPickerOpen((open) => !open)}
              >
                <span
                  className="nv-avatar"
                  style={{ width: 22, height: 22, fontSize: 9.5, background: activeUser.color }}
                >
                  {initialsOf(activeUser.name)}
                </span>
                {activeUser.name}
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {userPickerOpen ? (
                <div className="nv-profile-switch-menu" role="menu" aria-label="Kullanıcı seç">
                  {users.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      role="menuitem"
                      data-tv-focusable="true"
                      className={`nv-profile-switch-option ${user.id === activeUser.id ? 'active' : ''}`}
                      onClick={() => void selectUser(user.id)}
                    >
                      <span className="nv-avatar" style={{ background: user.color, width: 26, height: 26, fontSize: 10 }}>
                        {initialsOf(user.name)}
                      </span>
                      <span>{user.name}</span>
                      {user.passwordHash ? <LockKeyhole size={13} aria-label="Şifre korumalı" /> : null}
                      {user.id === activeUser.id ? <Check size={14} aria-label="Geçerli kullanıcı" /> : null}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    data-tv-focusable="true"
                    className="nv-profile-switch-manage"
                    onClick={() => {
                      setUserPickerOpen(false);
                      handleNavigate('users');
                    }}
                  >
                    <UsersIcon size={15} /> Profilleri yönet
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary nv-btn-sm"
              onClick={() => openVoiceAssistant(false)}
            >
              <Mic size={14} /> Asistan
            </button>
          </div>
        </header>

        <div className="nv-scroll" data-tv-scope="content">
          {activeSection === 'home' ? (
            <HomeView
              stats={{
                libraryCount: allItems.length,
                favoritesCount: favoriteCount,
                historyCount,
                userCount: users.length,
              }}
              onOpenYouTube={openYoutube}
              onOpenYouTubeWeb={openYoutubeWeb}
              onNavigate={handleNavigate}
              onOpenAssistant={() => openVoiceAssistant(false)}
            />
          ) : null}

          {activeSection === 'library' ? (
            <LibraryView
              items={allItems}
              totalCount={allItems.length}
              query={libraryQuery}
              onQueryChange={setLibraryQuery}
              favorites={favorites}
              onPlay={openItem}
              onToggleFavorite={toggleFavorite}
              onPickFiles={addFiles}
              onOpenYouTube={openYoutube}
              pickFilesTrigger={filePickerRequest}
            />
          ) : null}

          {activeSection === 'history' ? (
            <HistoryView
              entries={history}
              onReplay={replayEntry}
              onRemove={(id) => setHistory((prev) => prev.filter((entry) => entry.id !== id))}
              onClear={() => {
                setHistory([]);
                notify('Geçmiş temizlendi');
              }}
            />
          ) : null}

          {activeSection === 'favorites' ? (
            <FavoritesView
              items={allItems}
              favorites={favorites}
              onPlay={openItem}
              onToggleFavorite={toggleFavorite}
              onNavigateLibrary={() => handleNavigate('library')}
            />
          ) : null}

          {activeSection === 'settings' ? (
            <>
              <SettingsView
                settings={settings}
                activeTab={settingsTab}
                onSelectTab={setSettingsTab}
                onChange={updateSettings}
              />
              {settingsTab === 'users' ? (
                <UsersView
                  users={users}
                  activeUser={activeUser}
                  activeUserId={activeUser.id}
                  onSelectUser={selectUser}
                  onAddUser={addUser}
                  onDeleteUser={deleteUser}
                  onSetPassword={setUserPassword}
                />
              ) : null}
            </>
          ) : null}
        </div>
      </main>

      {exitConfirmationOpen ? (
        <div className="nv-profile-lock-backdrop nv-exit-confirm-backdrop">
          <section
            className="nv-card nv-profile-lock-card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="nv-exit-confirm-title"
            data-tv-scope="exit-confirm"
          >
            <h2 id="nv-exit-confirm-title">Uygulamadan çıkılsın mı?</h2>
            <p>YILMAZTUBE uygulamasından çıkmak istediğinizden emin misiniz?</p>
            <div className="nv-row">
              <button
                type="button"
                autoFocus
                data-tv-focusable="true"
                className="nv-btn nv-btn-primary"
                onClick={confirmAppExit}
              >
                Çıkış yap
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                className="nv-btn"
                onClick={() => setExitConfirmationOpen(false)}
              >
                Vazgeç
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {profileLockOpen ? (
        <div className="nv-profile-lock-backdrop">
          <section
            className="nv-card nv-profile-lock-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="nv-profile-lock-title"
            data-tv-scope="profile-lock"
          >
            <span className="nv-stat-ico" aria-hidden="true">
              <LockKeyhole size={22} />
            </span>
            <h2 id="nv-profile-lock-title">{profileLockTarget.name} profili kilitli</h2>
            <p>Bu kullanıcıya geçmek için profil şifresini girin.</p>
            <form onSubmit={submitProfileUnlock}>
              <input
                type="password"
                autoComplete="current-password"
                autoFocus
                data-tv-focusable="true"
                className="nv-input"
                value={unlockPassword}
                onChange={(event) => setUnlockPassword(event.target.value)}
                placeholder="Şifre"
                aria-label={`${profileLockTarget.name} profil şifresi`}
              />
              <div className="nv-row">
                <button type="submit" data-tv-focusable="true" className="nv-btn nv-btn-primary" disabled={!unlockPassword}>
                  Kilidi aç
                </button>
                {pendingUserId && pendingUserId !== activeUser.id && !activeUserLocked ? (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    className="nv-btn"
                    onClick={() => {
                      setPendingUserId(null);
                      setUnlockPassword('');
                    }}
                  >
                    İptal
                  </button>
                ) : null}
              </div>
            </form>
            {activeUserLocked ? (
              <div className="nv-profile-lock-others">
                <span>Başka kullanıcıyla devam et</span>
                {users
                  .filter((user) => user.id !== activeUser.id && (!user.passwordHash || unlockedUserIds.has(user.id)))
                  .map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      data-tv-focusable="true"
                      className="nv-btn"
                      onClick={() => {
                        setPendingUserId(null);
                        void selectUser(user.id);
                      }}
                    >
                      {user.name}
                    </button>
                  ))}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {playerItem ? (
        <PlayerOverlay
          key="player"
          ref={playerApiRef}
          item={playerItem}
          qualityLabel={qualityLabel(settings.preferredQuality)}
          hasPrev={hasPrev}
          hasNext={hasNext}
          initialTime={savedPositionsRef.current[playerItem.id] ?? 0}
          onSavePosition={savePosition}
          onClose={closePlayer}
          onNext={() => stepPlayer(1)}
          onPrev={() => stepPlayer(-1)}
          onPickFiles={addFiles}
        />
      ) : null}

      <AssistantPanel
        open={assistantOpen}
        autoListenTrigger={autoListenTrigger}
        micKey={micKey}
        seedTranscript={assistantSeed}
        messages={messages}
        processing={assistantProcessing}
        speakReplies={settings.speakReplies}
        showTextInput={settings.assistantWindowEnabled}
        onToggleSpeakReplies={() => updateSettings({ speakReplies: !settings.speakReplies })}
        onSubmitUtterance={(utterance, alternatives, source) => {
          void handleVoiceUtterance(utterance, alternatives, source);
        }}
        onNotify={notify}
        onClose={closeVoiceAssistant}
      />

      {toast ? <div className="nv-toast">{toast}</div> : null}
    </div>
  );
}

