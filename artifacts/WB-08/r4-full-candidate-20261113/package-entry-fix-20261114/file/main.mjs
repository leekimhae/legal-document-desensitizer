import { app } from 'electron';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const defaults = { appPath: app.getAppPath(), appData: app.getPath('appData'), userData: app.getPath('userData'), sessionData: app.getPath('sessionData') };
app.setPath('userData', join(root, 'user-data')); app.setPath('sessionData', join(root, 'session-data'));
const result = { schemaVersion: 1, electronVersion: process.versions.electron, argv: process.argv, defaultsBeforeIsolation: defaults,
  productMainLoaded: false, productRendererLoaded: false, productIpcInvoked: false, ocrInvoked: false, lifecycle: [] };
app.on('before-quit', () => result.lifecycle.push('before-quit'));
app.on('will-quit', () => result.lifecycle.push('will-quit'));
process.once('exit', code => { result.exitCode = code; result.lifecycle.push('process-exit');
  writeFileSync(join(root, 'identity-receipt.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); });
app.whenReady().then(() => { result.observed = { name: app.getName(), version: app.getVersion(), appPath: app.getAppPath() }; app.quit(); });
