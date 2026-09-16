import { BrowserWindow } from 'electron';
import { pathToFileURL } from 'node:url';
import { installWindowIpc } from './ipc/register.ts';
import type { StatusHandler } from './ipc/dispatcher.ts';
import { installWindowSecurity } from './security';
import { installWorkspaceIpc } from './workspace/register.ts';
import type { WorkspaceController } from './workspace/workspace-controller.ts';

export interface MainWindowOptions {
  preloadPath: string;
  rendererPath: string;
  show?: boolean;
  width?: number;
  height?: number;
  useContentSize?: boolean;
  statusProvider?: StatusHandler;
  workspaceController?: WorkspaceController;
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    width: options.width ?? 1200,
    height: options.height ?? 780,
    minWidth: 960,
    minHeight: 640,
    show: options.show ?? true,
    useContentSize: options.useContentSize ?? false,
    autoHideMenuBar: true,
    backgroundColor: '#f3f0ea',
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
    },
  });

  installWindowSecurity(window.webContents);

  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  installWindowIpc(window.webContents, developmentUrl || pathToFileURL(options.rendererPath).href, options.statusProvider);
  installWorkspaceIpc(window, developmentUrl || pathToFileURL(options.rendererPath).href, options.workspaceController);
  if (developmentUrl) {
    void window.loadURL(developmentUrl);
  } else {
    void window.loadFile(options.rendererPath);
  }

  return window;
}
