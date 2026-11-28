import React from 'react';
import './ProjectsRail.css';

export default function ProjectsRail({
  running, projectSlug, activeLabel, exitCode, pausedRunId, capPctValue, capUsd,
  projectHistory, onNewProject, onResume, onStop, onSelectHistory,
}) {
  const history = (projectHistory || []).map(h => (typeof h === 'string' ? { slug: h, workDir: '', lastRun: '' } : h));
  const [expandedSlug, setExpandedSlug] = React.useState(null);
  const [goalText, setGoalText] = React.useState('');
  const [projectsCollapsed, setProjectsCollapsed] = React.useState(false);

  function handleHistoryClick(slug) {
    setExpandedSlug(prev => prev === slug ? null : slug);
    setGoalText('');
  }

  function handleHistoryResume(entry) {
    onSelectHistory(entry, 'resume');
    setExpandedSlug(null);
  }

  function handleHistoryNewGoal(entry) {
    onSelectHistory(entry, 'new-goal', goalText);
    setExpandedSlug(null);
    setGoalText('');
  }

  return (
    <div className="oc-projrail">
      <div className="oc-projrail-head">
        <div className="oc-projrail-wordmark">OUROBORES</div>
        <div className="oc-projrail-subline">Agentic Assembly Line - v1.1</div>
      </div>

      <div className="oc-projrail-sectionrow">
        <span className="oc-projrail-sectionlabel">PROJECTS</span>
        <button
          className="oc-projrail-collapse-btn"
          onClick={() => setProjectsCollapsed(c => !c)}
        >{projectsCollapsed ? '+' : '-'}</button>
      </div>

      {!projectsCollapsed && <button className="oc-projrail-new" onClick={onNewProject}>
        + NEW PROJECT
      </button>}

      {!projectsCollapsed && <div className="oc-projrail-list">
        {running && (
          <div className="oc-projrail-card is-active">
            <span className="oc-projrail-card-bar" />
            <div className="oc-projrail-card-top">
              <span className="oc-projrail-card-title">{projectSlug || 'run'}</span>
              <span className="oc-projrail-dot" />
            </div>
            <div className="oc-projrail-card-sub">{activeLabel}</div>
            <button className="oc-projrail-btn oc-projrail-btn-stop" onClick={onStop}>Stop</button>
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

        {history.map(entry => (
          <div key={entry.slug} className={'oc-projrail-card oc-projrail-card-history' + (expandedSlug === entry.slug ? ' is-expanded' : '')}>
            <div className="oc-projrail-card-top" onClick={() => handleHistoryClick(entry.slug)} style={{ cursor: 'pointer' }}>
              <span className="oc-projrail-card-title muted">{entry.slug}</span>
              <span className="oc-projrail-history-chevron">{expandedSlug === entry.slug ? '-' : '+'}</span>
            </div>
            {expandedSlug === entry.slug && (
              <div className="oc-projrail-history-actions">
                <button className="oc-projrail-btn oc-projrail-btn-run" onClick={() => handleHistoryResume(entry)}>
                  Resume
                </button>
                <div className="oc-projrail-history-divider">or</div>
                <input
                  className="oc-projrail-input"
                  placeholder="What do you want to do?"
                  value={goalText}
                  onChange={e => setGoalText(e.target.value)}
                />
                <button
                  className="oc-projrail-btn oc-projrail-btn-run"
                  onClick={() => handleHistoryNewGoal(entry)}
                  disabled={!goalText.trim()}
                >
                  Start
                </button>
              </div>
            )}
          </div>
        ))}
      </div>}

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
