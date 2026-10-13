const {app, BrowserWindow} = require('electron');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');
const output = process.env.WB08_PROBE_OUTPUT;
const userData = process.env.WB08_PROBE_USER_DATA;
if (!output || !userData) throw Error('PROBE_CONFIG');
mkdirSync(userData, {recursive: true});
for (const [name, directory] of [['userData', userData], ['sessionData', join(userData, 'session')], ['crashDumps', join(userData, 'crashes')]]) {
  mkdirSync(directory, {recursive: true}); app.setPath(name, directory);
}
const report = {schemaVersion: 1, kind: 'isolated-browser-window-probe',
  windowStyle: process.env.WB08_PROBE_STYLE, pid: process.pid,
  versions: process.versions, platform: process.platform, architecture: process.arch,
  showRequested: true, productImported: false, caseAccessed: false, events: []};
let window;
function capture(phase) {
  const event = {phase, at: new Date().toISOString()};
  if (window && !window.isDestroyed()) Object.assign(event, {
    isVisible: window.isVisible(), isMinimized: window.isMinimized(), isFocused: window.isFocused(),
    nativeHandleHex: window.getNativeWindowHandle().readBigUInt64LE(0).toString(16)});
  report.events.push(event); writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
}
capture('entry');
const fallback = setTimeout(() => { capture('timeout'); app.exit(3); }, 12000);
app.whenReady().then(async () => {
  window = new BrowserWindow({width: 500, height: 260, show: true,
    title: 'WB08 isolated window probe', webPreferences: {sandbox: true, contextIsolation: true, nodeIntegration: false}});
  capture('ready');
  await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>WB08 isolated window probe</title><body style="font:24px sans-serif;padding:28px">WB08 isolated window probe<br><small>No product or case data.</small></body>'));
  capture('load');
  setTimeout(() => {
    capture('settled');
    setTimeout(() => { capture('quitting'); clearTimeout(fallback); app.quit(); }, 800);
  }, 1000);
}).catch(error => {
  report.failureCode = ['ERR_FAILED', 'ERR_ABORTED'].includes(error?.code) ? error.code : 'unknown';
  capture('probe-failed'); clearTimeout(fallback); app.exit(2);
});
process.on('exit', code => { report.processExitCode = code; capture('process-exit'); });
