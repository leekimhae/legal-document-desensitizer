import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { join } from 'node:path';

// One local empty-window API observation. Never imports product Main/renderer.
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
app.disableHardwareAcceleration();
app.setPath('userData', config.userData);
app.setPath('sessionData', config.sessionData);
const record = { schemaVersion: 1, status: 'PENDING', versions: process.versions,
  expectedPreload: config.preload, productMainLoaded: false, productRendererLoaded: false,
  productIpcInvoked: false, ocrInvoked: false, modelLoaded: false, lifecycle: [] };
const field = value => ({ type: typeof value, constructor: value?.constructor?.name ?? null,
  value, inspected: inspect(value, { depth: 4, breakLength: Infinity }) });
let window;
app.on('before-quit', () => record.lifecycle.push('before-quit'));
app.on('will-quit', () => record.lifecycle.push('will-quit'));
process.on('exit', code => {
  record.lifecycle.push('process-exit'); record.exitCode = code;
  writeFileSync(config.receipt, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
});
try {
  await app.whenReady();
  window = new BrowserWindow({ show: false, webPreferences: { preload: config.preload,
    contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false } });
  window.on('closed', () => record.lifecycle.push('window-closed'));
  await window.loadURL('about:blank');
  const preferences = window.webContents.getLastWebPreferences();
  record.keys = Object.keys(preferences).sort();
  record.fields = Object.fromEntries(['preload', 'preloadURL', 'preloadScripts', 'contextIsolation', 'sandbox', 'nodeIntegration'].map(name => [name, field(preferences[name])]));
  record.rawPreferences = preferences;
  record.pageUrl = window.webContents.getURL();
  record.status = 'LOCAL_EMPTY_WINDOW_PREFERENCES_OBSERVED';
} catch (error) {
  record.status = 'LOCAL_PROBE_FAILED'; record.error = { message: error.message, stack: error.stack };
} finally {
  if (window && !window.isDestroyed()) window.close();
  app.quit();
}
