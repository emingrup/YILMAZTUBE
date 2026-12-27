import { useState } from 'react';
import { Clock3, History, Music2, Play, Star, Trash2, UserPlus, Users, Video, X } from 'lucide-react';
import type { MediaItem, HistoryEntry, UserProfile } from '../../lib/store';
import { USER_COLORS } from '../../lib/store';
import { MediaCard } from '../MediaCard';

/* ---------------- History ---------------- */

interface HistoryViewProps {
  entries: HistoryEntry[];
  onReplay: (entry: HistoryEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'az önce';
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} saat önce`;
  const days = Math.floor(hours / 24);
  return `${days} gün önce`;
}

export function HistoryView({ entries, onReplay, onRemove, onClear }: HistoryViewProps) {
  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">İzleme ve Dinleme Geçmişi</h3>
          <p className="nv-sub">{entries.length} kayıt · son açtığınız içerikler burada tutulur.</p>
        </div>
        {entries.length > 0 ? (
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-danger-ghost"
            onClick={onClear}
          >
            <Trash2 size={15} /> Geçmişi Temizle
          </button>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <History size={28} />
          </span>
          <div className="nv-empty-title">Henüz geçmiş kaydı yok</div>
          <div className="nv-empty-text">
            Kitaplıktan bir medya oynattığınızda burada görünür. Asistana &quot;Geçmişi göster&quot;
            diyerek de bu bölüme gelebilirsiniz.
          </div>
        </div>
      ) : (
        <div className="nv-stack">
          {entries.map((entry) => (
            <section key={entry.id} className="nv-card nv-user-card">
              <span
                className="nv-stat-ico"
                aria-hidden="true"
                style={{
                  background: entry.kind === 'audio' ? 'rgba(191, 90, 242, 0.2)' : 'rgba(10, 132, 255, 0.2)',
                }}
              >
                {entry.kind === 'audio' ? <Music2 size={18} /> : <Video size={18} />}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="nv-user-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {entry.title}
                </div>
                <div className="nv-user-meta">
                  <Clock3 size={11} style={{ display: 'inline', marginRight: 4, verticalAlign: -1 }} />
                  {entry.format} · {relativeTime(entry.watchedAt)}
                </div>
              </div>
              <div className="nv-row" style={{ flexWrap: 'nowrap' }}>
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn nv-btn-primary nv-btn-sm"
                  onClick={() => onReplay(entry)}
                >
                  <Play size={14} fill="currentColor" /> Tekrar Oynat
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn"
                  aria-label={`${entry.title} kaydını geçmişten kaldır`}
                  title="Geçmişten kaldır"
                  onClick={() => onRemove(entry.id)}
                >
                  <X size={15} />
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Favorites ---------------- */

interface FavoritesViewProps {
  items: MediaItem[];
  favorites: string[];
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onNavigateLibrary: () => void;
}

export function FavoritesView({
  items,
  favorites,
  onPlay,
  onToggleFavorite,
  onNavigateLibrary,
}: FavoritesViewProps) {
  const favoriteItems = items.filter((item) => favorites.includes(item.id));
  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">Sık Kullanılanlar</h3>
          <p className="nv-sub">{favoriteItems.length} medya · yıldızladığınız kartlar burada toplanır.</p>
        </div>
      </div>

      {favoriteItems.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <Star size={28} />
          </span>
          <div className="nv-empty-title">Sık kullanılanlar listeniz boş</div>
          <div className="nv-empty-text">
            Kitaplıktaki bir medya kartının yıldız butonuna basarak buraya ekleyebilirsiniz.
          </div>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-primary"
            onClick={onNavigateLibrary}
          >
            Kitaplığa Git
          </button>
        </div>
      ) : (
        <div className="nv-media-grid">
          {favoriteItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              favorite={favorites.includes(item.id)}
              onPlay={onPlay}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Users ---------------- */

interface UsersViewProps {
  users: UserProfile[];
  activeUserId: string | null;
  onSelectUser: (id: string) => void;
  onAddUser: (name: string) => void;
  onDeleteUser: (id: string) => void;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((p) => p[0]?.toLocaleUpperCase('tr-TR') ?? '').join('');
}

export function UsersView({
  users,
  activeUserId,
  onSelectUser,
  onAddUser,
  onDeleteUser,
}: UsersViewProps) {
  const [name, setName] = useState('');

  const submit = () => {
    const clean = name.trim();
    if (!clean) return;
    onAddUser(clean);
    setName('');
  };

  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">Kullanıcı Profilleri</h3>
          <p className="nv-sub">Her kullanıcı için ayrı tercih ve geçmiş alanı TV Box içinde yerelde saklanır.</p>
        </div>
        <form
          className="nv-row"
          style={{ flexWrap: 'nowrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            data-tv-focusable="true"
            className="nv-input"
            style={{ width: 200 }}
            placeholder="Yeni kullanıcı adı"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            aria-label="Yeni kullanıcı adı"
          />
          <button type="submit" data-tv-focusable="true" className="nv-btn nv-btn-primary" disabled={!name.trim()}>
            <UserPlus size={15} /> Ekle
          </button>
        </form>
      </div>

      {users.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <Users size={28} />
          </span>
          <div className="nv-empty-title">Kullanıcı profili yok</div>
          <div className="nv-empty-text">Yukarıdaki alandan bir kullanıcı ekleyin.</div>
        </div>
      ) : (
        <div className="nv-grid nv-grid-2">
          {users.map((user) => {
            const active = user.id === activeUserId;
            return (
              <section key={user.id} className="nv-card nv-user-card">
                <span className="nv-avatar" style={{ background: user.color, width: 44, height: 44, fontSize: 15 }}>
                  {initialsOf(user.name)}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="nv-user-name" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {user.name}
                    {active ? <span className="nv-badge">Aktif</span> : null}
                  </div>
                  <div className="nv-user-meta">
                    Yerel profil · {new Date(user.signedInAt).toLocaleDateString('tr-TR')}
                  </div>
                </div>
                <div className="nv-row" style={{ flexWrap: 'nowrap' }}>
                  {!active ? (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      className="nv-btn nv-btn-sm"
                      onClick={() => onSelectUser(user.id)}
                    >
                      Seç
                    </button>
                  ) : null}
                  {users.length > 1 ? (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      className="nv-btn nv-btn-danger-ghost nv-btn-sm nv-icon-btn"
                      aria-label={`${user.name} kullanıcısını sil`}
                      title="Kullanıcıyı sil"
                      onClick={() => onDeleteUser(user.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function nextUserColor(index: number): string {
  return USER_COLORS[index % USER_COLORS.length];
}
