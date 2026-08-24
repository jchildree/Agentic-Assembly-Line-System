import React, { useState } from 'react';
import { fileRowsFromTree } from '../viewmodel/console.js';
import './FilesModule.css';

const FILES_HINT = 'WORK DIRECTORY - chokidar live tree - double-click to open';

export default function FilesModule({ treeEntries, treeReady, workDir }) {
  const [copied, setCopied] = useState(null);

  const rows = treeReady && treeEntries && treeEntries.length > 0
    ? fileRowsFromTree(treeEntries)
    : [{ label: workDir ? 'Indexing work directory...' : 'Pick a work directory to see the live tree', meta: '', color: '#6B6B8A', type: null, fullPath: null }];

  async function handleDoubleClick(row) {
    if (!row.fullPath || !window.aal || !window.aal.shell) return;
    if (row.type === 'dir' || row.type === 'directory') {
      window.aal.shell.showInFolder(row.fullPath);
    } else {
      window.aal.shell.openPath(row.fullPath);
    }
  }

  async function handleCopy(e, row) {
    e.stopPropagation();
    if (!row.fullPath || !window.aal || !window.aal.clipboard) return;
    await window.aal.clipboard.writeText(row.fullPath);
    setCopied(row.fullPath);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="oc-files">
      <div className="oc-files-hint">{FILES_HINT}</div>
      <div className="oc-files-list">
        {rows.map((r, i) => (
          <div
            key={(r.label || '') + '-' + i}
            className="oc-files-row"
            onDoubleClick={() => handleDoubleClick(r)}
            title={r.fullPath ? 'Double-click to open' : ''}
          >
            <span className="oc-files-dot" style={{ background: r.color }} />
            <span className="oc-files-label">{r.label}</span>
            <span className="oc-files-meta">{r.meta}</span>
            {r.fullPath && (
              <button
                className={'oc-files-copy' + (copied === r.fullPath ? ' copied' : '')}
                onClick={e => handleCopy(e, r)}
                title="Copy path"
              >
                {copied === r.fullPath ? 'OK' : 'Copy'}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
