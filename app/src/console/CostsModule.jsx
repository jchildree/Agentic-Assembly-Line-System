import React, { useEffect, useState } from 'react';
import { COST_LANES } from './consoleData.js';
import { walletFromLedger, formatBalance } from '../viewmodel/dashboard.js';
import './CostsModule.css';

const DOT = '·';
const SEED_USD = 5;

export default function CostsModule({ capUsd }) {
  const [wallet, setWallet] = useState(() => walletFromLedger(SEED_USD, []));

  useEffect(() => {
    let live = true;
    if (window.aal?.ledger?.read) {
      Promise.resolve(window.aal.ledger.read())
        .then(entries => { if (live) setWallet(walletFromLedger(SEED_USD, entries || [])); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, []);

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
          <div className="oc-costs-stat-val oc-costs-green">$0.0022</div>
        </div>
        <div className="oc-costs-stat">
          <div className="oc-costs-label">CAP</div>
          <div className="oc-costs-stat-val">${capUsd}</div>
        </div>
        <div className="oc-costs-stat">
          <div className="oc-costs-label">CACHE SAVED</div>
          <div className="oc-costs-stat-val oc-costs-cyan">$0.0000</div>
        </div>
      </div>

      <div className="oc-costs-lanes">
        <div className="oc-costs-label oc-costs-lanes-title">SPEND BY LANE</div>
        {COST_LANES.map(l => (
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
