import { clipboard, dialog, type BrowserWindow } from 'electron';
import { correlationId } from '../../shared/ipc-contract.ts';
import { projectChannel, projectFailure } from '../../shared/project-contract.ts';
import { isTrustedDocumentUrl, isTrustedSender } from '../ipc/sender.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import type { WorkspaceController } from './workspace-controller.ts';
import type { WorkspaceStore } from './workspace-store.ts';
import { createProjectHandler } from './projects-controller.ts';

export function installProjectIpc(
  window: BrowserWindow,
  trustedUrl: string,
  store: WorkspaceStore,
  workspace: WorkspaceController,
  session?: CaseSessionRegistry,
): void {
  const contents = window.webContents;
  let generation = 0;
  const invalidate = () => { generation++; };
  contents.on('did-start-navigation', (event) => {
    if (!event.isMainFrame || !event.isSameDocument || !isTrustedDocumentUrl(event.url, trustedUrl)) invalidate();
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame || !isTrustedDocumentUrl(url, trustedUrl)) invalidate();
  });
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  const handle = createProjectHandler({
    store,
    workspace,
    session,
    copyText: async (text: string) => {
      await clipboard.writeText(text);
      if (await clipboard.readText() !== text) throw new Error('CLIPBOARD_WRITE_FAILED');
    },
    confirmRemove: async (label, workspaceId) => {
      const answer = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: ['取消', '确认移除'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: '确认移除项目',
        message: `确定要从软件中移除案件「${label}」（${workspaceId.slice(0, 8)}）吗？`,
        detail: '此操作仅移除软件内部工作区记录与脱敏映射（移除后无法再在步骤 05 用该项目复敏），不会删除你电脑上的原始材料文件，也不会删除外部已导出的文件夹。',
      });
      return answer.response === 1;
    },
  });
  contents.ipc.handle(projectChannel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl)) return projectFailure(correlationId(raw), 'FORBIDDEN');
    const start = generation;
    return handle(raw, () => !contents.isDestroyed() && generation === start);
  });
}
