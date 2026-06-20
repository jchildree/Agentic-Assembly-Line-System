import { useState, useEffect, useCallback, useRef } from 'react';
import './LiveRuns.css';

const TERMINAL = new Set(['OWNER_UAT', 'PHASE_COMPLETE', 'ABORTED']);

export default function LiveRuns({ backend, pollMs = 2000, onChange }) {
  const [runs, setRuns] = useState([]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [capUsd, setCapUsd] = useState('5.00');
  const timer = useRef(null);

  const list = useCallback(() => {
    backend.listHistory()
      .then(res => { setRuns(res.runs || []); setErr(null); })
      .catch(e => setErr(e.message));
  }, [backend]);

  useEffect(() => { list(); }, [list]);

  // Poll a single run until it reaches a terminal state, refreshing the list
  // each tick so the burn-down and final state are observable.
  const poll = useCallback((runId) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      backend.getRun(runId)
        .then(run => {
          list();
          if (run && TERMINAL.has(run.state)) {
            clearInterval(timer.current);
            timer.current = null;
            if (onChange) onChange();
          }
        })
        .catch(e => { setErr(e.message); clearInterval(timer.current); timer.current = null; });
    }, pollMs);
  }, [backend, list, pollMs, onChange]);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  async function handleStart() {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const out = await backend.startRun({ prompt: prompt.trim(), capUsd: parseFloat(capUsd) || 5 });
      setPrompt('');
      list();
      if (out && out.runId) poll(out.runId);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="live-runs">
      <div className="live-runs-new">
        <input
          className="live-runs-prompt"
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          placeholder="Run prompt"
          disabled={busy}
        />
        <label className="live-runs-cap">cap $
          <input type="number" value={capUsd} onChange={e => setCapUsd(e.target.value)} min="0.01" step="0.50" disabled={busy} />
        </label>
        <button className="live-runs-start" onClick={handleStart} disabled={busy}>
          {busy ? 'Starting...' : 'Start run'}
        </button>
      </div>

      {err && <p className="live-runs-err">Server error: {err}</p>}

      <ul className="live-runs-list">
        {runs.length === 0 && <li className="live-runs-empty">No runs yet.</li>}
        {runs.map(r => (
          <li key={r.runId} className="live-runs-row">
            <span className="live-runs-id">{r.runId}</span>
            <span className={`live-runs-state state-${(r.state || 'unknown').toLowerCase()}`}>
              {r.state || 'pending'}
            </span>
            {Number.isFinite(r.totalUsd) && <span className="live-runs-cost">${r.totalUsd.toFixed(2)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
