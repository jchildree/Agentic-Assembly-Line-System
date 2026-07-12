import React from 'react';
import { VAULT_ZONES } from './consoleData.js';
import './MemoryModule.css';

const DOT = '·';

export default function MemoryModule() {
  return (
    <div className="oc-mem">
      <div className="oc-mem-hint">SINGLE VAULT {DOT} ACL-ENFORCED WRITE SCOPES {DOT} vault-acl.js</div>
      <div className="oc-mem-grid">
        {VAULT_ZONES.map(z => (
          <div className="oc-mem-card" key={z.path}>
            <div className="oc-mem-card-top">
              <span className="oc-mem-path" style={{ color: z.color }}>{z.path}</span>
            </div>
            <div className="oc-mem-chips">
              <span className="oc-mem-chip oc-mem-chip-write">write: {z.write}</span>
              <span className="oc-mem-chip">read: {z.read}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="oc-mem-acl">
        <div className="oc-mem-acl-title">{'⚠'} ACL AUDIT {DOT} /logs/vault-writes.jsonl</div>
        <div className="oc-mem-acl-body">
          3 illegal writes in one run halts the offending agent. Live note counts land in a later pass (see migration log).
        </div>
      </div>
    </div>
  );
}
