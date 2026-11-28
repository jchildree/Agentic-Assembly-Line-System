import { useState, useEffect } from 'react';
import Onboarding from './Onboarding';
import Settings, { loadAISettings } from './Settings';
import LoadingScreen from './LoadingScreen';
import { loadLoaderId, saveLoaderId } from './loaderStorage';
import ConsoleShell from './console/ConsoleShell.jsx';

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
  const [theme, setTheme]   = useState(() => localStorage.getItem('aal.theme')   || 'dark');
  const [accent, setAccent] = useState(() => localStorage.getItem('aal.accent')  || 'green');
  const [showSettings, setShowSettings] = useState(false);
  const [treeEntries, setTreeEntries]   = useState([]);
  const [treeReady, setTreeReady]       = useState(false);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [pausedRunId, setPausedRunId]   = useState(null);
  const [pauseReason, setPauseReason]   = useState('');
  const [projectHistory, setProjectHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem('aal.projectHistory') || '[]'); } catch { return []; }
  });
  const [chatLogs, setChatLogs] = useState(() => {
    try { return JSON.parse(localStorage.getItem('aal.chatLogs') || '[]'); } catch { return []; }
  });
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
      if (line.includes('You: ')) setWaitingInput(true);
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
      setLogs(prev => {
        const key = 'aal.chatLog.' + projectSlug.trim() + '.' + Date.now();
        const entry = { key, slug: projectSlug.trim(), timestamp: new Date().toISOString(), lines: prev };
        try {
          const existing = JSON.parse(localStorage.getItem('aal.chatLogs') || '[]');
          const next = [entry, ...existing].slice(0, 10);
          localStorage.setItem('aal.chatLogs', JSON.stringify(next));
          setChatLogs(next);
        } catch {}
        return prev;
      });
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
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-accent', accent);
    localStorage.setItem('aal.theme', theme);
    localStorage.setItem('aal.accent', accent);
  }, [theme, accent]);

  useEffect(() => {
    if (running) return undefined;
    let live = true;
    if (window.aal?.ledger?.read) {
      Promise.resolve(window.aal.ledger.read())
        .then(list => { if (live) setLedgerEntries(list || []); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, [running]);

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

  function handleToggleAutoAccept(val) {
    setAutoAccept(val);
    localStorage.setItem('aal.autoAccept', String(val));
  }

  function sendText(text) {
    if (!text) return;
    window.aal.sendInput(text);
    setLogs(prev => [...prev, { text: 'You: ' + text, stream: 'user' }]);
    setWaitingInput(false);
  }

  if (authenticated === null) return null;
  if (!authenticated) return <Onboarding onAuthenticated={() => setAuthenticated(true)} />;

  return (
    <>
      {!loadingDone && (
        <LoadingScreen
          brandName="OUROBORES"
          onComplete={() => setLoadingDone(true)}
          loaderId={loaderId}
        />
      )}
      <ConsoleShell
        activeStage={activeStage}
        running={running}
        logs={logs}
        chatLogs={chatLogs}
        projectSlug={projectSlug}
        capUsd={capUsd}
        workDir={workDir}
        resumeId={resumeId}
        autoAccept={autoAccept}
        projectHistory={projectHistory}
        treeEntries={treeEntries}
        treeReady={treeReady}
        ledgerEntries={ledgerEntries}
        pausedRunId={pausedRunId}
        pauseReason={pauseReason}
        exitCode={exitCode}
        waitingInput={waitingInput}
        onStart={handleStart}
        onStop={handleStop}
        onResume={handleResume}
        onSendInput={sendText}
        onOpenSettings={() => setShowSettings(true)}
        onPickFolder={handleBrowse}
        setProjectSlug={setProjectSlug}
        setCapUsd={setCapUsd}
        setWorkDir={setWorkDir}
        setResumeId={setResumeId}
        setAutoAccept={handleToggleAutoAccept}
      />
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
    </>
  );
}
