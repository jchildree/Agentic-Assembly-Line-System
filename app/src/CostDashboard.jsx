import { useState, useEffect } from 'react';
import './CostDashboard.css';

// Sub-cent amounts get 4 decimals so a real-but-tiny cost is not shown as
// "$0.00" (issue #21). Cent-and-above amounts stay at 2 decimals.
function fmtUsd(n) {
  const x = Number(n);
  const v = Number.isFinite(x) ? x : 0;
  return '$' + (v !== 0 && Math.abs(v) < 0.01 ? v.toFixed(4) : v.toFixed(2));
}

export default function CostDashboard({ visible }) {
  const [entries, setEntries] = useState([]);

  useEffect(() => {
    if (!visible) return;
    window.aal.ledger.read().then(setEntries);
  }, [visible]);

  if (!visible) return null;

  const total = entries.reduce((sum, e) => sum + (e.totalUsd || 0), 0);
  const cacheSavings = entries.reduce((sum, e) => sum + (e.cacheSavingsUsd || 0), 0);
  const lanesTotal = {};
  for (const e of entries) {
    for (const [agent, usd] of Object.entries(e.lanes || {})) {
      lanesTotal[agent] = (lanesTotal[agent] || 0) + usd;
    }
  }

  return (
    <div className="cost-dashboard">
      <div className="cost-dashboard-header">
        <span className="cost-dashboard-title">Cost Dashboard</span>
        <span className="cost-dashboard-cache-savings">{fmtUsd(cacheSavings)} saved by caching</span>
        <span className="cost-dashboard-total">{fmtUsd(total)} total</span>
      </div>

      <div className="cost-lanes">
        {Object.entries(lanesTotal).map(([agent, usd]) => (
          <div key={agent} className="cost-lane">
            <span className="cost-lane-name">{agent}</span>
            <span className="cost-lane-usd">{fmtUsd(usd)}</span>
          </div>
        ))}
      </div>

      <div className="cost-history">
        {entries.length === 0 && <p className="cost-empty">No runs recorded yet.</p>}
        {entries.slice().reverse().map((e, i) => (
          <div key={i} className={`cost-row cost-outcome-${e.outcome}`}>
            <span className="cost-row-slug">{e.projectSlug}</span>
            <span className="cost-row-outcome">{e.outcome}</span>
            <span className="cost-row-usd">{fmtUsd(e.totalUsd || 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
