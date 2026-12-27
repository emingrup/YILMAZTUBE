import React, { useEffect, useState } from 'react';
import {
  Shield,
  Volume2,
  FastForward,
  Zap,
  Lock,
  Download,
  CheckCircle2,
  Ban,
  Mic,
  Maximize2,
  SlidersHorizontal,
  Gauge,
  MessageCircleHeart,
  MessageSquare,
  Languages,
  CaptionsOff,
  Radio,
  Check,
  RotateCcw,
  Package,
  Plus,
  Trash2,
  Power,
  ArrowUpRight,
} from 'lucide-react';
import { ADS, AD_PATHS, AD_KEYS } from '../lib/tvEngine';
import { DEFAULT_WAKE_WORD, sanitizeWakeWord } from '../lib/voiceAgent';
import type {
  DownloadFormat,
  EngineSettings,
  ExternalRepo,
  VideoQuality,
  VoiceStyle,
} from '../types';

interface SettingsViewProps {
  settings: EngineSettings;
  externalRepos: ExternalRepo[];
  repoLoading?: boolean;
  onUpdate: (patch: Partial<EngineSettings>) => void;
  onImportRepo: (url: string, name?: string) => Promise<ExternalRepo | null>;
  onToggleRepo: (repoId: string) => void;
  onRemoveRepo: (repoId: string) => void;
  onClearRepos: () => void;
  onOpenRepoSection: (repoId: string) => void;
}

const QUALITY_CHOICES: Array<{ value: VideoQuality; label: string }> = [
  { value: 'default', label: 'Otomatik' },
  { value: 'hd1080', label: '1080p' },
  { value: 'hd720', label: '720p' },
  { value: 'large', label: '480p' },
  { value: 'medium', label: '360p' },
];

const DOWNLOAD_FORMAT_CHOICES: Array<{ value: DownloadFormat; label: string }> = [
  { value: 'mp4', label: 'Video (MP4)' },
  { value: 'mp3', label: 'Ses (MP3)' },
  { value: 'm4a', label: 'Ses (M4A)' },
];

const VOICE_STYLE_CHOICES: Array<{ value: VoiceStyle; label: string; hint: string }> = [
  {
    value: 'yabanci_narin',
    label: 'Yabancı Narin Kadın',
    hint: 'Yabancı aksanlı yumuşak kadın sesiyle Türkçe soru-cevap',
  },
  {
    value: 'turkce_kadin',
    label: 'Türkçe Narin Kadın',
    hint: 'Standart Türkçe kadın ses sentezi',
  },
];

const WAKE_WORD_PRESETS: string[] = ['Hey', 'Merhaba', 'Selam', 'Asistan', 'Nova'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  externalRepos,
  repoLoading = false,
  onUpdate,
  onImportRepo,
  onToggleRepo,
  onRemoveRepo,
  onClearRepos,
  onOpenRepoSection,
}) => {
  const activeWakeWord = sanitizeWakeWord(settings.wakeWord);
  const [wakeDraft, setWakeDraft] = useState(activeWakeWord);
  const [wakeSavedNotice, setWakeSavedNotice] = useState(false);
  const [testUrl, setTestUrl] = useState('');
  const [checkResult, setCheckResult] = useState<{ url: string; blocked: boolean } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [repoUrlDraft, setRepoUrlDraft] = useState('');
  const [repoNameDraft, setRepoNameDraft] = useState('');

  const handleAddRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = repoUrlDraft.trim();
    if (!url) return;
    const imported = await onImportRepo(url, repoNameDraft.trim() || undefined);
    if (imported) {
      setRepoUrlDraft('');
      setRepoNameDraft('');
    }
  };

  useEffect(() => {
    setWakeDraft(activeWakeWord);
  }, [activeWakeWord]);

  const applyWakeWord = (candidate: string) => {
    const clean = sanitizeWakeWord(candidate);
    setWakeDraft(clean);
    onUpdate({ wakeWord: clean });
    setWakeSavedNotice(true);
    window.setTimeout(() => setWakeSavedNotice(false), 1800);
  };

  const handleSaveWakeWord = (e: React.FormEvent) => {
    e.preventDefault();
    applyWakeWord(wakeDraft);
  };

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

  type BooleanSettingKey =
    | 'wakeWordEnabled'
    | 'assistantWindowEnabled'
    | 'turkishDubbedEnabled'
    | 'subtitlesDisabled'
    | 'tvAutoFullscreenEnabled'
    | 'adblockEnabled'
    | 'audioGuardEnabled'
    | 'sponsorBlockEnabled'
    | 'nonStopEnabled'
    | 'fasterWebEnabled'
    | 'menuLockEnabled';

  const toggles: Array<{
    key: BooleanSettingKey;
    title: string;
    desc: string;
    activeLabel?: string;
    inactiveLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'turkishDubbedEnabled',
      title: 'Tüm Videolar Türkçe Dublaj',
      desc: 'YouTube, eklenen repolar ve harici sitelerdeki tüm aramalarda yalnızca Türkçe dublajlı içerikleri oynatır; altyazılı sürümleri otomatik eler.',
      activeLabel: 'Aktif',
      inactiveLabel: 'Pasif',
      icon: Languages,
    },
    {
      key: 'subtitlesDisabled',
      title: 'Altyazılar Otomatik Kapalı',
      desc: 'Oynatılan tüm videolarda (YouTube ve doğrudan medya akışları) altyazıları otomatik olarak kapalı başlatır.',
      activeLabel: 'Kapalı',
      inactiveLabel: 'Açık',
      icon: CaptionsOff,
    },
    {
      key: 'wakeWordEnabled',
      title: `"${activeWakeWord}" Sesli Uyandırma`,
      desc: `Kumanda tuşuna basmadan mikrofonu dinler. Not: Android/TV Box ve bazı tarayıcılar mikrofon açılıp kapanırken kendi sistem sesini çalabilir; tamamen sessiz kullanım için kapalı tutup asistanı mikrofon düğmesiyle açın.`,
      icon: Mic,
    },
    {
      key: 'assistantWindowEnabled',
      title: 'Asistan Yazılı Sohbet Penceresi',
      desc: 'Aktifken sesli asistanın yazılı sohbet penceresini gösterir. Pasifken pencere ekranda hiç görünmez, yalnızca sesli komut ve sesli yanıtlarla devam eder.',
      activeLabel: 'Aktif',
      inactiveLabel: 'Pasif',
      icon: MessageSquare,
    },
    {
      key: 'tvAutoFullscreenEnabled',
      title: 'TV Box Otomatik Tam Ekran',
      desc: 'TV Box ortamında video açıldığında oynatıcıyı otomatik olarak tam ekran ve ekrana boşluksuz yayarak başlatır.',
      icon: Maximize2,
    },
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
      key: 'fasterWebEnabled',
      title: 'Hızlı Ağ Motoru (Faster Web)',
      desc: 'Arama ve video meta verileri için önceden bağlantı ve önbellek hızlandırmasını etkin tutar.',
      icon: Gauge,
    },
    {
      key: 'menuLockEnabled',
      title: 'Sol Menü Odak Kilidi',
      desc: 'Müzik, Canlı, Oyun, Haberler, Spor ve Ayarlar öğelerini gizleyip kumanda odağını Kitaplık öğesinde kilitler.',
      icon: Lock,
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Motor Ayarları</h2>
        <p className="mt-1 text-sm text-white/60">
          Yılmaz Tube çekirdek filtre, harici repolar, sesli ajan (&quot;{activeWakeWord}&quot;), ses sentezi, kalite ve indirme davranışlarını yönetin.
        </p>
      </div>

      {/* Harici Repo Ekle / Kaldır (Sol menüde otomatik bölüm açar/kaldırır) */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#16161b] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0a84ff]/15 text-[#0a84ff]">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Harici Repolar</h3>
              <p className="text-xs text-white/55">
                Eklenen aktif repolar sol menüde otomatik bölüm oluşturur; kaldırılınca veya kapatılınca otomatik kalkar.
              </p>
            </div>
          </div>

          {externalRepos.length > 0 && (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onClearRepos}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#ff453a]/35 bg-[#ff453a]/10 px-3 py-1.5 text-xs font-bold text-[#ff8a80] transition-colors duration-100 hover:bg-[#ff453a]/25 hover:text-white focus:outline-none"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Tümünü Kaldır</span>
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleAddRepoSubmit(e)} className="mt-4 flex flex-wrap gap-2.5">
          <input
            type="url"
            data-tv-focusable="true"
            value={repoUrlDraft}
            onChange={(e) => setRepoUrlDraft(e.target.value)}
            placeholder="Repo URL (GitHub, repo.json, plugins.json veya M3U)"
            className="min-h-[44px] min-w-[220px] flex-1 rounded-xl border border-white/[0.12] bg-[#0c0c0e] px-3.5 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#30d158] focus:outline-none"
          />
          <input
            type="text"
            data-tv-focusable="true"
            value={repoNameDraft}
            onChange={(e) => setRepoNameDraft(e.target.value)}
            placeholder="Bölüm adı (isteğe bağlı)"
            className="min-h-[44px] w-full rounded-xl border border-white/[0.12] bg-[#0c0c0e] px-3.5 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#30d158] focus:outline-none sm:w-48"
          />
          <button
            type="submit"
            disabled={repoLoading || !repoUrlDraft.trim()}
            data-tv-focusable="true"
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#0a84ff] px-4 py-2 text-sm font-bold text-white transition-colors duration-100 hover:brightness-110 disabled:opacity-50 focus:outline-none"
          >
            <Plus className="h-4 w-4" />
            <span>{repoLoading ? 'Ekleniyor...' : 'Repo Ekle'}</span>
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {externalRepos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0c0c0e]/60 px-4 py-4 text-center text-xs text-white/50">
              Henüz repo eklenmedi. Eklediğiniz her repo sol menüde kendi bölümünü açacaktır.
            </div>
          ) : (
            externalRepos.map((repo) => (
              <div
                key={repo.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                  repo.enabled
                    ? 'border-[#30d158]/35 bg-[#30d158]/[0.06]'
                    : 'border-white/[0.08] bg-[#0c0c0e]/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">{repo.name}</span>
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        repo.enabled
                          ? 'bg-[#30d158]/20 text-[#9ef5aa]'
                          : 'bg-white/10 text-white/50'
                      }`}
                    >
                      {repo.enabled ? 'Sol Menüde Aktif' : 'Gizli'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-white/45">
                    {repo.providers.length} bölüm · {repo.url}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {repo.enabled && (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onOpenRepoSection(repo.id)}
                      className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition-colors duration-100 hover:bg-[#0a84ff] focus:outline-none"
                    >
                      <span>Aç</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onToggleRepo(repo.id)}
                    title={repo.enabled ? 'Sol menüden gizle' : 'Sol menüde göster'}
                    className={`flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors duration-100 focus:outline-none ${
                      repo.enabled
                        ? 'border-[#30d158]/40 bg-[#30d158]/15 text-[#9ef5aa]'
                        : 'border-white/15 bg-white/5 text-white/70 hover:text-white'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>{repo.enabled ? 'Kapat' : 'Açık Yap'}</span>
                  </button>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onRemoveRepo(repo.id)}
                    title="Repoyu ve sol menü bölümünü kaldır"
                    className="flex min-h-[34px] items-center gap-1 rounded-lg border border-[#ff453a]/35 bg-[#ff453a]/12 px-2.5 py-1 text-xs font-semibold text-[#ff8a80] transition-colors duration-100 hover:bg-[#ff453a]/30 hover:text-white focus:outline-none"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Kaldır</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        {toggles.map((item) => {
          const Icon = item.icon;
          const active = settings[item.key];
          return (
            <button
              key={item.key}
              type="button"
              data-tv-focusable="true"
              onClick={() => onUpdate({ [item.key]: !active })}
              className={`flex min-h-[76px] items-start gap-4 rounded-2xl border p-4 text-left transition-all focus:outline-none ${
                active
                  ? 'border-[#0a84ff]/70 bg-[#0a84ff]/10'
                  : 'border-white/10 bg-[#14161f] hover:border-white/25'
              }`}
            >
              <div
                className={`shrink-0 rounded-xl p-2.5 ${
                  active ? 'bg-[#0a84ff] text-white' : 'bg-white/6 text-white/55'
                }`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-white">{item.title}</span>
                  <span
                    className={`shrink-0 text-xs font-bold ${
                      active ? 'text-[#0a84ff]' : 'text-white/50'
                    }`}
                  >
                    {active ? (item.activeLabel ?? 'Açık') : (item.inactiveLabel ?? 'Kapalı')}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/55">{item.desc}</p>
              </div>
            </button>
          );
        })}

        {/* Custom Wake Word Selector */}
        <div className="flex items-start gap-4 rounded-2xl border border-white/10 bg-[#14161f] p-4 md:col-span-2">
          <div className="shrink-0 rounded-xl bg-[#32d74b]/20 p-2.5 text-[#9ef5aa]">
            <Radio className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-white">Asistan Seslenme Kelimesi</div>
              <span className="text-xs font-bold text-[#9ef5aa]">
                Aktif: &quot;{activeWakeWord}&quot;
              </span>
            </div>
            <p className="mt-1 text-xs text-white/55">
              Mikrofona seslenerek asistanı uyandırmak için kullanacağınız kelimeyi hazır seçeneklerden belirleyin veya kendi kelimenizi yazın.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {WAKE_WORD_PRESETS.map((preset) => {
                const isActive = activeWakeWord.toLocaleLowerCase('tr-TR') === preset.toLocaleLowerCase('tr-TR');
                return (
                  <button
                    key={preset}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => applyWakeWord(preset)}
                    className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition focus:outline-none ${
                      isActive
                        ? 'border-white bg-[#0a84ff] text-white'
                        : 'border-white/10 bg-white/5 text-white/75 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSaveWakeWord} className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                data-tv-focusable="true"
                value={wakeDraft}
                maxLength={24}
                onChange={(e) => setWakeDraft(e.target.value)}
                placeholder="Özel seslenme kelimesi (Örn. Nova, Fatih, Asistan...)"
                aria-label="Asistan seslenme kelimesi"
                className="min-h-[42px] min-w-[200px] flex-1 rounded-xl border-2 border-white/15 bg-[#090a0f] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
              />
              <button
                type="submit"
                data-tv-focusable="true"
                className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-[#0a84ff] px-4 py-2 text-xs font-bold whitespace-nowrap text-white transition hover:brightness-110 focus:outline-none sm:text-sm"
              >
                <Check className="h-4 w-4" />
                <span>{wakeSavedNotice ? 'Kaydedildi' : 'Kaydet'}</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => applyWakeWord(DEFAULT_WAKE_WORD)}
                title={`Varsayılana dön (${DEFAULT_WAKE_WORD})`}
                className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-semibold whitespace-nowrap text-white/75 transition hover:border-white/30 hover:text-white focus:outline-none"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Varsayılan</span>
              </button>
            </form>
          </div>
        </div>

        {/* Voice Synthesis Style */}
        <div className="flex items-start gap-4 rounded-2xl border border-white/10 bg-[#14161f] p-4 md:col-span-2">
          <div className="shrink-0 rounded-xl bg-[#bf5af2] p-2.5 text-white">
            <MessageCircleHeart className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white">Asistan Ses Sentezi Tarzı</div>
            <p className="mt-1 text-xs text-white/55">
              Asistanın sizinle soru-cevap şeklinde konuşurken kullanacağı narin kadın sesi tonunu seçin.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {VOICE_STYLE_CHOICES.map((vs) => (
                <button
                  key={vs.value}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onUpdate({ voiceStyle: vs.value })}
                  title={vs.hint}
                  className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition focus:outline-none ${
                    settings.voiceStyle === vs.value
                      ? 'border-white bg-[#bf5af2] text-white'
                      : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                  }`}
                >
                  {vs.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Preferred Video Quality */}
        <div className="flex items-start gap-4 rounded-2xl border border-white/10 bg-[#14161f] p-4">
          <div className="shrink-0 rounded-xl bg-[#0a84ff] p-2.5 text-white">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white">Varsayılan Video Kalitesi</div>
            <p className="mt-1 text-xs text-white/55">
              Yeni açılan videolarda kullanılacak çözünürlük tercihi ("1080p olarak aç" ile anlık değişir).
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {QUALITY_CHOICES.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onUpdate({ preferredQuality: q.value })}
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition focus:outline-none ${
                    settings.preferredQuality === q.value
                      ? 'border-white bg-[#0a84ff] text-white'
                      : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Download Format */}
        <div className="flex items-start gap-4 rounded-2xl border border-white/10 bg-[#14161f] p-4">
          <div className="shrink-0 rounded-xl bg-[#e62117] p-2.5 text-white">
            <Download className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-white">İndirme Biçimi</div>
            <p className="mt-1 text-xs text-white/55">
              Kumanda çubuğu ve sesli indirme komutları için varsayılan dosya biçimi (yt-dlp gerektirir).
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {DOWNLOAD_FORMAT_CHOICES.map((fmt) => (
                <button
                  key={fmt.value}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() =>
                    onUpdate({
                      downloadFormat: fmt.value,
                      downloadMode: fmt.value === 'mp4' ? 'video' : 'audio',
                    })
                  }
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition focus:outline-none ${
                    settings.downloadFormat === fmt.value
                      ? 'border-white bg-[#e62117] text-white'
                      : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-white/10 bg-[#14161f] p-5">
        <h3 className="text-sm font-bold text-white">Kural Testi (AdBlock Domain &amp; Path)</h3>
        <form onSubmit={handleTestUrl} className="mt-3 flex flex-wrap gap-2.5">
          <input
            type="url"
            data-tv-focusable="true"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="https://doubleclick.net/pagead/..."
            className="min-h-[44px] min-w-[200px] flex-1 rounded-xl border-2 border-white/15 bg-[#090a0f] px-3.5 py-2 text-sm text-white placeholder:text-white/35 focus:border-[#32d74b] focus:outline-none"
          />
          <button
            type="submit"
            data-tv-focusable="true"
            className="min-h-[44px] shrink-0 rounded-xl bg-[#0a84ff] px-5 py-2 text-sm font-bold whitespace-nowrap text-white transition hover:brightness-110 focus:outline-none"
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
            <span className="break-all">
              {checkResult.blocked ? 'Engellendi: ' : 'İzin verildi: '}
              {checkResult.url}
            </span>
          </div>
        )}

        <div className="mt-5 grid gap-4 text-xs text-white/60 sm:grid-cols-3">
          <div>
            <div className="mb-1.5 font-bold text-white/85">Engellenen Alan Adları ({ADS.length})</div>
            <ul className="space-y-1 font-mono text-[11px] tabular-nums">
              {ADS.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-1.5 font-bold text-white/85">Engellenen Yollar ({AD_PATHS.length})</div>
            <ul className="space-y-1 font-mono text-[11px] tabular-nums">
              {AD_PATHS.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-1.5 font-bold text-white/85">Temizlenen JSON Anahtarları ({AD_KEYS.size})</div>
            <ul className="space-y-1 font-mono text-[11px] tabular-nums">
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
