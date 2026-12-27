import {
  ArrowRight,
  Clock3,
  History,
  LibraryBig,
  Play,
  Settings2,
  Sparkles,
  Star,
  Users,
  Youtube,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { SectionKey } from '../../lib/nav';

interface HomeViewProps {
  activeUserName: string;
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
  text: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  actionLabel: string;
  onAction: () => void;
}

export function HomeView({
  activeUserName,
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
      sub: `${stats.libraryCount} medya kartı`,
      text: 'Cihazınızdan video veya ses dosyası açın; oynatıcı anında hazır olsun.',
      icon: LibraryBig,
      actionLabel: 'Kitaplığı Aç',
      onAction: () => onNavigate('library'),
    },
    {
      key: 'history',
      title: 'Geçmiş',
      sub: `${stats.historyCount} kayıt`,
      text: 'Son açtığınız içerikleri görün, kaldığınız yerden devam edin.',
      icon: History,
      actionLabel: 'Geçmişi Aç',
      onAction: () => onNavigate('history'),
    },
    {
      key: 'favorites',
      title: 'Sık Kullanılanlar',
      sub: `${stats.favoritesCount} medya`,
      text: 'Yıldızladığınız içeriklere tek dokunuşla ulaşın.',
      icon: Star,
      actionLabel: 'Listeyi Aç',
      onAction: () => onNavigate('favorites'),
    },
    {
      key: 'users',
      title: 'Kullanıcılar',
      sub: `${stats.userCount} profil`,
      text: 'Ev halkı için ayrı profiller; aktif kullanıcı: ' + activeUserName + '.',
      icon: Users,
      actionLabel: 'Profilleri Aç',
      onAction: () => onNavigate('users'),
    },
    {
      key: 'settings',
      title: 'Ayarlar',
      sub: 'Genel · Oynatıcı · Asistan',
      text: 'Sesli yanıtlar, uyandırma kelimesi, tam ekran ve oynatıcı tercihleri.',
      icon: Settings2,
      actionLabel: 'Ayarlara Git',
      onAction: () => onNavigate('settings'),
    },
    {
      key: 'assistant',
      title: 'Nova Asistan',
      sub: 'Ücretsiz · API yok · Çevrimdışı komutlar',
      text: 'Kumanda mikrofonuna basın veya yazarak komut verin; tüm bölümlere erişin.',
      icon: Sparkles,
      actionLabel: 'Asistanı Aç',
      onAction: onOpenAssistant,
    },
  ];

  return (
    <div className="nv-view">
      <div className="nv-hero">
        <section className="nv-card nv-hero-main">
          <span className="nv-kicker">
            <Youtube size={13} /> YouTube · Android TV Box
          </span>
          <h2 className="nv-hero-title">YouTube&apos;u tek tuşla açın</h2>
          <p className="nv-hero-text">
            Ana Sayfa butonu, Android TV Box üzerindeki YouTube uygulamasını doğrudan başlatır. Uygulama
            kapanmaz; geri döndüğünüzde kaldığınız bölümden devam edersiniz.
          </p>
          <div className="nv-hero-actions">
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-danger"
              onClick={onOpenYouTube}
            >
              <Play size={16} fill="currentColor" /> YouTube&apos;u Aç
            </button>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn"
              onClick={onOpenYouTubeWeb}
            >
              <Youtube size={16} /> YouTube Web TV
            </button>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-ghost"
              onClick={onOpenAssistant}
            >
              <Sparkles size={16} /> Asistan
            </button>
          </div>
        </section>

        <div className="nv-hero-side">
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <LibraryBig size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.libraryCount}</div>
              <div className="nv-stat-label">Kitaplıktaki medya kartı</div>
            </div>
          </div>
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <Clock3 size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.historyCount}</div>
              <div className="nv-stat-label">Geçmişteki kayıt</div>
            </div>
          </div>
          <div className="nv-card nv-stat-card">
            <span className="nv-stat-ico" aria-hidden="true">
              <Star size={19} />
            </span>
            <div>
              <div className="nv-stat-value">{stats.favoritesCount}</div>
              <div className="nv-stat-label">Sık kullanılan medya</div>
            </div>
          </div>
        </div>
      </div>

      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">Hızlı Bölümler</h3>
          <p className="nv-sub">Kumanda yön tuşlarıyla kartlar arasında gezinin, OK ile seçin.</p>
        </div>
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
              <p className="nv-quick-text">{card.text}</p>
              <button
                type="button"
                data-tv-focusable="true"
                className="nv-btn nv-btn-sm"
                onClick={card.onAction}
              >
                {card.actionLabel} <ArrowRight size={14} />
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
