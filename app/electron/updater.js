'use strict';

const { getFeedConfig, resolveChannel } = require('./updaterConfig');

const CHANNEL_NAMES = Object.freeze({
  getState: 'updater:get-state',
  check: 'updater:check',
  download: 'updater:download',
  install: 'updater:install',
  state: 'updater:state',
});

const BUSY_STATUSES = Object.freeze(['checking', 'downloading', 'downloaded']);

function initialState(channel) {
  return { status: 'idle', channel, version: null, percent: 0, message: null };
}

function clampPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function errorMessage(err) {
  const text = err && err.message ? String(err.message) : String(err || 'Unknown updater error');
  return text.slice(0, 300);
}

function reduceUpdateState(state, event) {
  switch (event.type) {
    case 'checking':
      return { ...state, status: 'checking', message: null };
    case 'available':
      return { ...state, status: 'available', version: event.version || null, percent: 0, message: null };
    case 'not-available':
      return { ...state, status: 'idle', version: event.version || null, percent: 0, message: null };
    case 'progress':
      return { ...state, status: 'downloading', percent: clampPercent(event.percent), message: null };
    case 'downloaded':
      return { ...state, status: 'downloaded', version: event.version || state.version, percent: 100, message: null };
    case 'error':
      return { ...state, status: 'error', message: errorMessage(event.error) };
    default:
      return state;
  }
}

function shouldEnableUpdater({ isPackaged, env }) {
  if (isPackaged !== true) return false;
  return env.NODE_ENV !== 'development';
}

function createUpdater({ enabled, channel, autoUpdater, dialog, ipcMain, getWindows }) {
  let state = initialState(channel);

  function publish(next) {
    state = next;
    for (const win of getWindows()) {
      if (!win.isDestroyed()) win.webContents.send(CHANNEL_NAMES.state, { ...state });
    }
  }

  function apply(event) {
    publish(reduceUpdateState(state, event));
  }

  function fail(err) {
    console.error('[updater]', errorMessage(err));
    apply({ type: 'error', error: err });
  }

  function getState() {
    return { ...state };
  }

  async function checkNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (BUSY_STATUSES.includes(state.status)) return { ok: false, reason: 'busy' };
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      fail(err);
      return { ok: false, reason: 'error' };
    }
  }

  async function downloadNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (state.status !== 'available') return { ok: false, reason: 'not-available' };
    apply({ type: 'progress', percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      fail(err);
      return { ok: false, reason: 'error' };
    }
  }

  function installNow() {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (state.status !== 'downloaded') return { ok: false, reason: 'not-downloaded' };
    autoUpdater.quitAndInstall();
    return { ok: true };
  }

  ipcMain.handle(CHANNEL_NAMES.getState, () => getState());
  ipcMain.handle(CHANNEL_NAMES.check, () => checkNow());
  ipcMain.handle(CHANNEL_NAMES.download, () => downloadNow());
  ipcMain.handle(CHANNEL_NAMES.install, () => installNow());

  function promptDownload() {
    return dialog.showMessageBox({
      type: 'info',
      title: 'Update Available',
      message: 'A new version of Agentic Assembly Line is available. Download now?',
      buttons: ['Download', 'Later'],
    }).then(({ response }) => (response === 0 ? downloadNow() : null))
      .catch(fail);
  }

  function promptInstall() {
    return dialog.showMessageBox({
      type: 'info',
      title: 'Update Ready',
      message: 'Update downloaded. Restart to apply?',
      buttons: ['Restart', 'Later'],
    }).then(({ response }) => (response === 0 ? installNow() : null))
      .catch(fail);
  }

  function start() {
    if (!enabled) return undefined;
    autoUpdater.autoDownload = false;
    autoUpdater.setFeedURL(getFeedConfig(channel));
    autoUpdater.on('checking-for-update', () => apply({ type: 'checking' }));
    autoUpdater.on('update-available', (info) => {
      apply({ type: 'available', version: info && info.version });
      promptDownload();
    });
    autoUpdater.on('update-not-available', (info) => apply({ type: 'not-available', version: info && info.version }));
    autoUpdater.on('download-progress', (p) => apply({ type: 'progress', percent: p && p.percent }));
    autoUpdater.on('update-downloaded', (info) => {
      apply({ type: 'downloaded', version: info && info.version });
      promptInstall();
    });
    autoUpdater.on('error', (err) => fail(err));
    return checkNow();
  }

  return { getState, checkNow, downloadNow, installNow, start };
}

function initUpdater({ app, ipcMain, dialog, BrowserWindow, env = process.env }) {
  const enabled = shouldEnableUpdater({ isPackaged: app.isPackaged, env });
  const autoUpdater = enabled ? require('electron-updater').autoUpdater : null;
  const updater = createUpdater({
    enabled,
    channel: resolveChannel(env.AAL_UPDATE_CHANNEL),
    autoUpdater,
    dialog,
    ipcMain,
    getWindows: () => BrowserWindow.getAllWindows(),
  });
  updater.start();
  return updater;
}

module.exports = { initUpdater, createUpdater, reduceUpdateState, shouldEnableUpdater, CHANNEL_NAMES };
