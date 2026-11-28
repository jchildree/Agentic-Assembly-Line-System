import React from 'react';
import { AG } from './consoleData.js';
import './EntryBar.css';

const GLYPH_SEND = '➤';

export default function EntryBar({ agentId, value, onChange, onSend }) {
  const agent = AG[agentId] || AG.orchestrator;
  return (
    <div className="oc-entrybar">
      <span className="oc-entrybar-label">TALKING TO</span>
      <span
        className="oc-entrybar-agent"
        style={{ color: agent.color, borderColor: agent.color + '44' }}
      >
        {agent.name}
      </span>
      <input
        className="oc-entrybar-input"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') onSend(); }}
        placeholder="Message the agent, or steer the run..."
      />
      <div className="oc-entrybar-send" onClick={onSend}>{GLYPH_SEND}</div>
    </div>
  );
}
