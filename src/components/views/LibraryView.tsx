import { useEffect, useRef } from 'react';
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
  pickFilesTrigger: number;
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
  pickFilesTrigger,
}: LibraryViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const normalized = query.trim().toLocaleLowerCase('tr-TR');
  const filtered = normalized
    ? items.filter((i) => i.title.toLocaleLowerCase('tr-TR').includes(normalized))
    : items;

  useEffect(() => {
    if (pickFilesTrigger > 0) inputRef.current?.click();
  }, [pickFilesTrigger]);

  return (
    <div className="nv-view">
      <div className="nv-section-head">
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
              placeholder="Ara..."
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              aria-label="Ara"
            />
            {query ? (
              <button
                type="button"
                aria-label="Temizle"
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
        </div>
        <span className="nv-pill">{totalCount} medya</span>
        <input
          ref={inputRef}
          data-library-file-input="true"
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

      {filtered.length === 0 ? (
        <div className="nv-empty">
          <span className="nv-empty-ico" aria-hidden="true">
            <FolderOpen size={28} />
          </span>
          <div className="nv-empty-title">{normalized ? 'Sonuç yok' : 'Medya yok'}</div>
          <div className="nv-row" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary"
              onClick={() => inputRef.current?.click()}
            >
              <FilePlus2 size={16} /> Medya Aç
            </button>
            <button type="button" data-tv-focusable="true" className="nv-btn" onClick={onOpenYouTube}>
              YouTube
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
