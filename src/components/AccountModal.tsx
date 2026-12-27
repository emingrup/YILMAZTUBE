import React, { useEffect, useRef, useState } from 'react';
import { LogIn, LogOut, User, X } from 'lucide-react';
import type { UserAccount } from '../types';

interface AccountModalProps {
  open: boolean;
  account: UserAccount | null;
  onLogin: (account: UserAccount) => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  account,
  onLogin,
  onLogout,
  onClose,
}) => {
  const [name, setName] = useState(account?.name || '');
  const [email, setEmail] = useState(account?.email || '');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(account?.name || '');
    setEmail(account?.email || '');
    const id = window.setTimeout(() => {
      if (account) {
        closeBtnRef.current?.focus();
      } else {
        nameInputRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(id);
  }, [open, account]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim() || 'TV Kullanıcısı';
    const cleanEmail = email.trim() || undefined;
    onLogin({
      name: cleanName,
      email: cleanEmail,
      signedInAt: new Date().toISOString(),
    });
  };

  return (
    <div
      data-tv-scope="account"
      role="dialog"
      aria-modal="true"
      aria-label="Kullanıcı Hesabı"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-[#12141c] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#0a84ff] text-white">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {account ? 'Kullanıcı Profili' : 'Kullanıcı Girişi'}
              </h2>
              <p className="text-xs text-white/55">
                NovaTV Stream yerel TV profili ve izleme tercihleri
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            data-tv-focusable="true"
            onClick={onClose}
            aria-label="Hesap penceresini kapat"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/15 bg-white/5 p-2 text-white/85 transition hover:border-white hover:bg-[#0a84ff] hover:text-white focus:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {account ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/10 bg-[#181b26] p-4">
                <div className="text-xs font-semibold text-white/50">Oturum Açık</div>
                <div className="mt-1 text-lg font-bold text-white">{account.name}</div>
                {account.email && (
                  <div className="mt-0.5 text-xs text-white/65">{account.email}</div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={onLogout}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-[#ff6961]/40 bg-[#ff6961]/15 px-4 py-2 text-sm font-bold text-[#ffb4ae] transition hover:bg-[#e62117] hover:text-white focus:outline-none"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Çıkış Yap</span>
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={onClose}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#0a84ff] px-5 py-2 text-sm font-bold text-white transition hover:brightness-110 focus:outline-none"
                >
                  <span>Tamam</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="novatv-user-name" className="block text-xs font-semibold text-white/70">
                  Profil Adı
                </label>
                <input
                  ref={nameInputRef}
                  id="novatv-user-name"
                  type="text"
                  data-tv-focusable="true"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Örn. Fatih"
                  className="mt-1.5 min-h-[44px] w-full rounded-2xl border-2 border-white/15 bg-[#181b26] px-4 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="novatv-user-email" className="block text-xs font-semibold text-white/70">
                  E-posta (İsteğe Bağlı)
                </label>
                <input
                  id="novatv-user-email"
                  type="email"
                  data-tv-focusable="true"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ornek@eposta.com"
                  className="mt-1.5 min-h-[44px] w-full rounded-2xl border-2 border-white/15 bg-[#181b26] px-4 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() =>
                    onLogin({
                      name: 'Misafir TV',
                      signedInAt: new Date().toISOString(),
                    })
                  }
                  className="min-h-[44px] rounded-2xl border border-white/15 bg-white/8 px-4 py-2 text-sm font-semibold text-white/85 transition hover:bg-white/15 focus:outline-none"
                >
                  Hızlı Giriş
                </button>
                <button
                  type="submit"
                  data-tv-focusable="true"
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#0a84ff] px-5 py-2 text-sm font-bold text-white transition hover:brightness-110 focus:outline-none"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Giriş Yap</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
