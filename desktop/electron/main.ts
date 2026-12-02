import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { createMainWindow } from './window';
import { isMacOS, resolveWorkspaceStoreRoot } from './platform';
import { useExistingProfile } from './profile';
import { nativeSecretPrompt } from './case/secret-prompt';
import { installationRoot } from './sidecar/service';
import { nativeCaseChannel } from './case/register';
import { nativeReleaseChannel } from './release/register';
import { WorkspaceStore } from './workspace/workspace-store';

const windowAssets = {
  preloadPath: join(__dirname, '../preload/index.js'),
  rendererPath: join(__dirname, '../renderer/index.html'),
};

useExistingProfile(app);
app.whenReady().then(() => {
  // The passphrase collector is wired here rather than left to a caller: without
  // one, `vault.seal` can only ever refuse, so "no collector" would be the app's
  // answer to every seal instead of a state after a cancelled dialog.  The
  // native prompt is spawned per seal - it holds no key between seals - and what
  // it hands back is a `Buffer` the controller zeroes when the call returns.
  const store = new WorkspaceStore(resolveWorkspaceStoreRoot({
    appDataDir: isMacOS() ? app.getPath('appData') : undefined,
  }), app.getVersion());
  const roots = { installRoot: installationRoot(),
    recoveryRoot: join(app.getPath('userData'), 'engine', 'recovery') };
  const caseChannel = nativeCaseChannel(store, { ...roots,
    scanTimeoutMs: 60_000, collectSecret: nativeSecretPrompt });
  const releaseChannel = nativeReleaseChannel(store, caseChannel, roots);
  const windowOptions = { ...windowAssets, workspaceStore: store,
    caseChannel, releaseChannel, collectSecret: nativeSecretPrompt };
  const mainWindow = createMainWindow(windowOptions);

  if (process.env.T011_SMOKE === '1') {
    mainWindow.webContents.once('did-finish-load', () => {
      const mode = process.env.ELECTRON_RENDERER_URL ? 'development' : 'production';
      console.log(JSON.stringify({ event: 't01.1-ready', mode }));
      mainWindow.close();
      app.quit();
    });
    return;
  }

  app.on('activate', () => {
    if (isMacOS() && BrowserWindow.getAllWindows().length === 0) createMainWindow(windowOptions);
  });
});

app.on('window-all-closed', () => {
  if (!isMacOS()) app.quit();
});
