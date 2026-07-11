import React from 'react';
import { BOT_CARDS } from './consoleData.js';
import './BotsModule.css';

const DOT = '·';

export default function BotsModule() {
  return (
    <div className="oc-bots">
      <div className="oc-bots-hint">MULTI-PROVIDER FEDERATION {DOT} ADR-001 {DOT} ONE LANE, ONE PROVIDER</div>
      <div className="oc-bots-grid">
        {BOT_CARDS.map(b => (
          <div className="oc-bots-card" key={b.lane} style={{ borderColor: b.border }}>
            <div className="oc-bots-card-top">
              <span className="oc-bots-lane" style={{ color: b.color }}>{b.lane}</span>
              <span
                className="oc-bots-pill"
                style={{ background: b.pillBg, color: b.color, border: `1px solid ${b.border}` }}
              >
                {b.status}
              </span>
            </div>
            <div className="oc-bots-name">{b.name}</div>
            <div className="oc-bots-model">{b.model}</div>
            <div className="oc-bots-divider" />
            <div className="oc-bots-row"><span>in / MTok</span><span className="oc-bots-val">{b.rin}</span></div>
            <div className="oc-bots-row"><span>out / MTok</span><span className="oc-bots-val">{b.rout}</span></div>
            <div className="oc-bots-row oc-bots-row-last"><span>run cost</span><span style={{ color: b.color }}>{b.cost}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
