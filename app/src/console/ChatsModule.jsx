import React, { useState } from 'react';
import './ChatsModule.css';

function bubbleClass(line) {
  if (line.stream === 'stderr') return 'is-err';
  if (line.text && line.text.startsWith('You: ')) return 'is-user';
  return 'is-ai';
}

function RunEntry({ entry, onDelete }) {
  const [open, setOpen] = useState(false);
  const lines = entry.lines || [];
  return (
    <div className="oc-chats-entry">
      <div className="oc-chats-entry-head" onClick={() => setOpen(o => !o)}>
        <span className="oc-chats-slug">{entry.slug}</span>
        <span className="oc-chats-ts">{new Date(entry.timestamp).toLocaleString()}</span>
        <button
          className="oc-chats-delete"
          title="Delete"
          onClick={e => { e.stopPropagation(); onDelete(entry.key); }}
        >x</button>
        <span className="oc-chats-chevron">{open ? '-' : '+'}</span>
      </div>
      {open && (
        <div className="oc-chats-log oc-chats-live-bubbles">
          {lines.map((l, i) => (
            <div key={i} className={'oc-chats-bubble ' + bubbleClass(l)}>{l.text}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ChatsModule({ chatLogs = [], logs = [] }) {
  const [entries, setEntries] = useState(chatLogs);

  function handleDelete(key) {
    setEntries(prev => {
      const next = prev.filter(e => e.key !== key);
      localStorage.setItem('aal.chatLogs', JSON.stringify(next));
      localStorage.removeItem(key);
      return next;
    });
  }

  return (
    <div className="oc-chats">
      <div className="oc-chats-hint">AGENT THREADS - saved on run completion</div>
      {logs.length > 0 && (
        <div className="oc-chats-live">
          <div className="oc-chats-live-label">LIVE</div>
          <div className="oc-chats-live-bubbles">
            {logs.slice(-20).map((l, i) => (
              <div key={i} className={'oc-chats-bubble ' + bubbleClass(l)}>{l.text}</div>
            ))}
          </div>
        </div>
      )}
      {entries.length === 0 && logs.length === 0 && (
        <div className="oc-chats-empty">No run history yet. Completed runs appear here.</div>
      )}
      {entries.map(entry => (
        <RunEntry key={entry.key} entry={entry} onDelete={handleDelete} />
      ))}
    </div>
  );
}
