const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const chokidar = require('chokidar');
const { createOAuthFlow } = require('./electron/oauth');
const { createKeychain } = require('./electron/keychain');
const { CHANNEL: AUTH_TOKEN_CHANNEL } = require('./electron/tokenIpc');

const AUTH0_DOMAIN = process.env.AUTH0_DOMAIN || 'aal.us.auth0.com';
const AUTH0_CLIENT_ID = process.env.AUTH0_CLIENT_ID || 'MrXOnnkHOmbrpXLpj7VU2qPRAyo63VSR';
const OAUTH_CALLBACK_PORT = 8085;

function makeAwaitRedirect(port) {
  return (_state) => new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname !== '/callback') { res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<h2>Login complete. You may close this tab.</h2>');
      server.close();
      const error = url.searchParams.get('error');
      if (error) { reject(new Error(url.searchParams.get('error_description') || error)); return; }
      resolve({ code: url.searchParams.get('code'), state: url.searchParams.get('state') });
    });
    server.listen(port, '127.0.0.1');
    server.on('error', reject);
    setTimeout(() => { server.close(); reject(new Error('auth timeout after 120s')); }, 120_000);
  });
}

const DEV_URL = 'http://localhost:5173';
const isDev = process.env.NODE_ENV === 'development';
const MIN_SPLASH_MS = 1000;

let keyCache = {};

function keysPath() {
  return path.join(app.getPath('userData'), 'api-keys.enc.json');
}

function loadKeyCache() {
  if (!safeStorage.isEncryptionAvailable()) return;
  let stored = {};
  try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
  keyCache = {};
  for (const [k, v] of Object.entries(stored)) {
    try { keyCache[k] = safeStorage.decryptString(Buffer.from(v, 'base64')); } catch {}
  }
}

function createSplash() {
  const splash = new BrowserWindow({
    width: 480,
    height: 480,
    frame: false,
    resizable: false,
    movable: false,
    center: true,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: { contextIsolation: true }
  });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  splash.shownAt = Date.now();
  return splash;
}

function createWindow(splash) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Ourobores',
    show: false,
    backgroundColor: '#000000',
    icon: path.join(__dirname, 'assets', 'ourobores-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.once('ready-to-show', () => {
    const elapsed = splash ? Date.now() - splash.shownAt : MIN_SPLASH_MS;
    const wait = Math.max(0, MIN_SPLASH_MS - elapsed);
    setTimeout(() => {
      win.show();
      if (splash && !splash.isDestroyed()) splash.close();
    }, wait);
  });

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  const splash = createSplash();
  const win = createWindow(splash);
  const { initUpdater } = require('./electron/updater');
  initUpdater();
  let runProcess = null;
  let activeWatcher = null;
  loadKeyCache();

  let _realKeytar = null;
  try { _realKeytar = require('keytar'); } catch {}

  const keytarShim = {
    setPassword(service, account, password) {
      if (_realKeytar) return _realKeytar.setPassword(service, account, password);
      if (!safeStorage.isEncryptionAvailable()) return;
      let stored = {};
      try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
      stored[`${service}:${account}`] = safeStorage.encryptString(password).toString('base64');
      fs.writeFileSync(keysPath(), JSON.stringify(stored), 'utf8');
    },
    getPassword(service, account) {
      if (_realKeytar) return _realKeytar.getPassword(service, account);
      let stored = {};
      try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch { return null; }
      const enc = stored[`${service}:${account}`];
      if (!enc) return null;
      try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); } catch { return null; }
    },
    deletePassword(service, account) {
      if (_realKeytar) return _realKeytar.deletePassword(service, account);
      let stored = {};
      try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
      delete stored[`${service}:${account}`];
      fs.writeFileSync(keysPath(), JSON.stringify(stored), 'utf8');
    },
  };

  const keychain = createKeychain(keytarShim);
  const oauthFlow = createOAuthFlow({
    fetch,
    openBrowser: (url) => shell.openExternal(url),
    awaitRedirect: makeAwaitRedirect(OAUTH_CALLBACK_PORT),
    keychain,
    config: {
      authEndpoint: `https://${AUTH0_DOMAIN}/authorize`,
      tokenEndpoint: `https://${AUTH0_DOMAIN}/oauth/token`,
      clientId: AUTH0_CLIENT_ID,
      redirectUri: `http://localhost:${OAUTH_CALLBACK_PORT}/callback`,
      scope: 'openid profile email offline_access',
    },
  });
  let lastShapedToken = null;

  ipcMain.handle('auth0:login', async () => {
    try {
      lastShapedToken = await oauthFlow.login('default');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('auth0:logout', async () => {
    lastShapedToken = null;
    try { await keychain.clearRefreshToken('default'); } catch {}
    return { ok: true };
  });

  ipcMain.handle(AUTH_TOKEN_CHANNEL, async () => {
    if (lastShapedToken && lastShapedToken.expiresAt > Date.now() + 60_000) {
      return lastShapedToken;
    }
    try {
      lastShapedToken = await oauthFlow.refresh('default');
      return lastShapedToken;
    } catch {
      lastShapedToken = null;
      return null;
    }
  });

  ipcMain.on('run:start', (_event, { projectSlug, capUsd, resumeId, workDir, autoAcceptPermissions, aiSettings }) => {
    if (runProcess) return;

    const orchestratorPath = path.join(__dirname, '..', 'orchestrator', 'index.js');
    const args = ['--project-slug', projectSlug, '--cap-usd', String(capUsd)];
    if (resumeId) args.push('--resume', resumeId);
    if (workDir) args.push('--work-dir', workDir);
    if (autoAcceptPermissions) args.push('--auto-accept-permissions');
    if (aiSettings) {
      const { inputAI, buildAI, qaAI } = aiSettings;
      if (inputAI) {
        args.push('--input-effort', inputAI.effort);
        args.push('--input-cost-cap', String(inputAI.costCap));
        args.push('--input-timeout', String(inputAI.timeoutSec));
        args.push('--input-max-retries', String(inputAI.maxRetries));
      }
      if (buildAI) {
        args.push('--build-effort', buildAI.effort);
        args.push('--build-cost-cap', String(buildAI.costCap));
        args.push('--build-timeout', String(buildAI.timeoutSec));
        args.push('--build-max-retries', String(buildAI.maxRetries));
      }
      if (qaAI) {
        args.push('--qa-effort', qaAI.effort);
        args.push('--qa-cost-cap', String(qaAI.costCap));
        args.push('--qa-timeout', String(qaAI.timeoutSec));
        args.push('--qa-max-retries', String(qaAI.maxRetries));
      }
    }

    runProcess = spawn('node', [orchestratorPath, ...args], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ...keyCache }
    });

    const sendLines = (data, stream) => {
      data.toString().split('\n').forEach(line => {
        if (line) win.webContents.send('run:output', { line, stream });
      });
    };

    runProcess.stdout.on('data', (data) => sendLines(data, 'stdout'));
    runProcess.stderr.on('data', (data) => sendLines(data, 'stderr'));

    runProcess.on('close', (code) => {
      win.webContents.send('run:done', { exitCode: code });
      runProcess = null;
    });
  });

  ipcMain.on('run:input', (_event, { text }) => {
    if (runProcess && runProcess.stdin) {
      runProcess.stdin.write(text + '\n');
    }
  });

  ipcMain.on('run:stop', () => {
    if (runProcess) {
      runProcess.kill();
      runProcess = null;
    }
  });

  ipcMain.handle('auth:check', async () => {
    try {
      execFileSync('claude', ['-p', 'ping', '--output-format', 'json'], {
        timeout: 12000,
        stdio: ['pipe', 'pipe', 'pipe'],
        encoding: 'utf8'
      });
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('auth:login', async () => {
    return new Promise((resolve) => {
      const proc = spawn('claude', ['auth', 'login'], {
        stdio: 'inherit',
        shell: true
      });
      proc.on('close', (code) => resolve({ exitCode: code }));
      proc.on('error', () => resolve({ exitCode: 1 }));
    });
  });

  ipcMain.handle('dialog:pick-folder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('filetree:start', (_e, dirPath) => {
    if (activeWatcher) { activeWatcher.close(); activeWatcher = null; }
    if (!dirPath) return;

    activeWatcher = chokidar.watch(dirPath, {
      ignored: /(^|[/\\])\.(git|node_modules)/,
      persistent: true,
      ignoreInitial: false,
      depth: 8
    });

    const send = (event, filePath) => {
      const rel = filePath.replace(dirPath, '').replace(/^[/\\]/, '');
      if (rel) win.webContents.send('filetree:event', { event, path: rel });
    };

    activeWatcher.on('add',       p => send('add',       p));
    activeWatcher.on('addDir',    p => send('addDir',    p));
    activeWatcher.on('unlink',    p => send('unlink',    p));
    activeWatcher.on('unlinkDir', p => send('unlinkDir', p));
    activeWatcher.on('ready',     () => win.webContents.send('filetree:ready'));
  });

  ipcMain.handle('filetree:stop', () => {
    if (activeWatcher) { activeWatcher.close(); activeWatcher = null; }
  });

  ipcMain.handle('ledger:read', () => {
    const { readLedger } = require(path.join(__dirname, '..', 'orchestrator', 'ledger'));
    try {
      return readLedger(path.join(__dirname, '..', 'runs'));
    } catch {
      return [];
    }
  });

  ipcMain.handle('shell:open-path', async (_e, filePath) => {
    const err = await shell.openPath(filePath);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('shell:show-in-folder', (_e, filePath) => {
    shell.showItemInFolder(filePath);
    return { ok: true };
  });

  const VAULT_ROOT = path.join(__dirname, '..', 'vault');

  ipcMain.handle('memory:list', () => {
    function walk(dir, base) {
      let results = [];
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return results; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        const rel = path.join(base, e.name);
        if (e.isDirectory()) {
          results = results.concat(walk(full, rel));
        } else if (e.name.endsWith('.md') || e.name.endsWith('.yml') || e.name.endsWith('.yaml')) {
          try { results.push({ path: rel, fullPath: full, size: fs.statSync(full).size }); } catch { /* file vanished */ }
        }
      }
      return results;
    }
    return walk(VAULT_ROOT, '');
  });

  ipcMain.handle('memory:read', (_e, relPath) => {
    const full = path.join(VAULT_ROOT, relPath);
    if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
    try {
      return { ok: true, content: fs.readFileSync(full, 'utf8') };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('memory:delete', (_e, relPath) => {
    const full = path.join(VAULT_ROOT, relPath);
    if (!full.startsWith(VAULT_ROOT)) return { ok: false, error: 'path escape' };
    try {
      fs.unlinkSync(full);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('clipboard:write', (_e, text) => {
    const { clipboard } = require('electron');
    clipboard.writeText(text);
    return { ok: true };
  });

  const WALLET_SERVER_URL = process.env.WALLET_SERVER_URL || 'http://localhost:3000';

  ipcMain.handle('wallet:topup', async (_e, { amountUsd, jwt }) => {
    if (!jwt) return { ok: false, error: 'Not authenticated. Log in via Settings to top up.' };
    try {
      const res = await fetch(WALLET_SERVER_URL + '/wallet/topup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt,
        },
        body: JSON.stringify({ amountUsd }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.error || 'Server error ' + res.status };
      if (body.checkoutUrl) {
        try {
          await shell.openExternal(body.checkoutUrl);
          return { ok: true, checkoutUrl: body.checkoutUrl };
        } catch (openErr) {
          return { ok: false, error: 'Failed to open browser: ' + openErr.message, url: body.checkoutUrl };
        }
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('settings:get-key', (_e, name) => {
    return keyCache[name] ? '***' : null;
  });

  ipcMain.handle('settings:set-key', (_e, name, value) => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Encryption not available' };
      let stored = {};
      try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
      stored[name] = safeStorage.encryptString(value).toString('base64');
      fs.writeFileSync(keysPath(), JSON.stringify(stored), 'utf8');
      loadKeyCache();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('settings:clear-key', (_e, name) => {
    let stored = {};
    try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
    delete stored[name];
    fs.writeFileSync(keysPath(), JSON.stringify(stored), 'utf8');
    loadKeyCache();
    return { ok: true };
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
