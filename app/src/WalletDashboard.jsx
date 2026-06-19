import { useState, useEffect, useMemo, useRef } from 'react';
import './WalletDashboard.css';
import { createMockBackend } from './api/mockBackend';
import { createBackendClient } from './api/backendClient';
import { formatBalance, runsRemaining, phaseBar, burnDown } from './viewmodel/dashboard';

// Q9 web-surface dashboard. Wired to the tested backend client + view-model,
// backed by an in-process MOCK backend (injected fetch) so the live phase bar,
// burn-down, cap-pause/Resume, and Top up are exercisable without a server.

const PHASE_LABELS = ['Input', 'Build', 'QA', 'UAT'];

export default function WalletDashboard({ visible }) {
  const client = useMemo(() => {
    const backend = createMockBackend();
    return createBackendClient({ fetch: backend.fetch, baseUrl: 'http://mock', getToken: () => 'mock-jwt' });
  }, []);

  const [wallet, setWallet] = useState({ balanceUsd: 0, avgRunCostUsd: 0 });
  const [prompt, setPrompt] = useState('build me a maze game');
  const [capUsd, setCapUsd] = useState('5.00');
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);

  async function refreshWallet() {
    setWallet(await client.getWallet());
  }

  useEffect(() => {
    if (visible) refreshWallet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Poll the active run while it is running and not paused; each poll advances
  // the mock pipeline one phase, so the bar and burn-down move on screen.
  const runId = run && run.runId;
  const polling = run && run.running && !run.paused && run.state !== 'OWNER_UAT';
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(async () => {
      const next = await client.getRun(runId);
      setRun(next);
      refreshWallet();
    }, 700);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, polling]);

  async function handleStart() {
    setBusy(true);
    const cap = parseFloat(capUsd) || 5;
    const { runId: id } = await client.startRun({ prompt, capUsd: cap });
    // Optimistic initial view (Input phase); polling advances it from here.
    setRun({ runId: id, state: 'INPUT_RUNNING', spentUsd: 0, capUsd: cap, paused: false, running: true, artifacts: [] });
    await refreshWallet();
    setBusy(false);
  }

  async function handleResume() {
    if (!run) return;
    await client.resumeRun(run.runId);
    const next = await client.getRun(run.runId);
    setRun(next);
    refreshWallet();
  }

  async function handleTopUp() {
    await client.createTopUp({ amountUsd: 10 });
    refreshWallet();
  }

  if (!visible) return null;

  const runs = runsRemaining({ balanceUsd: wallet.balanceUsd, avgRunCostUsd: wallet.avgRunCostUsd });
  const bar = run ? phaseBar(run.state) : null;
  const burn = run ? burnDown({ capUsd: run.capUsd, spentUsd: run.spentUsd }) : null;
  const done = run && run.state === 'OWNER_UAT';

  return (
    <div className="wallet-dashboard">
      <div className="wallet-topbar">
        <span className="wallet-balance">Wallet: {formatBalance(wallet.balanceUsd)}</span>
        <span className="wallet-runs">~{runs} runs</span>
        <button className="wallet-topup" onClick={handleTopUp}>Top up +$10</button>
      </div>

      <div className="wallet-newrun">
        <input
          className="wallet-prompt"
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          placeholder="Describe a run..."
        />
        <label className="wallet-cap">cap $
          <input type="number" value={capUsd} onChange={e => setCapUsd(e.target.value)} min="0.5" step="0.5" />
        </label>
        <button className="wallet-start" onClick={handleStart} disabled={busy}>New Run</button>
      </div>
      <p className="wallet-hint">Tip: set a cap below ~$3 to trigger a pause and see the Resume button.</p>

      {run && (
        <div className="wallet-runview">
          <div className="wallet-phasebar">
            {PHASE_LABELS.map((label, i) => {
              const reached = i <= bar.index;
              const active = i === bar.index && run.running && !done;
              return (
                <div key={label} className={`wallet-phase${reached ? ' reached' : ''}${active ? ' active' : ''}`}>
                  <span className="wallet-phase-dot" />{label}
                </div>
              );
            })}
            <span className="wallet-phase-state">
              {done ? 'COMPLETE' : (run.paused ? 'PAUSED' : run.state)}
            </span>
          </div>

          <div className="wallet-burndown">
            <div className="wallet-burn-track">
              <div
                className="wallet-burn-fill"
                style={{ width: Math.min(100, Math.round((burn.fraction || 0) * 100)) + '%' }}
              />
            </div>
            <span className="wallet-burn-text">
              spent {formatBalance(burn.spentUsd)} / cap {formatBalance(run.capUsd)} -- est left {formatBalance(burn.remainingUsd)}
            </span>
          </div>

          {run.paused && (
            <div className="wallet-pause">
              <span className="wallet-pause-label">Paused ({run.pauseReason})</span>
              <button className="wallet-resume" onClick={handleResume}>Resume</button>
            </div>
          )}

          {done && run.artifacts && run.artifacts.length > 0 && (
            <div className="wallet-artifacts">
              <span className="wallet-artifacts-title">Artifacts:</span>
              {run.artifacts.map(a => <span key={a} className="wallet-artifact">{a}</span>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
