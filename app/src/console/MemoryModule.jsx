import React, { useState, useEffect } from 'react';
import './MemoryModule.css';

export default function MemoryModule() {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [viewing, setViewing] = useState(null);
  const [viewContent, setViewContent] = useState('');

  useEffect(() => {
    if (window.aal && window.aal.memory) {
      window.aal.memory.list().then(setEntries).catch(() => setEntries([]));
    }
  }, []);

  async function handleView(entry) {
    if (window.aal && window.aal.memory) {
      const result = await window.aal.memory.read(entry.path);
      if (result.ok) {
        setViewing(entry);
        setViewContent(result.content);
        return;
      }
    }
    if (window.aal && window.aal.shell) {
      window.aal.shell.openPath(entry.fullPath);
    }
  }

  async function handleDelete(entry) {
    if (!window.aal || !window.aal.memory) return;
    const result = await window.aal.memory.delete(entry.path);
    if (result.ok) {
      setEntries(prev => prev.filter(e => e.path !== entry.path));
    }
  }

  const filtered = entries.filter(e =>
    !query || e.path.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="oc-mem">
      <div className="oc-mem-hint">VAULT MEMORY - ACL-ENFORCED WRITE SCOPES - vault-acl.js</div>
      <input
        className="oc-mem-search"
        placeholder="Search vault paths..."
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      {filtered.length === 0 && (
        <div className="oc-mem-empty">
          {query ? 'No entries match "' + query + '"' : 'Vault is empty or not found'}
        </div>
      )}
      <div className="oc-mem-list">
        {filtered.map(entry => (
          <div key={entry.path} className="oc-mem-row">
            <span className="oc-mem-path" onClick={() => handleView(entry)} title="Click to view">
              {entry.path}
            </span>
            <span className="oc-mem-size">{(entry.size / 1024).toFixed(1)}k</span>
            <button className="oc-mem-btn-view" onClick={() => handleView(entry)}>View</button>
            <button className="oc-mem-btn-del" onClick={() => handleDelete(entry)}>x</button>
          </div>
        ))}
      </div>
      {viewing && (
        <div className="oc-mem-viewer-overlay" onClick={e => e.target === e.currentTarget && setViewing(null)}>
          <div className="oc-mem-viewer">
            <div className="oc-mem-viewer-head">
              <span className="oc-mem-viewer-path">{viewing.path}</span>
              <button className="oc-mem-viewer-close" onClick={() => setViewing(null)}>x</button>
            </div>
            <pre className="oc-mem-viewer-body">{viewContent}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
