import React from 'react';
import './NewProjectModal.css';

export default function NewProjectModal({
  projectSlug, capUsd, workDir, resumeId, autoAccept, running,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
  onStart, onStop, onPickFolder, onClose,
}) {
  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) onClose();
  }

  return (
    <div className="npm-overlay" onClick={handleOverlayClick}>
      <div className="npm-modal">
        <div className="npm-header">
          <span className="npm-title">NEW PROJECT</span>
          <button className="npm-close" onClick={onClose}>x</button>
        </div>
        <div className="npm-body">
          <label className="npm-label">Project Slug</label>
          <input
            className="npm-input"
            placeholder="my-project"
            value={projectSlug}
            onChange={e => setProjectSlug(e.target.value)}
            autoFocus
          />
          <label className="npm-label">Cost Cap (USD)</label>
          <input
            className="npm-input"
            placeholder="5.00"
            value={capUsd}
            onChange={e => setCapUsd(e.target.value)}
          />
          <label className="npm-label">Work Directory</label>
          <div className="npm-row">
            <input
              className="npm-input"
              placeholder="/path/to/project"
              value={workDir}
              onChange={e => setWorkDir(e.target.value)}
            />
            <button className="npm-btn-sm" onClick={onPickFolder}>Browse</button>
          </div>
          <label className="npm-label">Resume Run ID <span className="npm-optional">(optional)</span></label>
          <input
            className="npm-input"
            placeholder="run-1234567890"
            value={resumeId}
            onChange={e => setResumeId(e.target.value)}
          />
          <label className="npm-check">
            <input
              type="checkbox"
              checked={autoAccept}
              onChange={e => setAutoAccept(e.target.checked)}
            />
            Auto-accept permissions
          </label>
        </div>
        <div className="npm-footer">
          {running ? (
            <button className="npm-btn npm-btn-stop" onClick={() => { onStop(); onClose(); }}>Stop Run</button>
          ) : (
            <button
              className="npm-btn npm-btn-run"
              onClick={() => { onStart(); onClose(); }}
              disabled={!projectSlug.trim()}
            >
              Start Run
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
