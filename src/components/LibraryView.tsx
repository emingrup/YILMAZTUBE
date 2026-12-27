import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { isSafeHttpUrl } from '../lib/tvEngine';
import type { FolderColor, LibraryFolder, VideoItem } from '../types';
import { FOLDER_COLORS, getFolderColorStyle } from './FolderPickerModal';

type FolderFilter = 'all' | 'uncategorized' | string;

interface LibraryViewProps {
  library: VideoItem[];
  history: VideoItem[];
  searchResults: VideoItem[];
  folders: LibraryFolder[];
  selectedFolderId: FolderFilter;
  onSelectFolder: (filter: FolderFilter) => void;
  onOpenVideo: (video: VideoItem) => void;
  onRemoveFromLibrary: (video: VideoItem) => void;
  onCreateFolder: (name: string, color: FolderColor) => LibraryFolder | null;
  onUpdateFolder: (folderId: string, name: string, color: FolderColor) => void;
  onDeleteFolder: (folderId: string) => void;
  onAssignVideoToFolder: (video: VideoItem, folderId?: string) => void;
  onOpenFolderPicker: (video: VideoItem) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  library,
  history,
  searchResults,
  folders,
  selectedFolderId,
  onSelectFolder,
  onOpenVideo,
  onRemoveFromLibrary,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onAssignVideoToFolder,
  onOpenFolderPicker,
}) => {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<FolderColor>('blue');

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<FolderColor>('blue');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [placingOpen, setPlacingOpen] = useState(false);

  const activeFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) ?? null,
    [folders, selectedFolderId]
  );

  const uncategorizedCount = useMemo(
    () => library.filter((v) => !v.folderId || !folders.some((f) => f.id === v.folderId)).length,
    [library, folders]
  );

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of library) {
      if (v.folderId) {
        map.set(v.folderId, (map.get(v.folderId) ?? 0) + 1);
      }
    }
    return map;
  }, [library]);

  const filteredVideos = useMemo(() => {
    if (selectedFolderId === 'all') return library;
    if (selectedFolderId === 'uncategorized') {
      return library.filter((v) => !v.folderId || !folders.some((f) => f.id === v.folderId));
    }
    return library.filter((v) => v.folderId === selectedFolderId);
  }, [library, folders, selectedFolderId]);

  // Pool of candidate videos that can be placed straight into the active folder
  const placementCandidates = useMemo(() => {
    const seen = new Set<string>();
    const combined: VideoItem[] = [];
    for (const v of [...library, ...history, ...searchResults]) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      combined.push(v);
    }
    return combined;
  }, [library, history, searchResults]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const created = onCreateFolder(clean, newColor);
    setNewName('');
    setNewColor('blue');
    setCreating(false);
    if (created) {
      onSelectFolder(created.id);
    }
  };

  const startEditing = (folder: LibraryFolder) => {
    setEditingFolderId(folder.id);
    setEditName(folder.name);
    setEditColor(folder.color);
    setConfirmDeleteId(null);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFolderId) return;
    const clean = editName.trim();
    if (!clean) return;
    onUpdateFolder(editingFolderId, clean, editColor);
    setEditingFolderId(null);
  };

  return (
    <div className="space-y-5">
      {/* Folder Toolbar & Tabs */}
      <section className="rounded-3xl border border-white/10 bg-[#12141c] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0a84ff]/20 text-[#7fc2ff]">
              <Folder className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white sm:text-base">Kitaplık Klasörleri</h2>
              <p className="text-xs text-white/50">
                Klasör oluşturun, düzenleyin ve videolarınızı istediğiniz klasöre yerleştirin
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeFolder && (
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setPlacingOpen((v) => !v)}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition focus:outline-none sm:text-sm ${
                  placingOpen
                    ? 'border-[#32d74b] bg-[#32d74b]/20 text-[#9ef5aa]'
                    : 'border-white/15 bg-white/6 text-white hover:border-white hover:bg-[#0a84ff]'
                }`}
              >
                <FolderInput className="h-4 w-4" />
                <span>Bu Klasöre Video Yerleştir</span>
              </button>
            )}

            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => {
                setCreating((v) => !v);
                setEditingFolderId(null);
              }}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 py-2 text-xs font-bold text-white transition hover:brightness-110 focus:outline-none sm:text-sm"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Yeni Klasör</span>
            </button>
          </div>
        </div>

        {/* Create Folder Inline Form */}
        {creating && (
          <form
            onSubmit={handleCreateSubmit}
            className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#0a84ff]/40 bg-[#171a24] p-3.5"
          >
            <input
              type="text"
              data-tv-focusable="true"
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Yeni klasör adı (Örn. Favori Diziler, Belgeseller...)"
              className="min-h-[42px] min-w-[200px] flex-1 rounded-xl border border-white/15 bg-[#0f1118] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  data-tv-focusable="true"
                  title={c.label}
                  aria-label={`Renk: ${c.label}`}
                  onClick={() => setNewColor(c.value)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition focus:outline-none ${
                    newColor === c.value
                      ? 'scale-110 border-white'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <span className={`h-4 w-4 rounded-full ${c.dotClass}`} />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                data-tv-focusable="true"
                disabled={!newName.trim()}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#32d74b] px-4 py-2 text-xs font-bold text-[#090a0f] transition hover:brightness-110 disabled:opacity-40 focus:outline-none"
              >
                <Plus className="h-4 w-4" />
                <span>Oluştur</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setCreating(false)}
                className="flex min-h-[40px] items-center gap-1 rounded-xl border border-white/15 bg-white/6 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/12 focus:outline-none"
              >
                <X className="h-4 w-4" />
                <span>İptal</span>
              </button>
            </div>
          </form>
        )}

        {/* Folder Filter Tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => {
              onSelectFolder('all');
              setPlacingOpen(false);
            }}
            className={`flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition focus:outline-none sm:text-sm ${
              selectedFolderId === 'all'
                ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                : 'border-white/12 bg-[#181b26] text-white/80 hover:border-white/30 hover:text-white'
            }`}
          >
            <span>Tümü</span>
            <span className="rounded-md bg-black/25 px-1.5 py-0.5 text-[11px] tabular-nums">
              {library.length}
            </span>
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => {
              onSelectFolder('uncategorized');
              setPlacingOpen(false);
            }}
            className={`flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition focus:outline-none sm:text-sm ${
              selectedFolderId === 'uncategorized'
                ? 'border-[#0a84ff] bg-[#0a84ff] text-white'
                : 'border-white/12 bg-[#181b26] text-white/80 hover:border-white/30 hover:text-white'
            }`}
          >
            <span>Klasörsüz</span>
            <span className="rounded-md bg-black/25 px-1.5 py-0.5 text-[11px] tabular-nums">
              {uncategorizedCount}
            </span>
          </button>

          {folders.map((folder) => {
            const colorMeta = getFolderColorStyle(folder.color);
            const active = selectedFolderId === folder.id;
            const count = folderCounts.get(folder.id) ?? 0;
            return (
              <button
                key={folder.id}
                type="button"
                data-tv-focusable="true"
                onClick={() => onSelectFolder(folder.id)}
                className={`flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition focus:outline-none sm:text-sm ${
                  active
                    ? 'border-white bg-[#1f2433] text-white ring-1 ring-[#0a84ff]'
                    : 'border-white/12 bg-[#181b26] text-white/85 hover:border-white/30 hover:text-white'
                }`}
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${colorMeta.dotClass}`} />
                <span className="max-w-[160px] truncate">{folder.name}</span>
                <span className="rounded-md bg-black/30 px-1.5 py-0.5 text-[11px] tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Folder Management Bar (Rename / Edit Color / Delete) */}
        {activeFolder && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-[#171a24] p-3.5">
            {editingFolderId === activeFolder.id ? (
              <form onSubmit={handleEditSubmit} className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  data-tv-focusable="true"
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Klasör adını düzenle..."
                  className="min-h-[40px] min-w-[180px] flex-1 rounded-xl border border-white/15 bg-[#0f1118] px-3 py-1.5 text-sm text-white focus:border-[#32d74b] focus:outline-none"
                />
                <div className="flex items-center gap-1.5">
                  {FOLDER_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      data-tv-focusable="true"
                      title={c.label}
                      aria-label={`Renk: ${c.label}`}
                      onClick={() => setEditColor(c.value)}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition focus:outline-none ${
                        editColor === c.value
                          ? 'scale-110 border-white'
                          : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-full ${c.dotClass}`} />
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    data-tv-focusable="true"
                    disabled={!editName.trim()}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 py-1.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40 focus:outline-none"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Kaydet</span>
                  </button>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => setEditingFolderId(null)}
                    className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/12 focus:outline-none"
                  >
                    <span>Vazgeç</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-3 w-3 rounded-full ${getFolderColorStyle(activeFolder.color).dotClass}`}
                  />
                  <span className="text-sm font-bold text-white">{activeFolder.name}</span>
                  <span className="text-xs text-white/50">
                    ({folderCounts.get(activeFolder.id) ?? 0} video)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => startEditing(activeFolder)}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-semibold text-white/90 transition hover:border-white hover:bg-[#0a84ff] focus:outline-none"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Yeniden Adlandır / Değiştir</span>
                  </button>

                  {confirmDeleteId === activeFolder.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => {
                          onDeleteFolder(activeFolder.id);
                          setConfirmDeleteId(null);
                          setPlacingOpen(false);
                        }}
                        className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#e62117] px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 focus:outline-none"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Onayla Sil</span>
                      </button>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] rounded-xl border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/12 focus:outline-none"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        const count = folderCounts.get(activeFolder.id) ?? 0;
                        if (count === 0) {
                          onDeleteFolder(activeFolder.id);
                          setPlacingOpen(false);
                        } else {
                          setConfirmDeleteId(activeFolder.id);
                        }
                      }}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#ff6961]/35 bg-[#ff6961]/12 px-3 py-1.5 text-xs font-semibold text-[#ffb4ae] transition hover:bg-[#e62117] hover:text-white focus:outline-none"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Klasörü Sil</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Multi-video quick placement drawer for active folder */}
            {placingOpen && (
              <div className="mt-3.5 border-t border-white/10 pt-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white/80">
                    &quot;{activeFolder.name}&quot; klasörüne yerleştirilecek videoları seçin:
                  </span>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => setPlacingOpen(false)}
                    className="rounded-lg bg-white/8 px-2.5 py-1 text-xs font-semibold text-white/75 hover:bg-white/15 hover:text-white focus:outline-none"
                  >
                    Kapat
                  </button>
                </div>

                {placementCandidates.length === 0 ? (
                  <p className="text-xs text-white/50">
                    Henüz kaydedilmiş veya son izlenmiş video bulunmuyor. Ana ekrandan video arayarak ekleyebilirsiniz.
                  </p>
                ) : (
                  <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {placementCandidates.map((cand) => {
                      const inThisFolder =
                        library.some((v) => v.id === cand.id && v.folderId === activeFolder.id);
                      return (
                        <button
                          key={`pick-${cand.id}`}
                          type="button"
                          data-tv-focusable="true"
                          onClick={() =>
                            onAssignVideoToFolder(
                              cand,
                              inThisFolder ? undefined : activeFolder.id
                            )
                          }
                          className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition focus:outline-none ${
                            inThisFolder
                              ? 'border-[#32d74b]/60 bg-[#32d74b]/15 text-white'
                              : 'border-white/10 bg-[#12141c] text-white/80 hover:border-white/30 hover:text-white'
                          }`}
                        >
                          <img
                            src={
                              cand.thumbnail &&
                              (isSafeHttpUrl(cand.thumbnail) || cand.thumbnail === '/icon.png')
                                ? cand.thumbnail
                                : '/icon.png'
                            }
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-10 w-16 shrink-0 rounded-lg object-cover bg-black"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold">{cand.title}</div>
                            <div className="truncate text-[11px] text-white/50">{cand.channel}</div>
                          </div>
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                              inThisFolder
                                ? 'bg-[#32d74b] text-[#090a0f]'
                                : 'bg-white/10 text-white/60'
                            }`}
                          >
                            {inThisFolder ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Filtered Video Cards */}
      {filteredVideos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14161f]/60 px-6 py-16 text-center">
          <Bookmark className="mb-3 h-9 w-9 text-white/30" />
          <p className="text-sm font-semibold text-white/85">
            {activeFolder
              ? `"${activeFolder.name}" klasöründe henüz video yok.`
              : selectedFolderId === 'uncategorized'
                ? 'Klasörsüz video bulunmuyor.'
                : 'Sık kullanılanlarınız henüz boş.'}
          </p>
          <p className="mt-1.5 max-w-md text-xs text-white/50">
            {activeFolder
              ? 'Yukarıdaki "Bu Klasöre Video Yerleştir" düğmesine basarak veya herhangi bir video kartındaki "Klasör" butonundan bu klasöre video ekleyebilirsiniz.'
              : 'Beğendiğiniz videoları "Kaydet" veya "Klasör" düğmeleriyle kitaplığınıza ve klasörlerinize ekleyebilirsiniz.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {filteredVideos.map((video) => {
            const folder = folders.find((f) => f.id === video.folderId);
            const colorMeta = folder ? getFolderColorStyle(folder.color) : null;
            return (
              <article
                key={`lib-${video.id}`}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14161f] transition-colors duration-150 hover:border-white/25 hover:bg-[#1a1d29]"
              >
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onOpenVideo(video)}
                  className="group flex flex-1 flex-col text-left focus:outline-none"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-black">
                    <img
                      src={
                        video.thumbnail &&
                        (isSafeHttpUrl(video.thumbnail) || video.thumbnail === '/icon.png')
                          ? video.thumbnail
                          : '/icon.png'
                      }
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.fallbackApplied) return;
                        img.dataset.fallbackApplied = '1';
                        img.src = '/icon.png';
                      }}
                      className="h-full w-full object-cover"
                    />
                  </div>

                  <div className="flex flex-1 flex-col p-3.5 pb-2">
                    {folder && colorMeta && (
                      <div className="mb-1.5 flex items-center">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${colorMeta.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${colorMeta.dotClass}`} />
                          <span className="truncate max-w-[150px]">{folder.name}</span>
                        </span>
                      </div>
                    )}
                    <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                      {video.title}
                    </h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-white/55">
                      <span className="truncate">{video.channel}</span>
                      {video.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{video.duration}</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex items-center justify-between gap-2 border-t border-white/6 px-3 py-2">
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenFolderPicker(video)}
                    title="Videonun klasörünü değiştir veya yerleştir"
                    className="flex min-h-[36px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/6 px-2.5 py-1 text-xs font-semibold text-white/85 transition hover:bg-[#0a84ff] hover:text-white focus:outline-none"
                  >
                    <FolderInput className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {folder ? 'Klasör Değiştir' : 'Klasöre Ekle'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onRemoveFromLibrary(video)}
                    title="Kitaplıktan kaldır"
                    className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-[#ff6961]/12 px-2.5 py-1 text-xs font-semibold text-[#ffb4ae] transition hover:bg-[#e62117] hover:text-white focus:outline-none"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Kaldır</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
