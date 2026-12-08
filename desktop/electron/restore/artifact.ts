import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { artifactFileLimit, artifactTextLimit, type ArtifactRestoreCode } from '../../shared/artifact-restore-contract.ts';
import { sensitiveDecisionTokenSchema } from '../../shared/decision-contract.ts';
import { resolveMinimalChildEnv, resolvePythonBinary } from '../platform.ts';
import { CASE_CONTAINER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import { bytesDigest } from '../case/commit-container.ts';
import { foldLedger, type LedgerRow } from '../case/idempotency-ledger.ts';
import { recoveryArtifactNames } from '../paths/contained-recovery-lease.ts';
import { PathError, withNativePaths, type NativePathBroker } from '../paths/native-broker.ts';
import { verifyRecoveryContainer } from '../release/release-recovery-intent.ts';
import { assertDisjoint, plainDirectory } from '../workspace/layout.ts';
import { isInsidePublishRoot } from '../workspace/publish-root.ts';

export class ArtifactRestoreError extends Error {
  readonly code: ArtifactRestoreCode;
  constructor(code: ArtifactRestoreCode) { super(code); this.code = code; }
}
export function restoreErrorCode(error: unknown): ArtifactRestoreCode {
  if (error instanceof ArtifactRestoreError) return error.code;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'BUSY' || code === 'PATH_BUSY') return 'BUSY';
  if (code === 'WORKSPACE_CONFLICT' || code === 'CANCELLED' || code === 'WORKSPACE_DRAINING') return 'CASE_CHANGED';
  if (code === 'WORKSPACE_INVALID' || code === 'WORKSPACE_RECOVERY') return 'CASE_UNAVAILABLE';
  if (typeof code === 'string' && /^(?:SENSITIVE_|IDEMPOTENCY_)/u.test(code)) return 'MAPPING_INVALID';
  return 'FILE_ERROR';
}
export type MappingPair = readonly [token: string, original: string];

/** The token grammar has distinct opening/closing delimiters and forbids them
 * inside a token. Greedy maximal matching thus selects the longest whole token
 * in a single pass, regardless of how many entries share a prefix. */
export function restoreArtifactText(source: string, pairs: readonly MappingPair[]) {
  return preflightArtifactText(source, pairs).result;
}

export function preflightArtifactText(source: string, pairs: readonly MappingPair[]) {
  if (Buffer.byteLength(source) > artifactTextLimit) throw new ArtifactRestoreError('FILE_LIMIT');
  const originals = new Map<string, string | null>();
  for (const [token, original] of pairs) {
    if (!sensitiveDecisionTokenSchema.safeParse(token).success || !original)
      throw new ArtifactRestoreError('MAPPING_INVALID');
    if (!originals.has(token)) originals.set(token, original);
    else if (originals.get(token) !== original) originals.set(token, null);
  }
  const matched = new Set<string>(), unmatched = new Set<string>(), ambiguous = new Set<string>();
  let count = 0, outputBytes = 0, cursor = 0;
  const restoredText = source.replace(/【[^【】\n\u2028\u2029]{1,26}】/gu, (token, offset: number) => {
    const original = originals.get(token);
    const emitted = original ?? token;
    outputBytes += Buffer.byteLength(source.slice(cursor, offset)) + Buffer.byteLength(emitted);
    if (outputBytes > artifactTextLimit) throw new ArtifactRestoreError('FILE_LIMIT');
    cursor = offset + token.length;
    if (original === null) ambiguous.add(token);
    else if (original !== undefined) {
      matched.add(token);
      count++;
    } else if (sensitiveDecisionTokenSchema.safeParse(token).success) unmatched.add(token);
    return emitted;
  });
  if (outputBytes + Buffer.byteLength(source.slice(cursor)) > artifactTextLimit)
    throw new ArtifactRestoreError('FILE_LIMIT');
  const total = matched.size + ambiguous.size + unmatched.size;
  const warning = unmatched.size === 0 || unmatched.size * 5 < total * 4 ? null :
    unmatched.size === total ? `检测到 ${total} 种代称，在当前所选项目中均未命中。可能选错了项目，请核对案件代号。` :
      `检测到 ${total} 种代称，其中 ${unmatched.size} 种未在当前项目中匹配。可能选错了项目，请核对案件代号。`;
  return { result: { restoredText, count, unmatched: [...unmatched], ambiguous: [...ambiguous] }, warning };
}

/** Bind the passphrase recovery product to this case's *current* ciphertext,
 * salt and settled ledger entry. A loose file or stale recovered copy is never
 * a substitute for successful recovery by the existing protected flow. */
export async function verifiedRecoveredPairs(broker: NativePathBroker, caseRoot: string,
  workspaceId: string, encryptedInputDigest: string, rows: LedgerRow[]): Promise<MappingPair[]> {
  const root = await broker.inspect(caseRoot);
  const raw = await broker.tryReadHeldFile(recoveryArtifactNames(caseRoot).target,
    { anchor: caseRoot, anchorIdentity: root.identity, maxBytes: CASE_CONTAINER_MAX_BYTES });
  if (!raw.present) throw new ArtifactRestoreError('UNLOCK_REQUIRED');
  try {
    const { container, records } = verifyRecoveryContainer(raw.data, workspaceId);
    const ledger = foldLedger(rows);
    const row = ledger.settled.get(container.operationId);
    if (ledger.pending.some(item => item.action === 'recovery.run') || row?.state !== 'committed'
      || row.workspaceId !== workspaceId || row.action !== 'recovery.run'
      || row.artifactDigest !== bytesDigest(raw.data) || row.artifactBytes !== raw.data.length
      || row.inputDigest !== container.inputDigest) throw new ArtifactRestoreError('MAPPING_INVALID');
    if (row.inputDigest !== encryptedInputDigest) throw new ArtifactRestoreError('UNLOCK_REQUIRED');
    return records.flatMap(record => record.values.map(value => [record.token, value] as const));
  } finally { await broker.releaseHeld(raw.file.leaseId); }
}

export type RestorePublishRoots = readonly [current: string, ...registered: string[]];

export async function assertRestoreDestination(publishRoots: RestorePublishRoots, destination: string): Promise<void> {
  if (!isAbsolute(destination)) throw new ArtifactRestoreError('OUTPUT_WRITE');
  try { for (const root of publishRoots) assertDisjoint(root, destination); }
  catch { throw new ArtifactRestoreError('AGENT_DIRECTORY'); }
  if (await isInsidePublishRoot(dirname(destination)))
    throw new ArtifactRestoreError('AGENT_DIRECTORY');
}

export async function defaultRestorePath(publishRoots: RestorePublishRoots, name: string, documents: string) {
  const preferred = join(dirname(publishRoots[0]), name);
  try { await assertRestoreDestination(publishRoots, preferred); }
  catch {
    const fallback = join(documents, name);
    await assertRestoreDestination(publishRoots, fallback);
    return fallback;
  }
  return preferred;
}

export async function saveRestoredText(publishRoots: RestorePublishRoots, destination: string, text: string, check: () => void,
  expectedDirectoryIdentity?: string) {
  await assertRestoreDestination(publishRoots, destination);
  if (!['.txt', '.md'].includes(extname(destination).toLowerCase())) throw new ArtifactRestoreError('OUTPUT_WRITE');
  return saveRestoredBytes(publishRoots, destination, Buffer.from(text, 'utf8'), check, expectedDirectoryIdentity);
}

export async function saveRestoredBytes(publishRoots: RestorePublishRoots, destination: string, bytes: Buffer, check: () => void,
  expectedDirectoryIdentity?: string) {
  await assertRestoreDestination(publishRoots, destination);
  if (bytes.length > artifactFileLimit) throw new ArtifactRestoreError('FILE_LIMIT');
  if (!['.txt', '.md', '.docx'].includes(extname(destination).toLowerCase())) throw new ArtifactRestoreError('OUTPUT_WRITE');
  await withNativePaths(async broker => {
    const parent = await plainDirectory(dirname(destination), false, undefined, broker);
    const target = join(parent, basename(destination));
    const info = await broker.inspect(parent, { identity: expectedDirectoryIdentity });
    await assertRestoreDestination(publishRoots, target);
    check();
    // Atomic create binds the complete directory chain and never overwrites a source file.
    const anchor = { anchor: parent, anchorIdentity: info.identity };
    if (bytes.length <= 1024 * 1024) {
      await broker.atomicWrite(target, bytes, { ...anchor, mode: 'create' });
      return;
    }
    const stage = join(parent, `.restore-${randomUUID()}.tmp`);
    const held = await broker.createHeldFile(stage, bytes, { ...anchor, maxBytes: artifactFileLimit });
    const binding = { ...anchor, identity: held.identity };
    let moved = false;
    try {
      await broker.releaseHeld(held.leaseId);
      await assertRestoreDestination(publishRoots, target);
      check();
      // This create-only move checks the staging file's identity and bytes.
      await broker.moveNew(stage, target, { ...binding, expectedBytes: held.bytes, expectedDigest: held.sha256 });
      moved = true;
    } finally {
      if (!moved) await broker.remove(stage, binding);
    }
  }).catch(error => {
    if (error instanceof ArtifactRestoreError) throw error;
    throw new ArtifactRestoreError(error instanceof PathError && error.code === 'PATH_COLLISION' ? 'OUTPUT_EXISTS' : 'OUTPUT_WRITE');
  });
}

function docxMarkdown(bytes: Buffer, installRoot: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ArtifactRestoreError('CASE_CHANGED')); return; }
    const child = execFile(resolvePythonBinary(installRoot),
      ['-I', '-B', join(installRoot, 'python-core/desensitizer_core/artifact_document.py')],
      { cwd: installRoot, env: resolveMinimalChildEnv(), signal, windowsHide: true, encoding: 'buffer', maxBuffer: artifactTextLimit, timeout: 120_000 },
      (error, stdout) => {
        if (error) {
          if (signal?.aborted || error.name === 'AbortError' || error.code === 'ABORT_ERR') {
            reject(new ArtifactRestoreError('CASE_CHANGED'));
            return;
          }
          const tooLarge = error.code === 2 || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
          reject(new ArtifactRestoreError(tooLarge ? 'FILE_LIMIT' : 'INPUT_FORMAT'));
          return;
        }
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(stdout);
          if (!text.trim()) throw new ArtifactRestoreError('INPUT_FORMAT');
          resolve(text);
        } catch { reject(new ArtifactRestoreError('INPUT_FORMAT')); }
      });
    child.stdin?.on('error', () => reject(new ArtifactRestoreError('INPUT_READ')));
    child.stdin?.end(bytes);
  });
}

export function decodeArtifact(bytes: Buffer) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  let result: string;
  try { result = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch {
    if (encoding !== 'utf-8') throw new ArtifactRestoreError('INPUT_FORMAT');
    try { result = new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
    catch { throw new ArtifactRestoreError('INPUT_FORMAT'); }
  }
  if (!result.length || result.includes('\0')) throw new ArtifactRestoreError('INPUT_FORMAT');
  return result;
}

export async function readArtifactBytes(file: string, signal?: AbortSignal) {
  if (signal?.aborted) throw new ArtifactRestoreError('CASE_CHANGED');
  const extension = extname(file).toLowerCase();
  if (!['.docx', '.txt', '.md'].includes(extension)) throw new ArtifactRestoreError('INPUT_FORMAT');
  const bytes = await withNativePaths(async broker => {
    const info = await broker.inspect(file);
    if (info.directory) throw new ArtifactRestoreError('INPUT_READ');
    if (!info.bytes) throw new ArtifactRestoreError('INPUT_FORMAT');
    const maxBytes = artifactFileLimit;
    if (info.bytes > maxBytes) throw new ArtifactRestoreError('FILE_LIMIT');
    const anchor = dirname(file), parent = await broker.inspect(anchor);
    const check = { anchor, anchorIdentity: parent.identity, identity: info.identity, maxBytes };
    const expectedSha256 = await broker.hash(file, check);
    const held = await broker.holdSourceFile(file, { ...check, expectedBytes: info.bytes, expectedSha256 });
    try {
      const chunks: Buffer[] = [];
      for (let offset = 0; offset < info.bytes; offset += 1_048_576)
        chunks.push(await broker.readChunk(file, offset, Math.min(1_048_576, info.bytes - offset), check));
      const data = Buffer.concat(chunks);
      if (bytesDigest(data) !== expectedSha256) throw new ArtifactRestoreError('INPUT_READ');
      return data;
    } finally { await broker.releaseHeld(held.leaseId); }
  }).catch(error => {
    if (error instanceof ArtifactRestoreError) throw error;
    throw new ArtifactRestoreError('INPUT_READ');
  });
  return { bytes, extension };
}

export async function readArtifact(file: string, installRoot: string, signal?: AbortSignal) {
  const { bytes, extension } = await readArtifactBytes(file, signal);
  return extension === '.docx' ? await docxMarkdown(bytes, installRoot, signal) : decodeArtifact(bytes);
}
