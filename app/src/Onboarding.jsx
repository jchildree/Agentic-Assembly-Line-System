import { useState } from 'react';
import './Onboarding.css';

export default function Onboarding({ onAuthenticated }) {
  const [state, setState] = useState('idle');

  async function handleLogin() {
    setState('logging-in');
    await window.aal.auth.login();
    setState('checking');
    const { ok } = await window.aal.auth.check();
    if (ok) {
      onAuthenticated();
    } else {
      setState('failed');
    }
  }

  async function handleCheck() {
    setState('checking');
    const { ok } = await window.aal.auth.check();
    if (ok) {
      onAuthenticated();
    } else {
      setState('failed');
    }
  }

  return (
    <div className="onboarding">
      <div className="ob-card">
        <div className="ob-logo">
          <img src="ourobores-icon.png" alt="Ourobores" className="ob-icon" />
        </div>
        <h1 className="ob-title">OUROBORES</h1>
        <p className="ob-subtitle">Agentic Assembly Line</p>

        <div className="ob-body">
          {state === 'idle' && (
            <>
              <p className="ob-desc">
                Ourobores requires an active Claude Code session to run AI agents.
              </p>
              <button className="ob-btn ob-btn-primary" onClick={handleLogin}>
                Login with Claude Code
              </button>
              <button className="ob-btn ob-btn-ghost" onClick={handleCheck}>
                Already logged in? Check again
              </button>
            </>
          )}

          {state === 'logging-in' && (
            <p className="ob-status ob-status-active">
              Opening Claude Code login... complete the browser flow, then wait.
            </p>
          )}

          {state === 'checking' && (
            <p className="ob-status ob-status-active">
              Checking authentication...
            </p>
          )}

          {state === 'failed' && (
            <>
              <p className="ob-status ob-status-fail">
                Not authenticated. Complete the login in your browser, then check again.
              </p>
              <button className="ob-btn ob-btn-primary" onClick={handleLogin}>
                Try Again
              </button>
              <button className="ob-btn ob-btn-ghost" onClick={handleCheck}>
                Check Again
              </button>
            </>
          )}
        </div>

        <p className="ob-hint">
          Need to install Claude Code?
          Run <code>npm install -g @anthropic-ai/claude-code</code> first.
        </p>
      </div>
    </div>
  );
}
