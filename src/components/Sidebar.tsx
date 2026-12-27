import React, { useRef } from 'react';
import {
  Home,
  Clapperboard,
  Search,
  Tv,
  FolderHeart,
  Music2,
  Radio,
  Gamepad2,
  Newspaper,
  Trophy,
  Settings,
  Package,
} from 'lucide-react';
import { HIDE_MENU_RE } from '../lib/tvEngine';
import type { ExternalRepo, SidebarSection } from '../types';

interface NavEntry {
  id: SidebarSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_ENTRIES: NavEntry[] = [
  { id: 'home', label: 'Ana', icon: Home },
  { id: 'series_movies', label: 'Dizi & Film', icon: Clapperboard },
  { id: 'search', label: 'Arama', icon: Search },
  { id: 'subscriptions', label: 'Geçmiş', icon: Tv },
  { id: 'library', label: 'Kitaplık', icon: FolderHeart },
  { id: 'music', label: 'Müzik', icon: Music2 },
  { id: 'live', label: 'Canlı', icon: Radio },
  { id: 'gaming', label: 'Oyun', icon: Gamepad2 },
  { id: 'news', label: 'Haberler', icon: Newspaper },
  { id: 'sports', label: 'Spor', icon: Trophy },
  { id: 'settings', label: 'Ayarlar', icon: Settings },
];

interface SidebarProps {
  activeSection: SidebarSection;
  activeRepoId: string | null;
  repos: ExternalRepo[];
  menuLockEnabled: boolean;
  onSelectSection: (section: SidebarSection) => void;
  onSelectRepo: (repoId: string) => void;
  onOpenDock: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  activeRepoId,
  repos,
  menuLockEnabled,
  onSelectSection,
  onSelectRepo,
  onOpenDock,
}) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mobileRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const visibleEntries = menuLockEnabled
    ? ALL_ENTRIES.filter((entry) => !HIDE_MENU_RE.test(entry.label))
    : ALL_ENTRIES;

  const activeRepos = repos.filter((r) => r.enabled);
  const totalDesktopItems = visibleEntries.length + activeRepos.length;
  itemRefs.current.length = totalDesktopItems;
  mobileRefs.current.length = totalDesktopItems;

  const handleDesktopKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (idx >= totalDesktopItems - 1) {
        itemRefs.current[idx]?.focus();
        return;
      }
      itemRefs.current[idx + 1]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (idx > 0) {
        itemRefs.current[idx - 1]?.focus();
      }
    }
  };

  return (
    <>
      {/* macOS Dark + YouTube TV Left Sidebar */}
      <aside
        aria-label="Sol Menü"
        className="hidden h-full w-20 shrink-0 flex-col items-center border-r border-white/[0.08] bg-[#141418]/95 py-3.5 md:flex md:w-56 md:items-stretch md:px-3 lg:w-64"
      >
        {/* Subtle macOS window control accent dots */}
        <div className="mb-3 hidden items-center gap-1.5 px-3 md:flex" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
        </div>

        <button
          type="button"
          data-tv-focusable="true"
          onClick={onOpenDock}
          title="Kumanda Çubuğunu Aç (Tab / F1)"
          className="mb-4 flex min-h-[44px] items-center justify-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors duration-100 hover:bg-white/[0.07] focus:outline-none md:justify-start md:px-3"
        >
          <img
            src="/icon.png"
            alt="Yılmaz Tube"
            className="h-9 w-9 shrink-0 rounded-xl object-contain"
          />
          <div className="hidden min-w-0 md:block">
            <div className="truncate text-sm font-bold tracking-tight text-white">Yılmaz Tube</div>
            <div className="truncate text-[11px] font-medium text-white/45">TV · macOS Dark</div>
          </div>
        </button>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
          {visibleEntries.map((entry, idx) => {
            const Icon = entry.icon;
            const isActive = activeRepoId === null && activeSection === entry.id;
            return (
              <button
                key={entry.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                data-tv-focusable="true"
                onClick={() => onSelectSection(entry.id)}
                onKeyDown={(e) => handleDesktopKeyDown(e, idx)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[42px] items-center justify-center gap-3 rounded-xl border px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-100 active:scale-[0.98] focus:outline-none md:justify-start md:px-3.5 ${
                  isActive
                    ? 'border-white/15 bg-white/[0.13] text-white'
                    : 'border-transparent text-white/65 hover:bg-white/[0.06] hover:text-white'
                } focus:border-white focus:bg-[#0a84ff] focus:text-white`}
              >
                <Icon className={`h-4.5 w-4.5 shrink-0 ${isActive ? 'text-[#ff3b30]' : ''}`} />
                <span className="hidden truncate md:inline">{entry.label}</span>
              </button>
            );
          })}

          {activeRepos.length > 0 && (
            <div className="mt-3 border-t border-white/[0.08] pt-3">
              <div className="mb-1.5 hidden px-3.5 text-[10px] font-bold tracking-wider text-white/40 uppercase md:block">
                Repolar ({activeRepos.length})
              </div>
              <div className="flex flex-col gap-1">
                {activeRepos.map((repo, rIdx) => {
                  const navIdx = visibleEntries.length + rIdx;
                  const isActive = activeRepoId === repo.id;
                  return (
                    <button
                      key={`repo-nav-${repo.id}`}
                      ref={(el) => {
                        itemRefs.current[navIdx] = el;
                      }}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onSelectRepo(repo.id)}
                      onKeyDown={(e) => handleDesktopKeyDown(e, navIdx)}
                      aria-current={isActive ? 'page' : undefined}
                      title={`${repo.name} (${repo.providers.length} bölüm)`}
                      className={`flex min-h-[42px] items-center justify-center gap-3 rounded-xl border px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-100 active:scale-[0.98] focus:outline-none md:justify-between md:px-3.5 ${
                        isActive
                          ? 'border-[#30d158]/50 bg-[#30d158]/16 text-white'
                          : 'border-transparent text-white/75 hover:bg-white/[0.06] hover:text-white'
                      } focus:border-white focus:bg-[#0a84ff] focus:text-white`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Package
                          className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#30d158]' : 'text-[#0a84ff]'}`}
                        />
                        <span className="hidden truncate md:inline">{repo.name}</span>
                      </span>
                      <span className="hidden shrink-0 text-[11px] font-bold text-white/45 md:inline">
                        {repo.providers.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </nav>
      </aside>

      {/* Mobile / Narrow TV Bottom Navigation Bar */}
      <nav
        aria-label="Alt Menü"
        className="order-last flex shrink-0 items-center gap-1 overflow-x-auto border-t border-white/[0.08] bg-[#141418]/95 px-2 py-1.5 md:hidden"
      >
        {visibleEntries.map((entry, idx) => {
          const Icon = entry.icon;
          const isActive = activeRepoId === null && activeSection === entry.id;
          return (
            <button
              key={entry.id}
              ref={(el) => {
                mobileRefs.current[idx] = el;
              }}
              type="button"
              data-tv-focusable="true"
              onClick={() => onSelectSection(entry.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[42px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors duration-100 focus:outline-none ${
                isActive
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
              } focus:bg-[#0a84ff] focus:text-white`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{entry.label}</span>
            </button>
          );
        })}

        {activeRepos.map((repo, rIdx) => {
          const navIdx = visibleEntries.length + rIdx;
          const isActive = activeRepoId === repo.id;
          return (
            <button
              key={`repo-mob-${repo.id}`}
              ref={(el) => {
                mobileRefs.current[navIdx] = el;
              }}
              type="button"
              data-tv-focusable="true"
              onClick={() => onSelectRepo(repo.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[42px] min-w-[64px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors duration-100 focus:outline-none ${
                isActive
                  ? 'bg-[#30d158]/20 text-white'
                  : 'text-[#64d2ff] hover:bg-white/[0.06] hover:text-white'
              } focus:bg-[#0a84ff] focus:text-white`}
            >
              <Package className="h-4 w-4 shrink-0" />
              <span className="max-w-[72px] truncate">{repo.name}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
