import React, { useState } from 'react';
import './ProjectsRail.css';

export default function ProjectsRail({
  running, projectSlug, capUsd, workDir, resumeId, autoAccept,
  projectHistory, activeLabel, exitCode, pausedRunId, capPctValue,
  onStart, onStop, onResume, onPickFolder,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
}) {
  const [showForm, setShowForm] = useState(false);
  const history = (projectHistory || []).map(h => (typeof h === 'string' ? h : h.slug));

  return (
    <div className="oc-projrail">
      <div className="oc-projrail-head">
        <div className="oc-projrail-wordmark">OURO</div>
        <div className="oc-projrail-subline">Agentic Assembly Line - v1.1</div>
      </div>

      <div className="oc-projrail-sectionrow">
        <span className="oc-projrail-sectionlabel">PROJECTS</span>
        <span className="oc-projrail-plus" onClick={() => setShowForm(s => !s)}>+</span>
      </div>

      <div className="oc-projrail-list">
        {showForm && (
          <div className="oc-projrail-form">
            <input
              className="oc-projrail-input"
              placeholder="project slug"
              value={projectSlug}
              onChange={e => setProjectSlug(e.target.value)}
            />
            <input
              className="oc-projrail-input"
              placeholder="cost cap USD"
              value={capUsd}
              onChange={e => setCapUsd(e.target.value)}
            />
            <div className="oc-projrail-row">
              <input
                className="oc-projrail-input"
                placeholder="work directory"
                value={workDir}
                onChange={e => setWorkDir(e.target.value)}
              />
              <button className="oc-projrail-btn" onClick={onPickFolder}>Browse</button>
            </div>
            <input
              className="oc-projrail-input"
              placeholder="resume run id (optional)"
              value={resumeId}
              onChange={e => setResumeId(e.target.value)}
            />
            <label className="oc-projrail-check">
              <input
                type="checkbox"
                checked={autoAccept}
                onChange={e => setAutoAccept(e.target.checked)}
              />
              auto-accept
            </label>
            {running ? (
              <button className="oc-projrail-btn oc-projrail-btn-stop" onClick={onStop}>Stop</button>
            ) : (
              <button className="oc-projrail-btn oc-projrail-btn-run" onClick={onStart}>Run</button>
            )}
          </div>
        )}

        {running && (
          <div className="oc-projrail-card is-active">
            <span className="oc-projrail-card-bar" />
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || 'run'}</span>
              <span className="oc-projrail-dot" />
            </div>
            <div className="oc-projrail-card-sub">{activeLabel}</div>
          </div>
        )}

        {!running && exitCode != null && (
          <div className="oc-projrail-card">
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || 'run'}</span>
              <span
                className="oc-projrail-chip"
                style={{ color: exitCode === 0 ? '#39B549' : '#FF6060', borderColor: exitCode === 0 ? '#2A6B33' : '#7A2A2A' }}
              >
                {exitCode === 0 ? 'DONE' : 'ABORTED (exit ' + exitCode + ')'}
              </span>
            </div>
          </div>
        )}

        {pausedRunId && (
          <div className="oc-projrail-card">
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || pausedRunId}</span>
              <span className="oc-projrail-chip">PAUSED</span>
            </div>
            <button className="oc-projrail-btn oc-projrail-btn-run" onClick={onResume}>Resume</button>
          </div>
        )}

        {history.map(slug => (
          <div key={slug} className="oc-projrail-card">
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title muted">{slug}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="oc-projrail-foot">
        <div className="oc-projrail-runrow">
          <span>RUN</span>
          <span className="oc-projrail-runid">
            {running ? (projectSlug || '') : (exitCode != null ? 'exit ' + exitCode : 'idle')}
          </span>
        </div>
        <div>
          <div className="oc-projrail-caprow">
            <span>COST CAP</span>
            <span className="oc-projrail-capval">${capUsd}</span>
          </div>
          <div className="oc-projrail-captrack">
            <div className="oc-projrail-capfill" style={{ width: capPctValue }} />
          </div>
        </div>
      </div>
    </div>
  );
}
