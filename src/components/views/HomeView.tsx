import {
  Clock3,
  History,
  LibraryBig,
  Settings2,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { SectionKey } from '../../lib/nav';

interface HomeViewProps {
  stats: {
    libraryCount: number;
    favoritesCount: number;
    historyCount: number;
    userCount: number;
  };
  onOpenYouTube: () => void;
  onOpenYouTubeWeb: () => void;
  onNavigate: (section: SectionKey) => void;
  onOpenAssistant: () => void;
}

interface QuickCard {
  key: string;
  title: string;
  sub: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  onAction: () => void;
}

export function HomeView({
  stats,
  onOpenYouTube,
  onOpenYouTubeWeb,
  onNavigate,
  onOpenAssistant,
}: HomeViewProps) {
  const cards: QuickCard[] = [
    {
      key: 'library',
      title: 'Kitaplık',
      sub: `${stats.libraryCount} medya`,
      icon: LibraryBig,
      onAction: () => onNavigate('library'),
    },
    {
      key: 'history',
      title: 'Geçmiş',
      sub: `${stats.historyCount} kayıt`,
      icon: History,
      onAction: () => onNavigate('history'),
    },
    {
      key: 'favorites',
      title: 'Sık Kullanılanlar',
      sub: `${stats.favoritesCount} medya`,
      icon: Star,
      onAction: () => onNavigate('favorites'),
    },
    {
      key: 'users',
      title: 'Kullanıcılar',
      sub: `${stats.userCount} profil`,
      icon: Users,
      onAction: () => onNavigate('users'),
    },
    {
      key: 'settings',
      title: 'Ayarlar',
      sub: 'Genel · Oynatıcı · Asistan',
      icon: Settings2,
      onAction: () => onNavigate('settings'),
    },
    {
      key: 'assistant',
      title: 'Asistan',
      sub: 'Yerel · Ücretsiz',
      icon: Sparkles,
      onAction: onOpenAssistant,
    },
  ];

  return (
    <div className="nv-view">
      <div className="nv-hero">
        <div
          className="nv-card nv-home-youtube-card"
          role="group"
          aria-label="YouTube oynatma seçenekleri"
        >
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-home-youtube-action"
            aria-label="YouTube TV'yi aç"
            onClick={onOpenYouTube}
          >
            <h2>YOUTUBE TV</h2>
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-home-youtube-action"
            aria-label="Web TV'yi aç"
            onClick={onOpenYouTubeWeb}
          >
            <h2>WEB TV</h2>
          </button>
        </div>

        <div className="nv-hero-side">
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <LibraryBig size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.libraryCount}</div>
              <div className="nv-stat-label">Medya</div>
            </div>
          </div>
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <Clock3 size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.historyCount}</div>
              <div className="nv-stat-label">Geçmiş</div>
            </div>
          </div>
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <Star size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.favoritesCount}</div>
              <div className="nv-stat-label">Favori</div>
            </div>
          </div>
        </div>
      </div>

      <div className="nv-section-head">
        <h3 className="nv-h2">Bölümler</h3>
      </div>

      <div className="nv-grid nv-grid-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <section key={card.key} className="nv-card nv-quick-card">
              <div className="nv-quick-top">
                <span className="nv-stat-ico" aria-hidden="true">
                  <Icon size={19} />
                </span>
                <div>
                  <div className="nv-quick-title">{card.title}</div>
                  <div className="nv-quick-sub">{card.sub}</div>
                </div>
              </div>
              <button
                type="button"
                data-tv-focusable="true"
                className="nv-btn nv-btn-sm"
                onClick={card.onAction}
              >
                Aç
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
