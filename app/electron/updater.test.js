'use strict';

const fs = require('fs');
const path = require('path');

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: jest.fn() },
  ipcRenderer: {
    send: jest.fn(),
    invoke: jest.fn(),
    on: jest.fn(),
    removeListener: jest.fn(),
    removeAllListeners: jest.fn(),
  },
}), { virtual: true });

jest.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    on: jest.fn(),
    setFeedURL: jest.fn(),
    checkForUpdates: jest.fn(async () => ({})),
    downloadUpdate: jest.fn(async () => {}),
    quitAndInstall: jest.fn(),
  },
}), { virtual: true });

const { FEED_URL, ARTIFACT_NAME, CHANNELS, getFeedConfig, resolveChannel } = require('./updaterConfig');
const {
  createUpdater,
  initUpdater,
  reduceUpdateState,
  shouldEnableUpdater,
  CHANNEL_NAMES,
} = require('./updater');

const flush = () => new Promise((resolve) => setImmediate(resolve));

function makeAutoUpdater() {
  const listeners = {};
  return {
    listeners,
    autoDownload: true,
    on: jest.fn((evt, fn) => { listeners[evt] = fn; }),
    emit: (evt, ...args) => listeners[evt](...args),
    setFeedURL: jest.fn(),
    checkForUpdates: jest.fn(async () => ({})),
    downloadUpdate: jest.fn(async () => {}),
    quitAndInstall: jest.fn(),
  };
}

function fakeWindow() {
  return { isDestroyed: () => false, webContents: { send: jest.fn() } };
}

function makeUpdater(overrides = {}) {
  const autoUpdater = makeAutoUpdater();
  const win = fakeWindow();
  const deps = {
    enabled: true,
    channel: 'stable',
    autoUpdater,
    dialog: { showMessageBox: jest.fn(async () => ({ response: 1 })) },
    ipcMain: { handle: jest.fn() },
    getWindows: () => [win],
    ...overrides,
  };
  const updater = createUpdater(deps);
  return { updater, autoUpdater, win, deps };
}

function loadPreload() {
  let electron;
  jest.isolateModules(() => {
    electron = require('electron');
    require('../preload');
  });
  const api = electron.contextBridge.exposeInMainWorld.mock.calls.find((c) => c[0] === 'aal')[1];
  return { api, ipcRenderer: electron.ipcRenderer };
}

const BASE = Object.freeze({ status: 'idle', channel: 'stable', version: null, percent: 0, message: null });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

describe('builder feed contract', () => {
  const builder = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'electron-builder.json'), 'utf8'));

  test('publish is a generic provider at the feed URL on the stable channel', () => {
    expect(builder.publish).toEqual([{ provider: 'generic', url: FEED_URL, channel: 'latest' }]);
  });

  test('no GitHub placeholder remains', () => {
    expect(JSON.stringify(builder)).not.toMatch(/YOUR_GITHUB_ORG|"provider":\s*"github"/);
  });

  test('artifactName matches the exported contract', () => {
    expect(builder.artifactName).toBe(ARTIFACT_NAME);
    expect(ARTIFACT_NAME).toBe('Agentic-Assembly-Line-${version}-${arch}.${ext}');
  });

  test('mac ships a zip target alongside dmg', () => {
    const targets = builder.mac.target.map((t) => t.target);
    expect(targets).toEqual(expect.arrayContaining(['dmg', 'zip']));
  });
});

describe('updaterConfig', () => {
  test('feed URL is the api releases host', () => {
    expect(FEED_URL).toBe('https://api.greensidegaming.org/releases');
  });

  test('channel file names match the contract', () => {
    expect(CHANNELS.stable).toEqual({ updaterChannel: 'latest', winFile: 'latest.yml', macFile: 'latest-mac.yml' });
    expect(CHANNELS.beta).toEqual({ updaterChannel: 'beta', winFile: 'beta.yml', macFile: 'beta-mac.yml' });
  });

  test('getFeedConfig returns the generic provider for stable and beta', () => {
    expect(getFeedConfig('stable')).toEqual({ provider: 'generic', url: FEED_URL, channel: 'latest' });
    expect(getFeedConfig('beta')).toEqual({ provider: 'generic', url: FEED_URL, channel: 'beta' });
  });

  test('unknown or missing channel falls back to stable', () => {
    expect(resolveChannel('nightly')).toBe('stable');
    expect(resolveChannel(undefined)).toBe('stable');
    expect(resolveChannel('__proto__')).toBe('stable');
    expect(getFeedConfig('bogus').channel).toBe('latest');
  });
});

describe('shouldEnableUpdater', () => {
  test('unpackaged (dev) runs are disabled even in production', () => {
    expect(shouldEnableUpdater({ isPackaged: false, env: { NODE_ENV: 'production' } })).toBe(false);
  });

  test('packaged runs are enabled when NODE_ENV is unset', () => {
    expect(shouldEnableUpdater({ isPackaged: true, env: {} })).toBe(true);
  });

  test('packaged runs with NODE_ENV=development are disabled', () => {
    expect(shouldEnableUpdater({ isPackaged: true, env: { NODE_ENV: 'development' } })).toBe(false);
  });
});

describe('reduceUpdateState', () => {
  test('checking sets status and clears message', () => {
    const next = reduceUpdateState({ ...BASE, message: 'old' }, { type: 'checking' });
    expect(next).toMatchObject({ status: 'checking', message: null });
  });

  test('available records the version and resets percent', () => {
    const next = reduceUpdateState({ ...BASE, percent: 50 }, { type: 'available', version: '1.2.0' });
    expect(next).toMatchObject({ status: 'available', version: '1.2.0', percent: 0 });
  });

  test('not-available returns to idle', () => {
    const next = reduceUpdateState({ ...BASE, status: 'checking' }, { type: 'not-available', version: '0.1.0' });
    expect(next).toMatchObject({ status: 'idle', version: '0.1.0' });
  });

  test('progress rounds and clamps percent into 0..100', () => {
    const s = (p) => reduceUpdateState(BASE, { type: 'progress', percent: p }).percent;
    expect(s(42.6)).toBe(43);
    expect(s(250)).toBe(100);
    expect(s(-5)).toBe(0);
    expect(s(NaN)).toBe(0);
    expect(s(undefined)).toBe(0);
  });

  test('downloaded sets status, version and percent 100', () => {
    const next = reduceUpdateState(BASE, { type: 'downloaded', version: '1.2.0' });
    expect(next).toMatchObject({ status: 'downloaded', version: '1.2.0', percent: 100 });
  });

  test('error keeps only the message, never the stack', () => {
    const err = new Error('boom');
    const next = reduceUpdateState(BASE, { type: 'error', error: err });
    expect(next).toMatchObject({ status: 'error', message: 'boom' });
    expect(Object.keys(next).sort()).toEqual(['channel', 'message', 'percent', 'status', 'version']);
  });

  test('error message is capped at 300 characters', () => {
    const next = reduceUpdateState(BASE, { type: 'error', error: new Error('x'.repeat(1000)) });
    expect(next.message).toHaveLength(300);
  });

  test('every reduced state survives a JSON round trip', () => {
    const states = [
      reduceUpdateState(BASE, { type: 'checking' }),
      reduceUpdateState(BASE, { type: 'available', version: '1.2.0' }),
      reduceUpdateState(BASE, { type: 'progress', percent: 10 }),
      reduceUpdateState(BASE, { type: 'downloaded', version: '1.2.0' }),
      reduceUpdateState(BASE, { type: 'error', error: new Error('e') }),
    ];
    for (const s of states) expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  test('unknown event returns the same object', () => {
    expect(reduceUpdateState(BASE, { type: 'nope' })).toBe(BASE);
  });
});

describe('dev skip', () => {
  test('disabled controller never touches autoUpdater on start', () => {
    const { updater, autoUpdater } = makeUpdater({ enabled: false });
    updater.start();
    expect(autoUpdater.on).not.toHaveBeenCalled();
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.getState().status).toBe('idle');
  });

  test('initUpdater in an unpackaged run skips electron-updater entirely', () => {
    const { autoUpdater } = require('electron-updater');
    const updater = initUpdater({
      app: { isPackaged: false },
      ipcMain: { handle: jest.fn() },
      dialog: { showMessageBox: jest.fn() },
      BrowserWindow: { getAllWindows: () => [] },
      env: { NODE_ENV: 'production' },
    });
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(updater.getState()).toMatchObject({ status: 'idle', channel: 'stable' });
  });
});

describe('feed configuration on start', () => {
  test('start sets the feed from config and checks once', async () => {
    const { updater, autoUpdater } = makeUpdater();
    await updater.start();
    expect(autoUpdater.autoDownload).toBe(false);
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({
      provider: 'generic',
      url: 'https://api.greensidegaming.org/releases',
      channel: 'latest',
    });
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  test('beta channel selects the beta feed file', async () => {
    const { updater, autoUpdater } = makeUpdater({ channel: 'beta' });
    await updater.start();
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith(expect.objectContaining({ channel: 'beta', url: FEED_URL }));
    expect(updater.getState().channel).toBe('beta');
  });
});

describe('event wiring and state transitions', () => {
  test('checking-for-update moves to checking and broadcasts to windows', () => {
    const { updater, autoUpdater, win } = makeUpdater();
    updater.start();
    autoUpdater.emit('checking-for-update');
    expect(updater.getState().status).toBe('checking');
    expect(win.webContents.send).toHaveBeenCalledWith('updater:state', expect.objectContaining({ status: 'checking' }));
  });

  test('destroyed windows are skipped when broadcasting', () => {
    const win = { isDestroyed: () => true, webContents: { send: jest.fn() } };
    const { updater, autoUpdater } = makeUpdater({ getWindows: () => [win] });
    updater.start();
    autoUpdater.emit('checking-for-update');
    expect(win.webContents.send).not.toHaveBeenCalled();
  });

  test('update-available with Later leaves the update available and does not download', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(updater.getState()).toMatchObject({ status: 'available', version: '1.2.0' });
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  test('update-available with Download starts the download', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(updater.getState().status).toBe('downloading');
  });

  test('download-progress updates percent while downloading', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('download-progress', { percent: 37.2 });
    expect(updater.getState()).toMatchObject({ status: 'downloading', percent: 37 });
  });

  test('update-downloaded moves to downloaded; Restart calls quitAndInstall', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    updater.start();
    autoUpdater.emit('update-downloaded', { version: '1.2.0' });
    expect(updater.getState()).toMatchObject({ status: 'downloaded', version: '1.2.0', percent: 100 });
    await flush();
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  test('update-downloaded with Later does not install', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    updater.start();
    autoUpdater.emit('update-downloaded', { version: '1.2.0' });
    await flush();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });

  test('update-not-available returns to idle', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('checking-for-update');
    autoUpdater.emit('update-not-available', { version: '0.1.0' });
    expect(updater.getState()).toMatchObject({ status: 'idle', version: '0.1.0' });
  });
});

describe('error surfacing', () => {
  test('autoUpdater error event lands in state with its message', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('error', new Error('net down'));
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'net down' });
  });

  test('a rejected check surfaces as error state and returns a reason', async () => {
    const { updater, autoUpdater } = makeUpdater();
    autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('ENOTFOUND api.greensidegaming.org'));
    const result = await updater.checkNow();
    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'ENOTFOUND api.greensidegaming.org' });
  });

  test('a failed download surfaces as error state', async () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    autoUpdater.downloadUpdate.mockRejectedValueOnce(new Error('sha512 mismatch'));
    const result = await updater.downloadNow();
    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'sha512 mismatch' });
  });

  test('a failed update prompt is surfaced, not left as an unhandled rejection', async () => {
    const { updater, autoUpdater, deps } = makeUpdater();
    deps.dialog.showMessageBox.mockRejectedValueOnce(new Error('dialog closed'));
    updater.start();
    autoUpdater.emit('update-available', { version: '1.2.0' });
    await flush();
    expect(updater.getState()).toMatchObject({ status: 'error', message: 'dialog closed' });
  });
});

describe('command guards', () => {
  test('downloadNow refuses unless an update is available', async () => {
    const { updater, autoUpdater } = makeUpdater();
    expect(await updater.downloadNow()).toEqual({ ok: false, reason: 'not-available' });
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  test('installNow refuses unless an update is downloaded', () => {
    const { updater, autoUpdater } = makeUpdater();
    expect(updater.installNow()).toEqual({ ok: false, reason: 'not-downloaded' });
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });

  test('checkNow refuses while a download is in flight', () => {
    const { updater, autoUpdater } = makeUpdater();
    updater.start();
    autoUpdater.emit('download-progress', { percent: 10 });
    return expect(updater.checkNow()).resolves.toEqual({ ok: false, reason: 'busy' });
  });

  test('disabled controller reports disabled from every command', async () => {
    const { updater } = makeUpdater({ enabled: false });
    expect(await updater.checkNow()).toEqual({ ok: false, reason: 'disabled' });
    expect(await updater.downloadNow()).toEqual({ ok: false, reason: 'disabled' });
    expect(updater.installNow()).toEqual({ ok: false, reason: 'disabled' });
  });
});

describe('IPC registration', () => {
  test('registers exactly the four invoke channels with the contract names', () => {
    const { deps } = makeUpdater();
    const names = deps.ipcMain.handle.mock.calls.map((c) => c[0]);
    expect(names).toEqual(['updater:get-state', 'updater:check', 'updater:download', 'updater:install']);
  });

  test('get-state handler returns a plain serialisable copy', () => {
    const { deps, updater } = makeUpdater();
    const handler = deps.ipcMain.handle.mock.calls.find((c) => c[0] === 'updater:get-state')[1];
    const out = handler({});
    expect(out).toEqual(updater.getState());
    expect(out).not.toBe(updater.getState());
  });

  test('CHANNEL_NAMES are the frozen contract strings', () => {
    expect(CHANNEL_NAMES).toEqual({
      getState: 'updater:get-state',
      check: 'updater:check',
      download: 'updater:download',
      install: 'updater:install',
      state: 'updater:state',
    });
  });
});

describe('preload aal.updater', () => {
  test('exposes the namespace with the agreed methods', () => {
    const { api } = loadPreload();
    expect(Object.keys(api.updater).sort()).toEqual(['checkNow', 'downloadNow', 'getState', 'installNow', 'off', 'onState']);
  });

  test('onState forwards state and its unsubscribe removes the same listener', () => {
    const { api, ipcRenderer } = loadPreload();
    const cb = jest.fn();
    const unsubscribe = api.updater.onState(cb);
    const handler = ipcRenderer.on.mock.calls.find((c) => c[0] === 'updater:state')[1];
    handler({}, { status: 'checking' });
    expect(cb).toHaveBeenCalledWith({ status: 'checking' });
    unsubscribe();
    expect(ipcRenderer.removeListener).toHaveBeenCalledWith('updater:state', handler);
  });

  test('preload uses the same channel strings as updater.js', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
    for (const name of Object.values(CHANNEL_NAMES)) {
      expect(src).toContain(`'${name}'`);
    }
  });
});
