import { app } from 'electron';
import { join } from 'node:path';
import { createMainWindow } from './window';

const windowAssets = {
  preloadPath: join(__dirname, '../preload/index.js'),
  rendererPath: join(__dirname, '../renderer/index.html'),
};

app.whenReady().then(() => {
  const mainWindow = createMainWindow(windowAssets);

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
    if (process.platform === 'darwin') createMainWindow(windowAssets);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
