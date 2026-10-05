import type { WebContents } from 'electron';

export function installWindowSecurity(webContents: WebContents): void {
  webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  webContents.on('will-frame-navigate', (event) => {
    event.preventDefault();
  });
  webContents.on('will-redirect', (event) => {
    event.preventDefault();
  });
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const rendererSession = webContents.session;
  rendererSession.setPermissionCheckHandler(() => false);
  rendererSession.setPermissionRequestHandler((_requestingContents, _permission, callback) => {
    callback(false);
  });
  rendererSession.setDevicePermissionHandler(() => false);
  rendererSession.setDisplayMediaRequestHandler((_request, callback) => {
    callback({});
  });
}
