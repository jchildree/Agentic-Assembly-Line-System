import React from 'react';
import { MODULE_TITLES } from './consoleData.js';
import { STATE_NAMES, stateColor } from '../viewmodel/console.js';
import './WorkHeader.css';

export default function WorkHeader({ module, idx, showLive, onLive }) {
  const [title, sub] = MODULE_TITLES[module] || [module, ''];
  const color = stateColor(idx);
  return (
    <div className="oc-workheader">
      <div className="oc-workheader-titles">
        <span className="oc-workheader-title">{title}</span>
        <span className="oc-workheader-sub">{sub}</span>
      </div>
      <div className="oc-workheader-spacer" />
      <div className="oc-workheader-pill">
        <span
          className="oc-workheader-pill-dot"
          style={{ background: color, boxShadow: '0 0 8px ' + color }}
        />
        <span className="oc-workheader-pill-text" style={{ color }}>
          {STATE_NAMES[idx]}
        </span>
      </div>
      {showLive && (
        <div className="oc-workheader-controls">
          <button className="oc-workheader-btn oc-workheader-btn-live" onClick={onLive}>LIVE</button>
        </div>
      )}
    </div>
  );
}
