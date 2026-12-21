import React, { useState } from 'react';
import { Shield, Volume2, FastForward, Zap, Lock, Download, CheckCircle2, Ban } from 'lucide-react';
import { ADS, AD_PATHS, AD_KEYS } from '../lib/tvEngine';
import type { EngineSettings } from '../types';

interface SettingsViewProps {
  settings: EngineSettings;
  onUpdate: (patch: Partial<EngineSettings>) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, onUpdate }) => {
  const [testUrl, setTestUrl] = useState('');
  const [checkResult, setCheckResult] = useState<{ url: string; blocked: boolean } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const handleTestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = testUrl.trim();
    if (!trimmed) return;
    setCheckError(null);
    try {
      const res = await fetch('/api/rules/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await res.json()) as { url?: string; blocked?: boolean; error?: string };
      if (res.ok && typeof data.blocked === 'boolean' && typeof data.url === 'string') {
        setCheckResult({ url: data.url, blocked: data.blocked });
      } else {
        setCheckResult(null);
        setCheckError(data.error || 'URL kontrol edilemedi.');
      }
    } catch {
      setCheckResult(null);
      setCheckError('Kural kontrol servisine şu an ulaşılamıyor.');
    }
  };

  const toggles: Array<{
    key: Exclude<keyof EngineSettings, 'downloadMode'>;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'adblockEnabled',
      title: 'Reklam Engelleyici (AdBlock)',
      desc: 'Arama yanıtlarındaki reklam alanlarını (adPlacements, adSlots vb.) ve reklam alan adlarını filtreler.',
      icon: Shield,
    },
    {
      key: 'audioGuardEnabled',
      title: 'Ses Koruması (Audio Guard)',
      desc: 'Kullanıcı sessize almadığı sürece oynatıcının sesi otomatik kapatmasını veya sıfırlamasını engeller.',
      icon: Volume2,
    },
    {
      key: 'sponsorBlockEnabled',
      title: 'SponsorBlock Otomatik Atlama',
      desc: 'Sponsor, tanıtım, etkileşim, giriş ve önizleme bölümlerini SponsorBlock API üzerinden otomatik atlar.',
      icon: FastForward,
    },
    {
      key: 'nonStopEnabled',
      title: 'YouTube NonStop',
      desc: 'Kesintisiz izleme oturumu için duraklatma uyarılarını devre dışı bırakmayı hedefler.',
      icon: Zap,
    },
    {
      key: 'menuLockEnabled',
      title: 'Sol Menü Odak Kilidi',
      desc: 'Müzik, Canlı, Oyun, Haberler, Spor ve Ayarlar öğelerini gizleyip kumanda odağını Kitaplık öğesinde kilitler.',
      icon: Lock,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <div className="pr-24 sm:pr-28">
        <h1 className="text-2xl font-bold tracking-tight text-white">Motor Ayarları</h1>
        <p className="mt-1 text-sm text-white/55">
          NovaTV Stream çekirdek filtre ve kumanda davranışlarını yönetin.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {toggles.map((item) => {
          const Icon = item.icon;
          const active = settings[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onUpdate({ [item.key]: !active })}
              className={`flex items-start gap-4 rounded-2xl border-2 p-4 text-left transition-all focus:outline-none focus:ring-2 focus:ring-[#0a84ff] ${
                active
                  ? 'border-[#0a84ff]/70 bg-[#0a84ff]/10'
                  : 'border-white/10 bg-[#14161f] hover:border-white/25'
              }`}
            >
              <div
                className={`rounded-xl p-2.5 ${
                  active ? 'bg-[#0a84ff] text-white' : 'bg-white/6 text-white/55'
                }`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">{item.title}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      active ? 'bg-[#0a84ff] text-white' : 'bg-white/10 text-white/55'
                    }`}
                  >
                    {active ? 'Açık' : 'Kapalı'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/55">{item.desc}</p>
              </div>
            </button>
          );
        })}

        <div className="flex items-start gap-4 rounded-2xl border-2 border-white/10 bg-[#14161f] p-4">
          <div className="rounded-xl bg-[#e62117] p-2.5 text-white">
            <Download className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-bold text-white">İndirme Modu</div>
            <p className="mt-1 text-xs text-white/55">
              Kumanda çubuğundaki İndir düğmesi için varsayılan biçim (yt-dlp gerektirir).
            </p>
            <div className="mt-3 flex gap-2">
              {(['video', 'audio'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdate({ downloadMode: mode })}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    settings.downloadMode === mode
                      ? 'border-white bg-[#e62117] text-white'
                      : 'border-white/10 bg-white/5 text-white/65 hover:text-white'
                  }`}
                >
                  {mode === 'video' ? 'Video (MP4)' : 'Ses (M4A)'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-white/10 bg-[#14161f] p-5">
        <h2 className="text-sm font-bold text-white">Kural Testi (AdBlock Domain &amp; Path)</h2>
        <form onSubmit={handleTestUrl} className="mt-3 flex gap-2">
          <input
            type="url"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="https://doubleclick.net/pagead/..."
            className="flex-1 rounded-xl border-2 border-white/15 bg-[#090a0f] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl bg-[#0a84ff] px-4 py-2 text-sm font-bold text-white transition hover:brightness-110"
          >
            Kontrol Et
          </button>
        </form>
        {checkError && (
          <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-[#ff9f0a]">
            <Ban className="h-4 w-4 shrink-0" />
            <span>{checkError}</span>
          </div>
        )}
        {checkResult && (
          <div
            className={`mt-3 flex items-center gap-2 text-sm font-semibold ${
              checkResult.blocked ? 'text-[#ff6961]' : 'text-[#32d74b]'
            }`}
          >
            {checkResult.blocked ? (
              <Ban className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>
              {checkResult.blocked ? 'Engellendi: ' : 'İzin verildi: '}
              {checkResult.url}
            </span>
          </div>
        )}

        <div className="mt-5 grid gap-4 text-xs text-white/60 sm:grid-cols-3">
          <div>
            <div className="mb-1.5 font-bold text-white/85">Engellenen Alan Adları ({ADS.length})</div>
            <ul className="space-y-1 font-mono text-[11px]">
              {ADS.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-1.5 font-bold text-white/85">Engellenen Yollar ({AD_PATHS.length})</div>
            <ul className="space-y-1 font-mono text-[11px]">
              {AD_PATHS.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-1.5 font-bold text-white/85">Temizlenen JSON Anahtarları ({AD_KEYS.size})</div>
            <ul className="space-y-1 font-mono text-[11px]">
              {Array.from(AD_KEYS).map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
