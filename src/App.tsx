import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Menu,
  Play,
  Search,
  Tv,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { ControlDock } from './components/ControlDock';
import { Sidebar } from './components/Sidebar';
import { PlayerView, type PlayerHandle } from './components/PlayerView';
import { SettingsView } from './components/SettingsView';
import {
  extractYouTubeVideoId,
  isDirectMediaUrl,
  isSafeHttpUrl,
} from './lib/tvEngine';
import type {
  DownloadFeedback,
  EngineSettings,
  SidebarSection,
  VideoItem,
} from './types';

const STORAGE_SETTINGS_KEY = 'novatv.settings.v1';
const STORAGE_LIBRARY_KEY = 'novatv.library.v1';
const STORAGE_HISTORY_KEY = 'novatv.history.v1';

const DEFAULT_SETTINGS: EngineSettings = {
  adblockEnabled: true,
  audioGuardEnabled: true,
  nonStopEnabled: true,
  fasterWebEnabled: true,
  sponsorBlockEnabled: true,
  menuLockEnabled: true,
  downloadMode: 'video',
};

const SECTION_QUERIES: Partial<Record<SidebarSection, string>> = {
  home: 'türkçe belgesel 4k',
  music: 'canlı akustik konser',
  live: 'canlı yayın haber',
  gaming: 'oyun inceleme',
  news: 'güncel haberler türkiye',
  sports: 'spor özetleri',
};

const SECTION_TITLES: Record<SidebarSection, string> = {
  home: 'Öne Çıkanlar',
  search: 'Arama Sonuçları',
  subscriptions: 'Son İzlenenler',
  library: 'Kitaplık',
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
  return {
    adblockEnabled: typeof rec.adblockEnabled === 'boolean' ? rec.adblockEnabled : DEFAULT_SETTINGS.adblockEnabled,
    audioGuardEnabled: typeof rec.audioGuardEnabled === 'boolean' ? rec.audioGuardEnabled : DEFAULT_SETTINGS.audioGuardEnabled,
    nonStopEnabled: typeof rec.nonStopEnabled === 'boolean' ? rec.nonStopEnabled : DEFAULT_SETTINGS.nonStopEnabled,
    fasterWebEnabled: typeof rec.fasterWebEnabled === 'boolean' ? rec.fasterWebEnabled : DEFAULT_SETTINGS.fasterWebEnabled,
    sponsorBlockEnabled: typeof rec.sponsorBlockEnabled === 'boolean' ? rec.sponsorBlockEnabled : DEFAULT_SETTINGS.sponsorBlockEnabled,
    menuLockEnabled: typeof rec.menuLockEnabled === 'boolean' ? rec.menuLockEnabled : DEFAULT_SETTINGS.menuLockEnabled,
    downloadMode: rec.downloadMode === 'audio' ? 'audio' : 'video',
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

export function App() {
  const [settings, setSettings] = useState<EngineSettings>(loadSettings);
  const [library, setLibrary] = useState<VideoItem[]>(() => loadVideoList(STORAGE_LIBRARY_KEY));
  const [history, setHistory] = useState<VideoItem[]>(() => loadVideoList(STORAGE_HISTORY_KEY));

  const [activeSection, setActiveSection] = useState<SidebarSection>('home');
  const [dockVisible, setDockVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null);
  const [navStack, setNavStack] = useState<Array<VideoItem | null>>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<DownloadFeedback>({
    state: 'idle',
    message: '',
  });

  const playerRef = useRef<PlayerHandle>(null);
  const mainInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef<number>(0);
  const downloadTimerRef = useRef<number | null>(null);

  useEffect(() => {
    saveJson(STORAGE_SETTINGS_KEY, settings);
  }, [settings]);

  useEffect(() => {
    saveJson(STORAGE_LIBRARY_KEY, library);
  }, [library]);

  useEffect(() => {
    saveJson(STORAGE_HISTORY_KEY, history);
  }, [history]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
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

  const performSearch = useCallback(async (query: string, adblockEnabled: boolean) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const seq = ++searchSeqRef.current;

    setLoading(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(trimmed)}&adblock=${adblockEnabled ? '1' : '0'}`,
        { signal: controller.signal }
      );
      const data = (await res.json()) as { results?: VideoItem[]; error?: string };
      if (seq !== searchSeqRef.current) return;
      if (Array.isArray(data.results) && data.results.length > 0) {
        setResults(data.results);
      } else {
        setResults([]);
        setSearchError(data.error || 'Sonuç bulunamadı.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== searchSeqRef.current) return;
      setResults([]);
      setSearchError('Arama servisine şu an ulaşılamıyor. Doğrudan bir YouTube veya MP4 URL girebilirsiniz.');
    } finally {
      if (seq === searchSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Load initial home feed once
  const initialAdblockRef = useRef(settings.adblockEnabled);
  useEffect(() => {
    void performSearch(SECTION_QUERIES.home || 'türkçe belgesel 4k', initialAdblockRef.current);
  }, [performSearch]);

  const openVideo = useCallback((video: VideoItem) => {
    setNavStack((prev) => [...prev, currentVideo]);
    setCurrentVideo(video);
    setIsPlaying(true);
    setHistory((prev) => [video, ...prev.filter((item) => item.id !== video.id)].slice(0, 30));
  }, [currentVideo]);

  const resolveAndPlayOrSearch = useCallback(
    async (rawInput: string) => {
      const input = rawInput.trim();
      if (!input) return;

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
        openVideo({
          id: input,
          title: input.split('/').pop() || 'Doğrudan Medya',
          channel: new URL(input).hostname,
          thumbnail: '/icon.png',
          url: input,
          source: 'direct',
        });
        return;
      }

      setCurrentVideo(null);
      setActiveSection('search');
      setDockVisible(false);
      await performSearch(input, settings.adblockEnabled);
    },
    [openVideo, performSearch, settings.adblockEnabled]
  );

  const handleGoHome = useCallback(() => {
    setCurrentVideo(null);
    setActiveSection('home');
    setDockVisible(false);
    void performSearch(SECTION_QUERIES.home || 'türkçe belgesel 4k', settings.adblockEnabled);
  }, [performSearch, settings.adblockEnabled]);

  const handleGoBack = useCallback(() => {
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
      setCurrentVideo(null);
      setActiveSection(section);
      if (section === 'search') {
        window.setTimeout(() => mainInputRef.current?.focus(), 60);
        return;
      }
      const q = SECTION_QUERIES[section];
      if (q) {
        void performSearch(q, settings.adblockEnabled);
      }
    },
    [performSearch, settings.adblockEnabled]
  );

  const handleToggleSave = useCallback((video: VideoItem) => {
    setLibrary((prev) => {
      const exists = prev.some((v) => v.id === video.id);
      if (exists) {
        notify('Kitaplıktan kaldırıldı');
        return prev.filter((v) => v.id !== video.id);
      }
      notify('Kitaplığa kaydedildi');
      return [video, ...prev];
    });
  }, [notify]);

  const handleDownload = useCallback(async () => {
    if (!currentVideo) {
      notify('İndirmek için önce bir video açın.');
      return;
    }
    setDownloadFeedback({ state: 'loading', message: 'İniyor...' });
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: settings.downloadMode,
          url: currentVideo.url,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && data.ok) {
        setDownloadFeedback({ state: 'done', message: 'İndi' });
        notify('İndi');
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
    }, 2800);
  }, [currentVideo, settings.downloadMode, notify]);

  const handleUpdateSettings = useCallback((patch: Partial<EngineSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Keyboard & TV Remote bindings matching main.py keyPressEvent
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'F1' || e.key === 'ContextMenu') {
        e.preventDefault();
        setDockVisible((v) => !v);
        return;
      }

      if (e.key === 'Tab' && !dockVisible && !isTyping) {
        e.preventDefault();
        setDockVisible(true);
        return;
      }

      if (e.key === 'Escape' && dockVisible) {
        e.preventDefault();
        setDockVisible(false);
        return;
      }

      if (isTyping || !currentVideo) return;

      if (e.key === 'j' || e.key === 'J' || e.key === 'PageDown' || e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        playerRef.current?.seekBy(-10);
      } else if (e.key === 'l' || e.key === 'L' || e.key === 'PageUp' || e.key === 'MediaTrackNext') {
        e.preventDefault();
        playerRef.current?.seekBy(10);
      } else if (e.key === 'k' || e.key === 'K' || e.key === ' ' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        playerRef.current?.togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dockVisible, currentVideo]);

  const displayedVideos =
    activeSection === 'library'
      ? library
      : activeSection === 'subscriptions'
        ? history
        : results;

  const showSearchBar = activeSection === 'home' || activeSection === 'search';

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#090a0f] text-[#f5f5f7]">
      <Sidebar
        activeSection={activeSection}
        menuLockEnabled={settings.menuLockEnabled}
        onSelectSection={handleSelectSection}
        onOpenDock={() => setDockVisible((v) => !v)}
      />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact floating remote dock trigger (top-right) */}
        {!dockVisible && (
          <button
            type="button"
            onClick={() => setDockVisible(true)}
            title="Kumanda Çubuğunu Aç (F1)"
            className="fixed top-4 right-5 z-40 flex items-center gap-2 rounded-2xl border border-white/15 bg-[rgba(24,26,34,0.9)] px-3.5 py-2 text-xs font-bold text-white/85 shadow-lg backdrop-blur-md transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:border-white focus:bg-[#0a84ff] focus:outline-none"
          >
            <Menu className="h-4 w-4" />
            <span className="hidden sm:inline">Kumanda</span>
          </button>
        )}

        <ControlDock
          visible={dockVisible}
          hasVideo={currentVideo !== null}
          isPlaying={isPlaying}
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
          onDownload={() => void handleDownload()}
          onOpenSettings={() => {
            setCurrentVideo(null);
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
            isSaved={library.some((v) => v.id === currentVideo.id)}
            onToggleSave={handleToggleSave}
            onBack={handleGoBack}
            onPlayingChange={setIsPlaying}
            onNotify={notify}
          />
        ) : activeSection === 'settings' ? (
          <div className="flex-1 overflow-y-auto pt-4">
            <SettingsView settings={settings} onUpdate={handleUpdateSettings} />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-7 md:px-10">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4 pr-24">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  {SECTION_TITLES[activeSection]}
                </h1>
              </div>

              <button
                type="button"
                onClick={() => setActiveSection('settings')}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/70 transition hover:border-white/30 hover:text-white"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Motor</span>
              </button>
            </div>

            {showSearchBar && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void resolveAndPlayOrSearch(searchQuery);
                }}
                className="mb-7 flex max-w-3xl gap-2.5"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
                  <input
                    ref={mainInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Video ara veya YouTube / MP4 bağlantısı yapıştır..."
                    className="w-full rounded-2xl border-2 border-white/15 bg-[#14161f] py-3 pr-4 pl-11 text-[15px] text-white placeholder:text-white/40 focus:border-[#32d74b] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="flex items-center gap-2 rounded-2xl border-2 border-transparent bg-[#0a84ff] px-5 py-3 text-sm font-bold text-white transition hover:brightness-110 focus:border-white focus:outline-none"
                >
                  <Play className="h-4 w-4" />
                  <span>Aç</span>
                </button>
              </form>
            )}

            {loading ? (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
                {activeSection === 'library' ? (
                  <Bookmark className="mb-3 h-9 w-9 text-white/30" />
                ) : (
                  <Tv className="mb-3 h-9 w-9 text-white/30" />
                )}
                <p className="text-sm font-semibold text-white/80">
                  {activeSection === 'library'
                    ? 'Kitaplığınız henüz boş.'
                    : activeSection === 'subscriptions'
                      ? 'Henüz izlenen bir video yok.'
                      : searchError || 'Gösterilecek video bulunamadı.'}
                </p>
                <p className="mt-1.5 max-w-md text-xs text-white/45">
                  Arama çubuğundan bir konu arayabilir veya doğrudan YouTube / MP4 bağlantısı yapıştırıp oynatabilirsiniz.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {displayedVideos.map((video) => {
                  const saved = library.some((v) => v.id === video.id);
                  return (
                    <div
                      key={`${activeSection}-${video.id}`}
                      className="group relative flex flex-col overflow-hidden rounded-2xl border-2 border-transparent bg-[#14161f] transition-all duration-150 hover:border-white/25 hover:bg-[#1a1d29] focus-within:border-[#0a84ff]"
                    >
                      <button
                        type="button"
                        onClick={() => openVideo(video)}
                        className="flex flex-1 flex-col text-left focus:outline-none"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-black">
                          <img
                            src={
                              video.thumbnail && (isSafeHttpUrl(video.thumbnail) || video.thumbnail === '/icon.png')
                                ? video.thumbnail
                                : '/icon.png'
                            }
                            alt={video.title}
                            loading="lazy"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (img.dataset.fallbackApplied) return;
                              img.dataset.fallbackApplied = '1';
                              img.src = '/icon.png';
                            }}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          {video.duration && (
                            <span className="absolute right-2 bottom-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-white">
                              {video.duration}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col p-3.5">
                          <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                            {video.title}
                          </h3>
                          <p className="mt-1.5 truncate text-xs text-white/55">
                            {video.channel}
                            {video.views ? ` • ${video.views}` : ''}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleSave(video)}
                        title={saved ? 'Kitaplıktan kaldır' : 'Kitaplığa kaydet'}
                        className={`absolute top-2.5 right-2.5 rounded-lg p-1.5 backdrop-blur-md transition ${
                          saved
                            ? 'bg-[#0a84ff] text-white'
                            : 'bg-black/60 text-white/75 opacity-0 hover:bg-[#0a84ff] hover:text-white group-hover:opacity-100 focus:opacity-100'
                        }`}
                      >
                        {activeSection === 'library' ? (
                          <Trash2 className="h-3.5 w-3.5" />
                        ) : (
                          <Bookmark className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {toast && (
          <div className="fixed right-6 bottom-6 z-50 rounded-2xl border border-white/15 bg-[rgba(24,26,34,0.96)] px-4 py-2.5 text-sm font-semibold text-white shadow-2xl">
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
