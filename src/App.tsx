import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  FolderInput,
  Menu,
  Mic,
  Play,
  Search,
  Tv,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { ControlDock } from './components/ControlDock';
import { FolderPickerModal } from './components/FolderPickerModal';
import { LibraryView } from './components/LibraryView';
import { SeriesMoviesView } from './components/SeriesMoviesView';
import { Sidebar } from './components/Sidebar';
import { PlayerView, type PlayerHandle } from './components/PlayerView';
import { RepoSectionView } from './components/RepoSectionView';
import { SettingsView } from './components/SettingsView';
import { VoiceAssistantPanel } from './components/VoiceAssistantPanel';
import { InteractiveVoicePopup } from './components/InteractiveVoicePopup';
import {
  extractYouTubeVideoId,
  isDirectMediaUrl,
  isSafeHttpUrl,
} from './lib/tvEngine';
import { isRemoteMicrophoneEvent, moveSpatialFocus } from './lib/tvSpatialNav';
import { registerRemoteVoiceTrigger } from './lib/nativeVoiceBridge';
import {
  SAFE_SEARCH_BLOCK_MESSAGE,
  filterSafeItems,
  isAdultQuery,
  isAdultUrl,
} from './lib/safeSearch';
import { useWakeWord } from './lib/useWakeWord';
import {
  DEFAULT_WAKE_WORD,
  extractVoiceSearchProvider,
  normalizeTr,
  pickBestVoiceCommand,
  providerBadgeReplyNote,
  qualityDisplayLabel,
  runLocalVoiceAgent,
  sanitizeWakeWord,
  splitVoiceCommandChain,
  type AgentContext,
  type RepoResultChoice,
} from './lib/voiceAgent';
import { speakGentleTurkish } from './lib/voiceSynthesis';
import type {
  AssistantCommandResponse,
  AssistantMessage,
  CustomPlaylistItem,
  DownloadFeedback,
  DownloadFormat,
  EngineSettings,
  ExternalRepo,
  ExternalSearchSite,
  FolderColor,
  LibraryFolder,
  MediaProviderFilter,
  MediaSearchMode,
  OrientationPreference,
  PendingAgentIntent,
  RepoProviderItem,
  RepoSearchCandidate,
  SidebarSection,
  UserAccount,
  VideoItem,
  VideoQuality,
} from './types';

const STORAGE_SETTINGS_KEY = 'novatv.settings.v1';
const STORAGE_LIBRARY_KEY = 'novatv.library.v1';
const STORAGE_LIBRARY_FOLDERS_KEY = 'novatv.library_folders.v1';
const STORAGE_HISTORY_KEY = 'novatv.history.v1';
const STORAGE_ACCOUNT_KEY = 'novatv.account.v1';
const STORAGE_CUSTOM_SOURCES_KEY = 'novatv.custom_sources.v1';
const STORAGE_EXTERNAL_SITES_KEY = 'novatv.external_sites.v1';
const STORAGE_EXTERNAL_REPOS_KEY = 'novatv.external_repos.v1';
const STORAGE_SILENT_MIC_MIGRATION_KEY = 'novatv.silent_mic_v1';

function isTvBoxEnvironment(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (
    /Android.*TV|BRAVIA|AFT|SmartTV|Tizen|Web0S|GoogleTV|MiBOX|Shield|FireTV|OTT|\bTV\b/i.test(
      ua
    )
  ) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
    if (coarse && noHover && window.innerWidth >= 960) return true;
  }
  return false;
}

const DEFAULT_SETTINGS: EngineSettings = {
  adblockEnabled: true,
  audioGuardEnabled: true,
  nonStopEnabled: true,
  fasterWebEnabled: true,
  sponsorBlockEnabled: true,
  menuLockEnabled: true,
  wakeWordEnabled: false,
  wakeWord: DEFAULT_WAKE_WORD,
  assistantWindowEnabled: true,
  tvAutoFullscreenEnabled: isTvBoxEnvironment(),
  turkishDubbedEnabled: true,
  subtitlesDisabled: true,
  voiceStyle: 'yabanci_narin',
  preferredQuality: 'default',
  downloadFormat: 'mp4',
  downloadMode: 'video',
};

const VALID_QUALITIES = new Set<VideoQuality>([
  'default',
  'hd1080',
  'hd720',
  'large',
  'medium',
]);

const VALID_FORMATS = new Set<DownloadFormat>(['mp4', 'mp3', 'm4a']);

const SECTION_QUERIES: Partial<Record<SidebarSection, string>> = {
  home: 'türkçe belgesel 4k',
  series_movies: 'türkçe dublaj full film tek parça',
  music: 'canlı akustik konser',
  live: 'canlı yayın haber',
  gaming: 'oyun inceleme',
  news: 'güncel haberler türkiye',
  sports: 'spor özetleri',
};

const SECTION_TITLES: Record<SidebarSection, string> = {
  home: 'Öne Çıkanlar',
  series_movies: 'Dizi & Film',
  search: 'Arama Sonuçları',
  subscriptions: 'Geçmiş',
  library: 'Sık Kullanılanlar & Kitaplık',
  music: 'Müzik',
  live: 'Canlı',
  gaming: 'Oyun',
  news: 'Haberler',
  sports: 'Spor',
  settings: 'Ayarlar',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function loadSettings(): EngineSettings {
  const parsed = loadJson<unknown>(STORAGE_SETTINGS_KEY, null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return DEFAULT_SETTINGS;
  }
  const rec = parsed as Partial<EngineSettings>;
  const downloadMode = rec.downloadMode === 'audio' ? 'audio' : 'video';
  const downloadFormat: DownloadFormat =
    rec.downloadFormat && VALID_FORMATS.has(rec.downloadFormat)
      ? rec.downloadFormat
      : downloadMode === 'audio'
        ? 'm4a'
        : 'mp4';

  const preferredQuality: VideoQuality =
    rec.preferredQuality && VALID_QUALITIES.has(rec.preferredQuality)
      ? rec.preferredQuality
      : DEFAULT_SETTINGS.preferredQuality;

  return {
    adblockEnabled:
      typeof rec.adblockEnabled === 'boolean' ? rec.adblockEnabled : DEFAULT_SETTINGS.adblockEnabled,
    audioGuardEnabled:
      typeof rec.audioGuardEnabled === 'boolean'
        ? rec.audioGuardEnabled
        : DEFAULT_SETTINGS.audioGuardEnabled,
    nonStopEnabled:
      typeof rec.nonStopEnabled === 'boolean' ? rec.nonStopEnabled : DEFAULT_SETTINGS.nonStopEnabled,
    fasterWebEnabled:
      typeof rec.fasterWebEnabled === 'boolean'
        ? rec.fasterWebEnabled
        : DEFAULT_SETTINGS.fasterWebEnabled,
    sponsorBlockEnabled:
      typeof rec.sponsorBlockEnabled === 'boolean'
        ? rec.sponsorBlockEnabled
        : DEFAULT_SETTINGS.sponsorBlockEnabled,
    menuLockEnabled:
      typeof rec.menuLockEnabled === 'boolean' ? rec.menuLockEnabled : DEFAULT_SETTINGS.menuLockEnabled,
    wakeWordEnabled: (() => {
      try {
        if (!window.localStorage.getItem(STORAGE_SILENT_MIC_MIGRATION_KEY)) {
          window.localStorage.setItem(STORAGE_SILENT_MIC_MIGRATION_KEY, '1');
          const next = { ...rec, wakeWordEnabled: false };
          window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
          return false;
        }
      } catch {
        return false;
      }
      return typeof rec.wakeWordEnabled === 'boolean'
        ? rec.wakeWordEnabled
        : DEFAULT_SETTINGS.wakeWordEnabled;
    })(),
    wakeWord: sanitizeWakeWord(typeof rec.wakeWord === 'string' ? rec.wakeWord : DEFAULT_SETTINGS.wakeWord),
    assistantWindowEnabled:
      typeof rec.assistantWindowEnabled === 'boolean'
        ? rec.assistantWindowEnabled
        : DEFAULT_SETTINGS.assistantWindowEnabled,
    tvAutoFullscreenEnabled:
      typeof rec.tvAutoFullscreenEnabled === 'boolean'
        ? rec.tvAutoFullscreenEnabled
        : DEFAULT_SETTINGS.tvAutoFullscreenEnabled,
    turkishDubbedEnabled:
      typeof rec.turkishDubbedEnabled === 'boolean'
        ? rec.turkishDubbedEnabled
        : DEFAULT_SETTINGS.turkishDubbedEnabled,
    subtitlesDisabled:
      typeof rec.subtitlesDisabled === 'boolean'
        ? rec.subtitlesDisabled
        : DEFAULT_SETTINGS.subtitlesDisabled,
    voiceStyle:
      rec.voiceStyle === 'turkce_kadin' || rec.voiceStyle === 'yabanci_narin'
        ? rec.voiceStyle
        : DEFAULT_SETTINGS.voiceStyle,
    preferredQuality,
    downloadFormat,
    downloadMode,
  };
}

function loadVideoList(key: string): VideoItem[] {
  const parsed = loadJson<unknown>(key, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is VideoItem => {
    if (!item || typeof item !== 'object') return false;
    const v = item as Partial<VideoItem>;
    return (
      typeof v.id === 'string' &&
      typeof v.title === 'string' &&
      typeof v.channel === 'string' &&
      typeof v.url === 'string' &&
      isSafeHttpUrl(v.url) &&
      (v.source === 'youtube' || v.source === 'direct')
    );
  });
}

const VALID_FOLDER_COLORS = new Set<FolderColor>(['blue', 'green', 'amber', 'rose', 'violet']);

function loadLibraryFolders(): LibraryFolder[] {
  const parsed = loadJson<unknown>(STORAGE_LIBRARY_FOLDERS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is Partial<LibraryFolder> => Boolean(item && typeof item === 'object'))
    .filter((f) => typeof f.id === 'string' && typeof f.name === 'string' && f.name.trim().length > 0)
    .map((f) => ({
      id: f.id as string,
      name: (f.name as string).trim(),
      color: f.color && VALID_FOLDER_COLORS.has(f.color) ? f.color : 'blue',
      createdAt: typeof f.createdAt === 'string' ? f.createdAt : new Date().toISOString(),
    }));
}

function loadAccount(): UserAccount | null {
  const parsed = loadJson<unknown>(STORAGE_ACCOUNT_KEY, null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const rec = parsed as Partial<UserAccount>;
  if (typeof rec.name !== 'string' || !rec.name.trim()) return null;
  return {
    name: rec.name.trim(),
    email: typeof rec.email === 'string' && rec.email.trim() ? rec.email.trim() : undefined,
    signedInAt: typeof rec.signedInAt === 'string' ? rec.signedInAt : new Date().toISOString(),
  };
}

function normalizeExternalSiteUrl(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const testUrl = candidate.replace(/\{query\}|%s/gi, 'test');
  if (!isSafeHttpUrl(testUrl)) return null;
  return candidate;
}

function loadExternalSites(): ExternalSearchSite[] {
  const parsed = loadJson<unknown>(STORAGE_EXTERNAL_SITES_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is Partial<ExternalSearchSite> => Boolean(item && typeof item === 'object'))
    .filter((s) => typeof s.id === 'string' && typeof s.url === 'string' && normalizeExternalSiteUrl(s.url) !== null)
    .slice(0, 25)
    .map((s) => {
      const url = normalizeExternalSiteUrl(s.url as string)!;
      const fallbackHost = (() => {
        try {
          return new URL(url.replace(/\{query\}|%s/gi, 'test')).hostname.replace(/^www\./i, '');
        } catch {
          return 'Harici Site';
        }
      })();
      return {
        id: s.id as string,
        name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : fallbackHost,
        url,
        enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
        addedAt: typeof s.addedAt === 'string' ? s.addedAt : new Date().toISOString(),
      };
    });
}

function loadExternalRepos(): ExternalRepo[] {
  const parsed = loadJson<unknown>(STORAGE_EXTERNAL_REPOS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is Partial<ExternalRepo> => Boolean(item && typeof item === 'object'))
    .filter((r) => typeof r.id === 'string' && typeof r.name === 'string' && typeof r.url === 'string' && isSafeHttpUrl(r.url))
    .slice(0, 20)
    .map((r) => {
      const safeProviders: RepoProviderItem[] = Array.isArray(r.providers)
        ? r.providers
            .filter((p): p is RepoProviderItem => Boolean(p && typeof p === 'object' && typeof p.name === 'string' && typeof p.url === 'string' && isSafeHttpUrl(p.url)))
            .slice(0, 40)
        : [];
      return {
        id: r.id as string,
        name: (r.name as string).trim(),
        description: typeof r.description === 'string' ? r.description : undefined,
        url: r.url as string,
        manifestUrl: typeof r.manifestUrl === 'string' && isSafeHttpUrl(r.manifestUrl) ? r.manifestUrl : undefined,
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        providers: safeProviders,
        addedAt: typeof r.addedAt === 'string' ? r.addedAt : new Date().toISOString(),
      };
    });
}

export function App() {
  const [settings, setSettings] = useState<EngineSettings>(loadSettings);
  const [account, setAccount] = useState<UserAccount | null>(loadAccount);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [library, setLibrary] = useState<VideoItem[]>(() => loadVideoList(STORAGE_LIBRARY_KEY));
  const [libraryFolders, setLibraryFolders] = useState<LibraryFolder[]>(loadLibraryFolders);
  const [selectedLibraryFolder, setSelectedLibraryFolder] = useState<string>('all');
  const [folderPickerVideo, setFolderPickerVideo] = useState<VideoItem | null>(null);
  const [history, setHistory] = useState<VideoItem[]>(() => loadVideoList(STORAGE_HISTORY_KEY));

  const [activeSection, setActiveSection] = useState<SidebarSection>('home');
  const [activeRepoId, setActiveRepoId] = useState<string | null>(null);
  const activeRepoIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeRepoIdRef.current = activeRepoId;
  }, [activeRepoId]);
  const [dockVisible, setDockVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null);
  const [navStack, setNavStack] = useState<Array<VideoItem | null>>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [fillScreen, setFillScreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [orientationMode, setOrientationMode] = useState<OrientationPreference>('auto');
  const [toast, setToast] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<DownloadFeedback>({
    state: 'idle',
    message: '',
  });

  // Voice Assistant state
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantListening, setAssistantListening] = useState(false);
  const [autoListenTrigger, setAutoListenTrigger] = useState(0);
  const [musicListenTrigger, setMusicListenTrigger] = useState(0);
  const [assistantSeedTranscript, setAssistantSeedTranscript] = useState('');
  const [assistantProcessing, setAssistantProcessing] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [pendingIntent, setPendingIntent] = useState<PendingAgentIntent | null>(null);
  const [pendingClarifyText, setPendingClarifyText] = useState<string | null>(null);
  const [mediaMode, setMediaMode] = useState<MediaSearchMode>('all');
  const [mediaProvider, setMediaProvider] = useState<MediaProviderFilter>('all');
  const [mediaQuery, setMediaQuery] = useState<string>('');
  const [customItems, setCustomItems] = useState<CustomPlaylistItem[]>(() => {
    const raw = loadJson<unknown>(STORAGE_CUSTOM_SOURCES_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter((it): it is CustomPlaylistItem => {
      if (!it || typeof it !== 'object') return false;
      const c = it as Partial<CustomPlaylistItem>;
      return (
        typeof c.id === 'string' &&
        typeof c.title === 'string' &&
        typeof c.url === 'string' &&
        isSafeHttpUrl(c.url) &&
        typeof c.group === 'string'
      );
    });
  });
  const [externalSites, setExternalSites] = useState<ExternalSearchSite[]>(loadExternalSites);
  const [externalRepos, setExternalRepos] = useState<ExternalRepo[]>(loadExternalRepos);
  const [repoSearchResults, setRepoSearchResults] = useState<RepoSearchCandidate[]>([]);
  const [repoLoading, setRepoLoading] = useState(false);
  const [openSitesTabTrigger, setOpenSitesTabTrigger] = useState(0);
  const [voiceSessionActive, setVoiceSessionActive] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [assistantFullWindow, setAssistantFullWindow] = useState(false);
  const [voiceLiveTranscript, setVoiceLiveTranscript] = useState('');
  const [voicePopupReply, setVoicePopupReply] = useState<{
    text: string;
    actionLabel?: string;
    error?: boolean;
  } | null>(null);
  const [voiceSearchCandidates, setVoiceSearchCandidates] = useState<VideoItem[]>([]);
  const [pendingSelectedVideo, setPendingSelectedVideo] = useState<VideoItem | null>(null);

  const appContainerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<PlayerHandle>(null);
  const mainInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef<number>(0);
  const autoFallbackCountRef = useRef<number>(0);
  const downloadTimerRef = useRef<number | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const speakingCooldownTimerRef = useRef<number | null>(null);
  const voiceSessionRef = useRef(false);
  const extractWebUrlRef = useRef<(url: string) => Promise<boolean>>(async () => false);
  const clientSearchCacheRef = useRef<Map<string, { items: VideoItem[]; ts: number }>>(new Map());
  const lastRepoResultsRef = useRef<VideoItem[]>([]);
  const lastRepoChoicesRef = useRef<RepoResultChoice[]>([]);
  const lastSearchCandidatesRef = useRef<VideoItem[]>([]);
  const pendingSelectedVideoRef = useRef<VideoItem | null>(null);
  const lastVoiceSearchProviderRef = useRef<MediaProviderFilter>('all');

  useEffect(() => {
    saveJson(STORAGE_SETTINGS_KEY, settings);
  }, [settings]);

  useEffect(() => {
    saveJson(STORAGE_LIBRARY_KEY, library);
  }, [library]);

  useEffect(() => {
    saveJson(STORAGE_LIBRARY_FOLDERS_KEY, libraryFolders);
  }, [libraryFolders]);

  useEffect(() => {
    saveJson(STORAGE_HISTORY_KEY, history);
  }, [history]);

  useEffect(() => {
    saveJson(STORAGE_CUSTOM_SOURCES_KEY, customItems);
  }, [customItems]);

  useEffect(() => {
    saveJson(STORAGE_EXTERNAL_SITES_KEY, externalSites);
    clientSearchCacheRef.current.clear();
  }, [externalSites]);

  useEffect(() => {
    saveJson(STORAGE_EXTERNAL_REPOS_KEY, externalRepos);
    clientSearchCacheRef.current.clear();
  }, [externalRepos]);

  useEffect(() => {
    if (account) {
      saveJson(STORAGE_ACCOUNT_KEY, account);
    } else {
      try {
        window.localStorage.removeItem(STORAGE_ACCOUNT_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, [account]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const warmVoices = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.addEventListener?.('voiceschanged', warmVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', warmVoices);
      };
    }
    return undefined;
  }, []);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
      if (followUpTimerRef.current !== null) {
        window.clearTimeout(followUpTimerRef.current);
      }
      if (speakingCooldownTimerRef.current !== null) {
        window.clearTimeout(speakingCooldownTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const speakAssistantReply = useCallback(
    (text: string, onDone?: () => void) => {
      if (!speakReplies || !text.trim()) {
        onDone?.();
        return;
      }
      if (speakingCooldownTimerRef.current !== null) {
        window.clearTimeout(speakingCooldownTimerRef.current);
        speakingCooldownTimerRef.current = null;
      }
      setIsAssistantSpeaking(true);
      speakGentleTurkish(text, settings.voiceStyle, () => {
        speakingCooldownTimerRef.current = window.setTimeout(() => {
          setIsAssistantSpeaking(false);
          speakingCooldownTimerRef.current = null;
        }, 550);
        onDone?.();
      });
    },
    [speakReplies, settings.voiceStyle]
  );

  const applyFullscreen = useCallback(
    async (force?: boolean, silent = false) => {
      const wantEnter = typeof force === 'boolean' ? force : !document.fullscreenElement;
      if (wantEnter) {
        const targetEl = appContainerRef.current ?? document.documentElement;
        if (targetEl?.requestFullscreen) {
          try {
            await targetEl.requestFullscreen();
            setIsFullscreen(true);
            if (!silent) notify('Tam ekran açıldı.');
            return;
          } catch {
            // Browser/iframe blocked native Fullscreen API; fall back to edge-to-edge fill mode
          }
        }
        setFillScreen(true);
        if (!silent) notify('Tarayıcı tam ekranı kısıtladı; ekranı kaplama modu açıldı.');
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          try {
            await document.exitFullscreen();
          } catch {
            // Ignore exit errors
          }
        }
        setIsFullscreen(false);
        if (!silent) notify('Tam ekrandan çıkıldı.');
      }
    },
    [notify]
  );

  const toggleFillScreen = useCallback(
    (force?: boolean) => {
      setFillScreen((prev) => {
        const next = typeof force === 'boolean' ? force : !prev;
        if (next) {
          setDockVisible(false);
          notify(
            currentVideo
              ? 'Ekranı kaplama modu açıldı (çıkmak için Esc).'
              : 'Ekranı kaplama modu hazır; video açıldığında tüm ekranı kaplayacak.'
          );
        } else {
          notify('Normal görünüme dönüldü.');
        }
        return next;
      });
    },
    [currentVideo, notify]
  );

  const applyOrientation = useCallback(
    async (mode: OrientationPreference) => {
      setOrientationMode(mode);
      const orientationApi = (
        screen as unknown as {
          orientation?: {
            lock?: (orientation: string) => Promise<void>;
            unlock?: () => void;
          };
        }
      ).orientation;

      if (mode === 'auto') {
        try {
          orientationApi?.unlock?.();
        } catch {
          // Ignore unlock failure
        }
        notify('Ekran yönü otomatiğe alındı.');
        return;
      }

      try {
        if (orientationApi?.lock) {
          await orientationApi.lock(mode);
          notify(mode === 'landscape' ? 'Yatay moda geçildi.' : 'Dikey moda geçildi.');
          return;
        }
      } catch {
        // Desktop / embedded iframes often disallow ScreenOrientation.lock unless fullscreen
      }

      notify(
        mode === 'landscape'
          ? 'Yatay mod tercih edildi (destekleyen cihazlarda ekran döndürülür).'
          : 'Dikey mod tercih edildi (destekleyen cihazlarda ekran döndürülür).'
      );
    },
    [notify]
  );

  const cycleOrientation = useCallback(() => {
    const next: OrientationPreference =
      orientationMode === 'auto'
        ? 'landscape'
        : orientationMode === 'landscape'
          ? 'portrait'
          : 'auto';
    void applyOrientation(next);
  }, [orientationMode, applyOrientation]);

  const performSearch = useCallback(
    async (
      query: string,
      adblockEnabled: boolean,
      preferFullLength = false,
      mode: MediaSearchMode = 'all',
      provider: MediaProviderFilter = 'all',
      overrideExternalSites?: Array<{
        url: string;
        name: string;
        isRepo?: boolean;
        repoName?: string;
      }>
    ): Promise<VideoItem[]> => {
      const trimmed = query.trim();
      if (!trimmed) return [];
      if (isAdultQuery(trimmed)) {
        setResults([]);
        setLoading(false);
        setSearchError(SAFE_SEARCH_BLOCK_MESSAGE);
        notify(SAFE_SEARCH_BLOCK_MESSAGE);
        return [];
      }
      searchAbortRef.current?.abort();
      const seq = ++searchSeqRef.current;

      const activeExternalSites = overrideExternalSites
        ? overrideExternalSites.slice(0, 48)
        : [
            ...externalRepos
              .filter((r) => r.enabled)
              .flatMap((r) =>
                r.providers
                  .map((p) => ({
                    url:
                      p.siteUrl ||
                      (p.url && !/\.cs3(\?|$)/i.test(p.url) ? p.url : ''),
                    name: p.name || r.name,
                    isRepo: true,
                    repoName: r.name,
                  }))
                  .filter((entry) =>
                    entry.url && isSafeHttpUrl(entry.url.replace(/\{query\}|%s/gi, 'test'))
                  )
              ),
            ...externalSites
              .filter((s) => s.enabled)
              .map((s) => ({
                url: s.url,
                name: s.name,
                isRepo: false,
                repoName: undefined as string | undefined,
              })),
          ].slice(0, 48);

      const explicitTurkishDub = /\b(t[uü]rk[cç]e\s+dublaj|tr\s+dublaj)\s*$/i.test(trimmed);
      const sitesKey = activeExternalSites.map((s) => `${s.isRepo ? 'R' : 'S'}:${s.url}`).join('|');
      const cacheKey = `${trimmed.toLocaleLowerCase('tr-TR')}|${adblockEnabled ? 1 : 0}|${
        explicitTurkishDub ? 1 : 0
      }|${preferFullLength ? 1 : 0}|${mode}|${provider}|${sitesKey}`;
      const cached = clientSearchCacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.ts < 300_000) {
        setSearchError(cached.items.length > 0 ? null : 'Eşleşen güvenli içerik bulunamadı.');
        setResults(cached.items);
        setLoading(false);
        return cached.items;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;

      setLoading(true);
      setSearchError(null);
      try {
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            q: trimmed,
            adblock: adblockEnabled,
            dub: explicitTurkishDub,
            full: preferFullLength,
            mode,
            provider,
            externalSites: activeExternalSites,
          }),
          signal: controller.signal,
        });
        const data = (await res.json()) as { results?: VideoItem[]; error?: string };
        if (seq !== searchSeqRef.current) return [];
        const list = filterSafeItems(Array.isArray(data.results) ? data.results : []);
        if (clientSearchCacheRef.current.size >= 80) {
          const oldestKey = clientSearchCacheRef.current.keys().next().value;
          if (oldestKey) clientSearchCacheRef.current.delete(oldestKey);
        }
        clientSearchCacheRef.current.set(cacheKey, { items: list, ts: Date.now() });
        if (list.length > 0) {
          setResults(list);
          return list;
        }
        setResults([]);
        setSearchError(data.error || 'Sonuç bulunamadı.');
        return [];
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return [];
        if (seq !== searchSeqRef.current) return [];
        setResults([]);
        setSearchError(
          'Arama servisine şu an ulaşılamıyor. Doğrudan bir YouTube veya MP4/M3U8 URL girebilirsiniz.'
        );
        return [];
      } finally {
        if (seq === searchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [externalSites, externalRepos]
  );

  // Load initial home feed once
  const initialAdblockRef = useRef(settings.adblockEnabled);
  useEffect(() => {
    void performSearch(SECTION_QUERIES.home || 'türkçe belgesel 4k', initialAdblockRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openVideo = useCallback(
    (video: VideoItem) => {
      if (video.requiresExtract && !video.streamType) {
        void extractWebUrlRef.current(video.url);
        return;
      }
      autoFallbackCountRef.current = 0;
      setNavStack((prev) => [...prev, currentVideo]);
      setCurrentVideo(video);
      setIsPlaying(true);
      setHistory((prev) => [video, ...prev.filter((item) => item.id !== video.id)].slice(0, 30));

      // On TV Box (or when TV Auto-Fullscreen is enabled), spread every opened video full-screen edge-to-edge
      if (settings.tvAutoFullscreenEnabled || isTvBoxEnvironment()) {
        setFillScreen(true);
        setDockVisible(false);
        void applyFullscreen(true, true);
      }
    },
    [currentVideo, settings.tvAutoFullscreenEnabled, applyFullscreen]
  );

  const extractAndPlayWebUrl = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      const target = rawUrl.trim();
      if (!isSafeHttpUrl(target)) {
        notify('Geçerli bir http:// veya https:// bağlantısı girin.');
        return false;
      }

      if (isDirectMediaUrl(target)) {
        setDockVisible(false);
        const isHls = /\.m3u8(\?|$)/i.test(target);
        openVideo({
          id: target,
          title: decodeURIComponent(target.split('/').pop()?.split('?')[0] || 'Doğrudan Akış'),
          channel: new URL(target).hostname,
          thumbnail: '/icon.png',
          url: target,
          source: 'direct',
          provider: isHls ? 'Web HLS (M3U8)' : 'Web MP4',
          streamType: isHls ? 'hls' : 'mp4',
          isFullLength: true,
        });
        return true;
      }

      notify('Web kaynağından M3U8 / MP4 akışı yakalanıyor...');
      try {
        const res = await fetch('/api/extract-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: target }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          streamUrl?: string;
          streamType?: 'hls' | 'mp4';
          title?: string;
          thumbnail?: string;
          channel?: string;
          referer?: string;
          error?: string;
        };
        if (res.ok && data.ok && data.streamUrl && isSafeHttpUrl(data.streamUrl)) {
          setDockVisible(false);
          openVideo({
            id: data.streamUrl,
            title: data.title || new URL(target).hostname,
            channel: data.channel || new URL(target).hostname,
            thumbnail: data.thumbnail && isSafeHttpUrl(data.thumbnail) ? data.thumbnail : '/icon.png',
            url: data.streamUrl,
            source: 'direct',
            provider: data.streamType === 'hls' ? 'Web HLS (M3U8)' : 'Web MP4',
            streamType: data.streamType,
            streamReferer: data.referer && isSafeHttpUrl(data.referer) ? data.referer : undefined,
            isFullLength: true,
          });
          notify('Doğrudan yayın akışı yakalandı ve oynatılıyor.');
          return true;
        }
        notify(data.error || 'Bu sayfada doğrudan M3U8/MP4 akışı bulunamadı.');
      } catch {
        notify('Web akışı yakalanırken bağlantı hatası oluştu.');
      }
      return false;
    },
    [notify, openVideo]
  );

  useEffect(() => {
    extractWebUrlRef.current = extractAndPlayWebUrl;
  }, [extractAndPlayWebUrl]);

  const resolveAndPlayOrSearch = useCallback(
    async (rawInput: string) => {
      const input = rawInput.trim();
      if (!input) return;
      if (isAdultUrl(input) || isAdultQuery(input)) {
        notify(SAFE_SEARCH_BLOCK_MESSAGE);
        return;
      }

      const ytId = extractYouTubeVideoId(input);
      if (ytId) {
        setDockVisible(false);
        try {
          const res = await fetch(`/api/oembed?url=${encodeURIComponent(input)}`);
          if (res.ok) {
            const meta = (await res.json()) as VideoItem;
            openVideo(meta);
            return;
          }
        } catch {
          // Fallback to direct embed metadata
        }
        openVideo({
          id: ytId,
          title: `YouTube Video (${ytId})`,
          channel: 'YouTube',
          thumbnail: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${ytId}`,
          source: 'youtube',
        });
        return;
      }

      if (isDirectMediaUrl(input)) {
        setDockVisible(false);
        const isHls = /\.m3u8(\?|$)/i.test(input);
        openVideo({
          id: input,
          title: decodeURIComponent(input.split('/').pop()?.split('?')[0] || 'Doğrudan Medya'),
          channel: new URL(input).hostname,
          thumbnail: '/icon.png',
          url: input,
          source: 'direct',
          provider: isHls ? 'Web HLS (M3U8)' : 'Web MP4',
          streamType: isHls ? 'hls' : 'mp4',
          isFullLength: true,
        });
        return;
      }

      // Any non-YouTube web URL -> auto-capture .m3u8 / .mp4 stream
      if (isSafeHttpUrl(input)) {
        await extractAndPlayWebUrl(input);
        return;
      }

      setFillScreen(false);
      setActiveSection('search');
      setDockVisible(false);
      const { cleanedQuery, providerFilter } = extractVoiceSearchProvider(input);
      const effectiveInput = cleanedQuery || input;
      const found = await performSearch(
        effectiveInput,
        settings.adblockEnabled,
        true,
        'all',
        providerFilter ?? 'all'
      );
      if (found.length > 0) {
        openVideo(found[0]);
      } else {
        setCurrentVideo(null);
      }
    },
    [openVideo, performSearch, settings.adblockEnabled, extractAndPlayWebUrl]
  );

  const handleGoHome = useCallback(() => {
    setCurrentVideo(null);
    setFillScreen(false);
    setActiveSection('home');
    setDockVisible(false);
    void performSearch(SECTION_QUERIES.home || 'türkçe belgesel 4k', settings.adblockEnabled);
  }, [performSearch, settings.adblockEnabled]);

  const handleGoBack = useCallback(() => {
    setFillScreen(false);
    if (navStack.length === 0) {
      if (currentVideo) setCurrentVideo(null);
      return;
    }
    const nextStack = [...navStack];
    const prevVideo = nextStack.pop() ?? null;
    setNavStack(nextStack);
    setCurrentVideo(prevVideo);
  }, [navStack, currentVideo]);

  const handleSelectSection = useCallback(
    (section: SidebarSection) => {
      setActiveRepoId(null);
      activeRepoIdRef.current = null;
      setCurrentVideo(null);
      setFillScreen(false);
      setActiveSection(section);
      if (section === 'search') {
        window.setTimeout(() => mainInputRef.current?.focus(), 60);
        return;
      }
      if (section === 'series_movies') {
        const q =
          mediaQuery.trim() ||
          SECTION_QUERIES.series_movies ||
          'türkçe dublaj full film tek parça';
        void performSearch(q, settings.adblockEnabled, true, mediaMode, mediaProvider);
        return;
      }
      const q = SECTION_QUERIES[section];
      if (q) {
        void performSearch(q, settings.adblockEnabled);
      }
    },
    [performSearch, settings.adblockEnabled, mediaQuery, mediaMode, mediaProvider]
  );

  const handleToggleSave = useCallback(
    (video: VideoItem) => {
      setLibrary((prev) => {
        const exists = prev.some((v) => v.id === video.id);
        if (exists) {
          notify('Sık kullanılanlardan kaldırıldı');
          return prev.filter((v) => v.id !== video.id);
        }
        notify('Sık kullanılanlara kaydedildi');
        return [video, ...prev];
      });
    },
    [notify]
  );

  const handleCreateFolder = useCallback(
    (name: string, color: FolderColor = 'blue'): LibraryFolder | null => {
      const clean = name.trim();
      if (!clean) return null;
      const existing = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(clean));
      if (existing) {
        notify(`"${existing.name}" klasörü zaten mevcut.`);
        return existing;
      }
      const folder: LibraryFolder = {
        id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
        color,
        createdAt: new Date().toISOString(),
      };
      setLibraryFolders((prev) => [...prev, folder]);
      notify(`"${clean}" klasörü oluşturuldu.`);
      return folder;
    },
    [libraryFolders, notify]
  );

  const handleUpdateFolder = useCallback(
    (folderId: string, name: string, color: FolderColor) => {
      const clean = name.trim();
      if (!clean) return;
      setLibraryFolders((prev) =>
        prev.map((f) => (f.id === folderId ? { ...f, name: clean, color } : f))
      );
      notify(`Klasör "${clean}" olarak güncellendi.`);
    },
    [notify]
  );

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      const target = libraryFolders.find((f) => f.id === folderId);
      setLibraryFolders((prev) => prev.filter((f) => f.id !== folderId));
      setLibrary((prev) =>
        prev.map((v) => (v.folderId === folderId ? { ...v, folderId: undefined } : v))
      );
      setSelectedLibraryFolder((prev) => (prev === folderId ? 'all' : prev));
      notify(
        target
          ? `"${target.name}" klasörü silindi; videolar Genel listeye alındı.`
          : 'Klasör silindi.'
      );
    },
    [libraryFolders, notify]
  );

  const handleAssignVideoToFolder = useCallback(
    (video: VideoItem, folderId?: string) => {
      const folder = folderId ? libraryFolders.find((f) => f.id === folderId) : undefined;
      setLibrary((prev) => {
        const idx = prev.findIndex((v) => v.id === video.id);
        if (idx === -1) {
          return [{ ...video, folderId }, ...prev];
        }
        return prev.map((v) => (v.id === video.id ? { ...v, folderId } : v));
      });
      if (folder) {
        notify(`"${video.title}" "${folder.name}" klasörüne yerleştirildi.`);
      } else {
        notify(`"${video.title}" Genel kitaplığa (Klasörsüz) taşındı.`);
      }
    },
    [libraryFolders, notify]
  );

  const handleCreateFolderAndAssign = useCallback(
    (video: VideoItem, name: string, color: FolderColor) => {
      const folder = handleCreateFolder(name, color);
      if (folder) {
        setLibrary((prev) => {
          const idx = prev.findIndex((v) => v.id === video.id);
          if (idx === -1) {
            return [{ ...video, folderId: folder.id }, ...prev];
          }
          return prev.map((v) => (v.id === video.id ? { ...v, folderId: folder.id } : v));
        });
        notify(`"${video.title}" "${folder.name}" klasörüne yerleştirildi.`);
      }
    },
    [handleCreateFolder, notify]
  );

  const handleDownload = useCallback(
    async (overrideFormat?: DownloadFormat) => {
      if (!currentVideo) {
        notify('İndirmek için önce bir video açın.');
        return;
      }
      const format: DownloadFormat = overrideFormat ?? settings.downloadFormat;
      setDownloadFeedback({ state: 'loading', message: `${format.toUpperCase()} iniyor...` });
      try {
        const res = await fetch('/api/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            format,
            mode: format === 'mp4' ? 'video' : 'audio',
            url: currentVideo.url,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
        if (res.ok && data.ok) {
          const okMsg = data.message || `${format.toUpperCase()} indirildi.`;
          setDownloadFeedback({ state: 'done', message: okMsg });
          notify(okMsg);
        } else {
          const msg = data.error || 'İndirme başarısız.';
          setDownloadFeedback({ state: 'error', message: msg });
          notify(msg);
        }
      } catch {
        setDownloadFeedback({ state: 'error', message: 'İndirme servisine ulaşılamadı.' });
        notify('İndirme servisine ulaşılamadı.');
      }
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
      downloadTimerRef.current = window.setTimeout(() => {
        setDownloadFeedback({ state: 'idle', message: '' });
        downloadTimerRef.current = null;
      }, 3200);
    },
    [currentVideo, settings.downloadFormat, notify]
  );

  const handleUpdateSettings = useCallback((patch: Partial<EngineSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAddExternalSites = useCallback(
    (rawUrlsInput: string, customName?: string): number => {
      const tokens = rawUrlsInput
        .split(/[\r\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.length === 0) {
        notify('Geçerli bir site adresi (URL) girin.');
        return 0;
      }

      const candidates: ExternalSearchSite[] = [];
      let invalidCount = 0;

      for (const token of tokens) {
        const normalized = normalizeExternalSiteUrl(token);
        if (!normalized) {
          invalidCount++;
          continue;
        }
        let host = 'Harici Site';
        try {
          host = new URL(normalized.replace(/\{query\}|%s/gi, 'test')).hostname.replace(/^www\./i, '');
        } catch {
          invalidCount++;
          continue;
        }
        candidates.push({
          id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: tokens.length === 1 && customName?.trim() ? customName.trim() : host,
          url: normalized,
          enabled: true,
          addedAt: new Date().toISOString(),
        });
      }

      if (candidates.length === 0) {
        notify('Geçerli bir http:// veya https:// web sitesi adresi girin.');
        return 0;
      }

      const existingUrls = new Set(externalSites.map((s) => s.url.toLowerCase()));
      const uniqueNew: ExternalSearchSite[] = [];
      for (const c of candidates) {
        if (!existingUrls.has(c.url.toLowerCase())) {
          existingUrls.add(c.url.toLowerCase());
          uniqueNew.push(c);
        }
      }

      if (uniqueNew.length > 0) {
        setExternalSites((prev) => [...uniqueNew, ...prev].slice(0, 25));
        notify(
          `${uniqueNew.length} harici site eklendi. Uygulama genelindeki aramalara otomatik dahil edilecek.`
        );
      } else if (invalidCount === 0) {
        notify('Girdiğiniz site adresleri zaten listenizde mevcut.');
      }
      return uniqueNew.length;
    },
    [externalSites, notify]
  );

  const handleToggleExternalSite = useCallback((siteId: string) => {
    setExternalSites((prev) =>
      prev.map((s) => (s.id === siteId ? { ...s, enabled: !s.enabled } : s))
    );
  }, []);

  const handleRemoveExternalSite = useCallback(
    (siteId: string) => {
      setExternalSites((prev) => prev.filter((s) => s.id !== siteId));
      notify('Harici site kaldırıldı.');
    },
    [notify]
  );

  const handleClearExternalSites = useCallback(() => {
    setExternalSites([]);
    notify('Tüm harici siteler temizlendi.');
  }, [notify]);

  const handleSearchRepos = useCallback(
    async (rawQuery = ''): Promise<RepoSearchCandidate[]> => {
      setRepoLoading(true);
      try {
        const res = await fetch(`/api/repos/search?q=${encodeURIComponent(rawQuery.trim())}`);
        const data = (await res.json()) as {
          ok?: boolean;
          repos?: RepoSearchCandidate[];
          error?: string;
        };
        if (res.ok && Array.isArray(data.repos)) {
          setRepoSearchResults(data.repos);
          if (data.repos.length === 0) {
            notify('Eşleşen harici repo bulunamadı.');
          }
          return data.repos;
        }
        notify(data.error || 'Repo araması yapılamadı.');
        return [];
      } catch {
        notify('Repo arama servisine şu an ulaşılamıyor.');
        return [];
      } finally {
        setRepoLoading(false);
      }
    },
    [notify]
  );

  const handleImportRepo = useCallback(
    async (rawUrl: string, customName?: string): Promise<ExternalRepo | null> => {
      const targetUrl = rawUrl.trim();
      if (!isSafeHttpUrl(targetUrl)) {
        notify('Geçerli bir http:// veya https:// repo bağlantısı girin.');
        return null;
      }
      setRepoLoading(true);
      try {
        const res = await fetch('/api/repos/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, name: customName }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          repo?: ExternalRepo;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.repo) {
          notify(data.error || 'Repo içe aktarılamadı.');
          return null;
        }
        const imported: ExternalRepo = {
          ...data.repo,
          providers: filterSafeItems(data.repo.providers || []),
        };
        setExternalRepos((prev) => {
          const withoutDup = prev.filter(
            (r) => r.url.toLowerCase() !== imported.url.toLowerCase()
          );
          return [imported, ...withoutDup].slice(0, 20);
        });
        const searchableCount = imported.providers.filter(
          (p) => p.siteUrl || (p.url && !/\.cs3(\?|$)/i.test(p.url))
        ).length;
        notify(
          `"${imported.name}" eklendi (${imported.providers.length} eklenti, ${searchableCount} web sağlayıcı aramalarda aktif).`
        );
        return imported;
      } catch {
        notify('Repo bağlantısına ulaşılamadı.');
        return null;
      } finally {
        setRepoLoading(false);
      }
    },
    [notify]
  );

  const buildRepoSiteTargets = useCallback((repo: ExternalRepo) => {
    return repo.providers
      .map((p) => ({
        url: p.siteUrl || (p.url && !/\.cs3(\?|$)/i.test(p.url) ? p.url : ''),
        name: p.name || repo.name,
        isRepo: true,
        repoName: repo.name,
      }))
      .filter(
        (entry) =>
          entry.url && isSafeHttpUrl(entry.url.replace(/\{query\}|%s/gi, 'test'))
      );
  }, []);

  const handleSelectRepo = useCallback((repoId: string) => {
    setCurrentVideo(null);
    setFillScreen(false);
    setActiveRepoId(repoId);
    activeRepoIdRef.current = repoId;
    setResults([]);
    setSearchError(null);
    setDockVisible(false);
  }, []);

  const handleToggleRepo = useCallback((repoId: string) => {
    setExternalRepos((prev) =>
      prev.map((r) => (r.id === repoId ? { ...r, enabled: !r.enabled } : r))
    );
    if (activeRepoIdRef.current === repoId) {
      setActiveRepoId(null);
      activeRepoIdRef.current = null;
      setActiveSection('home');
    }
  }, []);

  const handleRemoveRepo = useCallback(
    (repoId: string) => {
      setExternalRepos((prev) => prev.filter((r) => r.id !== repoId));
      if (activeRepoIdRef.current === repoId) {
        setActiveRepoId(null);
        activeRepoIdRef.current = null;
        setActiveSection('home');
      }
      notify('Harici repo ve sol menü bölümü kaldırıldı.');
    },
    [notify]
  );

  const handleClearRepos = useCallback(() => {
    setExternalRepos([]);
    if (activeRepoIdRef.current !== null) {
      setActiveRepoId(null);
      activeRepoIdRef.current = null;
      setActiveSection('home');
    }
    notify('Tüm harici repolar ve sol menü bölümleri temizlendi.');
  }, [notify]);

  const libraryFilteredVideos =
    selectedLibraryFolder === 'all'
      ? library
      : selectedLibraryFolder === 'uncategorized'
        ? library.filter((v) => !v.folderId || !libraryFolders.some((f) => f.id === v.folderId))
        : library.filter((v) => v.folderId === selectedLibraryFolder);

  const displayedVideos =
    activeSection === 'library'
      ? libraryFilteredVideos
      : activeSection === 'subscriptions'
        ? history
        : results;

  const handlePlayerFallback = useCallback(
    (failedVideo: VideoItem, reason: string) => {
      if (autoFallbackCountRef.current >= 3) return;
      const pool = displayedVideos.length > 0 ? displayedVideos : results;
      const idx = pool.findIndex((v) => v.id === failedVideo.id && v.source === failedVideo.source);
      const nextCandidate =
        idx !== -1
          ? pool.slice(idx + 1).find((v) => v.id !== failedVideo.id)
          : pool.find((v) => v.id !== failedVideo.id);

      if (!nextCandidate) return;
      autoFallbackCountRef.current += 1;
      setCurrentVideo(nextCandidate);
      setIsPlaying(true);
      setHistory((prev) =>
        [nextCandidate, ...prev.filter((v) => v.id !== nextCandidate.id && v.id !== failedVideo.id)].slice(0, 30)
      );
      notify(`Kaynak açılamadı (${reason}), çalışan sonraki akışa geçiliyor...`);
    },
    [displayedVideos, results, notify]
  );

  const closeVoiceAssistant = useCallback(() => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
    voiceSessionRef.current = false;
    setVoiceSessionActive(false);
    setPendingIntent(null);
    setPendingClarifyText(null);
    lastRepoResultsRef.current = [];
    lastRepoChoicesRef.current = [];
    lastSearchCandidatesRef.current = [];
    setVoiceSearchCandidates([]);
    pendingSelectedVideoRef.current = null;
    setPendingSelectedVideo(null);
    setVoiceLiveTranscript('');
    setVoicePopupReply(null);
    setAssistantFullWindow(false);
    setAssistantSeedTranscript('');
    setAssistantOpen(false);
    playerRef.current?.keepPlaying();
  }, []);

  const openVoiceAssistant = useCallback((autoListen = true, seed = '') => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
    setAssistantSeedTranscript(seed);
    setAssistantFullWindow(false);
    setVoicePopupReply((prev) =>
      prev ?? {
        text: 'Dinliyorum... Komutunuzu söyleyip durakladığınızda hemen uygulanır.',
      }
    );
    voiceSessionRef.current = true;
    setVoiceSessionActive(true);
    setAssistantOpen(true);
    playerRef.current?.keepPlaying();
    if (autoListen) {
      setAutoListenTrigger((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    return registerRemoteVoiceTrigger(() => {
      openVoiceAssistant(true);
    });
  }, [openVoiceAssistant]);

  const executeAssistantCommand = useCallback(
    async (cmd: AssistantCommandResponse): Promise<string> => {
      switch (cmd.actionType) {
        case 'search': {
          const q = (cmd.query || '').trim();
          const currentRepoId = activeRepoIdRef.current;
          const currentRepo = currentRepoId
            ? externalRepos.find((r) => r.id === currentRepoId && r.enabled) || null
            : null;
          // Inside a repo section, voice commands ALWAYS search strictly inside repos!
          const provider: MediaProviderFilter = currentRepo ? 'non_youtube' : (cmd.providerFilter ?? 'all');
          const scopedSites = currentRepo
            ? (() => {
                const own = buildRepoSiteTargets(currentRepo);
                if (own.length > 0) return own;
                return externalRepos
                  .filter((r) => r.enabled)
                  .flatMap((r) => buildRepoSiteTargets(r));
              })()
            : undefined;
          if (q) {
            setSearchQuery(q);
            setMediaQuery(q);
            setMediaProvider(provider);
            setCurrentVideo(null);
            setFillScreen(false);
            if (!currentRepo) {
              setActiveSection(cmd.askWhichToOpen && provider === 'non_youtube' ? 'series_movies' : 'search');
            }
            setDockVisible(false);
            lastVoiceSearchProviderRef.current = provider;
            const found = await performSearch(
              q,
              settings.adblockEnabled,
              Boolean(cmd.preferFullLength),
              'all',
              provider,
              scopedSites
            );
            lastSearchCandidatesRef.current = found;
            setVoiceSearchCandidates(found);
            pendingSelectedVideoRef.current = null;
            setPendingSelectedVideo(null);
            if (cmd.askWhichToOpen || currentRepo) {
              lastRepoResultsRef.current = found;
              lastRepoChoicesRef.current = found.slice(0, 12).map((v, idx) => ({
                index: idx + 1,
                title: v.title,
                repoName:
                  (v.repoName || v.provider || v.channel || '')
                    .replace(/^(?:Repo|Harici)\s*·\s*/i, '')
                    .trim() || `Sonuç ${idx + 1}`,
                provider: v.provider,
              }));
            } else {
              lastRepoResultsRef.current = [];
              lastRepoChoicesRef.current = [];
            }
            return currentRepo
              ? `${currentRepo.name} içinde: ${q}`
              : `Arama: ${q}${providerBadgeReplyNote(cmd.providerFilter)}`;
          }
          return 'Arama';
        }
        case 'play_query': {
          const q = (cmd.query || '').trim();
          const currentRepoId = activeRepoIdRef.current;
          const currentRepo = currentRepoId
            ? externalRepos.find((r) => r.id === currentRepoId && r.enabled) || null
            : null;
          const provider: MediaProviderFilter = currentRepo ? 'non_youtube' : (cmd.providerFilter ?? 'all');
          const scopedSites = currentRepo
            ? (() => {
                const own = buildRepoSiteTargets(currentRepo);
                if (own.length > 0) return own;
                return externalRepos
                  .filter((r) => r.enabled)
                  .flatMap((r) => buildRepoSiteTargets(r));
              })()
            : undefined;
          if (cmd.quality) {
            handleUpdateSettings({ preferredQuality: cmd.quality });
          }
          if (q) {
            setSearchQuery(q);
            setDockVisible(false);
            const found = await performSearch(
              q,
              settings.adblockEnabled,
              Boolean(cmd.preferFullLength),
              'all',
              provider,
              scopedSites
            );
            if (found.length > 0) {
              if (!currentRepo) setActiveSection('search');
              openVideo(found[0]);
              return cmd.quality
                ? `${found[0].title} (${qualityDisplayLabel(cmd.quality)})`
                : `Oynatılıyor: ${found[0].title}${currentRepo ? ` (${currentRepo.name})` : providerBadgeReplyNote(cmd.providerFilter)}`;
            }
            setCurrentVideo(null);
            if (!currentRepo) setActiveSection('search');
          }
          return 'Oynatma';
        }
        case 'play_index': {
          const idx = typeof cmd.index === 'number' ? Math.max(1, cmd.index) - 1 : 0;
          const target = lastRepoResultsRef.current[idx] || displayedVideos[idx];
          if (target) {
            lastRepoResultsRef.current = [];
            lastRepoChoicesRef.current = [];
            openVideo(target);
            const srcTag = target.repoName || target.provider || '';
            return srcTag ? `${srcTag} · ${target.title}` : `${idx + 1}. video açıldı`;
          }
          return 'Liste dışı sıra';
        }
        case 'play_url': {
          const url = (cmd.url || '').trim();
          if (url) {
            await resolveAndPlayOrSearch(url);
            return 'Bağlantı açıldı';
          }
          return 'Bağlantı';
        }
        case 'navigate': {
          if (cmd.section) {
            handleSelectSection(cmd.section);
            return `Bölüm: ${SECTION_TITLES[cmd.section]}`;
          }
          return 'Gezinti';
        }
        case 'account': {
          if (cmd.accountAction === 'logout') {
            setAccount(null);
            setAccountModalOpen(false);
            notify('Kullanıcı oturumu kapatıldı.');
            return 'Çıkış yapıldı';
          }
          setAccountModalOpen(true);
          return 'Kullanıcı girişi açıldı';
        }
        case 'player_control': {
          const action = cmd.playerCommand;
          if (!action) return '';

          if (action === 'refresh_home') {
            const q = SECTION_QUERIES[activeSection] || searchQuery || SECTION_QUERIES.home || 'türkçe belgesel 4k';
            await performSearch(q, settings.adblockEnabled);
            return 'Liste yenilendi';
          }
          if (action === 'next_video') {
            if (displayedVideos.length === 0) return 'Sıradaki video yok';
            const curIdx = currentVideo
              ? displayedVideos.findIndex((v) => v.id === currentVideo.id)
              : -1;
            const nextItem = displayedVideos[(curIdx + 1) % displayedVideos.length];
            if (nextItem) {
              openVideo(nextItem);
              return `Sonraki: ${nextItem.title}`;
            }
            return 'Sonraki video';
          }
          if (action === 'prev_video') {
            if (navStack.length > 0) {
              handleGoBack();
              return 'Önceki video';
            }
            if (displayedVideos.length > 0 && currentVideo) {
              const curIdx = displayedVideos.findIndex((v) => v.id === currentVideo.id);
              const prevItem =
                displayedVideos[(curIdx - 1 + displayedVideos.length) % displayedVideos.length];
              if (prevItem) {
                openVideo(prevItem);
                return `Önceki: ${prevItem.title}`;
              }
            }
            return 'Önceki video yok';
          }

          if (action === 'fullscreen_enter') {
            await applyFullscreen(true);
            return 'Tam ekran açıldı';
          }
          if (action === 'fullscreen_exit') {
            await applyFullscreen(false);
            return 'Tam ekrandan çıkıldı';
          }
          if (action === 'fullscreen_toggle') {
            await applyFullscreen();
            return 'Tam ekran değiştirildi';
          }
          if (action === 'fill_screen_enter') {
            toggleFillScreen(true);
            return 'Ekranı kapla açık';
          }
          if (action === 'fill_screen_exit') {
            toggleFillScreen(false);
            return 'Normal görünüm';
          }
          if (action === 'fill_screen_toggle') {
            toggleFillScreen();
            return 'Görünüm değiştirildi';
          }
          if (action === 'orientation_landscape') {
            await applyOrientation('landscape');
            return 'Yatay mod';
          }
          if (action === 'orientation_portrait') {
            await applyOrientation('portrait');
            return 'Dikey mod';
          }
          if (action === 'orientation_auto') {
            await applyOrientation('auto');
            return 'Otomatik yön';
          }
          if (action === 'set_quality') {
            const q = cmd.quality ?? 'default';
            handleUpdateSettings({ preferredQuality: q });
            if (currentVideo) {
              playerRef.current?.setQuality(q);
            }
            return `Kalite: ${qualityDisplayLabel(q)}`;
          }
          if (action === 'back') {
            handleGoBack();
            return 'Geri dönüldü';
          }
          if (action === 'clear_history') {
            setHistory([]);
            notify('İzleme geçmişi temizlendi.');
            return 'Geçmiş temizlendi';
          }
          if (action === 'clear_library') {
            setLibrary([]);
            notify('Sık kullanılanlar temizlendi.');
            return 'Sık kullanılanlar temizlendi';
          }
          if (action === 'save_library') {
            const targetVideo =
              typeof cmd.index === 'number'
                ? displayedVideos[Math.max(1, cmd.index) - 1]
                : currentVideo;
            if (!targetVideo) {
              notify('Sık kullanılanlara eklenecek video bulunamadı.');
              return 'Video bulunamadı';
            }
            setLibrary((prev) => {
              if (prev.some((v) => v.id === targetVideo.id)) {
                notify('Video zaten sık kullanılanlarda.');
                return prev;
              }
              notify('Sık kullanılanlara eklendi.');
              return [targetVideo, ...prev];
            });
            return 'Sık kullanılanlara eklendi';
          }
          if (action === 'remove_library') {
            const targetVideo =
              typeof cmd.index === 'number'
                ? displayedVideos[Math.max(1, cmd.index) - 1]
                : currentVideo;
            if (!targetVideo) {
              notify('Çıkarılacak video bulunamadı.');
              return 'Video bulunamadı';
            }
            setLibrary((prev) => {
              if (!prev.some((v) => v.id === targetVideo.id)) {
                notify('Video sık kullanılanlarda bulunamadı.');
                return prev;
              }
              notify('Sık kullanılanlardan çıkarıldı.');
              return prev.filter((v) => v.id !== targetVideo.id);
            });
            return 'Sık kullanılanlardan çıkarıldı';
          }

          if (!currentVideo) {
            notify('Bu komut için aktif bir video gerekli.');
            return 'Aktif video yok';
          }
          if (action === 'play') {
            playerRef.current?.setPlayState(true);
            return 'Oynatılıyor';
          }
          if (action === 'pause') {
            playerRef.current?.setPlayState(false);
            return 'Duraklatıldı';
          }
          if (action === 'toggle_play') {
            playerRef.current?.togglePlayPause();
            return 'Oynatma durumu değiştirildi';
          }
          if (action === 'seek_forward') {
            const sec = typeof cmd.seconds === 'number' && cmd.seconds > 0 ? cmd.seconds : 10;
            playerRef.current?.seekBy(sec);
            return `+${sec}s ileri sarıldı`;
          }
          if (action === 'seek_backward') {
            const sec = typeof cmd.seconds === 'number' && cmd.seconds > 0 ? cmd.seconds : 10;
            playerRef.current?.seekBy(-sec);
            return `-${sec}s geri sarıldı`;
          }
          if (action === 'mute') {
            playerRef.current?.setMuteState(true);
            return 'Sessize alındı';
          }
          if (action === 'unmute') {
            playerRef.current?.setMuteState(false);
            return 'Ses açıldı';
          }
          if (action === 'pip') {
            playerRef.current?.togglePiP();
            return 'PiP tetiklendi';
          }
          if (action === 'download') {
            const fmt = cmd.downloadFormat ?? settings.downloadFormat;
            void handleDownload(fmt);
            return `${fmt.toUpperCase()} indiriliyor`;
          }
          return '';
        }
        case 'update_setting': {
          if (cmd.settingWakeWord) {
            const nextWake = sanitizeWakeWord(cmd.settingWakeWord);
            handleUpdateSettings({ wakeWord: nextWake });
            return `Seslenme kelimesi: ${nextWake}`;
          }
          if (cmd.settingVoiceStyle) {
            handleUpdateSettings({ voiceStyle: cmd.settingVoiceStyle });
            return cmd.settingVoiceStyle === 'yabanci_narin'
              ? 'Ses: Yabancı Narin Kadın'
              : 'Ses: Türkçe Kadın';
          }
          if (cmd.settingDownloadFormat) {
            handleUpdateSettings({
              downloadFormat: cmd.settingDownloadFormat,
              downloadMode: cmd.settingDownloadFormat === 'mp4' ? 'video' : 'audio',
            });
            return `İndirme biçimi: ${cmd.settingDownloadFormat.toUpperCase()}`;
          }
          if (cmd.settingQuality) {
            handleUpdateSettings({ preferredQuality: cmd.settingQuality });
            return `Kalite: ${qualityDisplayLabel(cmd.settingQuality)}`;
          }
          if (cmd.settingKey === 'downloadMode' && cmd.settingDownloadMode) {
            const fmt: DownloadFormat = cmd.settingDownloadMode === 'audio' ? 'm4a' : 'mp4';
            handleUpdateSettings({
              downloadMode: cmd.settingDownloadMode,
              downloadFormat: fmt,
            });
            return `İndirme biçimi: ${fmt.toUpperCase()}`;
          }
          if (cmd.settingKey && typeof cmd.settingBool === 'boolean') {
            handleUpdateSettings({ [cmd.settingKey]: cmd.settingBool });
            return `${cmd.settingKey}: ${cmd.settingBool ? 'Açık' : 'Kapalı'}`;
          }
          return 'Ayar güncellendi';
        }
        case 'toggle_dock': {
          setDockVisible(Boolean(cmd.dockOpen));
          return cmd.dockOpen ? 'Kumanda açıldı' : 'Kumanda kapatıldı';
        }
        case 'library_folder': {
          const action = cmd.folderAction;
          const name = (cmd.folderName || '').trim();
          if (action === 'create' && name) {
            const created = handleCreateFolder(name, cmd.folderColor ?? 'blue');
            setCurrentVideo(null);
            setFillScreen(false);
            setActiveSection('library');
            if (created) setSelectedLibraryFolder(created.id);
            return `Klasör oluşturuldu: ${name}`;
          }
          if (action === 'rename' && name && cmd.newFolderName?.trim()) {
            const match = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(name));
            if (!match) {
              notify(`"${name}" adında klasör bulunamadı.`);
              return 'Klasör bulunamadı';
            }
            handleUpdateFolder(match.id, cmd.newFolderName.trim(), match.color);
            return `Klasör güncellendi: ${cmd.newFolderName.trim()}`;
          }
          if (action === 'recolor' && name && cmd.folderColor) {
            const match = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(name));
            if (!match) {
              notify(`"${name}" adında klasör bulunamadı.`);
              return 'Klasör bulunamadı';
            }
            handleUpdateFolder(match.id, match.name, cmd.folderColor);
            return `Klasör rengi güncellendi: ${match.name}`;
          }
          if (action === 'delete' && name) {
            const match = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(name));
            if (!match) {
              notify(`"${name}" adında klasör bulunamadı.`);
              return 'Klasör bulunamadı';
            }
            handleDeleteFolder(match.id);
            return `Klasör silindi: ${match.name}`;
          }
          if (action === 'open_folder' && name) {
            setCurrentVideo(null);
            setFillScreen(false);
            setActiveSection('library');
            if (name === '__all__') {
              setSelectedLibraryFolder('all');
              return 'Tüm kitaplık';
            }
            if (name === '__uncategorized__') {
              setSelectedLibraryFolder('uncategorized');
              return 'Klasörsüz videolar';
            }
            const match = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(name));
            if (match) {
              setSelectedLibraryFolder(match.id);
              return `Klasör: ${match.name}`;
            }
            notify(`"${name}" adında klasör bulunamadı.`);
            return 'Kitaplık açıldı';
          }
          if (action === 'move_video' && name) {
            const targetVideo =
              typeof cmd.videoIndex === 'number'
                ? displayedVideos[Math.max(1, cmd.videoIndex) - 1]
                : currentVideo || displayedVideos[0];
            if (!targetVideo) {
              notify('Klasöre yerleştirilecek aktif bir video yok.');
              return 'Aktif video yok';
            }
            const existing = libraryFolders.find((f) => normalizeTr(f.name) === normalizeTr(name));
            if (existing) {
              handleAssignVideoToFolder(targetVideo, existing.id);
              return `Klasör: ${existing.name}`;
            }
            handleCreateFolderAndAssign(targetVideo, name, 'blue');
            return `Yeni klasör ve ekleme: ${name}`;
          }
          return 'Klasör işlemi';
        }
        case 'music_listen': {
          setAssistantOpen(true);
          return 'Müzik & melodi dinleniyor';
        }
        case 'repo_search': {
          const repos = await handleSearchRepos(cmd.query || '');
          setCurrentVideo(null);
          setFillScreen(false);
          setActiveSection('series_movies');
          setOpenSitesTabTrigger((n) => n + 1);
          return repos.length > 0 ? `${repos.length} repo listelendi` : 'Repo bulunamadı';
        }
        case 'repo_add': {
          let targetUrl = (cmd.url || '').trim();
          let targetName = '';
          if (!targetUrl) {
            let candidates = repoSearchResults;
            if (candidates.length === 0) {
              candidates = await handleSearchRepos('');
            }
            const idx = typeof cmd.index === 'number' ? Math.max(1, cmd.index) - 1 : 0;
            const chosen = candidates[idx];
            if (chosen) {
              targetUrl = chosen.url;
              targetName = chosen.name;
            }
          }
          if (!targetUrl) {
            notify('Eklenecek repo bulunamadı. Önce "repo ara" diyebilirsiniz.');
            return 'Repo bulunamadı';
          }
          const imported = await handleImportRepo(targetUrl, targetName || undefined);
          setCurrentVideo(null);
          setFillScreen(false);
          setActiveSection('series_movies');
          setOpenSitesTabTrigger((n) => n + 1);
          return imported ? `Repo eklendi: ${imported.name}` : 'Repo eklenemedi';
        }
        default:
          return '';
      }
    },
    [
      activeSection,
      searchQuery,
      settings.adblockEnabled,
      settings.downloadFormat,
      displayedVideos,
      currentVideo,
      navStack.length,
      libraryFolders,
      repoSearchResults,
      performSearch,
      openVideo,
      resolveAndPlayOrSearch,
      handleSelectSection,
      handleGoBack,
      handleDownload,
      handleUpdateSettings,
      handleCreateFolder,
      handleUpdateFolder,
      handleDeleteFolder,
      handleAssignVideoToFolder,
      handleCreateFolderAndAssign,
      handleSearchRepos,
      handleImportRepo,
      externalRepos,
      buildRepoSiteTargets,
      applyFullscreen,
      toggleFillScreen,
      applyOrientation,
      notify,
    ]
  );

  const handleVoiceUtterance = useCallback(
    async (utterance: string, alternatives?: string[]) => {
      const clean = utterance.trim();
      if (!clean) return;

      if (followUpTimerRef.current !== null) {
        window.clearTimeout(followUpTimerRef.current);
        followUpTimerRef.current = null;
      }

      setAssistantSeedTranscript('');
      setAssistantProcessing(true);

      try {
        const keepOpen = voiceSessionRef.current || assistantOpen;
        const { clauses, endedWithTamam } = splitVoiceCommandChain(clean, settings.wakeWord);

        let agentResult = pickBestVoiceCommand(
          alternatives && alternatives.length > 0 ? alternatives : [clean],
          {
            activeSection,
            currentVideo,
            isPlaying,
            visibleVideos: displayedVideos,
            settings,
            libraryCount: library.length,
            historyCount: history.length,
            libraryFolders,
            selectedLibraryFolder,
            pendingIntent,
            pendingClarifyText,
            keepSessionOpen: keepOpen,
            repoSearchCount: repoSearchResults.length,
            repoChoices: lastRepoChoicesRef.current,
            searchChoices: (lastSearchCandidatesRef.current.length > 0
              ? lastSearchCandidatesRef.current
              : displayedVideos
            )
              .slice(0, 16)
              .map((v, idx) => ({
                index: idx + 1,
                title: v.title,
                channel: v.channel,
                isTurkishDubbed: v.isTurkishDubbed,
                isSubtitled: v.isSubtitled,
              })),
            pendingSelectedVideo: pendingSelectedVideoRef.current
              ? {
                  title: pendingSelectedVideoRef.current.title,
                  isTurkishDubbed: pendingSelectedVideoRef.current.isTurkishDubbed,
                  isSubtitled: pendingSelectedVideoRef.current.isSubtitled,
                }
              : null,
          }
        );

        let actionLabel = '';
        let combinedReplies: string[] = [];
        let pausedOrLeftVideo = false;

        if (clauses.length > 1) {
          // Execute multi-command chain sequentially while carrying updated section/folder context forward
          const workingCtx: AgentContext = {
            activeSection,
            currentVideo,
            isPlaying,
            visibleVideos: displayedVideos,
            settings,
            libraryCount: library.length,
            historyCount: history.length,
            libraryFolders: [...libraryFolders],
            selectedLibraryFolder,
            pendingIntent,
            pendingClarifyText,
            keepSessionOpen: false,
            repoSearchCount: repoSearchResults.length,
            repoChoices: lastRepoChoicesRef.current,
            searchChoices: (lastSearchCandidatesRef.current.length > 0
              ? lastSearchCandidatesRef.current
              : displayedVideos
            )
              .slice(0, 16)
              .map((v, idx) => ({
                index: idx + 1,
                title: v.title,
                channel: v.channel,
                isTurkishDubbed: v.isTurkishDubbed,
                isSubtitled: v.isSubtitled,
              })),
            pendingSelectedVideo: pendingSelectedVideoRef.current
              ? {
                  title: pendingSelectedVideoRef.current.title,
                  isTurkishDubbed: pendingSelectedVideoRef.current.isTurkishDubbed,
                  isSubtitled: pendingSelectedVideoRef.current.isSubtitled,
                }
              : null,
          };

          const labels: string[] = [];
          for (let i = 0; i < clauses.length; i++) {
            const clause = clauses[i];
            const stepRes = runLocalVoiceAgent(clause, workingCtx);
            if (
              (stepRes.actionType === 'player_control' &&
                (stepRes.playerCommand === 'pause' || stepRes.playerCommand === 'toggle_play')) ||
              stepRes.actionType === 'navigate' ||
              stepRes.actionType === 'search' ||
              stepRes.actionType === 'play_query'
            ) {
              pausedOrLeftVideo = true;
            }
            const stepLabel = await executeAssistantCommand(stepRes);
            if (stepLabel) labels.push(stepLabel);
            combinedReplies.push(stepRes.reply);

            // Carry forward structural changes for the remaining commands in the chain
            if (stepRes.actionType === 'navigate' && stepRes.section) {
              workingCtx.activeSection = stepRes.section;
              workingCtx.currentVideo = null;
              if (stepRes.section === 'library') {
                workingCtx.visibleVideos = library;
              } else if (stepRes.section === 'subscriptions') {
                workingCtx.visibleVideos = history;
              }
            } else if (stepRes.actionType === 'library_folder' && stepRes.folderAction === 'create' && stepRes.folderName) {
              workingCtx.activeSection = 'library';
              workingCtx.currentVideo = null;
              const newTempId = `fld-${Date.now()}-${i}`;
              workingCtx.libraryFolders = [
                ...(workingCtx.libraryFolders || []),
                {
                  id: newTempId,
                  name: stepRes.folderName,
                  color: 'blue',
                  createdAt: new Date().toISOString(),
                },
              ];
              workingCtx.selectedLibraryFolder = newTempId;
            }
            if (stepRes.expectingFollowUp && stepRes.nextPendingIntent) {
              agentResult = {
                ...stepRes,
                chosenUtterance: clean,
                endedWithTamam: false,
                closeAssistant: false,
                expectingFollowUp: true,
              };
              break;
            }
            agentResult = {
              ...stepRes,
              chosenUtterance: clean,
              endedWithTamam,
              closeAssistant: endedWithTamam || stepRes.closeAssistant,
              expectingFollowUp: endedWithTamam ? false : stepRes.expectingFollowUp,
            };
          }
          actionLabel = labels.join(' · ');
        } else {
          if (typeof agentResult.speakRepliesToggle === 'boolean') {
            setSpeakReplies(agentResult.speakRepliesToggle);
          }

          // Multi-step interactive video selection (Step 2: choose video from results)
          if (typeof agentResult.selectVideoIndex === 'number') {
            const pool =
              lastSearchCandidatesRef.current.length > 0
                ? lastSearchCandidatesRef.current
                : displayedVideos;
            const picked = pool[Math.max(1, agentResult.selectVideoIndex) - 1] || null;
            if (picked) {
              pendingSelectedVideoRef.current = picked;
              setPendingSelectedVideo(picked);
              actionLabel = `Seçildi: ${agentResult.selectVideoIndex}. video`;
              combinedReplies = [
                `${agentResult.selectVideoIndex}. video "${picked.title}" seçildi. Türkçe dublaj mı, Türkçe altyazılı mı açılacak?`,
              ];
            }
          } else {
            actionLabel = await executeAssistantCommand(agentResult);
            combinedReplies = [agentResult.reply || 'Tamamdır.'];
          }

          // Multi-step interactive audio variant choice (Step 3: Türkçe dublaj vs Altyazılı/Orijinal)
          if (agentResult.audioChoice && pendingSelectedVideoRef.current) {
            let target = pendingSelectedVideoRef.current;
            const baseTitle = target.title
              .replace(/\b(?:t[uü]rk[cç]e\s+dublaj|tr\s+dublaj|t[uü]rk[cç]e\s+altyaz[ıi]l[ıi]|altyaz[ıi]l[ıi]|full\s+film|tek\s+par[cç]a)\b/gi, ' ')
              .replace(/[[\]()]+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const searchProv = lastVoiceSearchProviderRef.current || 'all';
            if (agentResult.audioChoice === 'dub') {
              handleUpdateSettings({ turkishDubbedEnabled: true, subtitlesDisabled: true });
              if (!target.isTurkishDubbed && baseTitle.length >= 2) {
                const dubHits = await performSearch(
                  `${baseTitle} türkçe dublaj`,
                  settings.adblockEnabled,
                  false,
                  'all',
                  searchProv
                );
                const bestDub = dubHits.find((x) => x.isTurkishDubbed);
                if (bestDub) {
                  target = bestDub;
                  pendingSelectedVideoRef.current = bestDub;
                  setPendingSelectedVideo(bestDub);
                }
              }
              actionLabel = 'Türkçe Dublaj';
            } else if (agentResult.audioChoice === 'sub') {
              handleUpdateSettings({ turkishDubbedEnabled: false, subtitlesDisabled: false });
              if (target.isTurkishDubbed && baseTitle.length >= 2) {
                const subHits = await performSearch(
                  `${baseTitle} türkçe altyazılı`,
                  settings.adblockEnabled,
                  false,
                  'all',
                  searchProv
                );
                const bestSub =
                  subHits.find((x) => x.isSubtitled) || subHits.find((x) => !x.isTurkishDubbed);
                if (bestSub) {
                  target = bestSub;
                  pendingSelectedVideoRef.current = bestSub;
                  setPendingSelectedVideo(bestSub);
                }
              }
              actionLabel = 'Altyazılı · Orijinal';
            }
          }

          // Multi-step interactive open/confirm (Step 4: "videoyu aç" or "tamam")
          if (agentResult.confirmOpen && pendingSelectedVideoRef.current) {
            const toOpen = pendingSelectedVideoRef.current;
            openVideo(toOpen);
            actionLabel = agentResult.openAndClose ? `Açıldı: ${toOpen.title}` : `Oynatılıyor: ${toOpen.title}`;
            if (agentResult.openAndClose || agentResult.endedWithTamam || agentResult.closeAssistant) {
              pendingSelectedVideoRef.current = null;
              setPendingSelectedVideo(null);
              lastSearchCandidatesRef.current = [];
              setVoiceSearchCandidates([]);
              combinedReplies = [`"${toOpen.title}" oynatıcıda açılıyor. İyi seyirler!`];
            } else {
              combinedReplies = [`"${toOpen.title}" oynatıcıda açıldı. Bitirmek için "tamam" deyin.`];
            }
          }

          if (agentResult.actionType === 'repo_search') {
            if (actionLabel && !actionLabel.includes('bulunamadı')) {
              agentResult = {
                ...agentResult,
                expectingFollowUp: true,
                nextPendingIntent: 'choose_repo_to_add',
              };
              combinedReplies = [
                `${actionLabel}. Eklemek için "1. repoyu ekle" veya sıra numarasını söyleyebilirsiniz.`,
              ];
            } else {
              combinedReplies = ['Eşleşen repo bulunamadı. Farklı bir konu söyleyebilirsiniz.'];
            }
          } else if (agentResult.actionType === 'search' && agentResult.askWhichToOpen) {
            const found = lastSearchCandidatesRef.current;
            if (found.length > 0) {
              agentResult = {
                ...agentResult,
                expectingFollowUp: true,
                nextPendingIntent: 'choose_search_result',
                closeAssistant: false,
                endedWithTamam: false,
              };
              const firstPreview = found
                .slice(0, 2)
                .map((v, i) => `${i + 1}: ${v.title.slice(0, 32)}`)
                .join(', ');
              combinedReplies = [
                `${found.length} sonuç bulundu (${firstPreview}...). Hangisi açılacak? Sıra numarasını veya video adını söyleyin.`,
              ];
            } else if (
              externalRepos.filter((r) => r.enabled).length === 0 &&
              agentResult.providerFilter === 'non_youtube'
            ) {
              lastRepoResultsRef.current = [];
              lastRepoChoicesRef.current = [];
              agentResult = {
                ...agentResult,
                expectingFollowUp: true,
                nextPendingIntent: 'conversation',
              };
              combinedReplies = [
                'Henüz eklenmiş aktif repo yok. Ayarlar > Harici Repolar bölümünden ekleyebilir veya YouTube\'da arayabilirsiniz.',
              ];
            } else {
              lastRepoResultsRef.current = [];
              lastRepoChoicesRef.current = [];
              agentResult = {
                ...agentResult,
                expectingFollowUp: true,
                nextPendingIntent: 'search_topic',
              };
              combinedReplies = [
                `"${agentResult.query}" için ${
                  agentResult.providerFilter === 'youtube' ? "YouTube'da" : 'YouTube ve repolarda'
                } eşleşen sonuç bulunamadı. Başka bir içerik aramak ister misiniz?`,
              ];
            }
          }
        }

        const userMsg: AssistantMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: agentResult.correctedTo
            ? `${agentResult.chosenUtterance || clean} -> ${agentResult.correctedTo}`
            : agentResult.chosenUtterance || clean,
        };
        setAssistantMessages((prev) => [...prev.slice(-12), userMsg]);

        const isMusicListenCmd = agentResult.actionType === 'music_listen';
        setPendingIntent(agentResult.nextPendingIntent ?? null);
        setPendingClarifyText(
          agentResult.nextPendingIntent === 'clarify_intent'
            ? agentResult.nextPendingClarifyText ?? null
            : null
        );

        const wantsFollowUp =
          (Boolean(agentResult.expectingFollowUp) || !agentResult.endedWithTamam) &&
          !agentResult.endedWithTamam &&
          !agentResult.closeAssistant &&
          !isMusicListenCmd;

        const replyText = combinedReplies.filter(Boolean).join(' ') || 'Tamamdır.';
        setAssistantMessages((prev) => [
          ...prev.slice(-12),
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: replyText,
            actionLabel: actionLabel || undefined,
          },
        ]);

        if (wantsFollowUp || isMusicListenCmd) {
          voiceSessionRef.current = true;
          setVoiceSessionActive(true);
          setAssistantOpen(true);
          setVoicePopupReply({
            text: replyText,
            actionLabel: actionLabel || undefined,
          });
        } else {
          voiceSessionRef.current = false;
          setVoiceSessionActive(false);
          setPendingIntent(null);
          setPendingClarifyText(null);
          pendingSelectedVideoRef.current = null;
          setPendingSelectedVideo(null);
          lastSearchCandidatesRef.current = [];
          setVoiceSearchCandidates([]);
          setVoicePopupReply(null);
          setAssistantFullWindow(false);
          setAssistantOpen(false);
          notify(replyText);
        }

        const explicitlyPausedOrLeft =
          pausedOrLeftVideo ||
          (agentResult.actionType === 'player_control' &&
            (agentResult.playerCommand === 'pause' || agentResult.playerCommand === 'toggle_play')) ||
          agentResult.actionType === 'navigate' ||
          agentResult.actionType === 'search' ||
          agentResult.actionType === 'play_query';

        const shouldResumeVideoAfterReply =
          currentVideo !== null &&
          agentResult.actionType === 'player_control' &&
          (agentResult.playerCommand === 'seek_forward' ||
            agentResult.playerCommand === 'seek_backward' ||
            agentResult.playerCommand === 'play' ||
            agentResult.playerCommand === 'unmute' ||
            agentResult.playerCommand === 'fullscreen_enter' ||
            agentResult.playerCommand === 'fill_screen_enter' ||
            agentResult.playerCommand === 'orientation_landscape');

        const afterReply = () => {
          if (isMusicListenCmd) {
            setMusicListenTrigger((n) => n + 1);
            return;
          }
          if (shouldResumeVideoAfterReply) {
            playerRef.current?.setPlayState(true);
          } else if (currentVideo !== null && !explicitlyPausedOrLeft) {
            playerRef.current?.keepPlaying();
          }
          if (wantsFollowUp) {
            followUpTimerRef.current = window.setTimeout(() => {
              setAutoListenTrigger((n) => n + 1);
              followUpTimerRef.current = null;
            }, 220);
          }
        };

        if (agentResult.speakRepliesToggle !== false) {
          speakAssistantReply(replyText, afterReply);
        } else {
          afterReply();
        }
      } finally {
        setAssistantProcessing(false);
      }
    },
    [
      assistantOpen,
      activeSection,
      currentVideo,
      isPlaying,
      displayedVideos,
      settings,
      library,
      history,
      libraryFolders,
      selectedLibraryFolder,
      repoSearchResults.length,
      externalRepos,
      pendingIntent,
      pendingClarifyText,
      executeAssistantCommand,
      handleUpdateSettings,
      openVideo,
      performSearch,
      notify,
      speakAssistantReply,
    ]
  );

  const handleMusicAudioResult = useCallback(
    async (payload: {
      transcript: string;
      contour: string;
      intervals: number[];
      rmsPeak: number;
    }) => {
      setAssistantProcessing(true);
      try {
        const res = await fetch('/api/music/match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          matchedTitle?: string;
          matchedArtist?: string;
          matchMethod?: string;
          video?: VideoItem;
          error?: string;
        };

        if (res.ok && data.ok && data.video) {
          const okText = `Eşleşen şarkı: ${data.matchedTitle || data.video.title}. Müzik klibi açılıyor.`;
          setAssistantMessages((prev) => [
            ...prev.slice(-12),
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: okText,
              actionLabel:
                data.matchMethod === 'melody' ? 'Melodiden tanındı' : 'Şarkı sözü ve melodi ile tanındı',
            },
          ]);
          notify(okText);
          closeVoiceAssistant();
          openVideo(data.video);
          speakAssistantReply(okText);
          return;
        }

        const errText =
          data.error ||
          'Şarkı sözü veya melodi tam eşleşmedi. Şarkının adını söyleyebilir ya da tekrar deneyebilirsiniz.';
        setAssistantMessages((prev) => [
          ...prev.slice(-12),
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: errText,
            error: true,
          },
        ]);
        notify(errText);
        speakAssistantReply(errText);
      } catch {
        const errText = 'Müzik eşleştirme servisine şu an ulaşılamıyor.';
        notify(errText);
        speakAssistantReply(errText);
      } finally {
        setAssistantProcessing(false);
      }
    },
    [closeVoiceAssistant, notify, openVideo, speakAssistantReply]
  );

  const activeWakeWord = sanitizeWakeWord(settings.wakeWord);

  // Hands-free wake-word listener (pauses automatically while VoiceAssistantPanel or TTS is active)
  const { status: wakeWordStatus } = useWakeWord({
    enabled: settings.wakeWordEnabled,
    wakeWord: activeWakeWord,
    paused: assistantOpen || isAssistantSpeaking,
    onWakeOnly: () => {
      notify(`"${activeWakeWord}" dinliyor...`);
      openVoiceAssistant(false);
      speakAssistantReply(
        'Buyurun, sizi dinliyorum. Komutlarınızı sırayla söyleyebilirsiniz; işiniz bitince tamam demeniz yeterli.',
        () => {
          followUpTimerRef.current = window.setTimeout(() => {
            setAutoListenTrigger((n) => n + 1);
            followUpTimerRef.current = null;
          }, 220);
        }
      );
    },
    onWakePartial: (partialCommand) => {
      notify(`"${activeWakeWord}" dinliyor... Bitirmek için "tamam" deyin.`);
      openVoiceAssistant(true, partialCommand);
    },
    onWakeCommand: (commandText) => {
      voiceSessionRef.current = true;
      setVoiceSessionActive(true);
      void handleVoiceUtterance(commandText);
    },
  });

  // Global TV Box Remote + Microphone Key Capture + 4-way Spatial D-Pad Navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );

      // 1. Intercept Remote Microphone / Search / Assistant keys so they trigger NovaTV Assistant instead of Google
      if (isRemoteMicrophoneEvent(e, isTyping)) {
        e.preventDefault();
        e.stopPropagation();
        setAccountModalOpen(false);
        setFolderPickerVideo(null);
        openVoiceAssistant(true);
        return;
      }

      // 2. Escape / Back key closes Modals -> Dock -> Fill Screen -> exits Player
      if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') {
        if (folderPickerVideo) {
          e.preventDefault();
          setFolderPickerVideo(null);
          return;
        }
        if (accountModalOpen) {
          e.preventDefault();
          setAccountModalOpen(false);
          return;
        }
        if (assistantOpen) {
          e.preventDefault();
          closeVoiceAssistant();
          return;
        }
        if (dockVisible) {
          e.preventDefault();
          setDockVisible(false);
          return;
        }
        if (fillScreen) {
          e.preventDefault();
          toggleFillScreen(false);
          return;
        }
        if (currentVideo) {
          e.preventDefault();
          handleGoBack();
          return;
        }
      }

      if (e.key === 'F1' || e.key === 'ContextMenu' || e.key === 'Menu') {
        e.preventDefault();
        setDockVisible((v) => !v);
        return;
      }

      if (
        e.key === 'Tab' &&
        !dockVisible &&
        !assistantOpen &&
        !accountModalOpen &&
        !folderPickerVideo &&
        !isTyping
      ) {
        e.preventDefault();
        setDockVisible(true);
        return;
      }

      // 3. 4-Way TV Remote D-Pad Spatial Focus Navigation
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        const dir =
          e.key === 'ArrowUp'
            ? 'up'
            : e.key === 'ArrowDown'
              ? 'down'
              : e.key === 'ArrowLeft'
                ? 'left'
                : 'right';

        if (isTyping && (dir === 'left' || dir === 'right')) {
          return;
        }

        const scope = folderPickerVideo
          ? '[data-tv-scope="folder-picker"]'
          : accountModalOpen
            ? '[data-tv-scope="account"]'
            : assistantOpen && assistantFullWindow
              ? '[data-tv-scope="assistant"]'
              : undefined;
        if (moveSpatialFocus(dir, scope)) {
          e.preventDefault();
        }
        return;
      }

      // 4. Media / Playback Remote Shortcuts (when not typing or inside modals)
      if (
        isTyping ||
        (assistantOpen && assistantFullWindow) ||
        accountModalOpen ||
        folderPickerVideo ||
        !currentVideo
      ) {
        return;
      }

      if (
        e.key === 'j' ||
        e.key === 'J' ||
        e.key === 'PageDown' ||
        e.key === 'MediaTrackPrevious' ||
        e.key === 'MediaRewind'
      ) {
        e.preventDefault();
        playerRef.current?.seekBy(-10);
      } else if (
        e.key === 'l' ||
        e.key === 'L' ||
        e.key === 'PageUp' ||
        e.key === 'MediaTrackNext' ||
        e.key === 'MediaFastForward'
      ) {
        e.preventDefault();
        playerRef.current?.seekBy(10);
      } else if (
        e.key === 'k' ||
        e.key === 'K' ||
        e.key === 'MediaPlayPause' ||
        e.key === 'MediaPlay' ||
        e.key === 'MediaPause' ||
        (e.key === ' ' && target?.tagName !== 'BUTTON' && target?.tagName !== 'A')
      ) {
        e.preventDefault();
        playerRef.current?.togglePlayPause();
      } else if (e.key === 'm' || e.key === 'M' || e.key === 'AudioVolumeMute') {
        e.preventDefault();
        playerRef.current?.toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void applyFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [
    folderPickerVideo,
    accountModalOpen,
    assistantOpen,
    settings.assistantWindowEnabled,
    dockVisible,
    fillScreen,
    currentVideo,
    handleGoBack,
    openVoiceAssistant,
    closeVoiceAssistant,
    toggleFillScreen,
    applyFullscreen,
  ]);

  const activeRepo = activeRepoId
    ? externalRepos.find((r) => r.id === activeRepoId && r.enabled) || null
    : null;
  const showSearchBar = !activeRepo && (activeSection === 'home' || activeSection === 'search');
  const hideChromeForFill = Boolean(currentVideo && fillScreen);
  const isVoiceButtonListening =
    assistantListening || (settings.wakeWordEnabled && wakeWordStatus === 'listening');

  return (
    <div
      ref={appContainerRef}
      className="flex h-dvh w-full flex-col overflow-hidden bg-[#0c0c0e] text-[#f5f5f7] md:flex-row"
    >
      {!hideChromeForFill && (
        <Sidebar
          activeSection={activeSection}
          activeRepoId={activeRepo ? activeRepo.id : null}
          repos={externalRepos}
          menuLockEnabled={settings.menuLockEnabled}
          onSelectSection={handleSelectSection}
          onSelectRepo={handleSelectRepo}
          onOpenDock={() => setDockVisible((v) => !v)}
        />
      )}

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* macOS Dark + YouTube TV Top Bar */}
        {!hideChromeForFill && (
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#141418]/92 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/icon.png"
                alt="Yılmaz Tube"
                className="h-7 w-7 shrink-0 rounded-lg object-contain md:hidden"
              />
              <h1 className="truncate text-lg font-bold tracking-tight text-white sm:text-xl">
                {currentVideo
                  ? currentVideo.title
                  : activeRepo
                    ? activeRepo.name
                    : SECTION_TITLES[activeSection]}
              </h1>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => openVoiceAssistant(true)}
                title="Sesli Asistan (Mikrofon / V / F2)"
                className={`flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold text-white transition focus:outline-none sm:text-sm ${
                  isVoiceButtonListening
                    ? 'border-[#4ade80] bg-[#16a34a] shadow-[0_0_16px_rgba(50,215,75,0.45)] hover:brightness-110'
                    : 'border-[#0a84ff]/60 bg-[#0a84ff] hover:brightness-110'
                }`}
              >
                <Mic className={`h-4 w-4 shrink-0 ${isVoiceButtonListening ? 'animate-pulse' : ''}`} />
                <span>{isVoiceButtonListening ? 'Dinliyor...' : 'Sesli Asistan'}</span>
              </button>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setDockVisible((v) => !v)}
                title="Kumanda Çubuğunu Aç / Kapat (F1 / Tab)"
                className={`flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
                  dockVisible
                    ? 'border-white bg-white/15 text-white'
                    : 'border-white/15 bg-[#14161f] text-white/90 hover:border-white/40 hover:text-white'
                }`}
              >
                <Menu className="h-4 w-4 shrink-0" />
                <span>Kumanda</span>
              </button>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setAccountModalOpen(true)}
                title={account ? `Profil: ${account.name}` : 'Kullanıcı Girişi'}
                className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition focus:outline-none sm:text-sm ${
                  account
                    ? 'border-[#32d74b]/50 bg-[#32d74b]/12 text-white'
                    : 'border-white/12 bg-white/5 text-white/80 hover:border-white/30 hover:text-white'
                }`}
              >
                <User className="h-4 w-4 shrink-0" />
                <span className="max-w-[110px] truncate">{account ? account.name : 'Giriş'}</span>
              </button>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => {
                  setCurrentVideo(null);
                  setFillScreen(false);
                  setActiveSection('settings');
                }}
                title="Motor Ayarları"
                className={`flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition focus:outline-none sm:text-sm ${
                  activeSection === 'settings' && !currentVideo
                    ? 'border-white/30 bg-white/15 text-white'
                    : 'border-white/12 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Motor</span>
              </button>

              <span
                aria-label="Yılmaz Tube"
                className="yilmaz-tube-led ml-1 select-none whitespace-nowrap pl-1 text-base font-extrabold tracking-tight sm:text-lg lg:text-xl"
              >
                Yılmaz Tube
              </span>
            </div>
          </header>
        )}

        {hideChromeForFill && (
          <div
            aria-label="Yılmaz Tube"
            className="pointer-events-none fixed top-3 right-4 z-30 select-none rounded-lg bg-black/45 px-2.5 py-1 backdrop-blur-sm"
          >
            <span className="yilmaz-tube-led whitespace-nowrap text-base font-extrabold tracking-tight sm:text-lg">
              Yılmaz Tube
            </span>
          </div>
        )}

        {/* In-flow Remote Control Dock (pushes content smoothly without overlapping) */}
        <ControlDock
          visible={dockVisible && !hideChromeForFill}
          hasVideo={currentVideo !== null}
          isPlaying={isPlaying}
          fillScreen={fillScreen}
          isFullscreen={isFullscreen}
          downloadFormat={settings.downloadFormat}
          searchQuery={searchQuery}
          downloadFeedback={downloadFeedback}
          canGoBack={navStack.length > 0 || currentVideo !== null}
          onSearchChange={setSearchQuery}
          onSearchSubmit={() => void resolveAndPlayOrSearch(searchQuery)}
          onHome={handleGoHome}
          onBack={handleGoBack}
          onSeekBack={() => playerRef.current?.seekBy(-10)}
          onTogglePlay={() => playerRef.current?.togglePlayPause()}
          onSeekForward={() => playerRef.current?.seekBy(10)}
          onPiP={() => playerRef.current?.togglePiP()}
          onToggleFillScreen={() => toggleFillScreen()}
          onToggleFullscreen={() => void applyFullscreen()}
          onDownload={() => void handleDownload()}
          onOpenVoice={() => openVoiceAssistant(true)}
          onOpenSettings={() => {
            setCurrentVideo(null);
            setFillScreen(false);
            setActiveSection('settings');
            setDockVisible(false);
          }}
          onClose={() => setDockVisible(false)}
        />

        {currentVideo ? (
          <PlayerView
            ref={playerRef}
            video={currentVideo}
            settings={settings}
            quality={settings.preferredQuality}
            fillScreen={fillScreen}
            isFullscreen={isFullscreen}
            orientationMode={orientationMode}
            isSaved={library.some((v) => v.id === currentVideo.id)}
            assistantActive={assistantOpen || voiceSessionActive}
            currentFolderName={(() => {
              const savedItem = library.find((v) => v.id === currentVideo.id);
              return savedItem?.folderId
                ? libraryFolders.find((f) => f.id === savedItem.folderId)?.name
                : undefined;
            })()}
            onToggleSave={handleToggleSave}
            onOpenFolderPicker={(v) => setFolderPickerVideo(v)}
            onChangeQuality={(q) => {
              handleUpdateSettings({ preferredQuality: q });
              notify(`Video kalitesi ${qualityDisplayLabel(q)} olarak ayarlandı.`);
            }}
            onToggleFullscreen={(force) => void applyFullscreen(force)}
            onToggleFillScreen={(force) => toggleFillScreen(force)}
            onCycleOrientation={cycleOrientation}
            onBack={handleGoBack}
            onOpenVoice={() => openVoiceAssistant(true)}
            onPlayingChange={setIsPlaying}
            onAutoFallback={handlePlayerFallback}
            onNotify={notify}
          />
        ) : activeSection === 'settings' && !activeRepo ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SettingsView
              settings={settings}
              externalRepos={externalRepos}
              repoLoading={repoLoading}
              onUpdate={handleUpdateSettings}
              onImportRepo={handleImportRepo}
              onToggleRepo={handleToggleRepo}
              onRemoveRepo={handleRemoveRepo}
              onClearRepos={handleClearRepos}
              onOpenRepoSection={handleSelectRepo}
            />
          </div>
        ) : activeRepo ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
            <RepoSectionView
              repo={activeRepo}
              results={results}
              library={library}
              loading={loading}
              error={searchError}
              voiceListening={isVoiceButtonListening}
              onSearchInRepo={(q) => {
                const own = buildRepoSiteTargets(activeRepo);
                const targets =
                  own.length > 0
                    ? own
                    : externalRepos
                        .filter((r) => r.enabled)
                        .flatMap((r) => buildRepoSiteTargets(r));
                void performSearch(q, settings.adblockEnabled, true, 'all', 'non_youtube', targets);
              }}
              onOpenVoice={() => openVoiceAssistant(true)}
              onOpenVideo={openVideo}
              onToggleSave={handleToggleSave}
              onRemoveRepo={handleRemoveRepo}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
            {showSearchBar && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void resolveAndPlayOrSearch(searchQuery);
                }}
                className="mb-6 flex max-w-4xl flex-wrap items-center gap-2.5"
              >
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
                  <input
                    ref={mainInputRef}
                    type="text"
                    data-tv-focusable="true"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Dizi, film veya video ara (YouTube, Repolar, MP4/HLS)..."
                    className="min-h-[46px] w-full rounded-2xl border-2 border-white/15 bg-[#14161f] py-2.5 pr-4 pl-11 text-[15px] text-white placeholder:text-white/40 focus:border-[#32d74b] focus:outline-none"
                  />
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => openVoiceAssistant(true)}
                    title="Sesle Ara veya Komut Ver"
                    className="flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-2xl border border-white/15 bg-[#14161f] px-4 py-2.5 text-sm font-bold text-white transition hover:border-white hover:bg-[#0a84ff] focus:outline-none"
                  >
                    <Mic className="h-4 w-4" />
                    <span className="hidden sm:inline">Sesle Ara</span>
                  </button>

                  <button
                    type="submit"
                    data-tv-focusable="true"
                    className="flex min-h-[46px] items-center gap-2 whitespace-nowrap rounded-2xl border-2 border-transparent bg-[#0a84ff] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 focus:border-white focus:outline-none"
                  >
                    <Play className="h-4 w-4" />
                    <span>Aç</span>
                  </button>
                </div>
              </form>
            )}

            {activeSection === 'series_movies' ? (
              <SeriesMoviesView
                query={mediaQuery}
                mode={mediaMode}
                provider={mediaProvider}
                results={results}
                loading={loading}
                error={searchError}
                library={library}
                folders={libraryFolders}
                customItems={customItems}
                externalSites={externalSites}
                externalRepos={externalRepos}
                repoSearchResults={repoSearchResults}
                repoLoading={repoLoading}
                openSitesTabTrigger={openSitesTabTrigger}
                onQueryChange={setMediaQuery}
                onModeChange={setMediaMode}
                onProviderChange={setMediaProvider}
                onSearchSubmit={(q, m, p) => {
                  void performSearch(
                    q,
                    settings.adblockEnabled,
                    true,
                    m ?? mediaMode,
                    p ?? mediaProvider
                  );
                }}
                onPlayDirectSearch={(q, m, p) => {
                  void (async () => {
                    notify(`"${q}" aranıyor (özetler filtrelendi)...`);
                    const found = await performSearch(
                      q,
                      settings.adblockEnabled,
                      true,
                      m,
                      p ?? mediaProvider
                    );
                    if (found.length > 0) {
                      openVideo(found[0]);
                    } else {
                      notify('Oynatılabilir ücretsiz kaynak bulunamadı.');
                    }
                  })();
                }}
                onExtractWebUrl={async (url) => {
                  await extractAndPlayWebUrl(url);
                }}
                onOpenVideo={openVideo}
                onToggleSave={handleToggleSave}
                onOpenFolderPicker={(v) => setFolderPickerVideo(v)}
                onImportCustomItems={(incoming) => {
                  setCustomItems((prev) => {
                    const seen = new Set(prev.map((x) => `${x.source}:${x.id}`));
                    const fresh = incoming.filter((x) => !seen.has(`${x.source}:${x.id}`));
                    return [...fresh, ...prev].slice(0, 600);
                  });
                }}
                onRemoveCustomItem={(target) => {
                  setCustomItems((prev) =>
                    prev.filter((x) => !(x.source === target.source && x.id === target.id))
                  );
                  notify('İçerik listeden silindi.');
                }}
                onClearCustomItems={() => {
                  setCustomItems([]);
                  notify('Özel liste temizlendi.');
                }}
                onAddExternalSites={handleAddExternalSites}
                onToggleExternalSite={handleToggleExternalSite}
                onRemoveExternalSite={handleRemoveExternalSite}
                onClearExternalSites={handleClearExternalSites}
                onSearchRepos={handleSearchRepos}
                onImportRepo={handleImportRepo}
                onToggleRepo={handleToggleRepo}
                onRemoveRepo={handleRemoveRepo}
                onClearRepos={handleClearRepos}
                onOpenVoice={() => openVoiceAssistant(true)}
                onNotify={notify}
              />
            ) : activeSection === 'library' ? (
              <LibraryView
                library={library}
                history={history}
                searchResults={results}
                folders={libraryFolders}
                selectedFolderId={selectedLibraryFolder}
                onSelectFolder={setSelectedLibraryFolder}
                onOpenVideo={openVideo}
                onRemoveFromLibrary={handleToggleSave}
                onCreateFolder={handleCreateFolder}
                onUpdateFolder={handleUpdateFolder}
                onDeleteFolder={handleDeleteFolder}
                onAssignVideoToFolder={handleAssignVideoToFolder}
                onOpenFolderPicker={(v) => setFolderPickerVideo(v)}
              />
            ) : loading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="overflow-hidden rounded-2xl border border-white/8 bg-[#14161f]"
                  >
                    <div className="aspect-video animate-pulse bg-white/6" />
                    <div className="space-y-2 p-3.5">
                      <div className="h-4 w-4/5 animate-pulse rounded bg-white/8" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-white/6" />
                    </div>
                  </div>
                ))}
              </div>
            ) : displayedVideos.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-16 text-center">
                <Tv className="mb-3 h-9 w-9 text-white/30" />
                <p className="text-sm font-semibold text-white/85">
                  {activeSection === 'subscriptions'
                    ? 'Henüz izlenen bir video yok.'
                    : searchError || 'Gösterilecek video bulunamadı.'}
                </p>
                <p className="mt-1.5 max-w-md text-xs text-white/50">
                  Arama çubuğundan bir konu arayabilir, &quot;{activeWakeWord}&quot; diye seslenerek veya kumanda mikrofon tuşuyla komut verip &quot;tamam&quot; diyene kadar sıralı konuşabilirsiniz.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {displayedVideos.map((video, cardIdx) => {
                  const savedItem = library.find((v) => v.id === video.id);
                  const saved = Boolean(savedItem);
                  const folderName = savedItem?.folderId
                    ? libraryFolders.find((f) => f.id === savedItem.folderId)?.name
                    : undefined;
                  const showVoiceIndex =
                    voiceSessionActive && pendingIntent === 'choose_search_result' && cardIdx < 12;
                  return (
                    <article
                      key={`${activeSection}-${video.id}`}
                      className={`flex flex-col overflow-hidden rounded-2xl border bg-[#14161f] transition-colors duration-150 hover:border-white/25 hover:bg-[#1a1d29] ${
                        pendingSelectedVideo?.id === video.id
                          ? 'border-[#32d74b] ring-2 ring-[#32d74b]/50'
                          : 'border-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => openVideo(video)}
                        className="group flex flex-1 flex-col text-left focus:outline-none"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-black">
                          <img
                            src={
                              video.thumbnail &&
                              (isSafeHttpUrl(video.thumbnail) || video.thumbnail === '/icon.png')
                                ? video.thumbnail
                                : '/icon.png'
                            }
                            alt={video.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (img.dataset.fallbackApplied) return;
                              img.dataset.fallbackApplied = '1';
                              img.src = '/icon.png';
                            }}
                            className="h-full w-full object-cover"
                          />
                          {showVoiceIndex && (
                            <span className="absolute top-2 right-2 flex h-7 min-w-[28px] items-center justify-center rounded-lg bg-[#0a84ff] px-2 text-xs font-extrabold text-white shadow-lg">
                              {cardIdx + 1}
                            </span>
                          )}
                          {video.provider && video.provider !== 'YouTube' && (
                            <span className="absolute top-2 left-2 rounded-lg border border-white/20 bg-black/80 px-2 py-0.5 text-[11px] font-bold text-[#86c5ff]">
                              {video.provider}
                            </span>
                          )}
                          {video.duration && (
                            <span className="absolute right-2 bottom-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                              {video.duration}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col p-3.5 pb-2">
                          <h2 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                            {video.title}
                          </h2>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-white/55">
                            <span className="truncate">{video.channel}</span>
                            {video.isTurkishDubbed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#9ef5aa]">TR Dublaj</span>
                              </>
                            )}
                            {!video.isTurkishDubbed && video.isSubtitled && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#ffd580]">Altyazılı · Orijinal</span>
                              </>
                            )}
                            {video.isFullLength && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#86c5ff]">Tam Bölüm</span>
                              </>
                            )}
                            {video.views && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{video.views}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-2 border-t border-white/6 px-3 py-2">
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => setFolderPickerVideo(video)}
                          title={
                            folderName
                              ? `Klasör: ${folderName} (Değiştir)`
                              : 'Videoyu istediğiniz klasöre yerleştirin'
                          }
                          className={`flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition focus:outline-none ${
                            folderName
                              ? 'bg-[#32d74b]/18 text-[#9ef5aa] hover:bg-[#32d74b]/28'
                              : 'bg-white/6 text-white/75 hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <FolderInput className="h-3.5 w-3.5 shrink-0" />
                          <span className="max-w-[100px] truncate">{folderName || 'Klasör'}</span>
                        </button>

                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => handleToggleSave(video)}
                          title={saved ? 'Sık kullanılanlardan kaldır' : 'Sık kullanılanlara kaydet'}
                          className={`flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition focus:outline-none ${
                            saved
                              ? 'bg-[#0a84ff] text-white'
                              : 'bg-white/6 text-white/75 hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                          <span>{saved ? 'Kaydedildi' : 'Kaydet'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      <VoiceAssistantPanel
        open={assistantOpen}
        showWindow={assistantFullWindow}
        autoListenTrigger={autoListenTrigger}
        musicListenTrigger={musicListenTrigger}
        seedTranscript={assistantSeedTranscript}
        wakeWord={activeWakeWord}
        messages={assistantMessages}
        repoCandidates={repoSearchResults}
        processing={assistantProcessing}
        speakReplies={speakReplies}
        awaitingFollowUp={pendingIntent !== null}
        sequentialActive={voiceSessionActive}
        onToggleSpeakReplies={() => setSpeakReplies((v) => !v)}
        onSubmitUtterance={(text, alts) => void handleVoiceUtterance(text, alts)}
        onMusicAudioResult={(payload) => void handleMusicAudioResult(payload)}
        onSelectRepoCandidate={(idx) => void handleVoiceUtterance(`${idx}. repoyu ekle`)}
        onListeningChange={setAssistantListening}
        onLiveTranscriptChange={setVoiceLiveTranscript}
        onNotify={notify}
        onClose={closeVoiceAssistant}
      />

      <InteractiveVoicePopup
        open={assistantOpen && !assistantFullWindow}
        listening={assistantListening}
        processing={assistantProcessing}
        speakReplies={speakReplies}
        liveTranscript={voiceLiveTranscript}
        replyText={
          voicePopupReply?.text ||
          'Dinliyorum... Komutunuzu söyleyip durakladığınızda hemen uygulanır.'
        }
        actionLabel={voicePopupReply?.actionLabel}
        error={voicePopupReply?.error}
        pendingIntent={pendingIntent}
        searchCandidates={voiceSearchCandidates}
        pendingSelectedVideo={pendingSelectedVideo}
        onToggleListen={() => setAutoListenTrigger((n) => n + 1)}
        onToggleSpeakReplies={() => setSpeakReplies((v) => !v)}
        onOpenFullWindow={() => setAssistantFullWindow(true)}
        onQuickUtterance={(txt) => void handleVoiceUtterance(txt)}
        onFinishTamam={() => void handleVoiceUtterance('tamam')}
        onClose={closeVoiceAssistant}
      />

      <FolderPickerModal
        open={folderPickerVideo !== null}
        video={folderPickerVideo}
        folders={libraryFolders}
        currentFolderId={
          folderPickerVideo
            ? library.find((v) => v.id === folderPickerVideo.id)?.folderId
            : undefined
        }
        isSaved={
          folderPickerVideo ? library.some((v) => v.id === folderPickerVideo.id) : false
        }
        onAssignFolder={handleAssignVideoToFolder}
        onCreateAndAssign={handleCreateFolderAndAssign}
        onClose={() => setFolderPickerVideo(null)}
      />

      <AccountModal
        open={accountModalOpen}
        account={account}
        onLogin={(nextAccount) => {
          setAccount(nextAccount);
          setAccountModalOpen(false);
          notify(`Hoş geldiniz, ${nextAccount.name}`);
        }}
        onLogout={() => {
          setAccount(null);
          setAccountModalOpen(false);
          notify('Oturum kapatıldı.');
        }}
        onClose={() => setAccountModalOpen(false)}
      />

      {toast && !(assistantOpen && !assistantFullWindow) && (
        <div
          role="status"
          className="pointer-events-none fixed right-4 bottom-20 z-40 max-w-sm rounded-2xl border border-white/15 bg-[#181a22]/95 px-4 py-2.5 text-sm font-semibold text-white shadow-2xl md:bottom-5"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
