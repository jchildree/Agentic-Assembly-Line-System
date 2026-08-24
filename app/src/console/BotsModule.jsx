import React, { useState } from 'react';
import { BOT_CARDS } from './consoleData.js';
import { botCards, costStats } from '../viewmodel/console.js';
import './BotsModule.css';

const SEP = ' - ';

export default function BotsModule({ idx, running, entries = [] }) {
  const [selectedLane, setSelectedLane] = useState(null);
  const { laneTotals } = costStats(entries);
  const cards = botCards(BOT_CARDS, idx, running, laneTotals);
  const selected = selectedLane ? cards.find(c => c.lane === selectedLane) : null;

  return (
    <div className="oc-bots">
      <div className="oc-bots-hint">MULTI-PROVIDER FEDERATION{SEP}ADR-001{SEP}ONE LANE, ONE PROVIDER</div>
      <div className="oc-bots-grid">
        {cards.map(b => (
          <div
            className={'oc-bots-card' + (selectedLane === b.lane ? ' is-selected' : '')}
            key={b.lane}
            style={{ borderColor: selectedLane === b.lane ? b.color : b.border }}
            onClick={() => setSelectedLane(prev => prev === b.lane ? null : b.lane)}
          >
            <div className="oc-bots-card-top">
              <span className="oc-bots-lane" style={{ color: b.color }}>{b.lane}</span>
              <span
                className="oc-bots-pill"
                style={{ background: b.pillBg, color: b.color, border: '1px solid ' + b.border }}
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

      {selected && (
        <div className="oc-bots-detail" style={{ borderColor: selected.border }}>
          <div className="oc-bots-detail-head" style={{ color: selected.color }}>
            {selected.lane}{SEP}DETAIL
          </div>
          <div className="oc-bots-detail-grid">
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Provider</span>
              <span className="oc-bots-detail-val">{selected.name}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Model</span>
              <span className="oc-bots-detail-val">{selected.model}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Status</span>
              <span className="oc-bots-detail-val" style={{ color: selected.color }}>{selected.status}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Input rate / MTok</span>
              <span className="oc-bots-detail-val">{selected.rin}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Output rate / MTok</span>
              <span className="oc-bots-detail-val">{selected.rout}</span>
            </div>
            <div className="oc-bots-detail-item">
              <span className="oc-bots-detail-label">Run cost</span>
              <span className="oc-bots-detail-val" style={{ color: selected.color }}>{selected.cost}</span>
            </div>
          </div>
          {entries.length === 0 && (
            <div className="oc-bots-detail-empty">No ledger data yet. Cost detail populates after first invocation.</div>
          )}
        </div>
      )}
    </div>
  );
}
