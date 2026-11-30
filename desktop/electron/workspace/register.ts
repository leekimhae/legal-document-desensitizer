import { app, dialog, type BrowserWindow } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { workspaceChannel, workspaceFailure, workspaceRequestSchema } from '../../shared/workspace-contract.ts';
import { isTrustedDocumentUrl, isTrustedSender } from '../ipc/sender.ts';
import { WorkspaceStore } from './workspace-store.ts';
import { createWorkspaceController, withStartupRecovery, type WorkspaceController } from './workspace-controller.ts';
import { DocumentRoutingService } from '../sidecar/document-routing-service.ts';
import { bindSidecarLifetime } from '../sidecar/lifetime.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import { noteWorkspaceStep as noteStep } from './switch-steps.ts';
import { installationRoot } from '../sidecar/service.ts';
import {ParsingBatchService} from '../sidecar/parsing-batch-service.ts';
import { atomicWrite } from './atomic-file.ts';
import { plainDirectory } from './layout.ts';

export function nativeWorkspaceController(window: BrowserWindow, suppliedStore?: WorkspaceStore,session?:CaseSessionRegistry): WorkspaceController {
  const local = process.env.LOCALAPPDATA;
  if (!local) return { cancelActive() {}, currentWorkspace: () => null, clearWorkspace: () => null, handle: async (raw) => workspaceFailure(correlationId(raw), 'WORKSPACE_IO') };
  // The store is injectable because the case channel has to resolve the same case
  // roots; two stores would mean two readings of "the case currently open".
  const store = suppliedStore ?? new WorkspaceStore(join(local, 'CaseRedactor', 'workspaces'), app.getVersion());
  store.activateProductStoragePolicy();
  const router=new DocumentRoutingService(store, {
    onStartupRecovery: async timings => {
      const userData = await plainDirectory(app.getPath('userData'), true);
      await atomicWrite(join(userData, 'workspace-recovery.json'), JSON.stringify(timings) + '\n', 'replace');
    },
  });
  const batch=new ParsingBatchService(store);
  bindSidecarLifetime(app,window,router);
  bindSidecarLifetime(app,window,batch);
  const lastParentFile = join(app.getPath('userData'), 'last-publish-parent.json');
  const readDefaultDir = async (): Promise<string | undefined> => {
    try {
      const parsed = JSON.parse(await readFile(lastParentFile, 'utf8')) as { directory?: unknown };
      if (typeof parsed.directory === 'string' && parsed.directory.length > 0) {
        return await plainDirectory(parsed.directory);
      }
    } catch { /* fall back to desktop */ }
    try { return app.getPath('desktop'); } catch { return undefined; }
  };
  const rememberParent = async (directory: string): Promise<void> => {
    try {
      const userData = await plainDirectory(app.getPath('userData'), true);
      await atomicWrite(join(userData, 'last-publish-parent.json'), JSON.stringify({ directory }) + '\n', 'replace');
    } catch { /* best effort only */ }
  };
  const controller=createWorkspaceController(store, async (kind) => {
    const defaultPath = kind === 'open' || kind === 'create' ? await readDefaultDir() : undefined;
    const result = await dialog.showOpenDialog(window, {
      title:kind==='export-history'?'选择历史发布导出父目录（将创建独立文件夹）':kind === 'migrate'?'为迁移副本选择新的发布父目录':kind === 'create' ? '选择发布父目录（将新建精确到分钟的时间文件夹，如 2026-11-29_23-06）' : '选择案件文件夹或发布目录',
      buttonLabel:kind==='export-history'?'导出旧格式历史发布':kind === 'migrate'?'在此创建迁移副本':kind === 'create' ? '在此创建发布区' : '打开案件',
      ...(defaultPath ? { defaultPath } : {}),
      properties: ['openDirectory', 'dontAddToRecent'],
    });
    if (result.canceled || !result.filePaths[0]) return undefined;
    if (kind === 'create') await rememberParent(result.filePaths[0]);
    return result.filePaths[0];
  }, async (kind) => {
    const result = await dialog.showOpenDialog(window, {
      title: kind === 'files' ? '选择要安全导入的案件材料' : '选择要安全导入的材料文件夹',
      buttonLabel: '安全导入',
      properties: kind === 'files' ? ['openFile', 'multiSelections', 'dontAddToRecent'] : ['openDirectory', 'dontAddToRecent'],
      ...(kind === 'files' ? { filters: [{ name: '支持的案件材料', extensions: ['pdf', 'docx', 'txt', 'html', 'htm'] }] } : {}),
    });
    return result.canceled ? undefined : result.filePaths;
  }, router,{installRoot:installationRoot(),recoveryRoot:join(app.getPath('userData'),'engine','recovery')},batch,session, async (candidates) => {
    const shown = candidates.slice(0, 20);
    const answer = await dialog.showMessageBox(window, {
      type: 'question',
      title: '选择要打开的案件',
      message: '该文件夹下有多个案件，请选择要打开的一项：',
      buttons: ['取消', ...shown.map((item) => `${item.caseLabel}（${item.publishRootName}）`)],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
    });
    return answer.response > 0 ? shown[answer.response - 1]?.workspaceId : undefined;
  });
  return withStartupRecovery(store,controller,()=>router.recoverStartup());
}
/** `session` is optional so the existing callers and tests keep working; when it
 *  is supplied, opening or creating a case runs the §4.11 switch sequence around
 *  the workspace action.  The navigation `generation` is untouched - it answers a
 *  different question ("did the page reload") and merging the two numbers would
 *  make "reload" and "another case" indistinguishable in Main. */
export function installWorkspaceIpc(window: BrowserWindow, trustedUrl: string, supplied?: WorkspaceController,
  session?: CaseSessionRegistry): void {
  const controller = supplied ?? nativeWorkspaceController(window,undefined,session);
  const contents = window.webContents;
  let generation = 0;
  const invalidate = () => { generation++; controller.cancelActive(); };
  // Step links change the fragment of the trusted document. Its pending requests stay valid.
  contents.on('did-start-navigation', event => {
    if (!event.isMainFrame || !event.isSameDocument || !isTrustedDocumentUrl(event.url, trustedUrl)) invalidate();
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame || !isTrustedDocumentUrl(url, trustedUrl)) invalidate();
  });
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  contents.ipc.handle(workspaceChannel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, contents, trustedUrl)) return workspaceFailure(correlationId(raw), 'FORBIDDEN');
    const start = generation;
    const alive = () => !contents.isDestroyed() && generation === start;
    const action = (raw as { action?: unknown } | null)?.action;
    if (!session || (action !== 'create' && action !== 'open' && action !== 'open-registered' && action !== 'migration.run'))
      return await controller.handle(raw, alive);
    if (action === 'open-registered' && !workspaceRequestSchema.safeParse(raw).success)
      return workspaceFailure(correlationId(raw), 'INVALID_REQUEST');
    if(action==='migration.run'&&(raw as {workspaceId?:unknown}).workspaceId!==session.snapshot().workspaceId)
      return workspaceFailure(correlationId(raw),'WORKSPACE_CONFLICT');
    // Step 0 before anything else: refuse new writes while the old case is being
    // taken apart.  Then cancel and wait for the reclaim verdict, then let the
    // workspace action run inside the closed window, and only then move the id.
    // A second switch that arrives while this one is in flight is refused with the
    // workspace channel's own `BUSY`: `WORKSPACE_DRAINING` belongs to the case
    // channel, which is the channel whose writes are being refused.
    //
    // WB-03.  Below, each step states its start and its result on a record keyed by the request's
    // own id, and the record is written *before* the branch that acts on the verdict - so a step
    // that is about to refuse is visible as a refusal rather than as a request that stopped.
    const requestId = correlationId(raw);
    const shape = { requestId, action: String(action) };
    noteStep({ ...shape, step: 'received', outcome: 'started', code: null,
      workspaceId: session.snapshot().workspaceId });
    if (!session.beginDraining()) {
      noteStep({ ...shape, step: 'beginDraining', outcome: 'refused', code: 'BUSY',
        workspaceId: session.snapshot().workspaceId });
      return workspaceFailure(requestId, 'BUSY');
    }
    noteStep({ ...shape, step: 'beginDraining', outcome: 'ok', code: null,
      workspaceId: session.snapshot().workspaceId });
    const reclaimed = await session.reclaimAll();
    // The session's own verdict is the reading, not `reclaimed === false` alone: a `false` leaves
    // the session `blocked`, which is a different state from "the switch did not happen".
    noteStep({ ...shape, step: 'reclaimAll', outcome: reclaimed ? 'ok' : 'refused',
      code: reclaimed ? null : 'ISOLATION_REQUIRED', workspaceId: session.snapshot().workspaceId });
    if (!reclaimed) return workspaceFailure(requestId, 'ISOLATION_REQUIRED');
    const response = await controller.handle(raw, alive);
    // Written whether or not the action succeeded, and with the response's own id: the step that
    // decides "did the open itself complete" is this one, and a refusal names its code.
    noteStep({ ...shape, step: 'open', outcome: response.ok ? 'ok' : 'refused',
      code: response.ok ? null : response.error.code,
      workspaceId: response.ok ? (response.workspace?.workspaceId ?? null) : session.snapshot().workspaceId });
    if (!response.ok || !response.workspace) { session.abort(); return response; }
    await session.settle(response.workspace.workspaceId);
    noteStep({ ...shape, step: 'settle', outcome: 'ok', code: null,
      workspaceId: session.snapshot().workspaceId });
    noteStep({ ...shape, step: 'answered', outcome: 'ok', code: null,
      workspaceId: response.workspace.workspaceId });
    return response;
  });
}
