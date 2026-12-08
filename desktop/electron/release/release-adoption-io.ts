import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { PUBLISH_MAX_FILE_BYTES, PUBLISH_MANIFEST_NAME, PUBLISH_POINTER_NAME,
  PUBLISH_VERSIONS_DIRECTORY } from '../../shared/atomic-release-contract.ts';
import { releaseStatusViewSchema } from '../../shared/release-actions-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { ReleaseAdoptionError } from './release-adoption-gate.ts';
import { SidecarError } from '../sidecar/supervisor.ts';

interface AdoptionIoDeps {
  store: Pick<WorkspaceStore, 'importContext'>;
  statusJob: (workspaceId: string, signal: AbortSignal) => Promise<unknown>;
}

/** Every read is rooted at the identity-pinned publication directory. The
 * status worker, rather than versions-minus-current arithmetic in Main, says
 * whether the named version has ever been published. */
export async function readAdoptionFacts(deps: AdoptionIoDeps, workspaceId: string,
  releaseId: string, signal: AbortSignal) {
  let rawStatus: unknown;
  try { rawStatus = await deps.statusJob(workspaceId, signal); }
  catch (error) {
    if (error instanceof SidecarError && error.code === 'SENSITIVE_PUBLISH_CANDIDATE_INVALID')
      throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    throw error;
  }
  const status = releaseStatusViewSchema.safeParse(rawStatus);
  if (!status.success) throw new PathError('PATH_CHANGED');
  if (!status.data.unclaimed.includes(releaseId))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_NO_VERSION');
  const { publishRoot } = await deps.store.importContext(workspaceId);
  const broker = new NativePathBroker();
  try {
    const root = await broker.inspect(publishRoot);
    if (!root.directory) throw new PathError('PATH_CHANGED');
    const version = join(publishRoot, PUBLISH_VERSIONS_DIRECTORY, releaseId);
    let manifestBytes: Buffer;
    try { manifestBytes = await broker.readBounded(join(version, PUBLISH_MANIFEST_NAME),
      { anchor: publishRoot, anchorIdentity: root.identity,
        maxBytes: PUBLISH_MAX_FILE_BYTES }); }
    catch { throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_NO_VERSION'); }
    let reportBytes: Buffer;
    try { reportBytes = await broker.readBounded(join(version, 'safety-report.json'),
      { anchor: publishRoot, anchorIdentity: root.identity,
        maxBytes: PUBLISH_MAX_FILE_BYTES }); }
    catch { throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT'); }
    return { unclaimed: status.data.unclaimed, manifestBytes, reportBytes };
  } finally { await broker.close(); }
}

export async function readAdoptionPointer(store: Pick<WorkspaceStore, 'importContext'>,
  workspaceId: string): Promise<Buffer | null> {
  const { publishRoot } = await store.importContext(workspaceId);
  const broker = new NativePathBroker();
  try {
    const root = await broker.inspect(publishRoot);
    if (!root.directory) throw new PathError('PATH_CHANGED');
    const pointerPath = join(publishRoot, PUBLISH_POINTER_NAME);
    try { await lstat(pointerPath); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error &&
          error.code === 'ENOENT') return null;
      throw new PathError('PATH_CHANGED');
    }
    try { return await broker.readBounded(pointerPath,
      { anchor: publishRoot, anchorIdentity: root.identity, maxBytes: 4096 }); }
    catch { throw new PathError('PATH_CHANGED'); }
  } finally { await broker.close(); }
}
