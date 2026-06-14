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
  return <div className="tab-section"><p className="settings-placeholder">API Keys - coming soon</p></div>;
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
