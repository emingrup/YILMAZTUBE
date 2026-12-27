import React, { useState } from 'react';
import {
  Bookmark,
  ExternalLink,
  Mic,
  Package,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/tvEngine';
import type { ExternalRepo, VideoItem } from '../types';

interface RepoSectionViewProps {
  repo: ExternalRepo;
  results: VideoItem[];
  library: VideoItem[];
  loading: boolean;
  error: string | null;
  voiceListening: boolean;
  onSearchInRepo: (query: string) => void;
  onOpenVoice: () => void;
  onOpenVideo: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onRemoveRepo: (repoId: string) => void;
}

export const RepoSectionView: React.FC<RepoSectionViewProps> = ({
  repo,
  results,
  library,
  loading,
  error,
  voiceListening,
  onSearchInRepo,
  onOpenVoice,
  onOpenVideo,
  onToggleSave,
  onRemoveRepo,
}) => {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    onSearchInRepo(q);
  };

  return (
    <div className="space-y-6">
      {/* macOS Dark frosted repo header */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#16161b] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0a84ff]/15 text-[#0a84ff]">
              <Package className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-bold tracking-tight text-white">{repo.name}</h2>
              <p className="mt-1 text-sm text-white/60">
                {repo.description || 'Bu bölümde sesli ve yazılı aramalar yalnızca bu repodaki kaynaklar içinde yapılır.'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-white/45">
                <span>{repo.providers.length} bölüm / sağlayıcı</span>
                <span className="text-[#30d158]">Sesli arama sadece repolarda aktif</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => onRemoveRepo(repo.id)}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#ff453a]/35 bg-[#ff453a]/12 px-3.5 py-2 text-xs font-bold text-[#ff8a80] transition-colors duration-100 hover:bg-[#ff453a]/25 hover:text-white focus:outline-none"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>Repoyu Kaldır</span>
          </button>
        </div>

        {/* Fast Repo Search + Scoped Voice Button */}
        <form onSubmit={handleSubmit} className="mt-5 flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input
              type="text"
              data-tv-focusable="true"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`${repo.name} içinde dizi, film veya bölüm ara...`}
              className="min-h-[46px] w-full rounded-xl border border-white/[0.12] bg-[#0c0c0e] py-2.5 pr-4 pl-11 text-[15px] text-white placeholder:text-white/40 focus:border-[#30d158] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            data-tv-focusable="true"
            className="min-h-[46px] rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-black transition-colors duration-100 hover:bg-white/90 focus:bg-[#0a84ff] focus:text-white focus:outline-none"
          >
            Repoda Ara
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onOpenVoice}
            className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold text-white transition-colors duration-100 focus:outline-none ${
              voiceListening
                ? 'border-[#4ade80] bg-[#16a34a] shadow-[0_0_14px_rgba(48,209,88,0.4)]'
                : 'border-[#0a84ff]/60 bg-[#0a84ff] hover:brightness-110'
            }`}
          >
            <Mic className={`h-4 w-4 shrink-0 ${voiceListening ? 'animate-pulse' : ''}`} />
            <span>{voiceListening ? 'Dinliyor...' : 'Mikrofonla Ara'}</span>
          </button>
        </form>
      </section>

      {/* Repo Providers / Chapters */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold tracking-wide text-white/75 uppercase">
            Repo Bölümleri ({repo.providers.length})
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {repo.providers.map((provider, idx) => (
            <button
              key={`${repo.id}-prov-${provider.id || idx}`}
              type="button"
              data-tv-focusable="true"
              onClick={() => {
                const q = query.trim() || provider.name;
                setQuery(q);
                onSearchInRepo(q);
              }}
              className="group flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#16161b] p-4 text-left transition-colors duration-100 hover:border-white/25 hover:bg-[#1e1e25] focus:border-white focus:bg-[#0a84ff]/20 focus:outline-none"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-white">{provider.name}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-white/35 group-hover:text-white/75" />
                </div>
                {provider.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-white/50">{provider.description}</p>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-white/40">
                <span>{provider.language || 'TR / Çoklu'}</span>
                <span className="text-[#0a84ff] group-hover:text-white">Ara</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Live Repo Results */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold tracking-wide text-white/75 uppercase">
            Repo Arama Sonuçları {results.length > 0 ? `(${results.length})` : ''}
          </h3>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#16161b]">
                <div className="aspect-video w-full animate-pulse bg-white/[0.06]" />
                <div className="space-y-2 p-3.5">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-white/[0.08]" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.05]" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#16161b] px-5 py-8 text-center text-sm font-medium text-white/65">
            {error}
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#16161b]/70 px-5 py-10 text-center">
            <p className="text-sm font-semibold text-white/75">
              Yukarıdan yazarak veya mikrofon tuşuna basıp konuşarak bu repo içinde arama yapabilirsiniz.
            </p>
            <p className="mt-1 text-xs text-white/45">
              Verilen sesli komutlar bu bölümde yalnızca repolar içinde aranır.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {results.map((video) => {
              const saved = library.some((v) => v.id === video.id);
              const thumb =
                isSafeHttpUrl(video.thumbnail) || video.thumbnail === '/icon.png'
                  ? video.thumbnail
                  : '/icon.png';
              return (
                <article
                  key={`${video.source}:${video.id}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#16161b] transition-colors duration-100 hover:border-white/25 hover:bg-[#1e1e25]"
                >
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenVideo(video)}
                    className="relative aspect-video w-full overflow-hidden bg-black focus:outline-none"
                  >
                    <img
                      src={thumb}
                      alt={video.title}
                      loading="lazy"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.src.endsWith('/icon.png')) return;
                        img.src = '/icon.png';
                      }}
                      className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                    />
                    <span className="absolute right-2.5 bottom-2.5 rounded-lg bg-black/80 px-2 py-0.5 text-[11px] font-bold text-[#30d158]">
                      {video.repoName || video.provider || repo.name}
                    </span>
                  </button>

                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <h4 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                      {video.title}
                    </h4>
                    <div className="mt-auto flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onOpenVideo(video)}
                        className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0a84ff] px-3 py-1.5 text-xs font-bold text-white transition-colors duration-100 hover:brightness-110 focus:outline-none"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Oynat</span>
                      </button>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onToggleSave(video)}
                        className={`flex min-h-[36px] items-center justify-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors duration-100 focus:outline-none ${
                          saved
                            ? 'border-[#30d158]/50 bg-[#30d158]/15 text-[#9ef5aa]'
                            : 'border-white/15 bg-white/[0.05] text-white/80 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
