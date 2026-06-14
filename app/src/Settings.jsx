import { useState, useEffect } from 'react';
import './Settings.css';

export default function Settings({ onClose, theme, accent, onThemeChange, onAccentChange }) {
  const [activeTab, setActiveTab] = useState('api-keys');

  return (
    <div className="settings-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="settings-modal">
        <div className="settings-header">
          <span className="settings-title">Settings</span>
          <button className="settings-close" onClick={onClose}>x</button>
        </div>

        <div className="settings-tabs">
          {['api-keys', 'ai', 'appearance'].map(tab => (
            <button
              key={tab}
              className={`settings-tab${activeTab === tab ? ' settings-tab-active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'api-keys' ? 'API Keys' : tab === 'ai' ? 'AI Settings' : 'Appearance'}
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

function AISettingsTab() {
  return <div className="tab-section"><p className="settings-placeholder">AI Settings - coming soon</p></div>;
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
