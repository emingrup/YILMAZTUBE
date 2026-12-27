import { Music2, Play, Star, Video } from 'lucide-react';
import type { MediaItem } from '../lib/store';

interface MediaCardProps {
  item: MediaItem;
  favorite: boolean;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
}

export function MediaCard({ item, favorite, onPlay, onToggleFavorite }: MediaCardProps) {
  const Glyph = item.kind === 'audio' ? Music2 : Video;
  return (
    <article className="nv-card nv-media-card">
      <div className="nv-media-thumb" style={{ background: item.accent }}>
        <span className="nv-media-kind">
          {item.kind === 'audio' ? <Music2 size={11} /> : <Video size={11} />}
          {item.kind === 'audio' ? 'Ses' : 'Video'}
          {item.demo ? ' · Örnek' : ''}
        </span>
        <span className="nv-media-glyph" aria-hidden="true">
          <Glyph size={26} strokeWidth={1.9} />
        </span>
        <span className="nv-media-duration">{item.duration}</span>
      </div>
      <div className="nv-media-body">
        <div className="nv-media-title" title={item.title}>
          {item.title}
        </div>
        <div className="nv-media-meta">
          {item.format}
          {item.description ? ' · ' : ''}
        </div>
        <p className="nv-media-desc">{item.description || 'Yerel medya dosyası'}</p>
        <div className="nv-media-actions">
          <button
            type="button"
            data-tv-focusable="true"
            className="nv-btn nv-btn-primary nv-btn-sm"
            onClick={() => onPlay(item)}
          >
            <Play size={14} fill="currentColor" /> Oynat
          </button>
          <button
            type="button"
            data-tv-focusable="true"
            className={`nv-btn nv-btn-ghost nv-btn-sm nv-icon-btn ${favorite ? 'on' : ''}`}
            aria-label={favorite ? `${item.title} sık kullanılanlardan çıkar` : `${item.title} sık kullanılanlara ekle`}
            aria-pressed={favorite}
            title={favorite ? 'Sık kullanılanlardan çıkar' : 'Sık kullanılanlara ekle'}
            onClick={() => onToggleFavorite(item)}
          >
            <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>
    </article>
  );
}
