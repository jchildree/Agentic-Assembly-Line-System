# IPC Map

Full IPC surface: `app/preload.js` (contextBridge `window.aal`) -> `app/main.js` handlers.

## Channels

| Channel | Kind | Renderer consumer |
|---------|------|-------------------|
| `run:start` / `run:stop` / `run:input` | send | App.jsx handlers |
| `run:output` / `run:done` | on | App.jsx (logs, activeStage, pausedRunId, exitCode) |
| `dialog:pick-folder` | invoke | App.jsx handleBrowse |
| `settings:get-key` / `settings:set-key` / `settings:clear-key` | invoke | Settings.jsx |
| `filetree:start` / `filetree:stop` / `filetree:event` / `filetree:ready` | invoke / on | App.jsx (treeEntries, treeReady) |
| `auth:check` / `auth:login` / `auth:getToken`, `auth0:login` / `auth0:logout` | invoke | App.jsx, Onboarding.jsx |
| `ledger:read` | invoke | CostsModule.jsx (to be lifted to App.jsx, Task 4) |

## Payload Shapes (from app/main.js)

### run:start (send)

```js
{ projectSlug, capUsd, resumeId, workDir, autoAcceptPermissions,
  aiSettings: { inputAI, buildAI, qaAI } }
// each aiSettings lane: { effort, costCap, timeoutSec, maxRetries }
```

Spawns `node orchestrator/index.js` with CLI flags derived from the config.

### run:input (send)

```js
{ text }   // written to orchestrator stdin with trailing newline
```

### run:stop (send)

No payload. Kills the run process.

### run:output (main -> renderer)

```js
{ line, stream }   // stream: 'stdout' | 'stderr'; one event per non-empty line
```

### run:done (main -> renderer)

```js
{ exitCode }   // child process close code
```

### dialog:pick-folder (invoke)

Returns `string | null` (selected directory path, or null if canceled).

### filetree:start (invoke)

Arg: `dirPath` (string). Starts a chokidar watcher (depth 8, ignores .git and
node_modules). No return value.

### filetree:event (main -> renderer)

```js
{ event, path }   // event: 'add' | 'addDir' | 'unlink' | 'unlinkDir'; path relative to dirPath
```

### filetree:ready (main -> renderer)

No payload. Emitted once when the initial scan completes.

### filetree:stop (invoke)

No payload. Closes the watcher.

### ledger:read (invoke)

Returns `readLedger(runs/)` result: array of ledger entries; `[]` on error.

### settings:get-key (invoke)

Arg: `name`. Returns `'***'` if the key is cached, else `null` (never the real value).

### settings:set-key (invoke)

Args: `name, value`. Encrypts via safeStorage, persists JSON. Returns
`{ ok: true }` or `{ ok: false, error }`.

### settings:clear-key (invoke)

Arg: `name`. Returns `{ ok: true }`.

### auth:check (invoke)

Returns `{ ok: boolean }` (probes local `claude -p ping`).

### auth:login (invoke)

Returns `{ exitCode }` (spawns `claude auth login`).

### auth0:login (invoke)

Returns `{ ok: true }` or `{ ok: false, error }`. Preload then invokes
`auth:getToken` and caches the JWT in the preload closure.

### auth0:logout (invoke)

Returns `{ ok: true }`; clears the refresh token and the preload token cache.

### auth:getToken (invoke)

Returns the shaped token `{ jwt, expiresAt, ... }` or `null`; refreshes when
within 60s of expiry.
