import { useState, useEffect } from 'react';
import './Settings.css';
import OrganicLoader from './OrganicLoader';
import { LOADERS } from './loaderRegistry';

export const EFFORT_LEVELS = ['Low', 'Normal', 'High', 'Thinking'];

export const EFFORT_MODELS = {
  gemini: {
    Low:      'gemini-2.0-flash',
    Normal:   'gemini-2.5-flash',
    High:     'gemini-2.5-pro',
    Thinking: 'gemini-2.5-flash+thinking',
  },
  claude: {
    Low:      'claude-haiku-4-5',
    Normal:   'claude-sonnet-4-6',
    High:     'claude-opus-4-8',
    Thinking: 'claude-opus-4-8',
  },
  openai: {
    Low:      'gpt-4o-mini',
    Normal:   'gpt-4o-mini',
    High:     'gpt-4o',
    Thinking: 'o3-mini',
  },
};

export const DEFAULT_AI_SETTINGS = {
  inputAI: { provider: 'gemini', effort: 'Normal', costCap: 1.00, timeoutSec: 120, maxRetries: 2 },
  buildAI: { provider: 'claude', effort: 'Normal', costCap: 3.00, timeoutSec: 300, maxRetries: 3 },
  qaAI:    { provider: 'openai', effort: 'Normal', costCap: 1.00, timeoutSec: 120, maxRetries: 2 },
};

const AI_STORAGE_KEY = 'aal.aiSettings';

export function loadAISettings() {
  try {
    const saved = localStorage.getItem(AI_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        inputAI: { ...DEFAULT_AI_SETTINGS.inputAI, ...parsed.inputAI },
        buildAI: { ...DEFAULT_AI_SETTINGS.buildAI, ...parsed.buildAI },
        qaAI:    { ...DEFAULT_AI_SETTINGS.qaAI,    ...parsed.qaAI    },
      };
    }
  } catch {}
  return {
    inputAI: { ...DEFAULT_AI_SETTINGS.inputAI },
    buildAI: { ...DEFAULT_AI_SETTINGS.buildAI },
    qaAI:    { ...DEFAULT_AI_SETTINGS.qaAI    },
  };
}

export function saveAISettings(settings) {
  localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(settings));
}

export default function Settings({ onClose, theme, accent, onThemeChange, onAccentChange, loaderId, onLoaderChange }) {
  const [activeTab, setActiveTab] = useState('api-keys');

  return (
    <div className="settings-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="settings-modal">
        <div className="settings-header">
          <span className="settings-title">Settings</span>
          <button className="settings-close" onClick={onClose}>x</button>
        </div>

        <div className="settings-tabs">
          {['api-keys', 'ai', 'appearance', 'loaders'].map(tab => (
            <button
              key={tab}
              className={`settings-tab${activeTab === tab ? ' settings-tab-active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'api-keys' ? 'API Keys'
                : tab === 'ai' ? 'AI Settings'
                : tab === 'appearance' ? 'Appearance'
                : 'Loaders'}
            </button>
          ))}
        </div>

        <div className="settings-body">
          {activeTab === 'api-keys'   && <ApiKeysTab />}
          {activeTab === 'ai'         && <AISettingsTab />}
          {activeTab === 'appearance' && (
            <AppearanceTab
              theme={theme}
              accent={accent}
              onThemeChange={onThemeChange}
              onAccentChange={onAccentChange}
            />
          )}
          {activeTab === 'loaders' && (
            <LoadersTab loaderId={loaderId} onLoaderChange={onLoaderChange} />
          )}
        </div>
      </div>
    </div>
  );
}

function ApiKeysTab() {
  const KEYS = [
    { name: 'GEMINI_API_KEY',  label: 'Google Gemini API Key',  placeholder: 'AIza...' },
    { name: 'OPENAI_API_KEY',  label: 'OpenAI API Key',         placeholder: 'sk-...' }
  ];

  return (
    <div className="tab-section">
      {KEYS.map(({ name, label, placeholder }) => (
        <ApiKeyField key={name} name={name} label={label} placeholder={placeholder} />
      ))}
    </div>
  );
}

function ApiKeyField({ name, label, placeholder }) {
  const [value, setValue]   = useState('');
  const [hasKey, setHasKey] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    window.aal.settings.getKey(name).then(v => setHasKey(!!v));
  }, [name]);

  async function handleSave() {
    if (!value.trim()) return;
    const result = await window.aal.settings.setKey(name, value.trim());
    if (result.ok) {
      setHasKey(true);
      setValue('');
      setStatus({ ok: true, msg: 'Saved.' });
    } else {
      setStatus({ ok: false, msg: result.error || 'Save failed.' });
    }
  }

  async function handleClear() {
    await window.aal.settings.clearKey(name);
    setHasKey(false);
    setStatus(null);
  }

  return (
    <div className="key-field">
      <div className="settings-row">
        <span className="settings-label">{label}</span>
        {hasKey && <span className="key-badge">SET</span>}
      </div>
      <div className="key-input-row">
        <input
          className="field-input"
          type="password"
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder={hasKey ? 'Enter new key to replace...' : placeholder}
        />
        <button className="btn-sm btn-save" onClick={handleSave} disabled={!value.trim()}>
          Save
        </button>
        {hasKey && (
          <button className="btn-sm btn-clear" onClick={handleClear}>
            Clear
          </button>
        )}
      </div>
      {status && (
        <p className={`key-status${status.ok ? ' key-status-ok' : ' key-status-fail'}`}>
          {status.msg}
        </p>
      )}
    </div>
  );
}

const AGENT_DEFS = [
  { key: 'inputAI', label: 'Input AI',  providerLabel: 'Google Gemini' },
  { key: 'buildAI', label: 'Build AI',  providerLabel: 'Claude Code' },
  { key: 'qaAI',    label: 'QA AI',     providerLabel: 'OpenAI' },
];

function AISettingsTab() {
  const [settings, setSettings] = useState(() => loadAISettings());

  function update(agentKey, field, value) {
    const next = {
      ...settings,
      [agentKey]: { ...settings[agentKey], [field]: value },
    };
    setSettings(next);
    saveAISettings(next);
  }

  return (
    <div className="tab-section">
      {AGENT_DEFS.map(({ key, label, providerLabel }) => {
        const s = settings[key];
        const resolvedModel = EFFORT_MODELS[s.provider][s.effort];
        return (
          <div key={key} className="ai-agent-section">
            <div className="ai-agent-header">
              <span className="ai-agent-name">{label}</span>
              <span className="ai-agent-provider">{providerLabel}</span>
            </div>

            <div className="settings-row">
              <span className="settings-label">Effort</span>
              <div className="btn-group">
                {EFFORT_LEVELS.map(lvl => (
                  <button
                    key={lvl}
                    className={`btn-option${s.effort === lvl ? ' btn-option-active' : ''}`}
                    onClick={() => update(key, 'effort', lvl)}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-row">
              <span className="settings-label">Model</span>
              <span className="ai-model-display">{resolvedModel}</span>
            </div>

            <div className="settings-row">
              <span className="settings-label">Cost Cap (USD)</span>
              <input
                className="field-input field-input-sm"
                type="number"
                value={s.costCap}
                onChange={e => update(key, 'costCap', parseFloat(e.target.value) || 0)}
                min="0.01"
                step="0.50"
              />
            </div>

            <div className="settings-row">
              <span className="settings-label">Timeout (sec)</span>
              <input
                className="field-input field-input-sm"
                type="number"
                value={s.timeoutSec}
                onChange={e => update(key, 'timeoutSec', parseInt(e.target.value, 10) || 60)}
                min="30"
                step="30"
              />
            </div>

            <div className="settings-row">
              <span className="settings-label">Max Retries</span>
              <input
                className="field-input field-input-sm"
                type="number"
                value={s.maxRetries}
                onChange={e => update(key, 'maxRetries', parseInt(e.target.value, 10) || 0)}
                min="0"
                max="10"
                step="1"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AppearanceTab({ theme, accent, onThemeChange, onAccentChange }) {
  return (
    <div className="tab-section">
      <div className="settings-row">
        <span className="settings-label">Theme</span>
        <div className="btn-group">
          {['dark', 'light'].map(t => (
            <button
              key={t}
              className={`btn-option${theme === t ? ' btn-option-active' : ''}`}
              onClick={() => onThemeChange(t)}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <span className="settings-label">Accent</span>
        <div className="btn-group">
          {['green', 'amber', 'red', 'blue'].map(a => (
            <button
              key={a}
              className={`btn-option btn-accent-${a}${accent === a ? ' btn-option-active' : ''}`}
              onClick={() => onAccentChange(a)}
            >
              {a.charAt(0).toUpperCase() + a.slice(1)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function LoadersTab({ loaderId, onLoaderChange }) {
  return (
    <div className="tab-section">
      <p className="loaders-hint">Pick the loading animation used across the app.</p>
      <div className="loader-grid">
        {LOADERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`loader-tile${loaderId === id ? ' loader-tile-active' : ''}`}
            onClick={() => onLoaderChange(id)}
            title={label}
          >
            <OrganicLoader name={id} size={64} title={label} />
            <span className="loader-tile-label">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
