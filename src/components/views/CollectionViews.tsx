import { useEffect, useState } from 'react';
import { Check, History, LockKeyhole, Music2, Play, Star, UserPlus, Users, Video, X } from 'lucide-react';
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
  if (minutes < 1) return 'şimdi';
  if (minutes < 60) return `${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa`;
  const days = Math.floor(hours / 24);
  return `${days} gün`;
}

export function HistoryView({ entries, onReplay, onRemove, onClear }: HistoryViewProps) {
  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <span className="nv-pill">{entries.length} kayıt</span>
        {entries.length > 0 ? (
          <button type="button" data-tv-focusable="true" className="nv-btn nv-btn-danger-ghost" onClick={onClear}>
            Temizle
          </button>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <History size={28} />
          </span>
          <div className="nv-empty-title">Kayıt yok</div>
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
                <div
                  className="nv-user-name"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {entry.title}
                </div>
                <div className="nv-user-meta">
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
                  <Play size={14} fill="currentColor" /> Oynat
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn"
                  aria-label={`${entry.title} kaydını kaldır`}
                  title="Kaldır"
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
        <span className="nv-pill">{favoriteItems.length} medya</span>
      </div>

      {favoriteItems.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <Star size={28} />
          </span>
          <div className="nv-empty-title">Favori yok</div>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-primary"
            onClick={onNavigateLibrary}
          >
            Kitaplık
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
  activeUser: UserProfile;
  activeUserId: string | null;
  onSelectUser: (id: string) => void;
  onAddUser: (name: string) => void;
  onDeleteUser: (id: string) => void;
  onSetPassword: (id: string, password: string | null) => Promise<boolean>;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toLocaleUpperCase('tr-TR') ?? '')
    .join('');
}

export function UsersView({
  users,
  activeUser,
  activeUserId,
  onSelectUser,
  onAddUser,
  onDeleteUser,
  onSetPassword,
}: UsersViewProps) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    setPassword('');
  }, [activeUserId]);

  const submit = () => {
    const clean = name.trim();
    if (!clean) return;
    onAddUser(clean);
    setName('');
  };

  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <span className="nv-pill">{users.length} profil</span>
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
            placeholder="Kullanıcı adı"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            aria-label="Kullanıcı adı"
          />
          <button type="submit" data-tv-focusable="true" className="nv-btn nv-btn-primary" disabled={!name.trim()}>
            <UserPlus size={15} /> Ekle
          </button>
        </form>
      </div>

      <section className="nv-card nv-opt-card nv-profile-password">
        <div className="nv-opt-head">
          <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
            <LockKeyhole size={17} />
          </span>
          <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
            {activeUser.name} · Şifre koruması
          </div>
          <span className="nv-opt-status">{activeUser.passwordHash ? 'Açık' : 'Kapalı'}</span>
        </div>
        <form
          className="nv-row"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!password) return;
            if (await onSetPassword(activeUser.id, password)) setPassword('');
          }}
        >
          <input
            type="password"
            autoComplete="new-password"
            data-tv-focusable="true"
            className="nv-input"
            value={password}
            maxLength={128}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={activeUser.passwordHash ? 'Yeni şifre' : 'Şifre belirle'}
            aria-label={`${activeUser.name} için şifre`}
          />
          <button type="submit" data-tv-focusable="true" className="nv-btn nv-btn-primary" disabled={!password}>
            <Check size={15} /> {activeUser.passwordHash ? 'Şifreyi güncelle' : 'Şifre uygula'}
          </button>
          {activeUser.passwordHash ? (
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-danger-ghost"
              onClick={() => void onSetPassword(activeUser.id, null)}
            >
              Şifreyi kaldır
            </button>
          ) : null}
        </form>
        <p className="nv-note">
          Şifre bu cihazdaki profiller arası geçişi korur. Profil verileri bu tarayıcıda yerel olarak saklanır.
        </p>
      </section>

      {users.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <Users size={28} />
          </span>
          <div className="nv-empty-title">Kullanıcı yok</div>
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
                    {user.passwordHash ? <LockKeyhole size={14} aria-label="Şifre korumalı profil" /> : null}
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
                      className="nv-btn nv-btn-danger-ghost nv-btn-sm"
                      aria-label={`${user.name} kullanıcısını sil`}
                      onClick={() => onDeleteUser(user.id)}
                    >
                      Sil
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
