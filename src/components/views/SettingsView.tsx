import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Check,
  Download,
  Globe,
  Lock,
  MessageCircleHeart,
  Mic,
  Monitor,
  MonitorPlay,
  Palette,
  Plus,
  Puzzle,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import type { PlayerSettings } from '../../lib/store';
import { qualityLabel } from '../../lib/store';
import type { SettingsTab } from '../../lib/nav';
import { SETTINGS_TITLES } from '../../lib/nav';
import type {
  ChromeExtensionStatus,
  ChromeStoreExtensionStatus,
  DesktopExtensionBridge,
} from '../../lib/desktopExtensions';
import { CHROME_STORE_EXTENSION_CATALOG } from '../../lib/desktopExtensions';
import {
  getNativeYoutubeTvExtensionStatus,
  getNativeInjectedChromeExtensionsStatus,
  hasNativeInjectedChromeExtensionsBridge,
  hasNativeYoutubeTvExtensionBridge,
  installNativeInjectedChromeExtension,
  installNativeYoutubeTvExtension,
  removeNativeInjectedChromeExtension,
  removeNativeYoutubeTvExtension,
  setNativeInjectedChromeExtensionEnabled,
  setNativeYoutubeTvExtensionEnabled,
  subscribeToNativeInjectedChromeExtensionsStatus,
} from '../../lib/nativeVoiceBridge';
import { DEFAULT_WAKE_WORD, sanitizeWakeWord } from '../../lib/voiceAgent';
import type { DownloadFormat, ThemeName, VideoQuality, VoiceStyle } from '../../types';

interface SettingsViewProps {
  settings: PlayerSettings;
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onChange: (patch: Partial<PlayerSettings>) => void;
}

interface RowProps {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}

function Row({ icon, title, children }: RowProps) {
  return (
    <div className="nv-setting-row">
      <div style={{ display: 'flex', gap: 13, alignItems: 'center', minWidth: 0 }}>
        <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
          {icon}
        </span>
        <div className="nv-setting-title">{title}</div>
      </div>
      {children ? (
        <div className="nv-row" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

function Switch({
  on,
  label,
  onToggle,
  disabled = false,
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      data-tv-focusable="true"
      className={`nv-switch ${on ? 'on' : ''}`}
      onClick={onToggle}
    />
  );
}

const QUALITY_OPTIONS: Array<{ value: VideoQuality; label: string }> = [
  { value: 'default', label: 'Otomatik' },
  { value: 'hd1080', label: '1080p' },
  { value: 'hd720', label: '720p' },
  { value: 'large', label: '480p' },
  { value: 'medium', label: '360p' },
];

const DOWNLOAD_OPTIONS: Array<{ value: DownloadFormat; label: string }> = [
  { value: 'mp4', label: 'Video (MP4)' },
  { value: 'mp3', label: 'Ses (MP3)' },
  { value: 'm4a', label: 'Ses (M4A)' },
];

const VOICE_STYLES: Array<{ key: VoiceStyle; label: string }> = [
  { key: 'yabanci_narin', label: 'Yabancı Narin Kadın' },
  { key: 'turkce_kadin', label: 'Türkçe Narin Kadın' },
];

const WAKE_WORD_PRESETS = ['Hey', 'Merhaba', 'Selam', 'Asistan', 'Nova'];

const SPLASH_OPTIONS: Array<{ ms: number; label: string }> = [
  { ms: 0, label: 'Kapalı' },
  { ms: 1000, label: '1 sn' },
  { ms: 2000, label: '2 sn' },
  { ms: 3000, label: '3 sn' },
  { ms: 5000, label: '5 sn' },
];

const THEME_OPTIONS: Array<{ value: ThemeName; label: string; swatch: string }> = [
  { value: 'red-metal', label: 'Kırmızı Metal', swatch: 'linear-gradient(135deg, #ff3158, #8d001f)' },
  { value: 'blue-metal', label: 'Mavi Metal', swatch: 'linear-gradient(135deg, #55baff, #0b3e75)' },
  { value: 'violet-metal', label: 'Mor Metal', swatch: 'linear-gradient(135deg, #be7cff, #4c1d95)' },
  { value: 'gold-metal', label: 'Altın Metal', swatch: 'linear-gradient(135deg, #ffd36a, #8b5a00)' },
];

const TAB_ICONS: Record<SettingsTab, ReactNode> = {
  general: <SlidersHorizontal size={15} />,
  player: <MonitorPlay size={15} />,
  assistant: <Sparkles size={15} />,
  extensions: <Puzzle size={15} />,
  users: <Users size={15} />,
};

export function SettingsView({ settings, activeTab, onSelectTab, onChange }: SettingsViewProps) {
  const activeWakeWord = sanitizeWakeWord(settings.wakeWord);
  const [wakeDraft, setWakeDraft] = useState(activeWakeWord);
  const [wakeSavedNotice, setWakeSavedNotice] = useState(false);
  const [chromeExtensionStatus, setChromeExtensionStatus] = useState<ChromeExtensionStatus>({
    supported: hasNativeYoutubeTvExtensionBridge(),
    enabled: false,
    installed: false,
    name: null,
    version: null,
    error: null,
  });
  const [chromeExtensionBusy, setChromeExtensionBusy] = useState(false);
  const [chromeExtensionError, setChromeExtensionError] = useState<string | null>(null);
  const [storeExtensionStatuses, setStoreExtensionStatuses] = useState<
    ChromeStoreExtensionStatus[]
  >([]);
  const [storeExtensionBusyId, setStoreExtensionBusyId] = useState<string | null>(null);
  const [storeExtensionError, setStoreExtensionError] = useState<string | null>(null);
  const [desktopExtensionBridge] = useState(() =>
    typeof window === 'undefined' ? undefined : window.yilmazTubeDesktop
  );
  const [nativeExtensionSupported] = useState(hasNativeYoutubeTvExtensionBridge);
  const [nativeInjectedExtensionSupported] = useState(
    hasNativeInjectedChromeExtensionsBridge
  );

  useEffect(() => {
    setWakeDraft(activeWakeWord);
  }, [activeWakeWord]);

  useEffect(() => {
    if (!desktopExtensionBridge && !nativeExtensionSupported) return;
    let active = true;
    const status = desktopExtensionBridge
      ? desktopExtensionBridge.getChromeExtensionStatus()
      : Promise.resolve().then(getNativeYoutubeTvExtensionStatus);
    void status
      .then((status) => {
        if (active) setChromeExtensionStatus(status);
      })
      .catch((error: unknown) => {
        if (active) {
          setChromeExtensionError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      active = false;
    };
  }, [desktopExtensionBridge, nativeExtensionSupported]);

  useEffect(() => {
    if (!desktopExtensionBridge && !nativeInjectedExtensionSupported) return;
    let active = true;
    const unsubscribe = nativeInjectedExtensionSupported
      ? subscribeToNativeInjectedChromeExtensionsStatus((statuses) => {
          if (active) setStoreExtensionStatuses(statuses);
        })
      : () => {};
    const statuses = desktopExtensionBridge
      ? desktopExtensionBridge.getChromeStoreExtensionsStatus()
      : Promise.resolve().then(getNativeInjectedChromeExtensionsStatus);
    void statuses
      .then((statuses) => {
        if (active) setStoreExtensionStatuses(statuses);
      })
      .catch((error: unknown) => {
        if (active) {
          setStoreExtensionError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [desktopExtensionBridge, nativeInjectedExtensionSupported]);

  const runChromeExtensionAction = async (
    action: (bridge: DesktopExtensionBridge) => Promise<ChromeExtensionStatus>,
    nativeAction?: () => Promise<ChromeExtensionStatus>
  ) => {
    if ((!desktopExtensionBridge && !nativeAction) || chromeExtensionBusy) return;
    setChromeExtensionBusy(true);
    setChromeExtensionError(null);
    try {
      const status = desktopExtensionBridge
        ? await action(desktopExtensionBridge)
        : await nativeAction?.();
      if (status) {
        setChromeExtensionStatus(status);
        if (status.error) setChromeExtensionError(status.error);
      }
    } catch (error) {
      setChromeExtensionError(error instanceof Error ? error.message : String(error));
    } finally {
      setChromeExtensionBusy(false);
    }
  };

  const runStoreExtensionAction = async (
    extensionId: string,
    desktopAction: (
      bridge: DesktopExtensionBridge
    ) => Promise<ChromeStoreExtensionStatus[]>,
    nativeAction: () => Promise<ChromeStoreExtensionStatus[]>
  ) => {
    if (
      (!desktopExtensionBridge && !nativeInjectedExtensionSupported) ||
      storeExtensionBusyId
    ) {
      return;
    }
    setStoreExtensionBusyId(extensionId);
    setStoreExtensionError(null);
    try {
      const statuses = desktopExtensionBridge
        ? await desktopAction(desktopExtensionBridge)
        : await nativeAction();
      setStoreExtensionStatuses(statuses);
    } catch (error) {
      setStoreExtensionError(error instanceof Error ? error.message : String(error));
    } finally {
      setStoreExtensionBusyId(null);
    }
  };

  const applyWakeWord = (candidate: string) => {
    const clean = sanitizeWakeWord(candidate);
    setWakeDraft(clean);
    onChange({ wakeWord: clean });
    setWakeSavedNotice(true);
    window.setTimeout(() => setWakeSavedNotice(false), 1600);
  };

  const handleSaveWakeWord = (e: FormEvent) => {
    e.preventDefault();
    applyWakeWord(wakeDraft);
  };

  const selectDownloadFormat = (format: DownloadFormat) => {
    onChange({
      downloadFormat: format,
      downloadMode: format === 'mp4' ? 'video' : 'audio',
    });
  };

  return (
    <div className="nv-view">
      <div className="nv-tabs" role="tablist" aria-label="Ayarlar">
        {(Object.keys(SETTINGS_TITLES) as SettingsTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            data-tv-focusable="true"
            className={`nv-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => onSelectTab(tab)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              {TAB_ICONS[tab]} {SETTINGS_TITLES[tab]}
            </span>
          </button>
        ))}
      </div>

      {activeTab === 'general' ? (
        <div className="nv-stack">
          <Row icon={<Globe size={17} />} title="Dil">
            <span className="nv-pill">Türkçe</span>
          </Row>

          <section className="nv-card nv-opt-card nv-theme-card" aria-label="Uygulama Teması">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <Palette size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                3D Metal Tema
              </div>
              <span className="nv-opt-status">
                {THEME_OPTIONS.find((theme) => theme.value === settings.theme)?.label ?? 'Kırmızı Metal'}
              </span>
            </div>
            <div className="nv-theme-grid" role="radiogroup" aria-label="Uygulama teması">
              {THEME_OPTIONS.map((theme) => (
                <button
                  key={theme.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.theme === theme.value}
                  data-tv-focusable="true"
                  className={`nv-theme-option ${settings.theme === theme.value ? 'active' : ''}`}
                  onClick={() => onChange({ theme: theme.value })}
                >
                  <span className="nv-theme-swatch" style={{ background: theme.swatch }} />
                  <span>{theme.label}</span>
                  {settings.theme === theme.value ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          </section>

          <section className="nv-card nv-opt-card" aria-label="Sol Menü Odak Kilidi">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <Lock size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                Sol Menü Odak Kilidi
              </div>
              <span className="nv-opt-status">{settings.menuLockEnabled ? 'Açık' : 'Kapalı'}</span>
              <Switch
                on={settings.menuLockEnabled}
                label="Sol Menü Odak Kilidi"
                onToggle={() => onChange({ menuLockEnabled: !settings.menuLockEnabled })}
              />
            </div>
          </section>

          <Row icon={<Monitor size={17} />} title="Splash">
            {SPLASH_OPTIONS.map((opt) => (
              <button
                key={opt.ms}
                type="button"
                data-tv-focusable="true"
                className={`nv-tab ${settings.splashDurationMs === opt.ms ? 'active' : ''}`}
                style={{ padding: '8px 12px', fontSize: 12 }}
                onClick={() => onChange({ splashDurationMs: opt.ms })}
              >
                {opt.label}
              </button>
            ))}
          </Row>
        </div>
      ) : null}

      {activeTab === 'player' ? (
        <div className="nv-stack">
          <section className="nv-card nv-opt-card" aria-label="Varsayılan Video Kalitesi">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <SlidersHorizontal size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                Varsayılan Video Kalitesi
              </div>
              <span className="nv-opt-status">{qualityLabel(settings.preferredQuality)}</span>
            </div>
            <div className="nv-choice-row">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  data-tv-focusable="true"
                  className={`nv-tab ${settings.preferredQuality === q.value ? 'active' : ''}`}
                  onClick={() => onChange({ preferredQuality: q.value })}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </section>

          <section className="nv-card nv-opt-card" aria-label="İndirme Biçimi">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <Download size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                İndirme Biçimi
              </div>
              <span className="nv-opt-status">
                {DOWNLOAD_OPTIONS.find((fmt) => fmt.value === settings.downloadFormat)?.label ??
                  settings.downloadFormat.toUpperCase()}
              </span>
            </div>
            <div className="nv-choice-row">
              {DOWNLOAD_OPTIONS.map((fmt) => (
                <button
                  key={fmt.value}
                  type="button"
                  data-tv-focusable="true"
                  className={`nv-tab ${settings.downloadFormat === fmt.value ? 'active' : ''}`}
                  onClick={() => selectDownloadFormat(fmt.value)}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </section>

          <Row icon={<MonitorPlay size={17} />} title="Örnek medya">
            <Switch
              on={settings.showDemoItems}
              label="Örnek medya"
              onToggle={() => onChange({ showDemoItems: !settings.showDemoItems })}
            />
          </Row>
          <Row icon={<Monitor size={17} />} title="Tam ekran">
            <Switch
              on={settings.tvAutoFullscreenEnabled}
              label="Tam ekran"
              onToggle={() => onChange({ tvAutoFullscreenEnabled: !settings.tvAutoFullscreenEnabled })}
            />
          </Row>
          <Row icon={<SlidersHorizontal size={17} />} title="Devam et">
            <Switch
              on={settings.resumePlayback}
              label="Devam et"
              onToggle={() => onChange({ resumePlayback: !settings.resumePlayback })}
            />
          </Row>
          <Row icon={<Sparkles size={17} />} title="Otomatik geç">
            <Switch
              on={settings.nonStopEnabled}
              label="Otomatik geç"
              onToggle={() => onChange({ nonStopEnabled: !settings.nonStopEnabled })}
            />
          </Row>
        </div>
      ) : null}

      {activeTab === 'assistant' ? (
        <section className="nv-card nv-assist-card" aria-label="ASİSTANIM">
          <header className="nv-assist-head">
            <span className="nv-assist-orb" aria-hidden="true">
              <Sparkles size={19} />
            </span>
            <div>
              <div className="nv-assist-title">ASİSTANIM</div>
              <div className="nv-assist-meta">Türkçe</div>
            </div>
          </header>

          <div className="nv-opt-block" aria-label="Asistan Seslenme Kelimesi">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <Mic size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                Asistan Seslenme Kelimesi
              </div>
              <span className="nv-opt-status">
                {settings.wakeWordEnabled ? `Aktif: "${activeWakeWord}"` : 'Kapalı'}
              </span>
              <Switch
                on={settings.wakeWordEnabled}
                label="Uyandırma"
                onToggle={() => onChange({ wakeWordEnabled: !settings.wakeWordEnabled })}
              />
            </div>
            <div className="nv-choice-row">
              {WAKE_WORD_PRESETS.map((preset) => {
                const isActive =
                  activeWakeWord.toLocaleLowerCase('tr-TR') === preset.toLocaleLowerCase('tr-TR');
                return (
                  <button
                    key={preset}
                    type="button"
                    data-tv-focusable="true"
                    className={`nv-tab ${isActive ? 'active' : ''}`}
                    onClick={() => applyWakeWord(preset)}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <form className="nv-wake-form" onSubmit={handleSaveWakeWord}>
              <input
                type="text"
                data-tv-focusable="true"
                className="nv-input"
                value={wakeDraft}
                maxLength={24}
                onChange={(e) => setWakeDraft(e.target.value)}
                placeholder="Seslenme kelimesi"
                aria-label="Asistan seslenme kelimesi"
              />
              <button type="submit" data-tv-focusable="true" className="nv-btn nv-btn-primary">
                <Check size={15} /> {wakeSavedNotice ? 'Kaydedildi' : 'Kaydet'}
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                className="nv-btn"
                title={`Varsayılan: ${DEFAULT_WAKE_WORD}`}
                onClick={() => applyWakeWord(DEFAULT_WAKE_WORD)}
              >
                <RotateCcw size={15} /> Varsayılan
              </button>
            </form>
          </div>

          <div className="nv-opt-block" aria-label="Asistan Ses Sentezi Tarzı">
            <div className="nv-opt-head">
              <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
                <MessageCircleHeart size={17} />
              </span>
              <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
                Asistan Ses Sentezi Tarzı
              </div>
            </div>
            <div className="nv-choice-row">
              {VOICE_STYLES.map((style) => (
                <button
                  key={style.key}
                  type="button"
                  data-tv-focusable="true"
                  className={`nv-tab ${settings.voiceStyle === style.key ? 'active' : ''}`}
                  onClick={() => onChange({ voiceStyle: style.key })}
                >
                  {style.label}
                </button>
              ))}
            </div>
          </div>

          <div className="nv-assist-toggles">
            <Row icon={<Volume2 size={17} />} title="Sesli yanıt">
              <Switch
                on={settings.speakReplies}
                label="Sesli yanıt"
                onToggle={() => onChange({ speakReplies: !settings.speakReplies })}
              />
            </Row>
            <Row icon={<Sparkles size={17} />} title="Yazılı giriş">
              <Switch
                on={settings.assistantWindowEnabled}
                label="Yazılı giriş"
                onToggle={() =>
                  onChange({ assistantWindowEnabled: !settings.assistantWindowEnabled })
                }
              />
            </Row>
          </div>
        </section>
      ) : null}

      {activeTab === 'extensions' ? (
        <section className="nv-card nv-opt-card" aria-label="Chrome uzantıları">
          <div className="nv-opt-head">
            <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
              <Puzzle size={17} />
            </span>
            <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
              Chrome uzantıları
            </div>
            <span className="nv-opt-status">
              {!chromeExtensionStatus.supported
                ? 'Bu platformda desteklenmiyor'
                : chromeExtensionStatus.enabled
                  ? 'Etkin'
                  : chromeExtensionStatus.installed
                    ? 'Kapalı'
                    : 'Uzantı eklenmedi'}
            </span>
            <Switch
              on={chromeExtensionStatus.enabled}
              label="Chrome uzantılarını etkinleştir"
              disabled={
                !chromeExtensionStatus.supported ||
                !chromeExtensionStatus.installed ||
                chromeExtensionBusy
              }
              onToggle={() =>
                void runChromeExtensionAction(
                  (bridge) =>
                    bridge.setChromeExtensionEnabled(!chromeExtensionStatus.enabled),
                  () =>
                    Promise.resolve(
                      setNativeYoutubeTvExtensionEnabled(!chromeExtensionStatus.enabled)
                    )
                )
              }
            />
          </div>
          <p style={{ color: 'var(--nv-muted)', margin: '12px 0 0' }}>
            {nativeExtensionSupported
              ? 'Youtube TV On PC uzantısı Android uygulamasına güvenli biçimde yüklenir ve yalnızca uygulama içindeki YouTube TV sayfasında çalışır.'
              : 'Youtube TV On PC uzantısını uygulamaya yükleyebilir veya masaüstünde bir Manifest V3 klasörü seçebilirsiniz. Uzantı yalnızca YouTube TV sayfasında çalışır; izinleri doğrulanır.'}
          </p>
          {!chromeExtensionStatus.supported ? (
            <p style={{ color: 'var(--nv-muted)', margin: '8px 0 0' }}>
              Chrome uzantıları Electron masaüstü sürümünde kullanılabilir; Android WebView ve tarayıcı önizlemesi
              uzantı yüklemeyi desteklemez.
            </p>
          ) : (
            <div className="nv-row" style={{ justifyContent: 'flex-start', marginTop: 14 }}>
              {!chromeExtensionStatus.installed ? (
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn nv-btn-primary"
                  disabled={chromeExtensionBusy}
                  onClick={() =>
                    void runChromeExtensionAction(
                      (bridge) => bridge.installYoutubeTvExtension(),
                      installNativeYoutubeTvExtension
                    )
                  }
                >
                  <Plus size={15} /> Youtube TV On PC'yi yükle
                </button>
              ) : null}
              {desktopExtensionBridge ? (
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn"
                  disabled={chromeExtensionBusy}
                  onClick={() =>
                    void runChromeExtensionAction((bridge) => bridge.chooseChromeExtension())
                  }
                >
                  <Plus size={15} /> Uzantı klasörü ekle
                </button>
              ) : null}
              {chromeExtensionStatus.installed ? (
                <button
                  type="button"
                  data-tv-focusable="true"
                  className="nv-btn"
                  disabled={chromeExtensionBusy}
                  onClick={() =>
                    void runChromeExtensionAction(
                      (bridge) => bridge.removeChromeExtension(),
                      () => Promise.resolve(removeNativeYoutubeTvExtension())
                    )
                  }
                >
                  <Trash2 size={15} /> Kaldır
                </button>
              ) : null}
            </div>
          )}
          {chromeExtensionStatus.installed &&
          chromeExtensionStatus.name !== 'Youtube TV On PC' ? (
            <p style={{ color: 'var(--nv-muted)', margin: '8px 0 0' }}>
              Uygulama aynı anda tek bir uzantı yönetir. Youtube TV On PC'ye geçmek için önce mevcut uzantıyı kaldırın.
            </p>
          ) : null}
          {nativeExtensionSupported && chromeExtensionStatus.enabled ? (
            <p style={{ color: 'var(--nv-muted)', margin: '8px 0 0' }}>
              Bu uzantı Android’de uygulama içindeki YouTube TV sayfasına uygulanır. Etkinleştirdikten sonra
              YouTube düğmesini kullanın; harici YouTube uygulaması uzantı alamaz.
            </p>
          ) : null}
          {chromeExtensionStatus.name ? (
            <p style={{ color: 'var(--nv-muted)', margin: '12px 0 0' }}>
              {chromeExtensionStatus.name} · v{chromeExtensionStatus.version}
            </p>
          ) : null}
          {chromeExtensionError || chromeExtensionStatus.error ? (
            <p role="alert" style={{ color: 'var(--nv-accent-light)', margin: '10px 0 0' }}>
              {chromeExtensionError ?? chromeExtensionStatus.error}
            </p>
          ) : null}
        </section>
      ) : null}

      {activeTab === 'extensions' ? (
        <section className="nv-card nv-opt-card" aria-label="Ek Chrome uzantıları">
          <div className="nv-opt-head">
            <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
              <Globe size={17} />
            </span>
            <div className="nv-setting-title" style={{ flex: 1, minWidth: 0 }}>
              Ek Chrome uzantıları
            </div>
          </div>
          <p style={{ color: 'var(--nv-muted)', margin: '12px 0 0' }}>
            Belirtilen uzantılar Google’ın resmi dağıtım sunucusundan indirilir ve paket imzaları
            doğrulanır. Kurulumdan sonra her uzantıyı ayrı ayrı etkinleştirebilir ve izinlerini
            inceleyebilirsiniz.
          </p>
          {nativeInjectedExtensionSupported ? (
            <p style={{ color: 'var(--nv-muted)', margin: '8px 0 0' }}>
              Android’de bu üç uzantı ilk açılışta otomatik yüklenir. Adblock for YouTube için
              bilinen YouTube reklam istekleri uygulama içinde engellenir ve reklam yerleşimleri
              temizlenir; Chrome arka plan servisleri WebView’de çalışmaz.
            </p>
          ) : !desktopExtensionBridge ? (
            <p style={{ color: 'var(--nv-muted)', margin: '8px 0 0' }}>
              Genel Chrome uzantıları yalnızca Electron masaüstü sürümünde çalışır. Android WebView
              ve tarayıcı önizlemesi uzantı çalışma ortamı sağlamaz.
            </p>
          ) : null}
          <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            {CHROME_STORE_EXTENSION_CATALOG.map((extension) => {
              const status = storeExtensionStatuses.find((item) => item.id === extension.id);
              const busy = storeExtensionBusyId === extension.id || Boolean(status?.busy);
              return (
                <div className="nv-setting-row" key={extension.id} style={{ alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', gap: 13, alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
                    <span
                      className="nv-stat-ico"
                      aria-hidden="true"
                      style={{ width: 38, height: 38, flexBasis: 38, flexShrink: 0 }}
                    >
                      <Puzzle size={16} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="nv-setting-title">{extension.name}</div>
                      <div style={{ color: 'var(--nv-muted)', marginTop: 4 }}>
                        {extension.description}
                        {status?.version ? ` · v${status.version}` : ''}
                      </div>
                      <div style={{ color: 'var(--nv-muted)', marginTop: 4, overflowWrap: 'anywhere' }}>
                        ID: {extension.id}
                      </div>
                      {status?.installed ? (
                        <div style={{ color: 'var(--nv-muted)', marginTop: 7, overflowWrap: 'anywhere' }}>
                          İzinler: {status.permissions.length ? status.permissions.join(', ') : 'bildirilmedi'}
                          <br />
                          Site erişimi:{' '}
                          {status.hostPermissions.length
                            ? status.hostPermissions.join(', ')
                            : 'host izni bildirilmedi'}
                        </div>
                      ) : null}
                      {status?.error ? (
                        <div role="alert" style={{ color: 'var(--nv-accent-light)', marginTop: 7 }}>
                          {status.error}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {desktopExtensionBridge || nativeInjectedExtensionSupported ? (
                    <div className="nv-row" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      {status?.installed ? (
                        <>
                          <Switch
                            on={status.enabled}
                            label={`${extension.name} uzantısını etkinleştir`}
                            disabled={Boolean(storeExtensionBusyId) || busy}
                            onToggle={() =>
                              void runStoreExtensionAction(
                                extension.id,
                                (bridge) =>
                                  bridge.setChromeStoreExtensionEnabled(
                                    extension.id,
                                    !status.enabled
                                  ),
                                () =>
                                  Promise.resolve(
                                    setNativeInjectedChromeExtensionEnabled(
                                      extension.id,
                                      !status.enabled
                                    )
                                  )
                              )
                            }
                          />
                          <button
                            type="button"
                            data-tv-focusable="true"
                            className="nv-btn"
                            disabled={Boolean(storeExtensionBusyId) || busy}
                            onClick={() =>
                              void runStoreExtensionAction(
                                extension.id,
                                (bridge) => bridge.removeChromeStoreExtension(extension.id),
                                () =>
                                  Promise.resolve(
                                    removeNativeInjectedChromeExtension(extension.id)
                                  )
                              )
                            }
                          >
                            <Trash2 size={15} /> Kaldır
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-tv-focusable="true"
                          className="nv-btn nv-btn-primary"
                          disabled={Boolean(storeExtensionBusyId) || busy}
                          onClick={() =>
                            void runStoreExtensionAction(
                              extension.id,
                              (bridge) => bridge.installChromeStoreExtension(extension.id),
                              () => installNativeInjectedChromeExtension(extension.id)
                            )
                          }
                        >
                          <Download size={15} /> {busy ? 'Yükleniyor…' : 'Yükle'}
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          {storeExtensionError ? (
            <p role="alert" style={{ color: 'var(--nv-accent-light)', margin: '10px 0 0' }}>
              {storeExtensionError}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
