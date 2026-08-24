import React from 'react';
import { AG } from './consoleData.js';
import { logTailFromLogs, agentLiveStatus } from '../viewmodel/console.js';
import './Inspector.css';

const STATUS_DOT = String.fromCharCode(0x25CF);

export default function Inspector({ agentId, logs, idx, running }) {
  const ag = AG[agentId] || AG.build;
  const status = agentLiveStatus(agentId, idx, running);
  const tail = (logs && logs.length)
    ? logTailFromLogs(logs.map(l => l.text), 200)
    : null;
  return (
    <aside className="oc-inspector">
      <div className="oc-insp-header">
        <div className="oc-insp-header-row">
          <span className="oc-insp-kicker" style={{ color: ag.color }}>{ag.kicker}</span>
          <span className="oc-insp-name">{ag.name}</span>
        </div>
        <div className="oc-insp-meta">
          <span className="oc-insp-provider" style={{ color: ag.color }}>{ag.provider}</span>
          <span className="oc-insp-status" style={{ color: ag.color }}>{STATUS_DOT} {status}</span>
        </div>
        <div className="oc-insp-scopes">
          <span className="oc-insp-scope-chip oc-insp-scope-write" title={'Write: ' + ag.write}>
            W: {ag.write.split('  ')[0]}
          </span>
          <span className="oc-insp-scope-chip oc-insp-scope-read" title={'Read: ' + ag.read}>
            R: {ag.read.split('  ')[0]}
          </span>
        </div>
      </div>
      <div className="oc-insp-stream">
        <div className="oc-insp-stream-label">LIVE LOG</div>
        <div className="oc-insp-log">
          {tail ? tail.map((ln, i) => (
            <div key={i} className="oc-insp-log-line" style={{ color: ln.color }}>{ln.text}</div>
          )) : (
            <div className="oc-insp-log-line oc-insp-log-empty">No run output yet</div>
          )}
        </div>
      </div>
    </aside>
  );
}
