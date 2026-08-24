import React from 'react';
import { walletFromLedger, formatBalance } from '../viewmodel/dashboard.js';
import { costStats, laneBars, LANE_COLORS } from '../viewmodel/console.js';
import './CostsModule.css';

const DOT = '·';
const SEED_USD = 5;

export default function CostsModule({ capUsd, entries = [], onCapChange }) {
  const wallet = walletFromLedger(SEED_USD, entries);
  const stats = costStats(entries);
  const bars = laneBars(stats.laneTotals);
  const laneNames = Object.keys(bars);

  const [editingCap, setEditingCap] = React.useState(false);
  const [capDraft, setCapDraft] = React.useState(capUsd);
  const [topping, setTopping] = React.useState(false);
  const [topupStatus, setTopupStatus] = React.useState(null);

  function commitCap() {
    const n = parseFloat(capDraft);
    if (!isNaN(n) && n > 0) onCapChange(String(n.toFixed(2)));
    setEditingCap(false);
  }

  async function handleTopUp() {
    setTopping(true);
    setTopupStatus(null);
    const result = await window.aal.wallet.topup(5);
    setTopping(false);
    if (result.ok) {
      setTopupStatus({ ok: true, msg: result.checkoutUrl ? 'Stripe checkout opened in browser.' : 'Top-up initiated.' });
    } else {
      setTopupStatus({ ok: false, msg: result.error || 'Top-up failed.' });
    }
  }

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
          onClick={handleTopUp}
          disabled={topping}
        >
          {topping ? '...' : 'Top-Up'}
        </button>
        {topupStatus && (
          <div className={'oc-costs-topup-status' + (topupStatus.ok ? ' ok' : ' fail')}>
            {topupStatus.msg}
          </div>
        )}
      </div>

      <div className="oc-costs-stats">
        <div className="oc-costs-stat oc-costs-stat-total">
          <div className="oc-costs-label">RUN TOTAL</div>
          <div className="oc-costs-stat-val oc-costs-green">${stats.totalUsd.toFixed(4)}</div>
        </div>
        <div className="oc-costs-stat">
          <div className="oc-costs-label">CAP</div>
          {editingCap ? (
            <input
              className="oc-costs-cap-input"
              value={capDraft}
              autoFocus
              onChange={e => setCapDraft(e.target.value)}
              onBlur={commitCap}
              onKeyDown={e => { if (e.key === 'Enter') commitCap(); if (e.key === 'Escape') setEditingCap(false); }}
            />
          ) : (
            <div
              className="oc-costs-stat-val oc-costs-cap-val"
              onClick={() => { setCapDraft(capUsd); setEditingCap(true); }}
              title="Click to edit cap"
            >
              ${capUsd}
            </div>
          )}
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
        }) : (
          <div className="oc-costs-hint">No spend recorded yet {DOT} lanes appear after the first agent invocation</div>
        )}
      </div>
    </div>
  );
}
