import type { ComponentType } from 'react';
import {
  ChevronDown,
  History,
  Home,
  LibraryBig,
  Mic,
  MonitorPlay,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Users,
  Youtube,
} from 'lucide-react';
import type { OpenMenuKey, SectionKey, SettingsTab } from '../lib/nav';

interface SidebarProps {
  activeSection: SectionKey;
  settingsTab: SettingsTab;
  openMenu: OpenMenuKey;
  menuLockEnabled: boolean;
  activeUserName: string;
  activeUserColor: string;
  onOpenMenu: (menu: OpenMenuKey) => void;
  onSelectYouTubeChild: (section: Exclude<SectionKey, 'settings'>) => void;
  onSelectSettingsChild: (tab: SettingsTab) => void;
}

interface ChildItem {
  key: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
}

const YOUTUBE_CHILDREN: ChildItem[] = [
  { key: 'home', label: 'Ana Sayfa', icon: Home },
  { key: 'library', label: 'Kitaplık', icon: LibraryBig },
  { key: 'history', label: 'Geçmiş', icon: History },
  { key: 'favorites', label: 'Sık Kullanılanlar', icon: Star },
  { key: 'users', label: 'Kullanıcılar', icon: Users },
];

const SETTINGS_CHILDREN: ChildItem[] = [
  { key: 'general', label: 'Genel', icon: SlidersHorizontal },
  { key: 'player', label: 'Oynatıcı', icon: MonitorPlay },
  { key: 'assistant', label: 'Asistan', icon: Sparkles },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toLocaleUpperCase('tr-TR') ?? '')
    .join('');
}

export function Sidebar({
  activeSection,
  settingsTab,
  openMenu,
  menuLockEnabled,
  activeUserName,
  activeUserColor,
  onOpenMenu,
  onSelectYouTubeChild,
  onSelectSettingsChild,
}: SidebarProps) {
  const youtubeOpen = menuLockEnabled || openMenu === 'youtube';
  const settingsOpen = openMenu === 'settings';
  const youtubeIsActive = activeSection !== 'settings';
  const youtubeChildren = menuLockEnabled
    ? YOUTUBE_CHILDREN.filter((child) => child.key === 'library')
    : YOUTUBE_CHILDREN;

  return (
    <aside className="nv-sidebar" aria-label="Menü">
      <div className="nv-brand">
        <img src="/icon.png" alt="YILMAZTUBE" />
        <div className="nv-brand-title">YILMAZTUBE</div>
      </div>

      <nav className="nv-menu">
        {/* YouTube section card */}
        <div>
          <button
            type="button"
            data-tv-focusable="true"
            data-kind="youtube"
            className={`nv-menu-card ${youtubeOpen ? 'open' : ''} ${youtubeIsActive ? 'active' : ''}`}
            aria-expanded={youtubeOpen}
            onFocus={() => onOpenMenu('youtube')}
            onClick={() => onOpenMenu('youtube')}
          >
            <span className="nv-menu-ico" aria-hidden="true">
              <Youtube size={20} strokeWidth={2.1} />
            </span>
            <span className="nv-menu-title" style={{ flex: 1 }}>
              YouTube
            </span>
            <ChevronDown className="nv-chevron" size={18} aria-hidden="true" />
          </button>
          <div className={`nv-submenu ${youtubeOpen ? 'open' : ''}`}>
            <div className="nv-submenu-inner">
              {youtubeChildren.map((child) => {
                const Icon = child.icon;
                const active = activeSection === child.key;
                return (
                  <button
                    key={child.key}
                    type="button"
                    data-tv-focusable="true"
                    data-child={child.key}
                    className={`nv-subbtn ${active ? 'active' : ''}`}
                    onClick={() => onSelectYouTubeChild(child.key as Exclude<SectionKey, 'settings'>)}
                  >
                    <Icon size={16} strokeWidth={2} />
                    <span>{child.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* AYARLAR section card */}
        {!menuLockEnabled ? (
        <div>
          <button
            type="button"
            data-tv-focusable="true"
            data-kind="settings"
            className={`nv-menu-card ${settingsOpen ? 'open' : ''} ${activeSection === 'settings' ? 'active' : ''}`}
            aria-expanded={settingsOpen}
            onFocus={() => onOpenMenu('settings')}
            onClick={() => onOpenMenu('settings')}
          >
            <span className="nv-menu-ico" aria-hidden="true">
              <Settings2 size={20} strokeWidth={2.1} />
            </span>
            <span className="nv-menu-title" style={{ flex: 1 }}>
              Ayarlar
            </span>
            <ChevronDown className="nv-chevron" size={18} aria-hidden="true" />
          </button>
          <div className={`nv-submenu ${settingsOpen ? 'open' : ''}`}>
            <div className="nv-submenu-inner">
              {SETTINGS_CHILDREN.map((child) => {
                const Icon = child.icon;
                const active = activeSection === 'settings' && settingsTab === child.key;
                return (
                  <button
                    key={child.key}
                    type="button"
                    data-tv-focusable="true"
                    className={`nv-subbtn ${active ? 'active' : ''}`}
                    onClick={() => onSelectSettingsChild(child.key as SettingsTab)}
                  >
                    <Icon size={16} strokeWidth={2} />
                    <span>{child.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        ) : null}
      </nav>

      <div className="nv-sidebar-footer">
        <div className="nv-mic-hint">
          <span className="nv-menu-ico" aria-hidden="true" style={{ width: 34, height: 34, flexBasis: 34 }}>
            <Mic size={16} strokeWidth={2.1} />
          </span>
          <div className="nv-mic-hint-title">Mikrofon · Asistan</div>
        </div>
        <div className="nv-user-chip">
          <span className="nv-avatar" style={{ background: activeUserColor }}>
            {initials(activeUserName)}
          </span>
          <div style={{ fontSize: 12.5, fontWeight: 620, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {activeUserName}
          </div>
        </div>
      </div>
    </aside>
  );
}
