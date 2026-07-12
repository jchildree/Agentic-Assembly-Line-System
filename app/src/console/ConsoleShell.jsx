import React, { useEffect, useState } from 'react';
import IconRail from './IconRail.jsx';
import ProjectsRail from './ProjectsRail.jsx';
import WorkHeader from './WorkHeader.jsx';
import EntryBar from './EntryBar.jsx';
import CanvasModule from './CanvasModule.jsx';
import MemoryModule from './MemoryModule.jsx';
import BotsModule from './BotsModule.jsx';
import CostsModule from './CostsModule.jsx';
import ListModule from './ListModule.jsx';
import Inspector from './Inspector.jsx';
import {
  effectiveIdx, inspectorSelection, capPct, LABELS,
  playNextIdx, playPrevIdx, fileRowsFromTree, logTailFromLogs,
} from '../viewmodel/console.js';
import './ConsoleShell.css';

const CHATS_HINT = 'AGENT THREADS · live run output tail';
const FILES_HINT = 'WORK DIRECTORY · chokidar live tree';
const EMPTY_COLOR = '#6B6B8A';

export default function ConsoleShell({
  activeStage, running, logs, projectSlug, capUsd, workDir, resumeId, autoAccept,
  projectHistory, treeEntries, treeReady, ledgerEntries, pausedRunId, pauseReason, exitCode,
  waitingInput, onStart, onStop, onResume, onSendInput, onOpenSettings, onPickFolder,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
}) {
  const [module, setModule] = useState('canvas');
  const [manualIdx, setManualIdx] = useState(null);
  const [selected, setSelected] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [chatValue, setChatValue] = useState('');

  const idx = effectiveIdx(activeStage, manualIdx);

  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => {
      setManualIdx(i => playNextIdx(effectiveIdx(activeStage, i)));
    }, 2400);
    return () => clearInterval(t);
  }, [playing, activeStage]);

  const agentId = inspectorSelection(selected, idx);

  const handleSend = () => {
    const text = chatValue.trim();
    if (!text) return;
    onSendInput(text);
    setChatValue('');
  };

  return (
    <div className="oc-shell">
      <IconRail
        module={module}
        onSelectModule={setModule}
        onOpenSettings={onOpenSettings}
      />
      <ProjectsRail
        running={running}
        projectSlug={projectSlug}
        capUsd={capUsd}
        workDir={workDir}
        resumeId={resumeId}
        autoAccept={autoAccept}
        projectHistory={projectHistory}
        activeLabel={pauseReason || LABELS[idx] || ''}
        exitCode={exitCode}
        pausedRunId={pausedRunId}
        capPctValue={capPct(0, capUsd)}
        onStart={onStart}
        onStop={onStop}
        onResume={onResume}
        onPickFolder={onPickFolder}
        setProjectSlug={setProjectSlug}
        setCapUsd={setCapUsd}
        setWorkDir={setWorkDir}
        setResumeId={setResumeId}
        setAutoAccept={setAutoAccept}
      />
      <div className="oc-shell-center">
        <WorkHeader
          module={module}
          idx={idx}
          playing={playing}
          onPrev={() => setManualIdx(playPrevIdx(idx))}
          onPlay={() => setPlaying(p => !p)}
          onNext={() => setManualIdx(playNextIdx(idx))}
          showLive={manualIdx !== null && running}
          onLive={() => { setManualIdx(null); setPlaying(false); }}
        />
        <div className="oc-shell-body">
          {module === 'canvas' ? (
            <CanvasModule
              idx={idx}
              selected={selected}
              onSelect={setSelected}
              onScrub={(i) => setManualIdx(i)}
            />
          ) : module === 'memories' ? (
            <MemoryModule />
          ) : module === 'bots' ? (
            <BotsModule idx={idx} running={running} entries={ledgerEntries} />
          ) : module === 'costs' ? (
            <CostsModule capUsd={capUsd} entries={ledgerEntries} />
          ) : module === 'chats' ? (
            <ListModule
              hint={CHATS_HINT}
              rows={(logs && logs.length)
                ? logTailFromLogs(logs.map(l => l.text), 20)
                    .map(t => ({ label: t.text, meta: 'live', color: t.color }))
                : [{ label: 'No run output yet. Start a run to stream agent activity.', meta: '', color: EMPTY_COLOR }]}
            />
          ) : module === 'files' ? (
            <ListModule
              hint={FILES_HINT}
              rows={treeReady
                ? fileRowsFromTree(treeEntries)
                : [{ label: workDir ? 'Indexing work directory...' : 'Pick a work directory to see the live tree', meta: '', color: EMPTY_COLOR }]}
            />
          ) : (
            <div className="oc-shell-hint">{module} module coming online</div>
          )}
        </div>
        <EntryBar
          agentId={agentId}
          value={chatValue}
          onChange={setChatValue}
          onSend={handleSend}
        />
      </div>
      {module === 'canvas' && <Inspector agentId={agentId} logs={logs} idx={idx} running={running} />}
    </div>
  );
}
