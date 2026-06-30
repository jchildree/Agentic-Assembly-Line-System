import { useState, useEffect, useCallback, useMemo } from 'react';
import './WalletDashboard.css';
import { formatBalance, walletFromLedger } from './viewmodel/dashboard';
import { createLiveBackend, liveBackendConfigured } from './api/liveBackend';
import LiveRuns from './LiveRuns';

const API_BASE = import.meta.env.VITE_API_BASE || '';
const DEV_JWT = import.meta.env.VITE_DEV_JWT || '';

// Q9 wallet surface (desktop). Balance is derived from the SAME run-outcome
// ledger the Costs panel reads (seed credit minus total spend), so wallet and
// costs are one source of truth -- they cannot disagree. "New Run" launches the
// real orchestrator run and hands off to the Log panel for monitoring + Q&A.

const SEED_KEY = 'aal.walletSeedUsd';
const DEFAULT_SEED = 50;
const TOPUP_USD = 10;

function loadSeed() {
  const v = parseFloat(localStorage.getItem(SEED_KEY));
  return Number.isFinite(v) ? v : DEFAULT_SEED;
}

export default function WalletDashboard({ visible, projectSlug, onSlugChange, capUsd, onCapChange, running, onLaunchRun }) {
  const [seedUsd, setSeedUsd] = useState(loadSeed);
  const [entries, setEntries] = useState([]);
  const [server, setServer] = useState(null);
  const [serverErr, setServerErr] = useState(null);
  const live = liveBackendConfigured({ VITE_API_BASE: API_BASE });
  const [hasToken, setHasToken] = useState(() => !!(window.aal?.auth?.getToken?.()));
  const backend = useMemo(() => (live ? createLiveBackend({ baseUrl: API_BASE, envToken: DEV_JWT }) : null), [live]);

  const refresh = useCallback(() => {
    if (window.aal && window.aal.ledger) {
      window.aal.ledger.read().then(setEntries).catch(() => setEntries([]));
    }
    if (backend) {
      backend.getWallet()
        .then(w => { setServer(w); setServerErr(null); })
        .catch(e => { setServer(null); setServerErr(e.message); });
    }
  }, [backend]);

  // Read on open, and again whenever a run finishes -- keeps the balance in
  // lockstep with the Costs panel without a separate store.
  useEffect(() => { if (visible) refresh(); }, [visible, refresh]);
  useEffect(() => { if (!running) refresh(); }, [running, refresh]);

  useEffect(() => {
    if (!live || !window.aal?.auth?.loadToken) return;
    window.aal.auth.loadToken().then(ok => setHasToken(!!ok));
  }, [live]);

  async function handleAuth0Login() {
    const result = await window.aal.auth.auth0Login();
    if (result.ok) { setHasToken(true); refresh(); }
  }

  function handleAuth0Logout() {
    window.aal.auth.auth0Logout().then(() => {
      setHasToken(false);
      setServer(null);
      setServerErr(null);
    });
  }

  function handleTopUp() {
    const next = Math.round((seedUsd + TOPUP_USD + Number.EPSILON) * 100) / 100;
    setSeedUsd(next);
    localStorage.setItem(SEED_KEY, String(next));
  }

  if (!visible) return null;

  const { balanceUsd, spentUsd, runs } = walletFromLedger(seedUsd, entries);
  const slug = (projectSlug || '').trim();
  const canRun = !running && !!slug;

  return (
    <div className="wallet-dashboard">
      {live && (
        <div className="wallet-server">
          <span className="wallet-server-badge">LIVE</span>
          {!hasToken ? (
            <button className="wallet-auth0-btn" onClick={handleAuth0Login}>Login with Auth0</button>
          ) : (
            <>
              {server ? (
                <span className="wallet-server-bal">
                  Server wallet: {formatBalance(server.balanceUsd)} - {server.runsRemaining} runs left
                </span>
              ) : serverErr ? (
                <span className="wallet-server-err">Server unreachable: {serverErr}</span>
              ) : (
                <span className="wallet-server-bal">Connecting...</span>
              )}
              <button className="wallet-auth0-btn wallet-auth0-logout" onClick={handleAuth0Logout}>Logout</button>
            </>
          )}
        </div>
      )}

      {live && backend && hasToken && <LiveRuns backend={backend} onChange={refresh} />}

      <div className="wallet-topbar">
        <span className="wallet-balance">Wallet: {formatBalance(balanceUsd)}</span>
        <span className="wallet-runs">~{runs} runs</span>
        <button className="wallet-topup" onClick={handleTopUp}>Top up +${TOPUP_USD}</button>
      </div>

      <div className="wallet-newrun">
        <input
          className="wallet-slug-input"
          type="text"
          value={projectSlug}
          onChange={e => onSlugChange(e.target.value)}
          placeholder="Project slug"
          disabled={running}
        />
        <label className="wallet-cap">cap $
          <input
            type="number"
            value={capUsd}
            onChange={e => onCapChange(e.target.value)}
            min="0.01"
            step="0.50"
            disabled={running}
          />
        </label>
        <button className="wallet-start" onClick={onLaunchRun} disabled={!canRun}>New Run</button>
      </div>

      {!slug && <p className="wallet-hint">Enter a project slug to start a run.</p>}
      {running && <p className="wallet-hint">Run in progress -- switched to the Log tab to monitor and answer questions.</p>}

      <div className="wallet-spend">
        <span className="wallet-spend-label">Spent across {entries.length} run(s)</span>
        <span className="wallet-spend-val">{formatBalance(spentUsd)}</span>
      </div>
      <p className="wallet-sync-note">
        Balance = ${seedUsd.toFixed(2)} credit minus ledger spend -- the same ledger the Costs tab shows.
      </p>
    </div>
  );
}
