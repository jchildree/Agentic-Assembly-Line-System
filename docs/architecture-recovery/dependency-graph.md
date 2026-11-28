# Dependency Graph

Target business data flow after recovery: all business state enters via IPC into
App.jsx lifted state, then flows down as props. No leaf component fetches its own data.

```mermaid
graph TD
    RUNOUT[IPC run:output] -->|line,stream| APP[App.jsx state: logs, activeStage]
    RUNDONE[IPC run:done] -->|exitCode| APP
    TREE[IPC filetree:event/ready] -->|path,event| APP2[App.jsx state: treeEntries, treeReady]
    LEDGER[IPC ledger:read] -->|entries| APP3[App.jsx state: ledgerEntries]
    APP -->|props| SHELL[ConsoleShell]
    APP2 -->|props| SHELL
    APP3 -->|props| SHELL
    SHELL --> CANVAS[CanvasModule]
    SHELL --> COSTS[CostsModule]
    SHELL --> BOTS[BotsModule]
    SHELL --> LISTS[ListModule chats/files]
    SHELL --> INSP[Inspector]
```

`ledgerEntries` does not exist yet; Task 4 lifts the `ledger:read` fetch out of
CostsModule.jsx into App.jsx.
