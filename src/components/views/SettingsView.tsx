import type { ReactNode } from 'react';
import {
  BellRing,
  Info,
  Mic,
  Monitor,
  MonitorPlay,
  SlidersHorizontal,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { PlayerSettings } from '../../lib/store';
import { qualityLabel } from '../../lib/store';
import type { SettingsTab } from '../../lib/nav';
import { SETTINGS_TITLES } from '../../lib/nav';
import type { VideoQuality, VoiceStyle } from '../../types';

interface SettingsViewProps {
  settings: PlayerSettings;
  activeTab: SettingsTab;
  wakeWordStatus: string | null;
  onSelectTab: (tab: SettingsTab) => void;
  onChange: (patch: Partial<PlayerSettings>) => void;
  onOpenAssistant: () => void;
}

interface RowProps {
  icon: ReactNode;
  title: string;
  desc: string;
  children?: ReactNode;
}

function Row({ icon, title, desc, children }: RowProps) {
  return (
    <div className="nv-setting-row">
      <div style={{ display: 'flex', gap: 13, alignItems: 'center', minWidth: 0 }}>
        <span className="nv-stat-ico" aria-hidden="true" style={{ width: 38, height: 38, flexBasis: 38 }}>
          {icon}
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="nv-setting-title">{title}</div>
          <div className="nv-setting-desc">{desc}</div>
        </div>
      </div>
      {children ? <div className="nv-row" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>{children}</div> : null}
    </div>
  );
}

function Switch({
  on,
  label,
  onToggle,
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-tv-focusable="true"
      className={`nv-switch ${on ? 'on' : ''}`}
      onClick={onToggle}
    />
  );
}

const QUALITY_OPTIONS: VideoQuality[] = ['default', 'hd1080', 'hd720', 'large'];
const VOICE_STYLES: Array<{ key: VoiceStyle; label: string }> = [
  { key: 'turkce_kadin', label: 'Türkçe kadın sesi' },
  { key: 'yabanci_narin', label: 'Yabancı narin kadın sesi' },
];

const TAB_ICONS: Record<SettingsTab, ReactNode> = {
  general: <SlidersHorizontal size={15} />,
  player: <MonitorPlay size={15} />,
  assistant: <Sparkles size={15} />,
};

export function SettingsView({
  settings,
  activeTab,
  wakeWordStatus,
  onSelectTab,
  onChange,
  onOpenAssistant,
}: SettingsViewProps) {
  return (
    <div className="nv-view">
      <div className="nv-section-head">
        <div>
          <h3 className="nv-h2">Ayarlar</h3>
          <p className="nv-sub">Tercihler cihazda saklanır; asistana sözlü olarak da değiştirebilirsiniz.</p>
        </div>
      </div>

      <div className="nv-tabs" role="tablist" aria-label="Ayar bölümleri">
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
          <Row
            icon={<Volume2 size={17} />}
            title="Sesli yanıtlar"
            desc="Asistan yanıtlarını sesli olarak okur. Kapatmak için asistana “sesli yanıtı kapat” diyebilirsiniz."
          >
            <Switch
              on={settings.speakReplies}
              label="Sesli yanıtlar"
              onToggle={() => onChange({ speakReplies: !settings.speakReplies })}
            />
          </Row>
          <Row
            icon={<BellRing size={17} />}
            title="Uyandırma kelimesi"
            desc={`“${settings.wakeWord}” dediğinizde asistan dinlemeye başlar. Tarayıcı ses tanıması gerektirir.`}
          >
            <Switch
              on={settings.wakeWordEnabled}
              label="Uyandırma kelimesi"
              onToggle={() => onChange({ wakeWordEnabled: !settings.wakeWordEnabled })}
            />
          </Row>
          <Row
            icon={<Mic size={17} />}
            title="Uyandırma kelimesi metni"
            desc="Asistana seslenmek için kullanacağınız kelime (en fazla 24 karakter)."
          >
            <input
              data-tv-focusable="true"
              className="nv-input"
              style={{ width: 190 }}
              value={settings.wakeWord}
              maxLength={24}
              disabled={!settings.wakeWordEnabled}
              onChange={(e) => onChange({ wakeWord: e.target.value })}
              aria-label="Uyandırma kelimesi"
            />
          </Row>
          <div className="nv-note">
            <Info size={17} style={{ flex: '0 0 17px', marginTop: 1 }} />
            <div>
              Durum: {wakeWordStatus || (settings.wakeWordEnabled ? 'Uyandırma kelimesi dinleniyor' : 'Uyandırma kelimesi kapalı')}.
              Kumanda mikrofon tuşu her zaman doğrudan Nova Asistan panelini açar ve uygulamaya kilitler.
            </div>
          </div>
          <div className="nv-note">
            <Monitor size={17} style={{ flex: '0 0 17px', marginTop: 1 }} />
            <div>
              Arayüz: macOS Metal siyah · TV Box D-pad uyumlu · geçişler iOS yaylanma eğrisiyle çalışır.
            </div>
          </div>
        </div>
      ) : null}

      {activeTab === 'player' ? (
        <div className="nv-stack">
          <Row
            icon={<MonitorPlay size={17} />}
            title="Örnek medya kartları"
            desc="Kitaplıkta hazır gelen tanıtım kartlarını gösterir. Gerçek oynatma için cihazdan dosya açın."
          >
            <Switch
              on={settings.showDemoItems}
              label="Örnek medya kartları"
              onToggle={() => onChange({ showDemoItems: !settings.showDemoItems })}
            />
          </Row>
          <Row
            icon={<Monitor size={17} />}
            title="TV otomatik tam ekran"
            desc="TV Box'ta uygulama açıldığında sistem çubuklarını gizler ve tam ekranda çalışır."
          >
            <Switch
              on={settings.tvAutoFullscreenEnabled}
              label="TV otomatik tam ekran"
              onToggle={() => onChange({ tvAutoFullscreenEnabled: !settings.tvAutoFullscreenEnabled })}
            />
          </Row>
          <Row
            icon={<SlidersHorizontal size={17} />}
            title="Kaldığınız yerden devam et"
            desc="Bir medyayı yeniden açtığınızda kaldığınız süreden devam etmeyi dener."
          >
            <Switch
              on={settings.resumePlayback}
              label="Kaldığınız yerden devam et"
              onToggle={() => onChange({ resumePlayback: !settings.resumePlayback })}
            />
          </Row>
          <Row
            icon={<Sparkles size={17} />}
            title="Sonraki içeriğe otomatik geç"
            desc="Oynatma bittiğinde listedeki sonraki medyayı açar."
          >
            <Switch
              on={settings.nonStopEnabled}
              label="Sonraki içeriğe otomatik geç"
              onToggle={() => onChange({ nonStopEnabled: !settings.nonStopEnabled })}
            />
          </Row>
          <Row
            icon={<MonitorPlay size={17} />}
            title="Tercih edilen kalite"
            desc="Medya açılırken önerilecek varsayılan kalite etiketi."
          >
            {QUALITY_OPTIONS.map((q) => (
              <button
                key={q}
                type="button"
                data-tv-focusable="true"
                className={`nv-tab ${settings.preferredQuality === q ? 'active' : ''}`}
                style={{ padding: '8px 12px', fontSize: 12 }}
                onClick={() => onChange({ preferredQuality: q })}
              >
                {qualityLabel(q)}
              </button>
            ))}
          </Row>
        </div>
      ) : null}

      {activeTab === 'assistant' ? (
        <div className="nv-stack">
          <Row
            icon={<Volume2 size={17} />}
            title="Sesli yanıtlar"
            desc="Asistan yanıtlarını okur. Yazılı yanıtlar her zaman panelde görünür."
          >
            <Switch
              on={settings.speakReplies}
              label="Sesli yanıtlar"
              onToggle={() => onChange({ speakReplies: !settings.speakReplies })}
            />
          </Row>
          <Row
            icon={<Mic size={17} />}
            title="Asistan ses stili"
            desc="Türkçe kadın sesi ya da narin yabancı kadın sesi kullanılır."
          >
            {VOICE_STYLES.map((style) => (
              <button
                key={style.key}
                type="button"
                data-tv-focusable="true"
                className={`nv-tab ${settings.voiceStyle === style.key ? 'active' : ''}`}
                style={{ padding: '8px 12px', fontSize: 12 }}
                onClick={() => onChange({ voiceStyle: style.key })}
              >
                {style.label}
              </button>
            ))}
          </Row>
          <Row
            icon={<Sparkles size={17} />}
            title="Yazılı sohbet penceresi"
            desc="Asistan panelinde yazı girişi ve hızlı komut butonlarını gösterir."
          >
            <Switch
              on={settings.assistantWindowEnabled}
              label="Yazılı sohbet penceresi"
              onToggle={() => onChange({ assistantWindowEnabled: !settings.assistantWindowEnabled })}
            />
          </Row>
          <div className="nv-card" style={{ padding: 20 }}>
            <div className="nv-quick-top" style={{ marginBottom: 10 }}>
              <span className="nv-stat-ico" aria-hidden="true">
                <Sparkles size={19} />
              </span>
              <div>
                <div className="nv-quick-title">Ücretsiz yerel asistan</div>
                <div className="nv-quick-sub">API anahtarı yok · internet gerektirmez · örnek komutlar</div>
              </div>
            </div>
            <div className="nv-row" style={{ gap: 8, marginBottom: 14 }}>
              {[
                'YouTube aç',
                'Kitaplığı aç',
                'Geçmişi göster',
                'Sık kullanılanları göster',
                'Kullanıcılar',
                'Ayarları aç',
                'Sesli yanıtı kapat',
                'Tamam',
              ].map((example) => (
                <span key={example} className="nv-chip">
                  {example}
                </span>
              ))}
            </div>
            <button
              type="button"
              data-tv-focusable="true"
              className="nv-btn nv-btn-primary"
              onClick={onOpenAssistant}
            >
              <Sparkles size={16} /> Asistanı Aç
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
