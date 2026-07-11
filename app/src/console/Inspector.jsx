import React from 'react';
import { AG, DEFAULT_LOG_TAIL } from './consoleData.js';
import { logTailFromLogs } from '../viewmodel/console.js';
import './Inspector.css';

export default function Inspector({ agentId, logs }) {
  const ag = AG[agentId] || AG.build;
  const tail = (logs && logs.length)
    ? logTailFromLogs(logs.map(l => l.text), 5)
    : DEFAULT_LOG_TAIL;
  return (
    <aside className="oc-inspector">
      <div className="oc-insp-header">
        <div className="oc-insp-kicker" style={{ color: ag.color }}>{ag.kicker}</div>
        <div className="oc-insp-name">{ag.name}</div>
        <div className="oc-insp-meta">
          <span className="oc-insp-provider" style={{ color: ag.color }}>{ag.provider}</span>
          <span className="oc-insp-status" style={{ color: ag.color }}>{'●'} {ag.status}</span>
        </div>
      </div>
      <div className="oc-insp-body">
        <section>
          <div className="oc-insp-label">ROLE</div>
          <div className="oc-insp-role">{ag.role}</div>
        </section>
        <section>
          <div className="oc-insp-label">WRITE SCOPE</div>
          <div className="oc-insp-code oc-insp-code-write">{ag.write}</div>
        </section>
        <section>
          <div className="oc-insp-label">READ SCOPE</div>
          <div className="oc-insp-code oc-insp-code-read">{ag.read}</div>
        </section>
        <section>
          <div className="oc-insp-label">LIVE LOG</div>
          <div className="oc-insp-log">
            {tail.map((ln, i) => (
              <div key={i} className="oc-insp-log-line" style={{ color: ln.color }}>{ln.text}</div>
            ))}
          </div>
        </section>
        <section className="oc-insp-envelope">
          <div className="oc-insp-label">HANDOVER ENVELOPE {'·'} ADR-003</div>
          <div className="oc-insp-filename">PHASE-03-INPUT-TO-BUILD-2026-06-20T17-06-54Z.md</div>
          <div className="oc-insp-chips">
            <span className="oc-insp-chip oc-insp-chip-schema">schema {'✓'}</span>
            <span className="oc-insp-chip oc-insp-chip-yaml">yaml {'✓'}</span>
          </div>
        </section>
      </div>
    </aside>
  );
}
