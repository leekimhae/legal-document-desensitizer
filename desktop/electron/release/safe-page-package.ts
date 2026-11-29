import { join } from 'node:path';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES,
  PUBLISH_STAGE_ENTRY_TOO_LARGE, PUBLISH_STAGE_TOO_MANY_ENTRIES }
  from '../../shared/atomic-release-contract.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';

const SHA = /^[a-f0-9]{64}$/u;

export interface BoundSafePage {
  sha256: string;
  bytes: number;
  identity: string;
}

export class SafePagePackageError extends Error {
  readonly code: typeof PUBLISH_STAGE_ENTRY_TOO_LARGE |
    typeof PUBLISH_STAGE_TOO_MANY_ENTRIES | 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT';
  constructor(code: SafePagePackageError['code']) { super(code); this.code = code; }
}

function refuse(code: SafePagePackageError['code']): never {
  throw new SafePagePackageError(code);
}

/** The region manifest has already been verified under the case lock. Derive
 * only fixed internal PNG paths, then independently pin their native identities,
 * bytes and SHA-256 for both the publisher ACL and its request frame. */
export async function bindSafePages(
  broker: Pick<NativePathBroker, 'inspect' | 'hash'>,
  caseRoot: string,
  manifestPages: readonly { sha256: string; bytes: number }[],
  safeTextFileCount: number,
): Promise<BoundSafePage[]> {
  if (!Array.isArray(manifestPages) ||
      !Number.isSafeInteger(safeTextFileCount) || safeTextFileCount < 2 ||
      safeTextFileCount > 65) refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const unique = new Map<string, number>();
  for (const item of manifestPages) {
    if (!item || typeof item.sha256 !== 'string' || !SHA.test(item.sha256) ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 1)
      refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    if (item.bytes > PUBLISH_MAX_FILE_BYTES) refuse(PUBLISH_STAGE_ENTRY_TOO_LARGE);
    const prior = unique.get(item.sha256);
    if (prior !== undefined && prior !== item.bytes)
      refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    unique.set(item.sha256, item.bytes);
  }
  // The safe-text count includes safety-report.json; index.json is one more.
  if (unique.size + safeTextFileCount + 1 > PUBLISH_MAX_ENTRIES)
    refuse(PUBLISH_STAGE_TOO_MANY_ENTRIES);
  if (unique.size === 0) return [];
  try {
    const root = await broker.inspect(caseRoot);
    if (!root.directory) refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    const candidatePath = join(caseRoot, '05_发布暂存');
    const candidate = await broker.inspect(candidatePath,
      { anchor: caseRoot, anchorIdentity: root.identity });
    if (!candidate.directory) refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    const regionPath = join(candidatePath, 'regions');
    const region = await broker.inspect(regionPath,
      { anchor: candidatePath, anchorIdentity: candidate.identity });
    if (!region.directory) refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    const pagePath = join(regionPath, 'pages');
    const pageRoot = await broker.inspect(pagePath,
      { anchor: regionPath, anchorIdentity: region.identity });
    if (!pageRoot.directory) refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    const output: BoundSafePage[] = [];
    for (const [sha256, bytes] of unique) {
      const path = join(pagePath, `${sha256}.png`);
      const check = { anchor: pagePath, anchorIdentity: pageRoot.identity };
      const info = await broker.inspect(path, check);
      if (info.directory || info.bytes !== bytes ||
          await broker.hash(path, { ...check, identity: info.identity,
            maxBytes: PUBLISH_MAX_FILE_BYTES }) !== sha256)
        refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
      output.push({ sha256, bytes, identity: info.identity });
    }
    const after = await broker.inspect(pagePath,
      { anchor: regionPath, anchorIdentity: region.identity,
        identity: pageRoot.identity });
    if (!after.directory || after.identity !== pageRoot.identity)
      refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    return output;
  } catch { return refuse('SENSITIVE_PUBLISH_CANDIDATE_DRIFT'); }
}
