const { contextBridge, ipcRenderer } = require('electron');

let cachedAuth0Token = null;

contextBridge.exposeInMainWorld('aal', {
  startRun:  (config) => ipcRenderer.send('run:start', config),
  stopRun:   () => ipcRenderer.send('run:stop'),
  sendInput: (text) => ipcRenderer.send('run:input', { text }),
  onOutput:  (cb) => ipcRenderer.on('run:output', (_e, data) => cb(data)),
  onDone:    (cb) => ipcRenderer.on('run:done',   (_e, data) => cb(data)),
  off:       (channel) => ipcRenderer.removeAllListeners(channel),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  config: {
    get: () => ipcRenderer.invoke('config:get'),
  },
  settings: {
    getKey:   (name)        => ipcRenderer.invoke('settings:get-key', name),
    setKey:   (name, value) => ipcRenderer.invoke('settings:set-key', name, value),
    clearKey: (name)        => ipcRenderer.invoke('settings:clear-key', name)
  },
  fileTree: {
    start:   (dir) => ipcRenderer.invoke('filetree:start', dir),
    stop:    ()    => ipcRenderer.invoke('filetree:stop'),
    onEvent: (cb)  => ipcRenderer.on('filetree:event', (_e, data) => cb(data)),
    onReady: (cb)  => ipcRenderer.on('filetree:ready', () => cb()),
    off:     ()    => {
      ipcRenderer.removeAllListeners('filetree:event');
      ipcRenderer.removeAllListeners('filetree:ready');
    }
  },
  auth: {
    check: () => ipcRenderer.invoke('auth:check'),
    login: () => ipcRenderer.invoke('auth:login'),
    auth0Login: async () => {
      const result = await ipcRenderer.invoke('auth0:login');
      if (result && result.ok) {
        const shaped = await ipcRenderer.invoke('auth:getToken');
        if (shaped && shaped.jwt) cachedAuth0Token = shaped.jwt;
      }
      return result;
    },
    auth0Logout: async () => {
      const result = await ipcRenderer.invoke('auth0:logout');
      cachedAuth0Token = null;
      return result;
    },
    loadToken: async () => {
      const shaped = await ipcRenderer.invoke('auth:getToken');
      if (shaped && shaped.jwt) cachedAuth0Token = shaped.jwt;
      return !!cachedAuth0Token;
    },
    getToken: () => cachedAuth0Token || '',
  },
  ledger: {
    read: () => ipcRenderer.invoke('ledger:read')
  },
  shell: {
    openPath:     (p) => ipcRenderer.invoke('shell:open-path', p),
    showInFolder: (p) => ipcRenderer.invoke('shell:show-in-folder', p),
  },
  memory: {
    list:   ()        => ipcRenderer.invoke('memory:list'),
    read:   (relPath) => ipcRenderer.invoke('memory:read', relPath),
    delete: (relPath) => ipcRenderer.invoke('memory:delete', relPath),
  },
  clipboard: {
    writeText: (text) => ipcRenderer.invoke('clipboard:write', text),
  },
  wallet: {
    topup: async (amountUsd) => {
      const shaped = await ipcRenderer.invoke('auth:getToken');
      if (shaped && shaped.jwt) cachedAuth0Token = shaped.jwt;
      return ipcRenderer.invoke('wallet:topup', { amountUsd, jwt: shaped && shaped.jwt });
    },
    balance: () => ipcRenderer.invoke('ledger:read'),
  },
  updater: {
    getState:    () => ipcRenderer.invoke('updater:get-state'),
    checkNow:    () => ipcRenderer.invoke('updater:check'),
    downloadNow: () => ipcRenderer.invoke('updater:download'),
    installNow:  () => ipcRenderer.invoke('updater:install'),
    onState: (cb) => {
      const handler = (_e, state) => cb(state);
      ipcRenderer.on('updater:state', handler);
      return () => ipcRenderer.removeListener('updater:state', handler);
    },
    off: () => ipcRenderer.removeAllListeners('updater:state'),
  },
});
