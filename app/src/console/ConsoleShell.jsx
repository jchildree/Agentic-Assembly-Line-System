import React, { useState } from 'react';
import IconRail from './IconRail.jsx';
import ProjectsRail from './ProjectsRail.jsx';
import WorkHeader from './WorkHeader.jsx';
import EntryBar from './EntryBar.jsx';
import CanvasModule from './CanvasModule.jsx';
import MemoryModule from './MemoryModule.jsx';
import BotsModule from './BotsModule.jsx';
import CostsModule from './CostsModule.jsx';
import ChatsModule from './ChatsModule.jsx';
import FilesModule from './FilesModule.jsx';
import NewProjectModal from './NewProjectModal.jsx';
import Inspector from './Inspector.jsx';
import {
  effectiveIdx, inspectorSelection, capPct, LABELS,
} from '../viewmodel/console.js';
import './ConsoleShell.css';

export default function ConsoleShell({
  activeStage, running, logs, chatLogs = [], projectSlug, capUsd, workDir, resumeId, autoAccept,
  projectHistory, treeEntries, treeReady, ledgerEntries, pausedRunId, pauseReason, exitCode,
  waitingInput, onStart, onStop, onResume, onSendInput, onOpenSettings, onPickFolder,
  setProjectSlug, setCapUsd, setWorkDir, setResumeId, setAutoAccept,
}) {
  const [module, setModule] = useState('canvas');
  const [manualIdx, setManualIdx] = useState(null);
  const [selected, setSelected] = useState(null);
  const [chatValue, setChatValue] = useState('');
  const [showNewProject, setShowNewProject] = useState(false);

  const idx = effectiveIdx(activeStage, manualIdx);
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
        projectHistory={projectHistory}
        activeLabel={pauseReason || LABELS[idx] || ''}
        exitCode={exitCode}
        pausedRunId={pausedRunId}
        capPctValue={capPct(0, capUsd)}
        onNewProject={() => setShowNewProject(true)}
        onStop={onStop}
        onResume={onResume}
        onSelectHistory={(entry, mode, goal) => {
          setProjectSlug(entry.slug);
          if (entry.workDir) setWorkDir(entry.workDir);
          if (mode === 'resume') {
            onResume();
          } else {
            if (goal) onSendInput(goal);
            onStart();
          }
        }}
      />
      <div className="oc-shell-center">
        <WorkHeader
          module={module}
          idx={idx}
          showLive={manualIdx !== null && running}
          onLive={() => setManualIdx(null)}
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
            <CostsModule capUsd={capUsd} entries={ledgerEntries} onCapChange={setCapUsd} />
          ) : module === 'chats' ? (
            <ChatsModule chatLogs={chatLogs} logs={logs} />
          ) : module === 'files' ? (
            <FilesModule treeEntries={treeEntries} treeReady={treeReady} workDir={workDir} />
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
      {showNewProject && (
        <NewProjectModal
          projectSlug={projectSlug}
          capUsd={capUsd}
          workDir={workDir}
          resumeId={resumeId}
          autoAccept={autoAccept}
          running={running}
          setProjectSlug={setProjectSlug}
          setCapUsd={setCapUsd}
          setWorkDir={setWorkDir}
          setResumeId={setResumeId}
          setAutoAccept={setAutoAccept}
          onStart={onStart}
          onStop={onStop}
          onPickFolder={onPickFolder}
          onClose={() => setShowNewProject(false)}
        />
      )}
    </div>
  );
}
