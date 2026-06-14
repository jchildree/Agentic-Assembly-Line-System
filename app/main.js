const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

const DEV_URL = 'http://localhost:5173';
const isDev = process.env.NODE_ENV === 'development';

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'AAL Desktop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  const win = createWindow();
  let runProcess = null;

  ipcMain.on('run:start', (_event, { projectSlug, capUsd, resumeId }) => {
    if (runProcess) return;

    const orchestratorPath = path.join(__dirname, '..', 'orchestrator', 'index.js');
    const args = ['--project-slug', projectSlug, '--cap-usd', String(capUsd)];
    if (resumeId) args.push('--resume', resumeId);

    runProcess = spawn('node', [orchestratorPath, ...args], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env }
    });

    runProcess.stdout.on('data', (data) => {
      win.webContents.send('run:output', { line: data.toString(), stream: 'stdout' });
    });

    runProcess.stderr.on('data', (data) => {
      win.webContents.send('run:output', { line: data.toString(), stream: 'stderr' });
    });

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

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
