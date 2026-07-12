import React from 'react';
import { AG } from './consoleData.js';
import { logTailFromLogs, agentLiveStatus } from '../viewmodel/console.js';
import './Inspector.css';

const STATUS_DOT = String.fromCharCode(0x25CF);

export default function Inspector({ agentId, logs, idx, running }) {
  const ag = AG[agentId] || AG.build;
  const status = agentLiveStatus(agentId, idx, running);
  const tail = (logs && logs.length)
    ? logTailFromLogs(logs.map(l => l.text), 5)
    : null;
  return (
    <aside className="oc-inspector">
      <div className="oc-insp-header">
        <div className="oc-insp-kicker" style={{ color: ag.color }}>{ag.kicker}</div>
        <div className="oc-insp-name">{ag.name}</div>
        <div className="oc-insp-meta">
          <span className="oc-insp-provider" style={{ color: ag.color }}>{ag.provider}</span>
          <span className="oc-insp-status" style={{ color: ag.color }}>{STATUS_DOT} {status}</span>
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
            {tail ? tail.map((ln, i) => (
              <div key={i} className="oc-insp-log-line" style={{ color: ln.color }}>{ln.text}</div>
            )) : (
              <div className="oc-insp-log-line">No run output yet</div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
