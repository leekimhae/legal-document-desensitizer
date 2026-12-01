import { prepareWordFile, renderWord, saveWord } from './word.ts';
import { basename, extname, join } from 'node:path';
import { artifactBatchLimit, type ArtifactOutputFormat, type ArtifactCaseSummary, type ArtifactFileReport } from '../../shared/artifact-restore-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import { PathError, withNativePaths } from '../paths/native-broker.ts';
import { plainDirectory } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { ArtifactRestoreError, assertRestoreDestination, preflightArtifactText, readArtifact, restoreErrorCode,
  saveRestoredText, type MappingPair, type RestorePublishRoots } from './artifact.ts';

export async function listRestoreCases(store: WorkspaceStore, controller: CaseController, check: () => void) {
  const cases: ArtifactCaseSummary[] = [];
  for (const row of await store.listRestoreRegistrations()) {
    check();
    try { cases.push({ ...row, ...await controller.readArtifactRestoreState(row.workspaceId) }); }
    catch { /* Skip incomplete, unreadable or unverified projects individually. */ }
    check();
  }
  return cases;
}

/** Traverse only broker-inspected ordinary directories. Listing a directory and
 * inspecting its children are both bound to that directory's identity. */
export async function collectArtifactFolder(directory: string) {
  return withNativePaths(async broker => {
    const root = await plainDirectory(directory, false, undefined, broker);
    const pending = [{ path: root, identity: (await broker.inspect(root)).identity, depth: 0 }];
    const files: string[] = [];
    let visited = 0;
    while (pending.length) {
      const current = pending.pop()!;
      const names = await broker.listNames(current.path, { identity: current.identity });
      visited += names.length;
      if (visited > 4096) throw new ArtifactRestoreError('BATCH_LIMIT');
      for (const name of names.sort()) {
        const path = join(current.path, name);
        const info = await broker.inspect(path, { anchor: current.path, anchorIdentity: current.identity })
          .catch(error => {
            if (error instanceof PathError && ['PATH_LINK', 'PATH_DENIED', 'PATH_CHANGED', 'PATH_INVALID'].includes(error.code)) return null;
            throw error;
          });
        if (!info) continue;
        if (info.directory) {
          if (current.depth >= 32) throw new ArtifactRestoreError('BATCH_LIMIT');
          pending.push({ path, identity: info.identity, depth: current.depth + 1 });
        } else if (['.md', '.txt', '.docx'].includes(extname(name).toLowerCase())) {
          files.push(path);
          if (files.length > artifactBatchLimit) throw new ArtifactRestoreError('BATCH_LIMIT');
        }
      }
    }
    if (!files.length) throw new ArtifactRestoreError('NO_FILES');
    return files.sort();
  }).catch(error => {
    if (error instanceof ArtifactRestoreError) throw error;
    throw new ArtifactRestoreError(error instanceof PathError && error.code === 'PATH_LIMIT' ? 'BATCH_LIMIT' : 'INPUT_READ');
  });
}

export function restoredFileName(source: string, outputFormat?: ArtifactOutputFormat) {
  const extension = extname(source);
  const ending = '-复敏' + (outputFormat === 'docx' ? '.docx' : extension.toLowerCase() === '.docx' ? '.md' : extension.toLowerCase());
  return basename(source, extension).slice(0, 255 - ending.length) + ending;
}

function uniqueRestoredFileName(source: string, used: Set<string>, outputFormat?: ArtifactOutputFormat) {
  const extension = extname(source);
  const targetExt = outputFormat === 'docx' ? '.docx' : extension.toLowerCase() === '.docx' ? '.md' : extension.toLowerCase();
  const base = basename(source, extension);
  const candidate = restoredFileName(source, outputFormat);
  if (!used.has(candidate.toLowerCase())) {
    used.add(candidate.toLowerCase());
    return candidate;
  }
  for (let index = 2; index <= 9999; index += 1) {
    const ending = ` (${index})-复敏${targetExt}`;
    const next = base.slice(0, Math.max(1, 255 - ending.length)) + ending;
    if (!used.has(next.toLowerCase())) {
      used.add(next.toLowerCase());
      return next;
    }
  }
  return candidate;
}

interface BatchOptions {
  files: string[];
  outputFormat?: ArtifactOutputFormat;
  outputDirectory: string;
  publishRoots: RestorePublishRoots;
  installRoot: string;
  pairs: readonly MappingPair[];
  signal?: AbortSignal;
  check: () => void;
  confirmMismatch: (sourceName: string, warning: string) => Promise<boolean>;
}
export async function restoreArtifactBatch(options: BatchOptions): Promise<ArtifactFileReport[]> {
  const { files, publishRoots, outputDirectory, pairs, check } = options;
  if (!files.length) throw new ArtifactRestoreError('NO_FILES');
  if (files.length > artifactBatchLimit) throw new ArtifactRestoreError('BATCH_LIMIT');
  // Test a child so the private parent of a publication remains a valid choice.
  await assertRestoreDestination(publishRoots, join(outputDirectory, '复敏正文.txt'));
  const directory = await withNativePaths(async broker => {
    const path = await plainDirectory(outputDirectory, false, undefined, broker);
    await assertRestoreDestination(publishRoots, join(path, '复敏正文.txt'));
    return { path, identity: (await broker.inspect(path)).identity };
  }).catch(error => {
    if (error instanceof ArtifactRestoreError) throw error;
    throw new ArtifactRestoreError('OUTPUT_WRITE');
  });
  const reports: ArtifactFileReport[] = [];
  const usedNames = new Set<string>();
  for (const file of files) {
    check();
    const row: ArtifactFileReport = { sourceName: basename(file), outputName: null, count: 0,
      ambiguousCount: 0, unmatchedCount: 0, status: 'failed', code: null };
    try {
      const model = options.outputFormat === 'docx' ? await prepareWordFile(file, options.installRoot, options.signal) : null;
      const source = model?.text ?? await readArtifact(file, options.installRoot, options.signal);
      const { result, warning } = preflightArtifactText(source, pairs);
      row.ambiguousCount = result.ambiguous.length;
      row.unmatchedCount = result.unmatched.length;
      check();
      if (warning && !await options.confirmMismatch(row.sourceName, warning)) throw new ArtifactRestoreError('MATCH_WARNING');
      check();
      const name = uniqueRestoredFileName(file, usedNames, options.outputFormat);
      if (model) {
        const bytes = await renderWord(model, pairs, result.restoredText, options.installRoot, options.signal);
        await saveWord(publishRoots, join(directory.path, name), bytes, check, directory.identity);
      } else await saveRestoredText(publishRoots, join(directory.path, name), result.restoredText, check, directory.identity);
      if (model) row.formatNote = extname(file).toLowerCase() === '.docx' ? 'word-basic-layout'
        : extname(file).toLowerCase() === '.txt' ? 'word-from-text' : 'word-from-markdown';
      row.count = result.count;
      row.outputName = name;
      row.status = 'success';
    } catch (error) {
      check();
      row.code = restoreErrorCode(error);
      if (row.code === 'MATCH_WARNING' || row.code === 'OUTPUT_EXISTS') row.status = 'skipped';
    }
    reports.push(row);
  }
  return reports;
}
