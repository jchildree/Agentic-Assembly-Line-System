# Store Inventory

There is no Zustand store. The "store" is App.jsx lifted state (app/src/App.jsx,
lines ~16-38) plus pure functions in `viewmodel/`. Classification: business state
(comes from IPC / run lifecycle, must flow App.jsx -> props) vs UI state (presentation
only, may stay local).

## App.jsx State

| State | Classification | Notes |
|-------|----------------|-------|
| authenticated | Business | Auth status from auth IPC |
| projectSlug | Business | Run config |
| capUsd | Business | Run config |
| resumeId | Business | Run config |
| workDir | Business | Run config; feeds filetree:start |
| autoAccept | Business | Run config |
| running | Business | Run lifecycle |
| logs | Business | Fed by run:output |
| activeStage | Business | Derived from run:output lines |
| exitCode | Business | Fed by run:done |
| waitingInput | Business | Run lifecycle |
| treeEntries | Business | Fed by filetree:event |
| treeReady | Business | Fed by filetree:ready |
| pausedRunId | Business | Derived from run:output |
| pauseReason | Business | Derived from run:output |
| projectHistory | Business | Persisted run history |
| ledgerEntries | Business | Added by Task 4 (lifted from CostsModule ledger:read) |
| theme | UI | |
| accent | UI | |
| showSettings | UI | |
| loadingDone | UI | Loader presentation |
| loaderId | UI | Loader presentation |

## ConsoleShell Locals (UI state, stay local)

| State | Notes |
|-------|-------|
| module | Active module selection |
| manualIdx | Stage scrub index (deviation 4: kept, user-triggered inspection) |
| selected | Canvas node selection |
| playing | Scrub play state |
| chatValue | Chat input buffer |
