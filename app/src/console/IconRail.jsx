import React from 'react';
import OuroLogo from './OuroLogo.jsx';
import { RAIL_DEF } from './consoleData.js';
import { railItems } from '../viewmodel/console.js';
import './IconRail.css';

export default function IconRail({ module, onSelectModule, onOpenSettings }) {
  const items = railItems(module, RAIL_DEF);
  return (
    <div className="oc-iconrail">
      <div className="oc-iconrail-logo">
        <OuroLogo size={44} />
      </div>
      {items.map(item => (
        <div
          key={item.id}
          className={'oc-iconrail-item' + (item.active ? ' is-active' : '')}
          onClick={() => onSelectModule(item.id)}
        >
          {item.active && <span className="oc-iconrail-bar" />}
          <div className="oc-iconrail-glyph" style={{ color: item.tint }}>{item.glyph}</div>
          <div className="oc-iconrail-label" style={{ color: item.tint }}>{item.label}</div>
        </div>
      ))}
      <div className="oc-iconrail-spacer" />
      <div className="oc-iconrail-item oc-iconrail-config" onClick={onOpenSettings}>
        <div className="oc-iconrail-glyph">{'⚙'}</div>
        <div className="oc-iconrail-label">Config</div>
      </div>
    </div>
  );
}
