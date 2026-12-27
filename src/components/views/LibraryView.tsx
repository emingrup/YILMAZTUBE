import { useRef } from 'react';
import { FilePlus2, FolderOpen, Search, X } from 'lucide-react';
import type { MediaItem } from '../../lib/store';
import { MediaCard } from '../MediaCard';

interface LibraryViewProps {
  items: MediaItem[];
  totalCount: number;
  query: string;
  onQueryChange: (value: string) => void;
  favorites: string[];
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onPickFiles: (files: FileList) => void;
  onOpenYouTube: () => void;
}

export function LibraryView({
  items,
  totalCount,
  query,
  onQueryChange,
  favorites,
  onPlay,
  onToggleFavorite,
  onPickFiles,
  onOpenYouTube,
}: LibraryViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const normalized = query.trim().toLocaleLowerCase('tr-TR');
  const filtered = normalized
    ? items.filter((i) => i.title.toLocaleLowerCase('tr-TR').includes(normalized))
    : items;

  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">Medya Kitaplığı</h3>
          <p className="nv-sub">
            {totalCount} içerik · Cihazdan video ya da ses dosyası açın, oynatıcıya anında gelsin.
          </p>
        </div>
        <div className="nv-row">
          <div style={{ position: 'relative', width: 210 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--nv-muted)',
              }}
            />
            <input
              data-tv-focusable="true"
              className="nv-input"
              style={{ paddingLeft: 32, paddingRight: 30 }}
              placeholder="Kitaplıkta ara..."
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              aria-label="Kitaplıkta ara"
            />
            {query ? (
              <button
                type="button"
                aria-label="Aramayı temizle"
                onClick={() => onQueryChange('')}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  padding: 5,
                  borderRadius: 8,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--nv-muted)',
                }}
              >
                <X size={13} />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-primary"
            onClick={() => inputRef.current?.click()}
          >
            <FilePlus2 size={16} /> Medya Aç
          </button>
          <input
            ref={inputRef}
            className="nv-hidden-input"
            type="file"
            accept="video/*,audio/*,.mkv,.m4v,.mov,.webm,.mp4,.mp3,.flac,.wav,.m4a,.ogg"
            multiple
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onPickFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <FolderOpen size={28} />
          </span>
          <div className="nv-empty-title">
            {normalized ? 'Aramanızla eşleşen medya yok' : 'Kitaplık boş görünüyor'}
          </div>
          <div className="nv-empty-text">
            {normalized
              ? `"${query}" için sonuç bulunamadı. Farklı bir ad deneyin veya aramayı temizleyin.`
              : 'Cihazınızdan bir video veya ses dosyası seçerek oynatmaya başlayın. Örnek içerikler Ayarlar > Oynatıcı bölümünden açılabilir.'}
          </div>
          <div className="nv-row" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary"
              onClick={() => inputRef.current?.click()}
            >
              <FilePlus2 size={16} /> Cihazdan Medya Aç
            </button>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn"
              onClick={onOpenYouTube}
            >
              YouTube&apos;u Aç
            </button>
          </div>
        </div>
      ) : (
        <div className="nv-media-grid">
          {filtered.map((item) => (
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
