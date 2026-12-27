import React, { useEffect, useRef, useState } from 'react';
import { Check, Folder, FolderPlus, X } from 'lucide-react';
import type { FolderColor, LibraryFolder, VideoItem } from '../types';

export const FOLDER_COLORS: Array<{
  value: FolderColor;
  label: string;
  dotClass: string;
  badgeClass: string;
}> = [
  {
    value: 'blue',
    label: 'Mavi',
    dotClass: 'bg-[#0a84ff]',
    badgeClass: 'border-[#0a84ff]/45 bg-[#0a84ff]/15 text-[#7fc2ff]',
  },
  {
    value: 'green',
    label: 'Yeşil',
    dotClass: 'bg-[#32d74b]',
    badgeClass: 'border-[#32d74b]/45 bg-[#32d74b]/15 text-[#8cf29c]',
  },
  {
    value: 'amber',
    label: 'Turuncu',
    dotClass: 'bg-[#ff9f0a]',
    badgeClass: 'border-[#ff9f0a]/45 bg-[#ff9f0a]/15 text-[#ffd184]',
  },
  {
    value: 'violet',
    label: 'Mor',
    dotClass: 'bg-[#bf5af2]',
    badgeClass: 'border-[#bf5af2]/45 bg-[#bf5af2]/15 text-[#e6b3ff]',
  },
  {
    value: 'rose',
    label: 'Kırmızı',
    dotClass: 'bg-[#ff375f]',
    badgeClass: 'border-[#ff375f]/45 bg-[#ff375f]/15 text-[#ff9bb0]',
  },
];

export function getFolderColorStyle(color?: FolderColor) {
  return FOLDER_COLORS.find((c) => c.value === color) ?? FOLDER_COLORS[0];
}

interface FolderPickerModalProps {
  open: boolean;
  video: VideoItem | null;
  folders: LibraryFolder[];
  currentFolderId?: string;
  isSaved: boolean;
  onAssignFolder: (video: VideoItem, folderId?: string) => void;
  onCreateAndAssign: (video: VideoItem, name: string, color: FolderColor) => void;
  onClose: () => void;
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  open,
  video,
  folders,
  currentFolderId,
  isSaved,
  onAssignFolder,
  onCreateAndAssign,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<FolderColor>('blue');
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setNewName('');
    setNewColor('blue');
    const id = window.setTimeout(() => closeBtnRef.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [open, video?.id]);

  if (!open || !video) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    onCreateAndAssign(video, clean, newColor);
    setNewName('');
    onClose();
  };

  return (
    <div
      data-tv-scope="folder-picker"
      role="dialog"
      aria-modal="true"
      aria-label="Klasöre Yerleştir"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-[#12141c] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#0a84ff] text-white">
              <FolderPlus className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white">Klasöre Yerleştir / Değiştir</h2>
              <p className="truncate text-xs text-white/55">{video.title}</p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            data-tv-focusable="true"
            onClick={onClose}
            aria-label="Klasör seçimini kapat"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2 text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5">
          <div className="space-y-2">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => {
                onAssignFolder(video, undefined);
                onClose();
              }}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-sm font-semibold transition focus:outline-none ${
                isSaved && !currentFolderId
                  ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                  : 'border-white/10 bg-[#181b26] text-white/85 hover:border-white/30 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Folder className="h-4 w-4 text-white/55" />
                <span>Klasörsüz (Genel Kitaplık)</span>
              </span>
              {isSaved && !currentFolderId && <Check className="h-4 w-4 text-[#32d74b]" />}
            </button>

            {folders.map((folder) => {
              const colorMeta = getFolderColorStyle(folder.color);
              const active = isSaved && currentFolderId === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    onAssignFolder(video, folder.id);
                    onClose();
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-sm font-semibold transition focus:outline-none ${
                    active
                      ? 'border-[#0a84ff] bg-[#0a84ff]/20 text-white'
                      : 'border-white/10 bg-[#181b26] text-white/90 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className={`h-3 w-3 shrink-0 rounded-full ${colorMeta.dotClass}`} />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-[#32d74b]" />}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleCreate}
            className="space-y-3 rounded-2xl border border-white/10 bg-[#181b26]/70 p-3.5"
          >
            <div className="text-xs font-bold text-white/75">Yeni Klasör Oluştur ve Yerleştir</div>
            <input
              type="text"
              data-tv-focusable="true"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Klasör adı (Örn. Filmler, Diziler, Müzik...)"
              className="min-h-[42px] w-full rounded-xl border border-white/15 bg-[#11131b] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                      newColor === c.value ? 'border-white scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                  >
                    <span className={`h-4 w-4 rounded-full ${c.dotClass}`} />
                  </button>
                ))}
              </div>
              <button
                type="submit"
                data-tv-focusable="true"
                disabled={!newName.trim()}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0a84ff] px-3.5 py-1.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-40 focus:outline-none"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Oluştur ve Ekle</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
