import { app, dialog, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { workspaceChannel, workspaceFailure } from '../../shared/workspace-contract.ts';
import { isTrustedSender } from '../ipc/sender.ts';
import { WorkspaceStore } from './workspace-store.ts';
import { createWorkspaceController, withStartupRecovery, type WorkspaceController } from './workspace-controller.ts';
import { DocumentRoutingService } from '../sidecar/document-routing-service.ts';
import { bindSidecarLifetime } from '../sidecar/lifetime.ts';

export function nativeWorkspaceController(window: BrowserWindow): WorkspaceController {
  const local = process.env.LOCALAPPDATA;
  if (!local) return { cancelActive() {}, handle: async (raw) => workspaceFailure(correlationId(raw), 'WORKSPACE_IO') };
  const store = new WorkspaceStore(join(local, 'CaseRedactor', 'workspaces'), app.getVersion());
  const router=new DocumentRoutingService(store);
  bindSidecarLifetime(app,window,router);
  const controller=createWorkspaceController(store, async (kind) => {
    const result = await dialog.showOpenDialog(window, {
      title: kind === 'create' ? '选择发布父目录（将新建 02_Agent脱敏材料）' : '选择已有的内部工作区（UUID 文件夹）',
      buttonLabel: kind === 'create' ? '在此创建发布区' : '打开工作区',
      ...(kind === 'open' ? { defaultPath: store.internalRoot } : {}),
      properties: ['openDirectory', 'dontAddToRecent'],
    });
    return result.canceled ? undefined : result.filePaths[0];
  }, async (kind) => {
    const result = await dialog.showOpenDialog(window, {
      title: kind === 'files' ? '选择要安全导入的案件材料' : '选择要安全导入的材料文件夹',
      buttonLabel: '安全导入',
      properties: kind === 'files' ? ['openFile', 'multiSelections', 'dontAddToRecent'] : ['openDirectory', 'dontAddToRecent'],
      ...(kind === 'files' ? { filters: [{ name: '支持的案件材料', extensions: ['pdf', 'docx', 'txt', 'html', 'htm'] }] } : {}),
    });
    return result.canceled ? undefined : result.filePaths;
  }, router);
  return withStartupRecovery(store,controller,()=>router.recover());
}
export function installWorkspaceIpc(window: BrowserWindow, trustedUrl: string, supplied?: WorkspaceController): void {
  const controller = supplied ?? nativeWorkspaceController(window);
  const contents = window.webContents;
  let generation = 0;
  const invalidate = () => { generation++; controller.cancelActive(); };
  contents.on('did-start-navigation', invalidate);
  contents.on('did-navigate-in-page', invalidate);
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  contents.ipc.handle(workspaceChannel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl)) return workspaceFailure(correlationId(raw), 'FORBIDDEN');
    const start = generation;
    return await controller.handle(raw, () => !contents.isDestroyed() && generation === start);
  });
}
