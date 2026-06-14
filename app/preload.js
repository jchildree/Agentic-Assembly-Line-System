const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aal', {
  startRun:  (config) => ipcRenderer.send('run:start', config),
  stopRun:   () => ipcRenderer.send('run:stop'),
  sendInput: (text) => ipcRenderer.send('run:input', { text }),
  onOutput:  (cb) => ipcRenderer.on('run:output', (_e, data) => cb(data)),
  onDone:    (cb) => ipcRenderer.on('run:done',   (_e, data) => cb(data)),
  off:       (channel) => ipcRenderer.removeAllListeners(channel),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  auth: {
    check: () => ipcRenderer.invoke('auth:check'),
    login: () => ipcRenderer.invoke('auth:login')
  }
});
