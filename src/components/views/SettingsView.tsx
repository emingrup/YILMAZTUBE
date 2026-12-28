import type { ReactNode } from 'react';
import {
  BellRing,
  Globe,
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

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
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
  { key: 'turkce_kadin', label: 'Türkçe' },
  { key: 'yabanci_narin', label: 'Narin' },
];
const SPLASH_OPTIONS: Array<{ ms: number; label: string }> = [
  { ms: 0, label: 'Kapalı' },
  { ms: 1000, label: '1 sn' },
  { ms: 2000, label: '2 sn' },
  { ms: 3000, label: '3 sn' },
  { ms: 5000, label: '5 sn' },
];

const TAB_ICONS: Record<SettingsTab, ReactNode> = {
  general: <SlidersHorizontal size={15} />,
  player: <MonitorPlay size={15} />,
  assistant: <Sparkles size={15} />,
};

export function SettingsView({ settings, activeTab, onSelectTab, onChange }: SettingsViewProps) {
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
          <Row icon={<MonitorPlay size={17} />} title="Kalite">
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
          <div className="nv-stack">
            <Row icon={<Volume2 size={17} />} title="Sesli yanıt">
              <Switch
                on={settings.speakReplies}
                label="Sesli yanıt"
                onToggle={() => onChange({ speakReplies: !settings.speakReplies })}
              />
            </Row>
            <Row icon={<BellRing size={17} />} title="Uyandırma">
              <Switch
                on={settings.wakeWordEnabled}
                label="Uyandırma"
                onToggle={() => onChange({ wakeWordEnabled: !settings.wakeWordEnabled })}
              />
            </Row>
            <Row icon={<Mic size={17} />} title="Kelime">
              <input
                data-tv-focusable="true"
                className="nv-input"
                style={{ width: 170 }}
                value={settings.wakeWord}
                maxLength={24}
                disabled={!settings.wakeWordEnabled}
                onChange={(e) => onChange({ wakeWord: e.target.value })}
                aria-label="Uyandırma kelimesi"
              />
            </Row>
            <Row icon={<Mic size={17} />} title="Ses">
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
    </div>
  );
}
