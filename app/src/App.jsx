import { useState, useEffect, useRef } from 'react';
import Onboarding from './Onboarding';
import Settings, { loadAISettings } from './Settings';
import FileTree from './FileTree';
import CostDashboard from './CostDashboard';
import WalletDashboard from './WalletDashboard';
import LoadingScreen from './LoadingScreen';
import { STAGES, stageIndex } from './loadingProgress';
import OrganicLoader from './OrganicLoader';
import { loadLoaderId, saveLoaderId } from './loaderStorage';

function buildHistory(prev, slug, dir) {
  if (!slug) return prev;
  const filtered = prev.filter(e => e.slug !== slug);
  const entry = { slug, workDir: dir || '', lastRun: new Date().toISOString() };
  return [entry, ...filtered].slice(0, 20);
}

export default function App() {
  const [authenticated, setAuthenticated] = useState(null);
  const [projectSlug, setProjectSlug] = useState('');
  const [capUsd, setCapUsd]           = useState('5.00');
  const [resumeId, setResumeId]       = useState('');
  const [workDir, setWorkDir]         = useState('');
  const [autoAccept, setAutoAccept]   = useState(() => localStorage.getItem('aal.autoAccept') !== 'false');
  const [running, setRunning]             = useState(false);
  const [logs, setLogs]                   = useState([]);
  const [activeStage, setActiveStage]     = useState(null);
  const [exitCode, setExitCode]           = useState(null);
  const [waitingInput, setWaitingInput]   = useState(false);
  const [userInput, setUserInput]         = useState('');
  const logRef    = useRef(null);
  const inputRef  = useRef(null);
  const [theme, setTheme]   = useState(() => localStorage.getItem('aal.theme')   || 'dark');
  const [accent, setAccent] = useState(() => localStorage.getItem('aal.accent')  || 'green');
  const [showSettings, setShowSettings] = useState(false);
  const [showTree, setShowTree]         = useState(false);
  const [treeEntries, setTreeEntries]   = useState([]);
  const [treeReady, setTreeReady]       = useState(false);
  const [pausedRunId, setPausedRunId]   = useState(null);
  const [pauseReason, setPauseReason]   = useState('');
  const [showCostDashboard, setShowCostDashboard] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [projectHistory, setProjectHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem('aal.projectHistory') || '[]'); } catch { return []; }
  });
  const [showHistory, setShowHistory] = useState(false);
  const [loadingDone, setLoadingDone] = useState(false);
  const [loaderId, setLoaderId] = useState(() => loadLoaderId());

  function handleLoaderChange(id) {
    setLoaderId(id);
    saveLoaderId(id);
  }

  useEffect(() => {
    window.aal.auth.check().then(({ ok }) => setAuthenticated(ok));
    window.aal.auth.loadToken?.();
  }, []);

  useEffect(() => {
    window.aal.onOutput(({ line, stream }) => {
      setLogs(prev => [...prev, { text: line, stream }]);
      if (line.includes('You: ')) {
        setWaitingInput(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      const pausedMatch = line.match(/\[AAL\] PAUSED (run-\d+)/);
      if (pausedMatch) {
        setPausedRunId(pausedMatch[1]);
      }
      if (line.includes('Cost cap exceeded')) setPauseReason('Cost cap exceeded');
      else if (line.includes('UAT FAILED')) setPauseReason('UAT failed');
      else if (line.includes('returned handover')) setPauseReason('QA returned blockers');
      const stateMatch = line.match(/\[AAL\] STATE (\w+)/);
      if (stateMatch) {
        setActiveStage(stateMatch[1]);
      }
    });

    window.aal.onDone(({ exitCode: code }) => {
      setRunning(false);
      setExitCode(code);
      setProjectHistory(prev => {
        const next = buildHistory(prev, projectSlug.trim(), workDir.trim());
        localStorage.setItem('aal.projectHistory', JSON.stringify(next));
        return next;
      });
      setPausedRunId(id => {
        if (!id && code === 0) {
          setActiveStage('PHASE_COMPLETE');
        }
        return id;
      });
    });

    return () => {
      window.aal.off('run:output');
      window.aal.off('run:done');
    };
  }, []);

  useEffect(() => {
    if (!workDir) return;
    setTreeEntries([]);
    setTreeReady(false);
    window.aal.fileTree.start(workDir);

    window.aal.fileTree.onEvent(({ event, path: p }) => {
      if (event === 'add') {
        setTreeEntries(prev => {
          if (prev.find(e => e.path === p)) return prev;
          return [...prev, { type: 'file', path: p }];
        });
      } else if (event === 'addDir') {
        setTreeEntries(prev => {
          if (prev.find(e => e.path === p)) return prev;
          return [...prev, { type: 'dir', path: p }];
        });
      } else if (event === 'unlink' || event === 'unlinkDir') {
        setTreeEntries(prev => prev.filter(e => e.path !== p));
      }
    });

    window.aal.fileTree.onReady(() => setTreeReady(true));

    return () => {
      window.aal.fileTree.off();
      window.aal.fileTree.stop();
    };
  }, [workDir]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-accent', accent);
    localStorage.setItem('aal.theme', theme);
    localStorage.setItem('aal.accent', accent);
  }, [theme, accent]);

  function handleResume() {
    if (!pausedRunId) return;
    setResumeId(pausedRunId);
    setPausedRunId(null);
    setPauseReason('');
    setLogs([]);
    setExitCode(null);
    setActiveStage('INPUT_RUNNING');
    setRunning(true);
    const aiSettings = loadAISettings();
    window.aal.startRun({
      projectSlug: projectSlug.trim(),
      capUsd: parseFloat(capUsd) || 5,
      resumeId: pausedRunId,
      workDir: workDir.trim() || undefined,
      autoAcceptPermissions: autoAccept,
      aiSettings
    });
  }

  function handleStart() {
    if (!projectSlug.trim()) return;
    setPausedRunId(null);
    setPauseReason('');
    setLogs([]);
    setExitCode(null);
    setActiveStage('INPUT_RUNNING');
    setRunning(true);
    if (workDir) setShowTree(true);
    setProjectHistory(prev => {
      const next = buildHistory(prev, projectSlug.trim(), workDir.trim());
      localStorage.setItem('aal.projectHistory', JSON.stringify(next));
      return next;
    });
    const aiSettings = loadAISettings();
    window.aal.startRun({
      projectSlug: projectSlug.trim(),
      capUsd: parseFloat(capUsd) || 5,
      resumeId: resumeId.trim() || undefined,
      workDir: workDir.trim() || undefined,
      autoAcceptPermissions: autoAccept,
      aiSettings
    });
  }

  function handleStop() {
    window.aal.stopRun();
    setRunning(false);
  }

  async function handleBrowse() {
    const folder = await window.aal.pickFolder();
    if (folder) setWorkDir(folder);
  }

  function loadFromHistory(entry) {
    if (running) return;
    setProjectSlug(entry.slug);
    setWorkDir(entry.workDir || '');
    setResumeId('');
  }

  function handleToggleAutoAccept(e) {
    const val = e.target.checked;
    setAutoAccept(val);
    localStorage.setItem('aal.autoAccept', String(val));
  }

  function handleSendInput(e) {
    if (e.key !== 'Enter' || !userInput.trim()) return;
    const text = userInput.trim();
    window.aal.sendInput(text);
    setLogs(prev => [...prev, { text: 'You: ' + text, stream: 'user' }]);
    setUserInput('');
    setWaitingInput(false);
  }

  const activeIdx = stageIndex(activeStage);

  if (authenticated === null) return null;
  if (!authenticated) return <Onboarding onAuthenticated={() => setAuthenticated(true)} />;

  return (
    <div className="app">
      {!loadingDone && (
        <LoadingScreen
          brandName="OUROBORES"
          onComplete={() => setLoadingDone(true)}
          loaderId={loaderId}
        />
      )}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-logo">OUROBORES</span>
          <span className="brand-sub">Agentic Assembly Line</span>
        </div>

        <div className="form">
          <label className="field-label">Project Slug</label>
          <input
            className="field-input"
            value={projectSlug}
            onChange={e => setProjectSlug(e.target.value)}
            placeholder="my-project"
            disabled={running}
          />

          <label className="field-label">Cost Cap (USD)</label>
          <input
            className="field-input"
            type="number"
            value={capUsd}
            onChange={e => setCapUsd(e.target.value)}
            min="0.01"
            step="0.50"
            disabled={running}
          />

          <label className="field-label">Resume ID (optional)</label>
          <input
            className="field-input"
            value={resumeId}
            onChange={e => setResumeId(e.target.value)}
            placeholder="run-1234567890"
            disabled={running}
          />

          <label className="field-label">Work Directory</label>
          <div className="dir-row">
            <input
              className="field-input"
              value={workDir}
              onChange={e => setWorkDir(e.target.value)}
              placeholder="(repo root)"
              disabled={running}
            />
            <button className="btn-browse" onClick={handleBrowse} disabled={running} title="Browse">...</button>
          </div>

          <div className="toggle-row">
            <span className="toggle-label">Auto-accept permissions</span>
            <input
              type="checkbox"
              className="toggle-check"
              checked={autoAccept}
              onChange={handleToggleAutoAccept}
              disabled={running}
            />
          </div>

          {running
            ? <button className="btn btn-stop" onClick={handleStop}>Stop</button>
            : <button className="btn btn-start" onClick={handleStart} disabled={!projectSlug.trim()}>Run</button>
          }
        </div>

        <div className="stage-list">
          {STAGES.map((stage, i) => {
            const isActive = stage.id === activeStage;
            const isDone   = activeIdx > i;
            return (
              <div
                key={stage.id}
                className={`stage${isActive ? ' stage-active' : ''}${isDone ? ' stage-done' : ''}`}
              >
                {isActive && running
                  ? <OrganicLoader name={loaderId} size={16} className="stage-loader" title={`${stage.label} running`} />
                  : <span className="stage-dot" />}
                {stage.label}
              </div>
            );
          })}
        </div>

        <div className="history-section">
          <button
            className="history-toggle"
            onClick={() => setShowHistory(h => !h)}
          >
            {showHistory ? 'v' : '>'} History
          </button>
          {showHistory && (
            <div className="history-list">
              {projectHistory.length === 0 && (
                <div className="history-empty">No previous projects</div>
              )}
              {projectHistory.map(entry => (
                <button
                  key={entry.slug}
                  className="history-entry"
                  onClick={() => loadFromHistory(entry)}
                  disabled={running}
                  title={entry.workDir || ''}
                >
                  <span className="history-slug">{entry.slug}</span>
                  <span className="history-date">
                    {new Date(entry.lastRun).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {pausedRunId && !running && (
          <div className="resume-banner">
            <div className="resume-banner-label">{pauseReason || 'Run paused'}</div>
            <div className="resume-banner-id">{pausedRunId}</div>
            <button className="btn btn-resume" onClick={handleResume}>Resume</button>
          </div>
        )}
        {!pausedRunId && exitCode !== null && (
          <div className={`exit-badge${exitCode === 0 ? ' exit-ok' : ' exit-fail'}`}>
            {exitCode === 0 ? 'COMPLETE' : `ABORTED (exit ${exitCode})`}
          </div>
        )}
        <button className="btn-gear" onClick={() => setShowSettings(true)} title="Settings">
          &#9881;
        </button>
        <button
          className="btn-gear"
          onClick={() => setShowTree(t => !t)}
          title="Toggle file tree"
          style={{ bottom: '52px' }}
        >
          &#128193;
        </button>
      </aside>

      <div className="log-container">
        <div className="log-toolbar">
          <button
            className={`btn-panel-toggle${!showCostDashboard && !showWallet ? ' btn-panel-toggle-active' : ''}`}
            onClick={() => { setShowCostDashboard(false); setShowWallet(false); }}
            title="Show run log"
          >
            Log
          </button>
          <button
            className={`btn-panel-toggle${showCostDashboard ? ' btn-panel-toggle-active' : ''}`}
            onClick={() => { setShowCostDashboard(true); setShowWallet(false); }}
            title="Toggle cost dashboard"
          >
            Costs
          </button>
          <button
            className={`btn-panel-toggle${showWallet ? ' btn-panel-toggle-active' : ''}`}
            onClick={() => { setShowWallet(true); setShowCostDashboard(false); }}
            title="Web surface dashboard (mock backend)"
          >
            Wallet
          </button>
        </div>

        {showWallet ? (
          <WalletDashboard
            visible={showWallet}
            projectSlug={projectSlug}
            onSlugChange={setProjectSlug}
            capUsd={capUsd}
            onCapChange={setCapUsd}
            running={running}
            onLaunchRun={() => { setShowWallet(false); handleStart(); }}
          />
        ) : showCostDashboard ? (
          <CostDashboard visible={showCostDashboard} />
        ) : (
          <main className="log-panel" ref={logRef}>
            {logs.length === 0 && !running && (
              <div className="log-empty">Enter a project slug and press Run.</div>
            )}
            {logs.map((entry, i) => (
              <div
                key={i}
                className={`log-line${
                  entry.stream === 'stderr' ? ' log-err' :
                  entry.stream === 'user'   ? ' log-user' : ''
                }`}
              >
                {entry.text}
              </div>
            ))}
          </main>
        )}

        {running && (
          <div className="input-bar">
            <span className="running-indicator">
              <OrganicLoader name={loaderId} size={18} className="running-loader" title="Run in progress" />
              <span className="running-label">Running</span>
            </span>
            <span className="input-prompt">You:</span>
            <input
              ref={inputRef}
              className="input-field"
              value={userInput}
              onChange={e => setUserInput(e.target.value)}
              onKeyDown={handleSendInput}
              placeholder="Type your message and press Enter..."
            />
          </div>
        )}
      </div>

      {showTree && (
        <aside className="filetree-panel">
          <div className="filetree-header">
            <span className="filetree-title">FILES</span>
            <button className="filetree-close" onClick={() => setShowTree(false)}>x</button>
          </div>
          <FileTree entries={treeEntries} ready={treeReady} />
        </aside>
      )}

      {showSettings && (
        <Settings
          onClose={() => setShowSettings(false)}
          theme={theme}
          accent={accent}
          onThemeChange={t => setTheme(t)}
          onAccentChange={a => setAccent(a)}
          loaderId={loaderId}
          onLoaderChange={handleLoaderChange}
        />
      )}
    </div>
  );
}
