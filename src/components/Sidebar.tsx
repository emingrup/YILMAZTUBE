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
} from 'lucide-react';
import { HIDE_MENU_RE } from '../lib/tvEngine';
import type { SidebarSection } from '../types';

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
  menuLockEnabled: boolean;
  onSelectSection: (section: SidebarSection) => void;
  onOpenDock: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  menuLockEnabled,
  onSelectSection,
  onOpenDock,
}) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mobileRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const visibleEntries = menuLockEnabled
    ? ALL_ENTRIES.filter((entry) => !HIDE_MENU_RE.test(entry.label))
    : ALL_ENTRIES;
  itemRefs.current.length = visibleEntries.length;
  mobileRefs.current.length = visibleEntries.length;

  const handleDesktopKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (idx === visibleEntries.length - 1) {
        // Mirror main.py: lock ArrowDown on the last visible top item (Kitaplık)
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
      {/* Desktop / Tablet / TV Box Sidebar */}
      <aside
        aria-label="Sol Menü"
        className="hidden h-full w-20 shrink-0 flex-col items-center border-r border-white/8 bg-[#0b0d14] py-4 md:flex md:w-52 md:items-stretch md:px-3 lg:w-60"
      >
        <button
          type="button"
          data-tv-focusable="true"
          onClick={onOpenDock}
          title="Kumanda Çubuğunu Aç (Tab / F1)"
          className="mb-5 flex min-h-[44px] items-center justify-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-white/6 focus:outline-none md:justify-start md:px-3"
        >
          <img
            src="/icon.png"
            alt="Yılmaz Tube"
            className="h-9 w-9 shrink-0 rounded-xl object-contain"
          />
          <div className="hidden min-w-0 md:block">
            <div className="truncate text-base font-bold tracking-tight text-white">NovaTV</div>
            <div className="truncate text-xs font-medium text-white/50">Stream</div>
          </div>
        </button>

        <nav className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {visibleEntries.map((entry, idx) => {
            const Icon = entry.icon;
            const isActive = activeSection === entry.id;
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
                className={`flex min-h-[44px] items-center justify-center gap-3.5 rounded-2xl border-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-all duration-150 focus:outline-none md:justify-start md:px-4 ${
                  isActive
                    ? 'border-white/20 bg-white/12 text-white'
                    : 'border-transparent text-white/65 hover:bg-white/6 hover:text-white'
                } focus:border-white focus:bg-[#0a84ff] focus:text-white`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="hidden truncate md:inline">{entry.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Bottom Navigation Bar (prevents sidebar squeezing on narrow viewports) */}
      <nav
        aria-label="Alt Menü"
        className="order-last flex shrink-0 items-center gap-1 overflow-x-auto border-t border-white/10 bg-[#0b0d14] px-2 py-1.5 md:hidden"
      >
        {visibleEntries.map((entry, idx) => {
          const Icon = entry.icon;
          const isActive = activeSection === entry.id;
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
              className={`flex min-h-[44px] min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors focus:outline-none ${
                isActive
                  ? 'bg-white/14 text-white'
                  : 'text-white/60 hover:bg-white/6 hover:text-white'
              } focus:bg-[#0a84ff] focus:text-white`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{entry.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
