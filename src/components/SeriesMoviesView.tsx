import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Clapperboard,
  Database,
  ExternalLink,
  Film,
  FolderInput,
  Globe,
  Link2,
  ListVideo,
  Loader2,
  Mic,
  PackagePlus,
  Play,
  Plus,
  Power,
  Search,
  Star,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { parseM3uPlaylist } from '../lib/m3uParser';
import { isSafeHttpUrl } from '../lib/tvEngine';
import { extractVoiceSearchProvider } from '../lib/voiceAgent';
import type {
  CatalogEpisode,
  CatalogItem,
  CustomPlaylistItem,
  ExternalRepo,
  ExternalSearchSite,
  LibraryFolder,
  MediaProviderFilter,
  MediaSearchMode,
  RepoSearchCandidate,
  VideoItem,
} from '../types';

type MediaTab = 'live' | 'catalog' | 'lists' | 'sites';

interface SeriesMoviesViewProps {
  query: string;
  mode: MediaSearchMode;
  provider: MediaProviderFilter;
  results: VideoItem[];
  loading: boolean;
  error: string | null;
  library: VideoItem[];
  folders: LibraryFolder[];
  customItems: CustomPlaylistItem[];
  externalSites: ExternalSearchSite[];
  externalRepos: ExternalRepo[];
  repoSearchResults: RepoSearchCandidate[];
  repoLoading: boolean;
  openSitesTabTrigger?: number;
  onQueryChange: (q: string) => void;
  onModeChange: (mode: MediaSearchMode) => void;
  onProviderChange: (provider: MediaProviderFilter) => void;
  onSearchSubmit: (q: string, mode?: MediaSearchMode, provider?: MediaProviderFilter) => void;
  onPlayDirectSearch: (q: string, mode: MediaSearchMode, provider?: MediaProviderFilter) => void;
  onExtractWebUrl: (url: string) => Promise<void>;
  onOpenVideo: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onOpenFolderPicker: (video: VideoItem) => void;
  onImportCustomItems: (items: CustomPlaylistItem[]) => void;
  onRemoveCustomItem: (item: CustomPlaylistItem) => void;
  onClearCustomItems: () => void;
  onAddExternalSites: (rawUrlsInput: string, customName?: string) => number;
  onToggleExternalSite: (siteId: string) => void;
  onRemoveExternalSite: (siteId: string) => void;
  onClearExternalSites: () => void;
  onSearchRepos: (query?: string) => Promise<RepoSearchCandidate[]>;
  onImportRepo: (url: string, customName?: string) => Promise<ExternalRepo | null>;
  onToggleRepo: (repoId: string) => void;
  onRemoveRepo: (repoId: string) => void;
  onClearRepos: () => void;
  onOpenVoice: () => void;
  onNotify: (msg: string) => void;
}

const MODE_OPTIONS: Array<{ id: MediaSearchMode; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'series', label: 'Diziler (Tam Bölüm)' },
  { id: 'movies', label: 'Filmler (Tek Parça)' },
];

const PROVIDER_OPTIONS: Array<{ id: MediaProviderFilter; label: string }> = [
  { id: 'all', label: 'YouTube + Repolar (Otomatik)' },
  { id: 'youtube', label: 'Sadece YouTube' },
  { id: 'non_youtube', label: 'Sadece Repolar (YT Dışı)' },
  { id: 'external_sites', label: 'Eklenen Siteler & Repolar' },
  { id: 'puhutv', label: 'puhutv (YouTube)' },
];

const QUICK_PICKS: Array<{
  label: string;
  query: string;
  mode: MediaSearchMode;
  provider: MediaProviderFilter;
}> = [
  {
    label: 'Türkçe Dublaj Filmler',
    query: 'türkçe dublaj full film tek parça',
    mode: 'movies',
    provider: 'all',
  },
  {
    label: 'Tam Bölüm Diziler',
    query: 'türk dizileri 1. bölüm tam bölüm',
    mode: 'series',
    provider: 'all',
  },
  {
    label: 'puhutv Bölümleri',
    query: 'dizi tam bölüm',
    mode: 'series',
    provider: 'puhutv',
  },
  {
    label: 'Aksiyon Dublaj',
    query: 'aksiyon filmi türkçe dublaj full',
    mode: 'movies',
    provider: 'all',
  },
  {
    label: 'Komedi Dublaj',
    query: 'komedi filmi türkçe dublaj tek parça',
    mode: 'movies',
    provider: 'all',
  },
  {
    label: 'Bilim Kurgu Dublaj',
    query: 'bilim kurgu filmi türkçe dublaj full',
    mode: 'movies',
    provider: 'all',
  },
  {
    label: 'Yeşilçam Klasikleri',
    query: 'yeşilçam full film tek parça',
    mode: 'movies',
    provider: 'all',
  },
];

function providerBadgeStyle(provider?: string): string {
  if (provider && (provider.startsWith('Harici') || provider.includes('Repo'))) {
    return 'bg-violet-500/22 text-violet-200 border-violet-400/45';
  }
  switch (provider) {
    case 'Web HLS (M3U8)':
    case 'Web MP4':
      return 'bg-[#32d74b]/22 text-[#9ef5aa] border-[#32d74b]/45';
    case 'puhutv':
      return 'bg-[#0a84ff]/20 text-[#86c5ff] border-[#0a84ff]/40';
    default:
      return 'bg-white/10 text-white/85 border-white/15';
  }
}

export const SeriesMoviesView: React.FC<SeriesMoviesViewProps> = ({
  query,
  mode,
  provider,
  results,
  loading,
  error,
  library,
  folders,
  customItems,
  externalSites,
  externalRepos,
  repoSearchResults,
  repoLoading,
  openSitesTabTrigger = 0,
  onQueryChange,
  onModeChange,
  onProviderChange,
  onSearchSubmit,
  onPlayDirectSearch,
  onExtractWebUrl,
  onOpenVideo,
  onToggleSave,
  onOpenFolderPicker,
  onImportCustomItems,
  onRemoveCustomItem,
  onClearCustomItems,
  onAddExternalSites,
  onToggleExternalSite,
  onRemoveExternalSite,
  onClearExternalSites,
  onSearchRepos,
  onImportRepo,
  onToggleRepo,
  onRemoveRepo,
  onClearRepos,
  onOpenVoice,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<MediaTab>('live');
  const [localInput, setLocalInput] = useState(query);
  const [webCaptureUrl, setWebCaptureUrl] = useState('');
  const [capturingWeb, setCapturingWeb] = useState(false);

  // Manual External Search Sites & CloudStream Repositories state
  const [externalSiteName, setExternalSiteName] = useState('');
  const [externalSiteUrlInput, setExternalSiteUrlInput] = useState('');
  const [repoUrlInput, setRepoUrlInput] = useState('');
  const [repoNameInput, setRepoNameInput] = useState('');
  const [repoSearchQuery, setRepoSearchQuery] = useState('');

  // Catalog Database (TVmaze + Turkish Wikipedia) state
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogType, setCatalogType] = useState<'all' | 'series' | 'movies'>('all');
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedShow, setSelectedShow] = useState<CatalogItem | null>(null);
  const [episodes, setEpisodes] = useState<CatalogEpisode[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [activeEpisodeKey, setActiveEpisodeKey] = useState<string | null>(null);
  const [episodeRepoLabel, setEpisodeRepoLabel] = useState<string | null>(null);

  // Personal M3U / Custom Sources state
  const [playlistName, setPlaylistName] = useState('Özel Listem');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistText, setPlaylistText] = useState('');
  const [importing, setImporting] = useState(false);
  const [listFilter, setListFilter] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('all');

  useEffect(() => {
    if (openSitesTabTrigger > 0) {
      setActiveTab('sites');
    }
  }, [openSitesTabTrigger]);

  const enabledRepoCount = useMemo(
    () => externalRepos.filter((r) => r.enabled).length,
    [externalRepos]
  );

  const enabledExternalCount = useMemo(
    () =>
      externalSites.filter((s) => s.enabled).length +
      enabledRepoCount,
    [externalSites, enabledRepoCount]
  );

  const handleAddExternalSiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const added = onAddExternalSites(externalSiteUrlInput, externalSiteName);
    if (added > 0) {
      setExternalSiteUrlInput('');
      setExternalSiteName('');
    }
  };

  const handleAddRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = repoUrlInput.trim();
    if (!target) return;
    const imported = await onImportRepo(target, repoNameInput.trim() || undefined);
    if (imported) {
      setRepoUrlInput('');
      setRepoNameInput('');
    }
  };

  const activeSearchTerm = (activeTab === 'catalog' ? catalogQuery : localInput || query).trim();
  const netflixSearchUrl = activeSearchTerm
    ? `https://www.netflix.com/search?q=${encodeURIComponent(activeSearchTerm)}`
    : 'https://www.netflix.com/browse';
  const puhutvSearchUrl = activeSearchTerm
    ? `https://puhutv.com/ara?q=${encodeURIComponent(activeSearchTerm)}`
    : 'https://puhutv.com/';

  const handleSubmitLive = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = localInput.trim();
    if (!trimmed) return;
    if (isSafeHttpUrl(trimmed)) {
      void (async () => {
        setCapturingWeb(true);
        try {
          await onExtractWebUrl(trimmed);
        } finally {
          setCapturingWeb(false);
        }
      })();
      return;
    }
    const { cleanedQuery, providerFilter: parsedProvider } = extractVoiceSearchProvider(trimmed);
    const effectiveQuery = cleanedQuery || trimmed;
    const effectiveProvider = parsedProvider ?? provider;
    if (parsedProvider) {
      onProviderChange(parsedProvider);
    }
    onQueryChange(effectiveQuery);
    onPlayDirectSearch(effectiveQuery, mode, effectiveProvider);
  };

  const handleCaptureWebSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = webCaptureUrl.trim();
    if (!trimmed) return;
    setCapturingWeb(true);
    try {
      await onExtractWebUrl(trimmed);
      setWebCaptureUrl('');
    } finally {
      setCapturingWeb(false);
    }
  };

  const runCatalogSearch = async (searchText: string, typeVal: 'all' | 'series' | 'movies' = catalogType) => {
    const trimmed = searchText.trim();
    if (!trimmed) return;
    setCatalogLoading(true);
    setCatalogError(null);
    setSelectedShow(null);
    setEpisodes([]);
    setActiveEpisodeKey(null);
    setEpisodeRepoLabel(null);
    try {
      const r = await fetch(
        `/api/catalog/search?q=${encodeURIComponent(trimmed)}&type=${encodeURIComponent(typeVal)}`
      );
      const data = (await r.json()) as { items?: CatalogItem[]; error?: string };
      if (Array.isArray(data.items) && data.items.length > 0) {
        setCatalogItems(data.items);
      } else {
        setCatalogItems([]);
        setCatalogError(data.error || 'Katalogda eşleşen kayıt bulunamadı.');
      }
    } catch {
      setCatalogItems([]);
      setCatalogError('Katalog servisine şu an ulaşılamıyor.');
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleOpenShowEpisodes = async (item: CatalogItem) => {
    if (!item.tvmazeId) {
      onPlayDirectSearch(`${item.title} full film`, 'movies');
      return;
    }
    setSelectedShow(item);
    setEpisodes([]);
    setActiveEpisodeKey(null);
    setEpisodeRepoLabel(null);
    setEpisodesLoading(true);
    try {
      const r = await fetch(`/api/catalog/episodes?showId=${item.tvmazeId}`);
      const data = (await r.json()) as { episodes?: CatalogEpisode[] };
      const list = Array.isArray(data.episodes) ? data.episodes : [];
      setEpisodes(list);
      if (list.length > 0) {
        setSelectedSeason(list[0].season);
      }
    } catch {
      setEpisodes([]);
    } finally {
      setEpisodesLoading(false);
    }
  };

  const handleSearchReposForEpisode = (show: CatalogItem, ep: CatalogEpisode) => {
    const repoQuery = `${show.title} ${ep.season}. sezon ${ep.number}. bölüm`;
    setActiveEpisodeKey(`${ep.season}-${ep.number}`);
    setEpisodeRepoLabel(`${show.title} · S${ep.season} B${ep.number}${ep.name ? ` — ${ep.name}` : ''}`);
    setLocalInput(repoQuery);
    onQueryChange(repoQuery);
    onModeChange('series');
    onProviderChange('non_youtube');
    onSearchSubmit(repoQuery, 'series', 'non_youtube');
  };

  const handleSearchReposForSeason = (show: CatalogItem, season: number) => {
    const repoQuery = `${show.title} ${season}. sezon`;
    setActiveEpisodeKey(`season-${season}`);
    setEpisodeRepoLabel(`${show.title} · ${season}. Sezon`);
    setLocalInput(repoQuery);
    onQueryChange(repoQuery);
    onModeChange('series');
    onProviderChange('non_youtube');
    onSearchSubmit(repoQuery, 'series', 'non_youtube');
  };

  const seasons = useMemo(() => {
    const set = new Set<number>();
    for (const ep of episodes) set.add(ep.season);
    return Array.from(set).sort((a, b) => a - b);
  }, [episodes]);

  const seasonEpisodes = useMemo(
    () => episodes.filter((ep) => ep.season === selectedSeason),
    [episodes, selectedSeason]
  );

  const customGroups = useMemo(() => {
    const set = new Set<string>();
    for (const item of customItems) {
      if (item.group) set.add(item.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [customItems]);

  const filteredCustomItems = useMemo(() => {
    const q = listFilter.trim().toLocaleLowerCase('tr-TR');
    return customItems.filter((item) => {
      if (selectedGroup !== 'all' && item.group !== selectedGroup) return false;
      if (!q) return true;
      return (
        item.title.toLocaleLowerCase('tr-TR').includes(q) ||
        item.channel.toLocaleLowerCase('tr-TR').includes(q) ||
        item.group.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [customItems, listFilter, selectedGroup]);

  const handleImportFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = playlistUrl.trim();
    if (!trimmedUrl) return;
    setImporting(true);
    try {
      const r = await fetch('/api/playlist/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmedUrl }),
      });
      const data = (await r.json()) as { ok?: boolean; content?: string; error?: string };
      if (!r.ok || !data.ok || typeof data.content !== 'string') {
        onNotify(data.error || 'M3U listesi indirilemedi.');
        return;
      }
      const parsed = parseM3uPlaylist(data.content, playlistName.trim() || 'M3U Listesi');
      if (parsed.length === 0) {
        onNotify('Listede geçerli oynatılabilir bağlantı bulunamadı.');
        return;
      }
      onImportCustomItems(parsed);
      setPlaylistUrl('');
      onNotify(`${parsed.length} içerik veritabanına eklendi.`);
    } catch {
      onNotify('M3U bağlantısına ulaşılamadı.');
    } finally {
      setImporting(false);
    }
  };

  const handleImportFromText = () => {
    const raw = playlistText.trim();
    if (!raw) return;
    const parsed = parseM3uPlaylist(raw, playlistName.trim() || 'Özel Kaynak');
    if (parsed.length === 0) {
      onNotify('Geçerli http:// veya https:// bağlantısı bulunamadı.');
      return;
    }
    onImportCustomItems(parsed);
    setPlaylistText('');
    onNotify(`${parsed.length} içerik listenize eklendi.`);
  };

  return (
    <div className="space-y-5">
      {/* Unified Header & Tabs */}
      <div className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#12151f] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0a84ff]/20 text-[#7cc2ff]">
              <Clapperboard className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                Dizi &amp; Film Merkezi
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-white/60 sm:text-sm">
                Canlı ücretsiz arama, bölüm veritabanı (katalog) ve kendi M3U / IPTV kaynak listelerinizi tek yerden arayıp doğrudan oynatıcıda açın.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={netflixSearchUrl}
              data-tv-focusable="true"
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#e50914]/45 bg-[#e50914]/15 px-3 py-1.5 text-xs font-bold text-[#ff8b92] transition hover:bg-[#e50914]/25 focus:outline-none"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Netflix&apos;te Ara</span>
            </a>
            <a
              href={puhutvSearchUrl}
              data-tv-focusable="true"
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-bold text-white/85 transition hover:border-white hover:bg-white/12 focus:outline-none"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>puhutv&apos;de Aç</span>
            </a>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-4">
          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => setActiveTab('live')}
            className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
              activeTab === 'live'
                ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                : 'border-white/12 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
            }`}
          >
            <Play className="h-4 w-4" />
            <span>Canlı Arama</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => {
              setActiveTab('catalog');
              if (catalogItems.length === 0 && !catalogLoading) {
                void runCatalogSearch(localInput.trim() || 'Teşkilat', 'series');
              }
            }}
            className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
              activeTab === 'catalog'
                ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                : 'border-white/12 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
            }`}
          >
            <Database className="h-4 w-4" />
            <span>Katalog &amp; Bölümler</span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => setActiveTab('lists')}
            className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
              activeTab === 'lists'
                ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                : 'border-white/12 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
            }`}
          >
            <ListVideo className="h-4 w-4" />
            <span>Listelerim (M3U)</span>
            {customItems.length > 0 && (
              <span className="rounded-md bg-black/30 px-1.5 py-0.5 text-[11px] tabular-nums">
                {customItems.length}
              </span>
            )}
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => setActiveTab('sites')}
            className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
              activeTab === 'sites'
                ? 'border-violet-500 bg-violet-600 text-white'
                : 'border-violet-400/25 bg-violet-500/10 text-violet-200 hover:border-violet-400/60 hover:text-white'
            }`}
          >
            <Link2 className="h-4 w-4" />
            <span>Siteler &amp; Repolar</span>
            {(externalSites.length > 0 || externalRepos.length > 0) && (
              <span className="rounded-md bg-black/35 px-1.5 py-0.5 text-[11px] tabular-nums">
                {enabledExternalCount}/{externalSites.length + externalRepos.length}
              </span>
            )}
          </button>
        </div>

        {/* LIVE TAB CONTROLS */}
        {activeTab === 'live' && (
          <>
            <form onSubmit={handleSubmitLive} className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  data-tv-focusable="true"
                  value={localInput}
                  onChange={(e) => {
                    setLocalInput(e.target.value);
                    onQueryChange(e.target.value);
                  }}
                  placeholder="Dizi, film adı veya web sayfası / .m3u8 linki girin (özetler filtrelenir)..."
                  className="min-h-[46px] w-full rounded-2xl border-2 border-white/15 bg-[#0b0d14] py-2.5 pr-4 pl-11 text-[15px] text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
                />
              </div>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={onOpenVoice}
                className="flex min-h-[46px] items-center gap-2 rounded-2xl border border-white/15 bg-white/6 px-4 py-2.5 text-sm font-bold text-white transition hover:border-white hover:bg-[#0a84ff] focus:outline-none"
              >
                <Mic className="h-4 w-4" />
                <span className="hidden sm:inline">Sesle Ara</span>
              </button>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => {
                  const trimmed = localInput.trim();
                  if (!trimmed) return;
                  onQueryChange(trimmed);
                  onSearchSubmit(trimmed, mode, provider);
                }}
                className="flex min-h-[46px] items-center gap-2 rounded-2xl border border-white/15 bg-white/8 px-4 py-2.5 text-sm font-bold text-white transition hover:border-white hover:bg-white/15 focus:outline-none"
              >
                <Search className="h-4 w-4" />
                <span>Listele</span>
              </button>

              <button
                type="submit"
                data-tv-focusable="true"
                className="flex min-h-[46px] items-center gap-2 rounded-2xl border-2 border-transparent bg-[#0a84ff] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 focus:border-white focus:outline-none"
              >
                <Play className="h-4 w-4" />
                <span>Direkt Bul &amp; Aç</span>
              </button>
            </form>

            {/* Web Page Auto M3U8 / HLS Stream Catcher (Non-YT / Non-DM) */}
            <form
              onSubmit={(e) => void handleCaptureWebSubmit(e)}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#32d74b]/25 bg-[#0b0d14]/90 p-2.5"
            >
              <Globe className="ml-1.5 h-4 w-4 shrink-0 text-[#9ef5aa]" />
              <input
                type="url"
                data-tv-focusable="true"
                value={webCaptureUrl}
                onChange={(e) => setWebCaptureUrl(e.target.value)}
                placeholder="Herhangi bir web yayın sayfası veya .m3u8 URL'si yapıştırın (Forbidden korumalı proxy ile yakalar)..."
                className="min-h-[38px] min-w-[200px] flex-1 bg-transparent px-2 text-xs text-white placeholder:text-white/40 focus:outline-none sm:text-sm"
              />
              <button
                type="submit"
                disabled={capturingWeb || !webCaptureUrl.trim()}
                data-tv-focusable="true"
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#32d74b]/22 px-3.5 text-xs font-bold text-[#9ef5aa] transition hover:bg-[#32d74b]/35 disabled:opacity-50 focus:outline-none"
              >
                {capturingWeb ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                <span>M3U8 Yakala &amp; Oynat</span>
              </button>
            </form>

            <div className="flex flex-col gap-3 border-t border-white/8 pt-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  const Icon = opt.id === 'movies' ? Film : opt.id === 'series' ? Tv : Clapperboard;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        onModeChange(opt.id);
                        const q =
                          localInput.trim() ||
                          (opt.id === 'series'
                            ? 'türk dizileri 1. bölüm tam bölüm'
                            : opt.id === 'movies'
                              ? 'türkçe dublaj full film tek parça'
                              : 'türkçe dublaj full film dizi tam bölüm');
                        onSearchSubmit(q, opt.id, provider);
                      }}
                      className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition focus:outline-none ${
                        active
                          ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                          : 'border-white/12 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {PROVIDER_OPTIONS.map((opt) => {
                  const active = provider === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        onProviderChange(opt.id);
                        const q =
                          localInput.trim() ||
                          (opt.id === 'puhutv'
                            ? 'dizi tam bölüm'
                            : mode === 'series'
                              ? 'türk dizileri tam bölüm'
                              : 'türkçe dublaj full film');
                        onSearchSubmit(q, mode, opt.id);
                      }}
                      className={`min-h-[36px] rounded-xl border px-3 py-1 text-xs font-semibold transition focus:outline-none ${
                        active
                          ? 'border-[#32d74b]/70 bg-[#32d74b]/20 text-[#9ef5aa]'
                          : 'border-white/10 bg-white/5 text-white/65 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {QUICK_PICKS.map((pick) => (
                  <button
                    key={pick.label}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      setLocalInput(pick.query);
                      onQueryChange(pick.query);
                      onModeChange(pick.mode);
                      onProviderChange(pick.provider);
                      onSearchSubmit(pick.query, pick.mode, pick.provider);
                    }}
                    className="min-h-[34px] rounded-xl border border-white/10 bg-[#0b0d14] px-3 py-1 text-xs font-medium text-white/75 transition hover:border-[#0a84ff] hover:text-white focus:outline-none"
                  >
                    {pick.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setActiveTab('sites')}
                className="flex min-h-[34px] items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/12 px-3 py-1 text-xs font-bold text-violet-200 transition hover:border-violet-300 hover:bg-violet-500/22 focus:outline-none"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>
                  {enabledExternalCount > 0
                    ? `${enabledExternalCount} harici site otomatik aramalara dahil · Yönet`
                    : 'Aranacak Harici Site Ekle'}
                </span>
              </button>
            </div>
          </>
        )}

        {/* CATALOG TAB CONTROLS */}
        {activeTab === 'catalog' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runCatalogSearch(catalogQuery, catalogType);
              }}
              className="flex flex-wrap items-center gap-2.5"
            >
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  data-tv-focusable="true"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder="Katalogda dizi veya film ara (örn. Teşkilat, Kuruluş Osman, Başlangıç)..."
                  className="min-h-[46px] w-full rounded-2xl border-2 border-white/15 bg-[#0b0d14] py-2.5 pr-4 pl-11 text-[15px] text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                data-tv-focusable="true"
                className="flex min-h-[46px] items-center gap-2 rounded-2xl border-2 border-transparent bg-[#0a84ff] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 focus:border-white focus:outline-none"
              >
                <Database className="h-4 w-4" />
                <span>Katalogda Ara</span>
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Tümü (Dizi + Film)' },
                  { id: 'series', label: 'Dizi & Bölüm Veritabanı' },
                  { id: 'movies', label: 'Film Ansiklopedisi' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    setCatalogType(t.id);
                    if (catalogQuery.trim()) {
                      void runCatalogSearch(catalogQuery, t.id);
                    }
                  }}
                  className={`min-h-[36px] rounded-xl border px-3 py-1 text-xs font-semibold transition focus:outline-none ${
                    catalogType === t.id
                      ? 'border-[#32d74b]/70 bg-[#32d74b]/20 text-[#9ef5aa]'
                      : 'border-white/10 bg-white/5 text-white/70 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <p className="text-[11px] leading-relaxed text-white/45">
              Herhangi bir diziyi seçtiğinizde sezon ve bölümler listelenir; bir bölüme tıkladığınızda uygulama ücretsiz sağlayıcılardan Türkçe dublajlı tam bölümü otomatik bulup oynatıcıda başlatır.
            </p>
          </div>
        )}

        {/* PERSONAL M3U / CUSTOM SOURCES CONTROLS */}
        {activeTab === 'lists' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleImportFromUrl(e)}
              className="space-y-3 rounded-2xl border border-white/10 bg-[#0b0d14] p-4"
            >
              <div className="text-sm font-bold text-white">M3U / M3U8 Liste Bağlantısı Ekle</div>
              <input
                type="text"
                data-tv-focusable="true"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                placeholder="Liste adı (örn. Açık TV / Kişisel Arşiv)"
                className="min-h-[42px] w-full rounded-xl border border-white/15 bg-[#14161f] px-3.5 text-sm text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
              />
              <input
                type="url"
                data-tv-focusable="true"
                value={playlistUrl}
                onChange={(e) => setPlaylistUrl(e.target.value)}
                placeholder="https://ornek.com/liste.m3u"
                className="min-h-[42px] w-full rounded-xl border border-white/15 bg-[#14161f] px-3.5 text-sm text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
              />
              <button
                type="submit"
                disabled={importing || !playlistUrl.trim()}
                data-tv-focusable="true"
                className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0a84ff] px-4 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50 focus:outline-none"
              >
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span>Listeyi İçe Aktar</span>
              </button>
            </form>

            <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0b0d14] p-4">
              <div className="text-sm font-bold text-white">M3U Metni veya Doğrudan Bağlantı Yapıştır</div>
              <textarea
                data-tv-focusable="true"
                value={playlistText}
                onChange={(e) => setPlaylistText(e.target.value)}
                rows={3}
                placeholder={'#EXTINF:-1 group-title="Filmler",Örnek Film\nhttps://ornek.com/film.mp4'}
                className="w-full rounded-xl border border-white/15 bg-[#14161f] p-3 text-xs text-white placeholder:text-white/35 focus:border-[#0a84ff] focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={handleImportFromText}
                  disabled={!playlistText.trim()}
                  className="flex min-h-[40px] items-center gap-2 rounded-xl bg-[#32d74b]/20 px-4 text-xs font-bold text-[#9ef5aa] transition hover:bg-[#32d74b]/30 disabled:opacity-50 focus:outline-none"
                >
                  <Plus className="h-4 w-4" />
                  <span>Yapıştırılanı Ekle</span>
                </button>
                {customItems.length > 0 && (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={onClearCustomItems}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3.5 text-xs font-semibold text-white/70 transition hover:border-red-400/50 hover:text-red-300 focus:outline-none"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Tümünü Temizle</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* MANUAL EXTERNAL SEARCH SITES & REPOSITORIES CONTROLS */}
        {activeTab === 'sites' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <form onSubmit={handleAddExternalSiteSubmit} className="space-y-3 rounded-2xl border border-violet-400/25 bg-[#0b0d14] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Harici Web Siteleri Ekle
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/55">
                    Alan adı (<code className="text-violet-300">https://site.com</code>), arama şablonu (<code className="text-violet-300">?s=&#123;query&#125;</code>) veya M3U adresi girin; tüm aramalara otomatik dahil edilir.
                  </p>
                </div>
                {externalSites.length > 0 && (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={onClearExternalSites}
                    className="flex min-h-[34px] items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 text-xs font-semibold text-white/70 transition hover:border-red-400/50 hover:text-red-300 focus:outline-none"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Temizle</span>
                  </button>
                )}
              </div>

              <input
                type="text"
                data-tv-focusable="true"
                value={externalSiteName}
                onChange={(e) => setExternalSiteName(e.target.value)}
                placeholder="Site adı (isteğe bağlı)"
                className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#14161f] px-3.5 text-sm text-white placeholder:text-white/40 focus:border-violet-400 focus:outline-none"
              />
              <textarea
                data-tv-focusable="true"
                rows={2}
                value={externalSiteUrlInput}
                onChange={(e) => setExternalSiteUrlInput(e.target.value)}
                placeholder={'https://ornekdizi.com\nhttps://orneksite.com/?s={query}'}
                className="w-full rounded-xl border border-white/15 bg-[#14161f] p-2.5 text-xs text-white placeholder:text-white/40 focus:border-violet-400 focus:outline-none sm:text-sm"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={!externalSiteUrlInput.trim()}
                  data-tv-focusable="true"
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white transition hover:bg-violet-500 disabled:opacity-50 focus:outline-none sm:text-sm"
                >
                  <Plus className="h-4 w-4" />
                  <span>Site Ekle</span>
                </button>

                {enabledExternalCount > 0 && (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      const q = localInput.trim() || 'film';
                      setActiveTab('live');
                      onProviderChange('external_sites');
                      onSearchSubmit(q, mode, 'external_sites');
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#32d74b]/45 bg-[#32d74b]/18 px-3.5 text-xs font-bold text-[#9ef5aa] transition hover:bg-[#32d74b]/28 focus:outline-none sm:text-sm"
                  >
                    <Search className="h-4 w-4" />
                    <span>Eklenenlerde Ara</span>
                  </button>
                )}
              </div>
            </form>

            {/* CLOUDSTREAM / GITHUB / JSON EXTERNAL REPOSITORY PANEL */}
            <div className="space-y-3 rounded-2xl border border-[#0a84ff]/30 bg-[#0b0d14] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    CloudStream &amp; Harici Medya Repoları
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/55">
                    CloudStream <code className="text-[#86c5ff]">repo.json</code>, GitHub repo adresi veya JSON eklenti deposu ekleyin; asistan ile &quot;repo ara&quot; ve &quot;repoyu ekle&quot; diyebilirsiniz.
                  </p>
                </div>
                {externalRepos.length > 0 && (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={onClearRepos}
                    className="flex min-h-[34px] items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 text-xs font-semibold text-white/70 transition hover:border-red-400/50 hover:text-red-300 focus:outline-none"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Temizle</span>
                  </button>
                )}
              </div>

              <form onSubmit={(e) => void handleAddRepoSubmit(e)} className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
                  <input
                    type="text"
                    data-tv-focusable="true"
                    value={repoNameInput}
                    onChange={(e) => setRepoNameInput(e.target.value)}
                    placeholder="Repo adı (opsiyonel)"
                    className="min-h-[40px] rounded-xl border border-white/15 bg-[#14161f] px-3 text-xs text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none sm:text-sm"
                  />
                  <input
                    type="url"
                    data-tv-focusable="true"
                    value={repoUrlInput}
                    onChange={(e) => setRepoUrlInput(e.target.value)}
                    placeholder="https://github.com/recloudstream/TestPlugins veya .../repo.json"
                    className="min-h-[40px] rounded-xl border border-white/15 bg-[#14161f] px-3 text-xs text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none sm:text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={repoLoading || !repoUrlInput.trim()}
                    data-tv-focusable="true"
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50 focus:outline-none sm:text-sm"
                  >
                    {repoLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
                    <span>Repo URL Ekle</span>
                  </button>
                  <input
                    type="text"
                    data-tv-focusable="true"
                    value={repoSearchQuery}
                    onChange={(e) => setRepoSearchQuery(e.target.value)}
                    placeholder="Online repo ara (türkçe, film, cloudstream)..."
                    className="min-h-[40px] min-w-[160px] flex-1 rounded-xl border border-white/15 bg-[#14161f] px-3 text-xs text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
                  />
                  <button
                    type="button"
                    data-tv-focusable="true"
                    disabled={repoLoading}
                    onClick={() => void onSearchRepos(repoSearchQuery)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#0a84ff]/45 bg-[#0a84ff]/15 px-3.5 text-xs font-bold text-[#86c5ff] transition hover:bg-[#0a84ff]/25 disabled:opacity-50 focus:outline-none"
                  >
                    {repoLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    <span>Repo Ara</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* TAB 1: LIVE SEARCH RESULTS */}
      {activeTab === 'live' && (
        loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-white/8 bg-[#14161f]">
                <div className="aspect-video animate-pulse bg-white/6" />
                <div className="space-y-2 p-3.5">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-white/8" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-white/6" />
                </div>
              </div>
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-16 text-center">
            <Clapperboard className="mb-3 h-9 w-9 text-white/30" />
            <p className="text-sm font-semibold text-white/85">
              {error || 'Aradığınız dizi veya film için ücretsiz sonuç bulunamadı.'}
            </p>
            <p className="mt-1.5 max-w-md text-xs text-white/50">
              Katalog &amp; Bölümler sekmesinden dizi bölüm listesini açabilir veya Listelerim sekmesinden kendi M3U/MP4/HLS kaynaklarınızı ekleyebilirsiniz.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {results.map((video) => {
              const savedItem = library.find((v) => v.id === video.id && v.source === video.source);
              const saved = Boolean(savedItem);
              const folderName = savedItem?.folderId
                ? folders.find((f) => f.id === savedItem.folderId)?.name
                : undefined;
              const providerLabel =
                video.provider ||
                (video.isRepo
                  ? `Repo · ${video.repoName || video.channel}`
                  : video.source === 'direct'
                    ? 'Harici'
                    : 'YouTube');

              return (
                <article
                  key={`${video.source}:${video.id}`}
                  className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161f] hover:border-white/25 hover:bg-[#1a1d29]"
                >
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenVideo(video)}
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
                      <span
                        className={`absolute top-2 left-2 rounded-lg border bg-black/80 px-2 py-0.5 text-[11px] font-bold ${providerBadgeStyle(
                          providerLabel
                        )}`}
                      >
                        {providerLabel}
                      </span>
                      {video.duration && (
                        <span className="absolute right-2 bottom-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                          {video.duration}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col p-3.5 pb-2">
                      <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                        {video.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-white/55">
                        <span className="truncate">{video.channel}</span>
                        {video.isTurkishDubbed && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#9ef5aa]">TR Dublaj</span>
                          </>
                        )}
                        {video.isFullLength && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#86c5ff]">Tam Bölüm</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center justify-between gap-2 border-t border-white/6 px-3 py-2">
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onOpenFolderPicker(video)}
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
                      onClick={() => onToggleSave(video)}
                      className={`flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition focus:outline-none ${
                        saved
                          ? 'bg-[#0a84ff] text-white'
                          : 'bg-white/6 text-white/75 hover:bg-white/12 hover:text-white'
                      }`}
                    >
                      <Bookmark className="h-3.5 w-3.5 shrink-0" />
                      <span>{saved ? 'Kayıtlı' : 'Kaydet'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {/* TAB 2: CATALOG DATABASE & EPISODES */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          {selectedShow && (
            <div className="rounded-3xl border border-[#0a84ff]/40 bg-[#121625] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-4">
                  <img
                    src={selectedShow.poster}
                    alt={selectedShow.title}
                    referrerPolicy="no-referrer"
                    className="h-28 w-20 shrink-0 rounded-xl bg-black object-cover"
                  />
                  <div>
                    <h3 className="text-lg font-bold text-white">{selectedShow.title}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/60">
                      {selectedShow.year && <span>{selectedShow.year}</span>}
                      {selectedShow.rating && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-300" />
                          {selectedShow.rating}
                        </span>
                      )}
                      {selectedShow.genres.length > 0 && <span>{selectedShow.genres.join(' · ')}</span>}
                    </div>
                    {selectedShow.summary && (
                      <p className="mt-2 max-w-2xl text-xs leading-relaxed text-white/70">
                        {selectedShow.summary}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => handleSearchReposForSeason(selectedShow, selectedSeason || 1)}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 text-xs font-bold text-white hover:brightness-110 focus:outline-none"
                      >
                        <Search className="h-3.5 w-3.5" />
                        <span>{selectedSeason || 1}. Sezonu Tüm Repolarda Ara</span>
                      </button>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onPlayDirectSearch(`${selectedShow.title} 1. bölüm`, 'series')}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3 text-xs font-bold text-white/90 hover:border-white/30 hover:bg-white/12 focus:outline-none"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>1. Bölümü Direkt Oynat</span>
                      </button>
                      <a
                        href={`https://www.netflix.com/search?q=${encodeURIComponent(selectedShow.title)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#e50914]/45 bg-[#e50914]/15 px-3 text-xs font-bold text-[#ff8b92]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Netflix</span>
                      </a>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    setSelectedShow(null);
                    setEpisodes([]);
                    setActiveEpisodeKey(null);
                    setEpisodeRepoLabel(null);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/8 text-white/75 hover:bg-white/15 hover:text-white"
                  aria-label="Kapat"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {episodesLoading ? (
                <div className="mt-4 flex items-center gap-2 text-xs text-white/60">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Bölümler yükleniyor...</span>
                </div>
              ) : episodes.length > 0 ? (
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => setSelectedSeason(s)}
                        className={`min-h-[34px] rounded-lg border px-3 text-xs font-bold ${
                          selectedSeason === s
                            ? 'border-[#32d74b]/70 bg-[#32d74b]/20 text-[#9ef5aa]'
                            : 'border-white/12 bg-white/5 text-white/70 hover:text-white'
                        }`}
                      >
                        {s}. Sezon
                      </button>
                    ))}
                  </div>
                  <div className="grid max-h-[340px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {seasonEpisodes.map((ep) => {
                      const epKey = `${ep.season}-${ep.number}`;
                      const isSelected = activeEpisodeKey === epKey;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => handleSearchReposForEpisode(selectedShow, ep)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left focus:outline-none ${
                            isSelected
                              ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                              : 'border-white/10 bg-[#0b0d14] hover:border-[#0a84ff] hover:bg-[#161b2c]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold text-white">
                              S{ep.season} · B{ep.number} — {ep.name}
                            </div>
                            {ep.airdate && (
                              <div className="mt-0.5 text-[11px] text-white/45">{ep.airdate}</div>
                            )}
                          </div>
                          <Search className="h-4 w-4 shrink-0 text-[#86c5ff]" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {episodeRepoLabel && (
                <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-bold text-white">
                        {episodeRepoLabel} — Eklenen Repo Sonuçları
                      </h4>
                      <p className="text-[11px] text-white/55">
                        Aktif {enabledRepoCount} repo içinde Türkçe dublajlı sonuçlar taranır.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        setActiveEpisodeKey(null);
                        setEpisodeRepoLabel(null);
                      }}
                      className="min-h-[32px] rounded-lg border border-white/12 bg-white/6 px-2.5 text-[11px] font-semibold text-white/75 hover:text-white"
                    >
                      Sonuçları Gizle
                    </button>
                  </div>

                  {loading ? (
                    <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#0b0d14] px-4 py-6 text-xs text-white/70">
                      <Loader2 className="h-4 w-4 animate-spin text-[#0a84ff]" />
                      <span>Eklenen tüm repolarda aranıyor...</span>
                    </div>
                  ) : results.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b0d14] px-4 py-5">
                      <p className="text-xs text-white/70">
                        {enabledRepoCount === 0
                          ? 'Henüz eklenmiş aktif repo yok. Dizi & Film > Siteler & Repolar bölümünden repo ekleyebilirsiniz.'
                          : error || 'Eklenen repolarda bu bölüm için eşleşen Türkçe dublajlı sonuç bulunamadı.'}
                      </p>
                      {enabledRepoCount === 0 && (
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => setActiveTab('sites')}
                          className="min-h-[34px] shrink-0 rounded-xl bg-[#0a84ff] px-3.5 text-xs font-bold text-white hover:brightness-110"
                        >
                          Repo Ekle
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {results.map((video) => {
                        const savedItem = library.find(
                          (v) => v.id === video.id && v.source === video.source
                        );
                        const saved = Boolean(savedItem);
                        const providerLabel =
                          video.provider ||
                          (video.isRepo
                            ? `Repo · ${video.repoName || video.channel}`
                            : video.source === 'direct'
                              ? 'Harici'
                              : 'YouTube');
                        return (
                          <article
                            key={`ep-${video.source}:${video.id}`}
                            className="flex flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0b0d14] hover:border-[#0a84ff]"
                          >
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => onOpenVideo(video)}
                              className="flex flex-1 flex-col text-left focus:outline-none"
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
                                <span
                                  className={`absolute top-2 left-2 rounded-lg border bg-black/80 px-2 py-0.5 text-[11px] font-bold ${providerBadgeStyle(
                                    providerLabel
                                  )}`}
                                >
                                  {providerLabel}
                                </span>
                                {video.duration && (
                                  <span className="absolute right-2 bottom-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                                    {video.duration}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-1 flex-col p-3 pb-2">
                                <h5 className="line-clamp-2 text-xs font-bold leading-snug text-white">
                                  {video.title}
                                </h5>
                                <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-white/55">
                                  <span className="truncate">{video.channel}</span>
                                  {video.isTurkishDubbed && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-[#9ef5aa]">TR Dublaj</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </button>
                            <div className="flex items-center justify-between gap-2 border-t border-white/6 px-2.5 py-1.5">
                              <button
                                type="button"
                                data-tv-focusable="true"
                                onClick={() => onOpenVideo(video)}
                                className="flex min-h-[30px] items-center gap-1 rounded-lg bg-[#0a84ff] px-2.5 text-[11px] font-bold text-white hover:brightness-110"
                              >
                                <Play className="h-3 w-3" />
                                <span>Oynat</span>
                              </button>
                              <button
                                type="button"
                                data-tv-focusable="true"
                                onClick={() => onToggleSave(video)}
                                className={`flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold ${
                                  saved
                                    ? 'bg-[#32d74b]/20 text-[#9ef5aa]'
                                    : 'bg-white/6 text-white/75 hover:bg-white/12'
                                }`}
                              >
                                <Bookmark className="h-3 w-3" />
                                <span>{saved ? 'Kayıtlı' : 'Kaydet'}</span>
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {catalogLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-white/60">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Katalog taranıyor...</span>
            </div>
          ) : catalogItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-14 text-center">
              <Database className="mb-3 h-9 w-9 text-white/30" />
              <p className="text-sm font-semibold text-white/85">
                {catalogError || 'Aramak istediğiniz dizi veya film adını yukarıya yazın.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {catalogItems.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161f] transition hover:border-white/25"
                >
                  <div className="flex gap-3 p-3.5">
                    <img
                      src={item.poster || '/icon.png'}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.fallbackApplied) return;
                        img.dataset.fallbackApplied = '1';
                        img.src = '/icon.png';
                      }}
                      className="h-28 w-20 shrink-0 rounded-xl bg-black object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-sm font-bold text-white">{item.title}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                        <span>{item.type === 'series' ? 'Dizi' : 'Film'}</span>
                        {item.year && <span>· {item.year}</span>}
                        {item.rating && (
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            · <Star className="h-3 w-3 fill-amber-300" /> {item.rating}
                          </span>
                        )}
                      </div>
                      {item.summary && (
                        <p className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed text-white/60">
                          {item.summary}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-auto flex items-center gap-2 border-t border-white/6 p-2.5">
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => void handleOpenShowEpisodes(item)}
                      className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0a84ff] px-3 text-xs font-bold text-white transition hover:brightness-110 focus:outline-none"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{item.tvmazeId ? 'Bölümler & İzle' : 'Ücretsiz Bul & Oynat'}</span>
                    </button>
                    <a
                      href={`https://www.netflix.com/search?q=${encodeURIComponent(item.title)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Netflix'te aç"
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-[#e50914]/40 bg-[#e50914]/15 px-2.5 text-[11px] font-bold text-[#ff8b92]"
                    >
                      Netflix
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PERSONAL M3U / CUSTOM SOURCES */}
      {activeTab === 'lists' && (
        <div className="space-y-4">
          {customItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  data-tv-focusable="true"
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value)}
                  placeholder="Listelerimde ara..."
                  className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#14161f] pr-3 pl-10 text-sm text-white placeholder:text-white/40 focus:border-[#0a84ff] focus:outline-none"
                />
              </div>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setSelectedGroup('all')}
                className={`min-h-[38px] rounded-xl border px-3 text-xs font-bold ${
                  selectedGroup === 'all'
                    ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                    : 'border-white/12 bg-white/5 text-white/70'
                }`}
              >
                Tümü ({customItems.length})
              </button>
              {customGroups.slice(0, 8).map((g) => (
                <button
                  key={g}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => setSelectedGroup(g)}
                  className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold ${
                    selectedGroup === g
                      ? 'border-[#32d74b]/70 bg-[#32d74b]/20 text-[#9ef5aa]'
                      : 'border-white/12 bg-white/5 text-white/70'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          )}

          {filteredCustomItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-14 text-center">
              <ListVideo className="mb-3 h-9 w-9 text-white/30" />
              <p className="text-sm font-semibold text-white/85">
                {customItems.length === 0
                  ? 'Henüz eklenmiş özel M3U veya doğrudan bağlantı listeniz yok.'
                  : 'Aramanızla eşleşen kayıt bulunamadı.'}
              </p>
              <p className="mt-1.5 max-w-md text-xs text-white/50">
                Yukarıdan kendi yasal M3U/M3U8 çalma listenizi veya YouTube, Repo, MP4/HLS bağlantılarınızı ekleyip doğrudan oynatıcıda izleyebilirsiniz.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {filteredCustomItems.map((item) => (
                <article
                  key={`${item.source}:${item.id}`}
                  className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161f] hover:border-white/25"
                >
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenVideo(item)}
                    className="group flex flex-1 flex-col text-left focus:outline-none"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      <img
                        src={item.thumbnail || '/icon.png'}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (img.dataset.fallbackApplied) return;
                          img.dataset.fallbackApplied = '1';
                          img.src = '/icon.png';
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute top-2 left-2 rounded-lg border border-white/20 bg-black/75 px-2 py-0.5 text-[11px] font-bold text-[#9ef5aa]">
                        {item.group}
                      </span>
                    </div>
                    <div className="p-3.5 pb-2">
                      <h3 className="line-clamp-2 text-sm font-bold text-white">{item.title}</h3>
                      <p className="mt-1 truncate text-xs text-white/55">{item.provider || item.channel}</p>
                    </div>
                  </button>
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/6 px-3 py-2">
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onOpenFolderPicker(item)}
                      className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/6 px-2.5 text-xs font-semibold text-white/75 hover:bg-white/12 hover:text-white"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      <span>Klasör</span>
                    </button>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onRemoveCustomItem(item)}
                      className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/6 px-2.5 text-xs font-semibold text-white/60 hover:bg-red-500/20 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Sil</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXTERNAL SEARCH SITES & REPOSITORIES LIST */}
      {activeTab === 'sites' && (
        <div className="space-y-5">
          {repoSearchResults.length > 0 && (
            <div className="space-y-2.5 rounded-3xl border border-[#0a84ff]/30 bg-[#111624] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-white">
                  Bulunan Harici Repolar ({repoSearchResults.length})
                </h4>
                <span className="text-xs text-white/60">
                  Sesli asistan ile &quot;1. repoyu ekle&quot; diyerek de ekleyebilirsiniz
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {repoSearchResults.map((cand, idx) => (
                  <article
                    key={cand.id || cand.url}
                    className="flex flex-col justify-between gap-2.5 rounded-2xl border border-white/10 bg-[#0b0d14] p-3.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-white">
                          {idx + 1}. {cand.name}
                        </span>
                        {typeof cand.stars === 'number' && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-amber-300">
                            <Star className="h-3 w-3 fill-amber-300" />
                            {cand.stars}
                          </span>
                        )}
                      </div>
                      {cand.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-white/55">{cand.description}</p>
                      )}
                      <p className="mt-1 break-all text-[11px] text-[#86c5ff]/80">{cand.url}</p>
                    </div>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      disabled={repoLoading}
                      onClick={() => void onImportRepo(cand.url, cand.name)}
                      className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-[#0a84ff] px-3 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50 focus:outline-none"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      <span>Repoyu Ekle &amp; Aktif Et</span>
                    </button>
                  </article>
                ))}
              </div>
            </div>
          )}

          {externalRepos.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-sm font-bold text-white">
                Eklenen CloudStream &amp; Medya Repoları ({externalRepos.length})
              </h4>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {externalRepos.map((repo) => {
                  const searchableProviders = repo.providers.filter(
                    (p) => p.siteUrl || (p.url && !/\.cs3(\?|$)/i.test(p.url))
                  );
                  return (
                    <article
                      key={repo.id}
                      className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                        repo.enabled
                          ? 'border-[#0a84ff]/40 bg-[#14161f]'
                          : 'border-white/8 bg-[#10121a] opacity-70'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <PackagePlus className="h-4 w-4 shrink-0 text-[#86c5ff]" />
                              <h4 className="truncate text-sm font-bold text-white">{repo.name}</h4>
                            </div>
                            {repo.description && (
                              <p className="mt-1 line-clamp-2 text-xs text-white/55">{repo.description}</p>
                            )}
                            <p className="mt-1 break-all text-[11px] text-white/45">{repo.url}</p>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                              repo.enabled
                                ? 'border-[#32d74b]/45 bg-[#32d74b]/15 text-[#9ef5aa]'
                                : 'border-white/15 bg-white/5 text-white/50'
                            }`}
                          >
                            {repo.enabled ? 'Aramalarda Aktif' : 'Pasif'}
                          </span>
                        </div>

                        {repo.providers.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-md bg-white/8 px-2 py-0.5 font-semibold text-white/80">
                              {repo.providers.length} eklenti
                            </span>
                            <span className="rounded-md bg-[#32d74b]/15 px-2 py-0.5 font-semibold text-[#9ef5aa]">
                              {searchableProviders.length} web sağlayıcı
                            </span>
                            {repo.providers.slice(0, 4).map((p) => (
                              <span
                                key={p.id}
                                className="max-w-[120px] truncate rounded-md border border-white/10 bg-black/30 px-2 py-0.5 text-white/70"
                              >
                                {p.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => onToggleRepo(repo.id)}
                          className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition focus:outline-none ${
                            repo.enabled
                              ? 'border-[#32d74b]/45 bg-[#32d74b]/15 text-[#9ef5aa] hover:bg-[#32d74b]/25'
                              : 'border-white/15 bg-white/6 text-white/75 hover:border-white/30 hover:text-white'
                          }`}
                        >
                          {repo.enabled ? <Check className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                          <span>{repo.enabled ? 'Aktif' : 'Etkinleştir'}</span>
                        </button>

                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => onRemoveRepo(repo.id)}
                          className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-white/65 transition hover:border-red-400/50 hover:bg-red-500/15 hover:text-red-300 focus:outline-none"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Sil</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {externalSites.length === 0 && externalRepos.length === 0 && repoSearchResults.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-14 text-center">
              <Globe className="mb-3 h-9 w-9 text-violet-300/60" />
              <p className="text-sm font-semibold text-white/85">
                Henüz eklenmiş bir harici web sitesi veya CloudStream reposu yok.
              </p>
              <p className="mt-1.5 max-w-lg text-xs text-white/50">
                Yukarıdan harici site URL&apos;si veya CloudStream/GitHub repo adresi ekleyebilir ya da sesli asistana &quot;repo ara&quot; deyip liste içinden &quot;repoyu ekle&quot; komutuyla doğrudan dahil edebilirsiniz.
              </p>
            </div>
          ) : externalSites.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="text-sm font-bold text-white">
                Manuel Eklenen Harici Siteler ({externalSites.length})
              </h4>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {externalSites.map((site) => (
                  <article
                    key={site.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                      site.enabled
                        ? 'border-violet-400/35 bg-[#14161f]'
                        : 'border-white/8 bg-[#10121a] opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Globe className="h-4 w-4 shrink-0 text-violet-300" />
                          <h4 className="truncate text-sm font-bold text-white">{site.name}</h4>
                        </div>
                        <p className="mt-1 break-all text-xs text-white/55">{site.url}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                          site.enabled
                            ? 'border-[#32d74b]/45 bg-[#32d74b]/15 text-[#9ef5aa]'
                            : 'border-white/15 bg-white/5 text-white/50'
                        }`}
                      >
                        {site.enabled ? 'Aramalara Dahil' : 'Pasif'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onToggleExternalSite(site.id)}
                        className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition focus:outline-none ${
                          site.enabled
                            ? 'border-[#32d74b]/45 bg-[#32d74b]/15 text-[#9ef5aa] hover:bg-[#32d74b]/25'
                            : 'border-white/15 bg-white/6 text-white/75 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        {site.enabled ? <Check className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                        <span>{site.enabled ? 'Aktif' : 'Etkinleştir'}</span>
                      </button>

                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onRemoveExternalSite(site.id)}
                        className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-white/65 transition hover:border-red-400/50 hover:bg-red-500/15 hover:text-red-300 focus:outline-none"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Sil</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
