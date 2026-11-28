import React from 'react';
import './ListModule.css';

export default function ListModule({ hint, rows }) {
  return (
    <div className="oc-list">
      <div className="oc-list-hint">{hint}</div>
      {rows.map((r, i) => (
        <div className="oc-list-row" key={`${r.label}-${i}`}>
          <span className="oc-list-dot" style={{ background: r.color }} />
          <span className="oc-list-label">{r.label}</span>
          <span className="oc-list-meta">{r.meta}</span>
        </div>
      ))}
    </div>
  );
}
