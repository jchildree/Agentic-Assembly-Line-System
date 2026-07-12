# Component State Audit

Audit of business state originating in components below App.jsx.

## Findings

One violation:

| Component | Issue | Fix |
|-----------|-------|-----|
| `app/src/console/modules/CostsModule.jsx` | Invokes `ledger:read` itself; business state (ledger entries) originates in a leaf component | Task 4: lift the fetch to App.jsx as `ledgerEntries`, pass down via props |

Everything else already flows App.jsx -> props. ConsoleShell and module locals
(module, manualIdx, selected, playing, chatValue) are UI-only and legitimately local.
