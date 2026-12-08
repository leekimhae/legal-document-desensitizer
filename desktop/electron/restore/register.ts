import { prepareWordFile, prepareWordText, renderWord, saveWord } from './word.ts';
import { app, dialog, type BrowserWindow } from 'electron';
import { basename, dirname, extname } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { artifactBatchLimit, artifactRestoreChannel, artifactRestoreRequestSchema, restoreFailure, restoreRequestFailure,
  type ArtifactRestoreResponse } from '../../shared/artifact-restore-contract.ts';
import type { CaseChannel } from '../case/register.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { isTrustedSender } from '../ipc/sender.ts';
import { installationRoot } from '../sidecar/service.ts';
import { ArtifactRestoreError, assertRestoreDestination, defaultRestorePath, preflightArtifactText, readArtifact,
  restoreErrorCode, saveRestoredText } from './artifact.ts';
import { collectArtifactFolder, listRestoreCases, restoreArtifactBatch, restoredFileName } from './batch.ts';

export function installArtifactRestoreIpc(window: BrowserWindow, trustedUrl: string, channel: CaseChannel, store: WorkspaceStore) {
  const contents = window.webContents;
  let generation = 0, busy = false;
  let activeAbort: AbortController | null = null;
  let activeDrain: Promise<void> = Promise.resolve();
  let resolveDrain: (() => void) | null = null;
  const invalidate = () => { generation++; activeAbort?.abort(); };
  const detachSession = channel.session.join(invalidate, async () => {
    await activeDrain;
    return !busy;
  });
  contents.on('did-navigate', invalidate);
  contents.on('render-process-gone', invalidate);
  contents.once('destroyed', () => { invalidate(); detachSession(); });
  contents.ipc.handle(artifactRestoreChannel, async (event, raw: unknown): Promise<ArtifactRestoreResponse> => {
    const id = correlationId(raw);
    if (!isTrustedSender(event, contents, trustedUrl)) return restoreFailure(id, 'CASE_CHANGED');
    const request = artifactRestoreRequestSchema.safeParse(raw);
    if (!request.success) return restoreRequestFailure(id, request.error);
    if (busy) return restoreFailure(id, 'BUSY');
    const input = request.data, start = channel.session.snapshot(), navigation = generation;
    const check = () => {
      if (!channel.session.sameEpoch(start) || !channel.session.permits({ writes: true, startsWork: true })
        || navigation !== generation || contents.isDestroyed()) throw new ArtifactRestoreError('CASE_CHANGED');
    };
    const confirmMismatch = async (sourceName: string, warning: string) => {
      check();
      const answer = await dialog.showMessageBox(window, { type: 'warning', title: '请核对复敏项目',
        message: warning, detail: sourceName, buttons: ['跳过，核对项目', '确认使用当前项目'],
        defaultId: 0, cancelId: 0, noLink: true });
      check();
      return answer.response === 1;
    };
    const ok = (result: Extract<ArtifactRestoreResponse, { ok: true }>['result']): ArtifactRestoreResponse =>
      ({ protocolVersion: 1, requestId: input.requestId, ok: true, result });
    busy = true;
    const abortController = new AbortController();
    activeAbort = abortController;
    activeDrain = new Promise<void>((done) => { resolveDrain = done; });
    try {
      check();
      if (input.action === 'list-cases') return ok({ cases: await listRestoreCases(store, channel.controller, check) });
      const { workspaceId } = input;
      const context = await store.restoreContext(workspaceId);
      if (context.legacy) throw new ArtifactRestoreError('MIGRATION_REQUIRED');
      const { publishRoot } = context.storage;
      check();
      let files: string[] = [];
      if (input.action === 'file' || input.action === 'batch-files' || input.action === 'batch-folder') {
        const folder = input.action === 'batch-folder';
        const selected = await dialog.showOpenDialog(window, {
          title: folder ? '选择产物文件夹' : '选择 Agent 产物文件',
          properties: folder ? ['openDirectory', 'dontAddToRecent'] : input.action === 'batch-files'
            ? ['openFile', 'multiSelections', 'dontAddToRecent'] : ['openFile', 'dontAddToRecent'],
          ...(folder ? {} : { filters: [{ name: 'Agent 文书', extensions: ['md', 'txt', 'docx'] }] }) });
        check();
        if (selected.canceled || !selected.filePaths.length) throw new ArtifactRestoreError('CANCELLED');
        files = folder ? await collectArtifactFolder(selected.filePaths[0]) : selected.filePaths;
        if (files.length > artifactBatchLimit) throw new ArtifactRestoreError('BATCH_LIMIT');
      }
      if (input.action === 'batch-files' || input.action === 'batch-folder') {
        check();
        const registered = await store.registeredPublishRoots();
        const protectedRoots = [publishRoot, store.internalRoot, ...registered] as const;
        const output = await dialog.showOpenDialog(window, { title: '选择复敏结果的私有输出目录',
          defaultPath: dirname(await defaultRestorePath(protectedRoots, '复敏正文.txt', app.getPath('documents'))),
          properties: ['openDirectory', 'dontAddToRecent'] });
        check();
        if (output.canceled || !output.filePaths[0]) throw new ArtifactRestoreError('CANCELLED');
        const reports = await channel.controller.withArtifactRestoreMapping(workspaceId, async (pairs, signal) =>
          restoreArtifactBatch({ files, outputFormat: input.outputFormat, outputDirectory: output.filePaths[0], publishRoots: protectedRoots, pairs, installRoot: installationRoot(),
            signal, check: () => { check(); if (signal.aborted) throw new ArtifactRestoreError('CASE_CHANGED'); }, confirmMismatch }));
        check();
        return ok({ files: reports });
      }
      const word = input.action !== 'text' && input.outputFormat === 'docx';
      const model = !word ? null : input.action === 'file'
        ? await prepareWordFile(files[0], installationRoot(), abortController.signal)
        : await prepareWordText(input.text, 'md', installationRoot(), abortController.signal);
      const source = model?.text ?? (input.action === 'file' ? await readArtifact(files[0], installationRoot(), abortController.signal) : input.text);
      let destination: string | null = null;
      const protectedRoots = [publishRoot, store.internalRoot, ...(input.action === 'text' ? [] : await store.registeredPublishRoots())] as const;
      if (input.action !== 'text') {
        check();
        const defaultName = input.action === 'file' ? restoredFileName(files[0], input.outputFormat) : word ? '复敏正文.docx' : '复敏正文.txt';
        const extension = extname(defaultName).slice(1);
        const chosen = await dialog.showSaveDialog(window, { title: '另存复敏文件（请选择新文件名）',
          defaultPath: await defaultRestorePath(protectedRoots, defaultName, app.getPath('documents')), properties: ['dontAddToRecent'],
          filters: [{ name: extension === 'docx' ? 'Word 文档' : extension === 'md' ? 'Markdown 正文' : '纯文本正文', extensions: [extension] }] });
        check();
        if (chosen.canceled || !chosen.filePath) throw new ArtifactRestoreError('CANCELLED');
        destination = chosen.filePath;
      }
      if (destination !== null) await assertRestoreDestination(protectedRoots, destination);
      return await channel.controller.withArtifactRestoreMapping(workspaceId, async (pairs, signal) => {
        const stillOpen = () => { check(); if (signal.aborted) throw new ArtifactRestoreError('CASE_CHANGED'); };
        stillOpen();
        const { result, warning } = preflightArtifactText(source, pairs);
        if (warning && !await confirmMismatch(input.action === 'file' ? basename(files[0]) : '粘贴文本', warning))
          throw new ArtifactRestoreError('MATCH_WARNING');
        stillOpen();
        if (destination !== null) {
          if (model) await saveWord(protectedRoots, destination,
            await renderWord(model, pairs, result.restoredText, installationRoot(), signal), stillOpen);
          else await saveRestoredText(protectedRoots, destination, result.restoredText, stillOpen);
        }
        stillOpen();
        return ok({ ...result, restoredText: destination === null ? result.restoredText : null,
          savedPath: destination === null ? null : basename(destination) });
      });
    } catch (error) {
      return restoreFailure(id, restoreErrorCode(error));
    } finally { busy = false; activeAbort = null; resolveDrain?.(); resolveDrain = null; }
  });
}
