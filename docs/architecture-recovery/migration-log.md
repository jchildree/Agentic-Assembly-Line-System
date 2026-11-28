# Migration Log

Per-task log for the architecture recovery. One line per completed task.

- Task 1 (f597348): phase 0 artifacts written (health gate PASS: build ok, jest 8 suites / 77 tests)
- Task 2 (8d18567): ADR-026 recorded spec deviations (numbered 026, not 014)
- Task 3 (8b73374): viewmodel gained agentLiveStatus + botCards derivations
- Task 4 (941d4dd): ledger state lifted to App.jsx (single owner)
- Task 5 (7c2b5bd): costs/bots modules bound to live data; COST_LANES constant removed
- Task 6 (fcb46a0): inspector/chats/files rebound to viewmodel; OTHER_MAP + DEFAULT_LOG_TAIL removed
- Task 7 (b588c24): memory module fake vault-zone counts removed
- Task 8 (8756b3c): dead dashboards deleted, incl. liveBackend + its test (jest now 7 suites / 79 tests)
- Task 9: mock sweep clean (only HTML input placeholder attributes remain); gate green

## Definition of Done -- verified

- Single state owner: App.jsx holds run state, ledger, log tail; leaf components receive props only.
- No floating telemetry in leaf components.
- Each IPC channel has exactly one consumer chain, per ipc-map.md.
- Build green (vite), jest 79/79 (7 suites).

## Deferred

- Live vault-zone counts need a new vault:zones IPC channel plus its own ADR before the memory module can show real numbers.
