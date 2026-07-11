import React, { useEffect, useState } from 'react';
import { COST_LANES } from './consoleData.js';
import { walletFromLedger, formatBalance } from '../viewmodel/dashboard.js';
import { costStats, laneBars, LANE_COLORS } from '../viewmodel/console.js';
import './CostsModule.css';

const DOT = '·';
const SEED_USD = 5;

export default function CostsModule({ capUsd, running }) {
  const [entries, setEntries] = useState([]);

  useEffect(() => {
    if (running) return undefined;
    let live = true;
    if (window.aal?.ledger?.read) {
      Promise.resolve(window.aal.ledger.read())
        .then(list => { if (live) setEntries(list || []); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, [running]);

  const wallet = walletFromLedger(SEED_USD, entries);
  const stats = costStats(entries);
  const bars = laneBars(stats.laneTotals);
  const laneNames = Object.keys(bars);

  return (
    <div className="oc-costs">
      <div className="oc-costs-hint">PER-RUN COST CAP ENFORCED BEFORE EACH AGENT INVOCATION {DOT} ADR-001</div>

      <div className="oc-costs-wallet">
        <div className="oc-costs-wallet-item">
          <div className="oc-costs-label">BALANCE</div>
          <div className="oc-costs-wallet-val">{formatBalance(wallet.balanceUsd)}</div>
        </div>
        <div className="oc-costs-wallet-item">
          <div className="oc-costs-label">RUNS REMAINING</div>
          <div className="oc-costs-wallet-val">{wallet.runs}</div>
        </div>
        <button
          type="button"
          className="oc-costs-topup"
          disabled
          title="Top-up moves here in a later pass"
        >
          Top-Up
        </button>
      </div>

      <div className="oc-costs-stats">
        <div className="oc-costs-stat oc-costs-stat-total">
          <div className="oc-costs-label">RUN TOTAL</div>
          <div className="oc-costs-stat-val oc-costs-green">${stats.totalUsd.toFixed(4)}</div>
        </div>
        <div className="oc-costs-stat">
          <div className="oc-costs-label">CAP</div>
          <div className="oc-costs-stat-val">${capUsd}</div>
        </div>
        <div className="oc-costs-stat">
          <div className="oc-costs-label">CACHE SAVED</div>
          <div className="oc-costs-stat-val oc-costs-cyan">${stats.cacheSavedUsd.toFixed(4)}</div>
        </div>
      </div>

      <div className="oc-costs-lanes">
        <div className="oc-costs-label oc-costs-lanes-title">SPEND BY LANE</div>
        {laneNames.length > 0 ? laneNames.map(lane => {
          const color = LANE_COLORS[lane] || 'var(--oc-muted)';
          return (
            <div className="oc-costs-lane" key={lane}>
              <div className="oc-costs-lane-top">
                <span className="oc-costs-lane-name">{lane}</span>
                <span style={{ color }}>${bars[lane].usd}</span>
              </div>
              <div className="oc-costs-bar-track">
                <div className="oc-costs-bar" style={{ width: bars[lane].bar, background: color }} />
              </div>
            </div>
          );
        }) : COST_LANES.map(l => (
          <div className="oc-costs-lane" key={l.name}>
            <div className="oc-costs-lane-top">
              <span className="oc-costs-lane-name">{l.name} {DOT} {l.prov}</span>
              <span style={{ color: l.color }}>${l.usd}</span>
            </div>
            <div className="oc-costs-bar-track">
              <div className="oc-costs-bar" style={{ width: l.bar, background: l.color }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
