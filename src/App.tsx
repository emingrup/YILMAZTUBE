import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Mic } from 'lucide-react';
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
  openNativeYoutube,
  registerOverlayBackHandler,
  registerRemoteVoiceTrigger,
  setNativeOverlayOpen,
  setNativeSplashDuration,
} from './lib/nativeVoiceBridge';
import { isRemoteMicrophoneEvent, moveSpatialFocus, type NavDirection } from './lib/tvSpatialNav';
import {
  DEFAULT_USER,
  DEMO_MEDIA,
  pickAccent,
  qualityLabel,
  useClock,
  usePersistentArray,
  usePersistentState,
  useStoredSettings,
} from './lib/store';
import type { HistoryEntry, MediaItem, PlayerSettings, UserProfile } from './lib/store';
import type { SectionKey, SettingsTab, OpenMenuKey } from './lib/nav';
import { SECTION_TITLES, SETTINGS_TITLES } from './lib/nav';
import { Sidebar } from './components/Sidebar';
import { PlayerOverlay, type PlayerHandle } from './components/PlayerOverlay';
import { AssistantPanel } from './components/AssistantPanel';
import { HomeView } from './components/views/HomeView';
import { LibraryView } from './components/views/LibraryView';
import { FavoritesView, HistoryView, UsersView, nextUserColor } from './components/views/CollectionViews';
import { SettingsView } from './components/views/SettingsView';

const POSITIONS_KEY = 'yilmaztube.v1.positions';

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
  playerItem: MediaItem | null;
  assistantOpen: boolean;
  pendingIntent: PendingAgentIntent | null;
  pendingClarify: string | null;
}

export default function App() {
  const [settings, setSettings] = useStoredSettings();
  const [activeSection, setActiveSection] = useState<SectionKey>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [openMenu, setOpenMenu] = useState<OpenMenuKey>('youtube');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const clock = useClock();

  const [library, setLibrary] = usePersistentArray<MediaItem>('yilmaztube.v1.library', []);
  const [favorites, setFavorites] = usePersistentArray<string>('yilmaztube.v1.favorites', []);
  const [history, setHistory] = usePersistentArray<HistoryEntry>('yilmaztube.v1.history', []);
  const [users, setUsers] = usePersistentArray<UserProfile>('yilmaztube.v1.users', [DEFAULT_USER]);
  const [activeUserId, setActiveUserId] = usePersistentState<string | null>(
    'yilmaztube.v1.activeUser',
    DEFAULT_USER.id
  );

  const sessionUrlsRef = useRef<Map<string, string>>(new Map());
  const savedPositionsRef = useRef<Record<string, number>>(loadPositions());
  const playerApiRef = useRef<PlayerHandle | null>(null);
  const [playerItem, setPlayerItem] = useState<MediaItem | null>(null);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantProcessing, setAssistantProcessing] = useState(false);
  const [autoListenTrigger, setAutoListenTrigger] = useState(0);
  const [micKey, setMicKey] = useState(0);
  const [assistantSeed, setAssistantSeed] = useState('');
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [pendingIntent, setPendingIntent] = useState<PendingAgentIntent | null>(null);
  const [pendingClarify, setPendingClarify] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Merhaba. Komut yazın ya da mikrofon tuşuna basın.',
    },
  ]);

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

  const activeUser = useMemo<UserProfile>(() => {
    const found = users.find((u) => u.id === activeUserId);
    if (found) return found;
    return users[0] ?? DEFAULT_USER;
  }, [users, activeUserId]);

  const stateRef = useRef<AppSnapshot>({
    activeSection,
    settings,
    allItems,
    favorites,
    history,
    playerItem,
    assistantOpen,
    pendingIntent,
    pendingClarify,
  });
  stateRef.current = {
    activeSection,
    settings,
    allItems,
    favorites,
    history,
    playerItem,
    assistantOpen,
    pendingIntent,
    pendingClarify,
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
  const openYoutube = useCallback(() => {
    if (openNativeYoutube()) {
      notify('YouTube açılıyor');
      return;
    }
    try {
      window.open('https://www.youtube.com/tv', '_blank', 'noopener,noreferrer');
      notify('YouTube açılıyor');
    } catch {
      notify('YouTube açılamadı');
    }
  }, [notify]);

  const openYoutubeWeb = useCallback(() => {
    try {
      window.open('https://www.youtube.com/tv', '_blank', 'noopener,noreferrer');
    } catch {
      // Ignore popup errors
    }
    notify('YouTube Web açılıyor');
  }, [notify]);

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
    [activeUser.id, notify, setActiveUserId, setUsers]
  );

  const selectUser = useCallback(
    (id: string) => {
      setActiveUserId(id);
      const user = users.find((u) => u.id === id);
      notify(user ? `Kullanıcı: ${user.name}` : 'Kullanıcı seçildi');
    },
    [notify, setActiveUserId, users]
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
    setAssistantSeed('');
    setAssistantOpen(false);
    window.setTimeout(() => {
      const el = lastFocusRef.current;
      if (el && el.isConnected) el.focus();
    }, 60);
  }, []);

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
      } else if (cmd.settingKey && typeof cmd.settingBool === 'boolean') {
        const key = cmd.settingKey;
        (patch as Record<string, unknown>)[key] = cmd.settingBool;
      }
      return patch;
    },
    []
  );

  const executeAssistantCommand = useCallback(
    async (cmd: AssistantCommandResponse): Promise<{ label: string; reply?: string }> => {
      const st = stateRef.current;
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
              setActiveSection('users');
              return { label: 'Kullanıcılar' };
            case 'settings':
              setSettingsTab('general');
              setActiveSection('settings');
              return { label: 'Ayarlar' };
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
            ? st.allItems.find((item) => normalizeTr(item.title).includes(normalizeTr(q)))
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
          const list = st.allItems;
          const item = list[idx];
          if (item) {
            openItem(item);
            return { label: `Oynat: ${item.title}`, reply: `"${item.title}" açılıyor.` };
          }
          return { label: '', reply: 'Medya yok' };
        }

        case 'play_url':
          return { label: '', reply: 'Bağlantı oynatma yok' };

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
              setHistory([]);
              return { label: 'Geçmiş temizlendi' };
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
          setActiveSection('users');
          return { label: 'Kullanıcılar', reply: 'Kullanıcılar açıldı' };
        }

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
      closePlayer,
      openItem,
      openYoutube,
      setHistory,
      stepPlayer,
      updateSettings,
    ]
  );

  const buildContext = useCallback((keepOpen: boolean): AgentContext => {
    const st = stateRef.current;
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
      visibleVideos: [],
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
        const { clauses, endedWithTamam } = splitVoiceCommandChain(clean, st.settings.wakeWord);
        let finalResult: AgentResult;
        let finalLabel = '';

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
          }
          const base: AgentResult = last ?? {
            actionType: 'answer_only',
            reply: 'Komut anlaşılamadı.',
          };
          finalResult = {
            ...base,
            reply: replies.join(' '),
            closeAssistant: Boolean(endedWithTamam || base.closeAssistant),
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

        const shouldClose = Boolean(finalResult.closeAssistant || endedWithTamam);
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

  /* ---------------- Hardware Back while an overlay is open ---------------- */
  useEffect(() => {
    return registerOverlayBackHandler(() => {
      if (assistantOpenRef.current) closeVoiceAssistant();
      else if (playerItemRef.current) closePlayer();
    });
  }, [closePlayer, closeVoiceAssistant]);

  useEffect(() => {
    setNativeOverlayOpen(assistantOpen || Boolean(playerItem));
  }, [assistantOpen, playerItem]);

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
        if (assistantOpenRef.current) setMicKey((k) => k + 1);
        else openVoiceAssistant(true);
        return;
      }

      if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') {
        if (assistantOpenRef.current) {
          e.preventDefault();
          closeVoiceAssistant();
          return;
        }
        if (playerItemRef.current) {
          e.preventDefault();
          closePlayer();
          return;
        }
        if (!isTextInput) {
          const sidebarFocus =
            document.querySelector<HTMLElement>('.nv-sidebar [data-tv-focusable="true"]');
          sidebarFocus?.focus();
        }
        return;
      }

      const dir = dirs[e.key];
      if (!dir) return;
      if (isTextInput || inputType === 'range') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      const scope = assistantOpenRef.current
        ? '[data-tv-scope="assistant"]'
        : playerItemRef.current
          ? '[data-tv-scope="player"]'
          : undefined;
      if (moveSpatialFocus(dir, scope)) e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closePlayer, closeVoiceAssistant, openVoiceAssistant]);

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
      setActiveSection(section);
      setOpenMenu('youtube');
      if (section === 'home') openYoutube();
    },
    [openYoutube]
  );

  const handleSettingsChild = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setActiveSection('settings');
    setOpenMenu('settings');
  }, []);

  const handleNavigate = useCallback((section: SectionKey) => {
    if (section === 'settings') setSettingsTab('general');
    setActiveSection(section);
    setOpenMenu(section === 'settings' ? 'settings' : 'youtube');
  }, []);

  return (
    <div className="nv-app">
      <Sidebar
        activeSection={activeSection}
        settingsTab={settingsTab}
        openMenu={openMenu}
        menuLockEnabled={settings.menuLockEnabled}
        activeUserName={activeUser.name}
        activeUserColor={activeUser.color}
        onOpenMenu={setOpenMenu}
        onSelectYouTubeChild={handleYouTubeChild}
        onSelectSettingsChild={handleSettingsChild}
      />

      <main className="nv-content">
        <header className="nv-header">
          <div style={{ minWidth: 0 }}>
            <div className="nv-breadcrumb">{breadcrumb}</div>
            <h1 className="nv-page-title">{pageTitle}</h1>
          </div>
          <div className="nv-header-right">
            <span className="nv-pill" aria-label={`Saat ${clock}`}>
              <Clock3 size={14} /> {clock}
            </span>
            <span className="nv-pill">
              <span
                className="nv-avatar"
                style={{ width: 22, height: 22, fontSize: 9.5, background: activeUser.color }}
              >
                {initialsOf(activeUser.name)}
              </span>
              {activeUser.name}
            </span>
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

          {activeSection === 'users' ? (
            <UsersView
              users={users}
              activeUserId={activeUser.id}
              onSelectUser={selectUser}
              onAddUser={addUser}
              onDeleteUser={deleteUser}
            />
          ) : null}

          {activeSection === 'settings' ? (
            <SettingsView
              settings={settings}
              activeTab={settingsTab}
              onSelectTab={setSettingsTab}
              onChange={updateSettings}
            />
          ) : null}
        </div>
      </main>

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

