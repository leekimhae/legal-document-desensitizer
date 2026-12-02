import { app, BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installWindowIpc } from './ipc/register.ts';
import type { StatusHandler } from './ipc/dispatcher.ts';
import { installWindowSecurity } from './security';
import { installWorkspaceIpc, nativeWorkspaceController } from './workspace/register.ts';
import { installProjectIpc } from './workspace/projects-register.ts';
import type { WorkspaceController } from './workspace/workspace-controller.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { installCaseIpc, nativeCaseChannel, type CaseChannel } from './case/register.ts';
import { installArtifactRestoreIpc } from './restore/register.ts';
import type { CaseChannelOptions } from './case/case-controller.ts';
import { installReleaseIpc, nativeReleaseChannel, type ReleaseChannel } from './release/register.ts';
import { installationRoot } from './sidecar/service.ts';

export interface MainWindowOptions {
  preloadPath: string;
  rendererPath: string;
  show?: boolean;
  width?: number;
  height?: number;
  useContentSize?: boolean;
  statusProvider?: StatusHandler;
  workspaceController?: WorkspaceController;
  /** Supplied by the acceptance harnesses, which drive both channels without a
   *  real user profile.  Absent in production, where the store and the session are
   *  built here so that both channels resolve the same case roots. */
  caseChannel?: CaseChannel;
  releaseChannel?: ReleaseChannel;
  /** The engine-facing dependencies of the case channel, used only when
   *  `caseChannel` is absent.  They are a required group rather than optional
   *  fields because a channel built without an `installRoot` would answer the read
   *  actions normally and refuse the three write actions - a whole half of the
   *  surface silently missing is the failure mode this shape rules out.  Tests that
   *  need the reads only pass `caseChannel` and skip this. */
  caseOptions?: CaseChannelOptions;
  /** Overridden by tests that need a throwaway engine tree; production leaves it
   *  unset and the profile directory is used. */
  caseRootBase?: string;
  /** Overrides for the parts of the options group a caller wants to set without
   *  spelling out the roots.  Only read by `caseOptions`. */
  scanTimeoutMs?: number;
  collectSecret?: CaseChannelOptions['collectSecret'];
  sendSecret?: CaseChannelOptions['sendSecret'];
  workspaceStore?: WorkspaceStore;
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const icon = join(installationRoot(), 'desktop', 'assets', 'app-icon.png');
  const iconOptions = existsSync(icon) ? { icon } : {};
  if (iconOptions.icon) app.dock?.setIcon(iconOptions.icon);
  const window = new BrowserWindow({
    title: '材料脱敏助手',
    ...iconOptions,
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

  const rawDevUrl = !app.isPackaged && process.env.CASE_REDACTOR_PORTABLE !== '1'
    ? process.env.ELECTRON_RENDERER_URL : undefined;
  const developmentUrl = rawDevUrl && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/|$)/u.test(rawDevUrl)
    ? rawDevUrl : undefined;
  const trustedUrl = developmentUrl || pathToFileURL(options.rendererPath).href;
  // One store, one session, two channels: a second store would be a second answer
  // to "which case is open".
  const store = options.workspaceStore ?? defaultStore();
  const roots = caseOptions(options);
  const channel = options.caseChannel ?? nativeCaseChannel(store, roots);
  const release = options.releaseChannel ?? nativeReleaseChannel(store, channel, roots);
  const workspace = options.workspaceController ?? nativeWorkspaceController(window, store,channel.session);
  installWindowIpc(window.webContents, trustedUrl, options.statusProvider);
  installWorkspaceIpc(window, trustedUrl, workspace, channel.session);
  installProjectIpc(window, trustedUrl, store, workspace, channel.session);
  installCaseIpc(window, trustedUrl, channel);
  installArtifactRestoreIpc(window, trustedUrl, channel, store);
  installReleaseIpc(window, trustedUrl, release);
  if (developmentUrl) {
    void window.loadURL(developmentUrl);
  } else {
    void window.loadFile(options.rendererPath);
  }

  return window;
}

function defaultStore(): WorkspaceStore {
  const local = process.env.LOCALAPPDATA;
  // No profile directory means no case can be resolved; the store still has to
  // exist because both channel installers take one, and every action that needs a
  // case root refuses with a workspace error rather than opening something else.
  return new WorkspaceStore(join(local ?? '.', 'CaseRedactor', 'workspaces'), app.getVersion());
}

/** The engine roots, taken from the profile rather than from the working
 *  directory: the packaged app has no meaningful cwd, and a sidecar resolved
 *  relative to whatever directory the process happened to start in is the kind of
 *  path that works in development and not after installation. */
function caseOptions(options: MainWindowOptions): CaseChannelOptions {
  const base = options.caseRootBase ?? join(app.getPath('userData'), 'engine');
  return {
    installRoot: join(base, 'install'),
    recoveryRoot: join(base, 'recovery'),
    scanTimeoutMs: options.scanTimeoutMs ?? 60_000,
    collectSecret: options.collectSecret,
    sendSecret: options.sendSecret,
  };
}
