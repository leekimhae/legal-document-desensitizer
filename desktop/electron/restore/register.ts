import { app, dialog, type BrowserWindow } from 'electron';
import { basename, extname, join } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { artifactRestoreChannel, artifactRestoreRequestSchema, restoreFailure,
  type ArtifactRestoreResponse } from '../../shared/artifact-restore-contract.ts';
import type { CaseChannel } from '../case/register.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { isTrustedSender } from '../ipc/sender.ts';
import { installationRoot } from '../sidecar/service.ts';
import { ArtifactRestoreError, assertRestoreDestination, readArtifact, restoreArtifactText, saveRestoredText } from './artifact.ts';

export function installArtifactRestoreIpc(window: BrowserWindow, trustedUrl: string, channel: CaseChannel, store: WorkspaceStore) {
  const contents = window.webContents;
  let generation = 0, busy = false;
  const invalidate = () => { generation++; };
  contents.on('did-navigate', invalidate);
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', invalidate);
  contents.ipc.handle(artifactRestoreChannel, async (event, raw: unknown): Promise<ArtifactRestoreResponse> => {
    const id = correlationId(raw);
    if (!isTrustedSender(event, contents, trustedUrl)) return restoreFailure(id, 'CASE_CHANGED');
    const request = artifactRestoreRequestSchema.safeParse(raw);
    if (!request.success) return restoreFailure(id, 'INVALID_REQUEST');
    if (busy) return restoreFailure(id, 'BUSY');
    const input = request.data, start = channel.session.snapshot(), navigation = generation;
    const check = () => {
      if (start.workspaceId !== input.workspaceId || !channel.session.sameEpoch(start)
        || !channel.session.permits({ writes: true, startsWork: true }) || navigation !== generation || contents.isDestroyed())
        throw new ArtifactRestoreError('CASE_CHANGED');
    };
    busy = true;
    try {
      check();
      let source: string, defaultName = '复敏正文.txt';
      if (input.action === 'file') {
        const selected = await dialog.showOpenDialog(window, { title: '选择 Agent 生成的文件',
          properties: ['openFile', 'dontAddToRecent'], filters: [{ name: '文书文件', extensions: ['md', 'txt', 'docx'] }] });
        check();
        if (selected.canceled || !selected.filePaths[0]) throw new ArtifactRestoreError('CANCELLED');
        const file = selected.filePaths[0], extension = extname(file);
        defaultName = basename(file, extension) + '-复敏' + (extension.toLowerCase() === '.docx' ? '.md' : extension.toLowerCase());
        source = await readArtifact(file, installationRoot());
      } else source = input.text;
      let destination: string | null = null;
      const { publishRoot } = await store.businessContext(input.workspaceId);
      check();
      if (input.action !== 'text') {
        const extension = extname(defaultName).slice(1);
        const chosen = await dialog.showSaveDialog(window, { title: '另存复敏文件（请选择新文件名）',
          defaultPath: join(app.getPath('documents'), defaultName), properties: ['dontAddToRecent'],
          filters: [{ name: extension === 'md' ? 'Markdown 正文' : '纯文本正文', extensions: [extension] }] });
        check();
        if (chosen.canceled || !chosen.filePath) throw new ArtifactRestoreError('CANCELLED');
        assertRestoreDestination(publishRoot, chosen.filePath);
        destination = chosen.filePath;
      }
      // Await native dialogs before taking the lock. Derive the mapping and write
      // under the same case scope, so no lawyer decision can change in between.
      return await channel.controller.withReleasePointerScope(input.workspaceId, async scope => {
        const stillOpen = () => { check(); if (scope.signal.aborted) throw new ArtifactRestoreError('CASE_CHANGED'); };
        stillOpen();
        const pairs = await channel.controller.artifactRestorePairs(scope);
        stillOpen();
        const result = restoreArtifactText(source, pairs);
        if (destination !== null) await saveRestoredText(publishRoot, destination, result.restoredText, stillOpen);
        stillOpen();
        return { protocolVersion: 1, requestId: input.requestId, ok: true, result: {
          ...result, restoredText: destination === null ? result.restoredText : null, savedPath: destination } };
      });
    } catch (error) {
      if (error instanceof ArtifactRestoreError) return restoreFailure(id, error.code);
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'BUSY' || code === 'PATH_BUSY') return restoreFailure(id, 'BUSY');
      if (code === 'WORKSPACE_CONFLICT' || code === 'CANCELLED' || code === 'WORKSPACE_DRAINING')
        return restoreFailure(id, 'CASE_CHANGED');
      if (typeof code === 'string' && /^(?:SENSITIVE_|IDEMPOTENCY_)/u.test(code)) return restoreFailure(id, 'MAPPING_INVALID');
      return restoreFailure(id, 'FILE_ERROR');
    } finally { busy = false; }
  });
}
