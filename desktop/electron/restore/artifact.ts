import { execFile } from 'node:child_process';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { artifactTextLimit, type ArtifactRestoreCode } from '../../shared/artifact-restore-contract.ts';
import { sensitiveDecisionTokenSchema } from '../../shared/decision-contract.ts';
import { bytesDigest } from '../case/commit-container.ts';
import { foldLedger, type LedgerRow } from '../case/idempotency-ledger.ts';
import { recoveryArtifactNames } from '../paths/contained-recovery-lease.ts';
import { withNativePaths, type NativePathBroker } from '../paths/native-broker.ts';
import { verifyRecoveryContainer } from '../release/release-recovery-intent.ts';
import { assertDisjoint, plainDirectory } from '../workspace/layout.ts';

export class ArtifactRestoreError extends Error {
  readonly code: ArtifactRestoreCode;
  constructor(code: ArtifactRestoreCode) { super(code); this.code = code; }
}
export type MappingPair = readonly [token: string, original: string];

/** The token grammar has distinct opening/closing delimiters and forbids them
 * inside a token. Greedy maximal matching thus selects the longest whole token
 * in a single pass, regardless of how many entries share a prefix. */
export function restoreArtifactText(source: string, pairs: readonly MappingPair[]) {
  if (Buffer.byteLength(source) > artifactTextLimit) throw new ArtifactRestoreError('FILE_LIMIT');
  const originals = new Map<string, string | null>();
  for (const [token, original] of pairs) {
    if (!sensitiveDecisionTokenSchema.safeParse(token).success || !original)
      throw new ArtifactRestoreError('MAPPING_INVALID');
    if (!originals.has(token)) originals.set(token, original);
    else if (originals.get(token) !== original) originals.set(token, null);
  }
  const unmatched = new Set<string>(), ambiguous = new Set<string>();
  let count = 0, outputBytes = Buffer.byteLength(source);
  const restoredText = source.replace(/【[^【】\n\u2028\u2029]{1,26}】/gu, token => {
    const original = originals.get(token);
    if (original === null) ambiguous.add(token);
    else if (original !== undefined) {
      outputBytes += Buffer.byteLength(original) - Buffer.byteLength(token);
      if (outputBytes > artifactTextLimit) throw new ArtifactRestoreError('FILE_LIMIT');
      count++;
      return original;
    } else if (sensitiveDecisionTokenSchema.safeParse(token).success) unmatched.add(token);
    return token;
  });
  return { restoredText, count, unmatched: [...unmatched], ambiguous: [...ambiguous] };
}

/** Bind the passphrase recovery product to this case's *current* ciphertext,
 * salt and settled ledger entry. A loose file or stale recovered copy is never
 * a substitute for successful recovery by the existing protected flow. */
export async function verifiedRecoveredPairs(broker: NativePathBroker, caseRoot: string,
  workspaceId: string, encryptedInputDigest: string, rows: LedgerRow[]): Promise<MappingPair[]> {
  const root = await broker.inspect(caseRoot);
  const raw = await broker.tryReadHeldFile(recoveryArtifactNames(caseRoot).target,
    { anchor: caseRoot, anchorIdentity: root.identity });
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

export function assertRestoreDestination(publishRoot: string, destination: string): void {
  if (!isAbsolute(destination)) throw new ArtifactRestoreError('FILE_ERROR');
  try { assertDisjoint(publishRoot, destination); }
  catch { throw new ArtifactRestoreError('AGENT_DIRECTORY'); }
  if (destination.split(/[\\/]/u).some(part => part.toLowerCase() === '02_agent脱敏材料'))
    throw new ArtifactRestoreError('AGENT_DIRECTORY');
}

export async function saveRestoredText(publishRoot: string, destination: string, text: string, check: () => void) {
  assertRestoreDestination(publishRoot, destination);
  if (!['.txt', '.md'].includes(extname(destination).toLowerCase())) throw new ArtifactRestoreError('FILE_ERROR');
  await withNativePaths(async broker => {
    const parent = await plainDirectory(dirname(destination), false, undefined, broker);
    const target = join(parent, basename(destination));
    assertRestoreDestination(publishRoot, target);
    const info = await broker.inspect(parent);
    check();
    // Atomic create binds the complete directory chain and never overwrites a source file.
    await broker.atomicWrite(target, Buffer.from(text, 'utf8'), { mode: 'create', anchor: parent, anchorIdentity: info.identity });
  });
}

function docxMarkdown(bytes: Buffer, installRoot: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(join(installRoot, '.runtime/python/python.exe'),
      ['-I', '-B', join(installRoot, 'python-core/desensitizer_core/artifact_document.py')],
      { cwd: installRoot, windowsHide: true, encoding: 'buffer', maxBuffer: artifactTextLimit, timeout: 30_000 },
      (error, stdout) => {
        if (error) reject(new ArtifactRestoreError(error.code === 2 ? 'FILE_LIMIT' : 'FILE_ERROR'));
        else resolve(new TextDecoder('utf-8', { fatal: true }).decode(stdout));
      });
    child.stdin?.on('error', () => reject(new ArtifactRestoreError('FILE_ERROR')));
    child.stdin?.end(bytes);
  });
}

function decodeArtifact(bytes: Buffer) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  let result: string;
  try { result = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch {
    if (encoding !== 'utf-8') throw new ArtifactRestoreError('FILE_ERROR');
    result = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
  }
  if (!result.length || result.includes('\0')) throw new ArtifactRestoreError('FILE_ERROR');
  return result;
}

export async function readArtifact(file: string, installRoot: string) {
  const extension = extname(file).toLowerCase();
  if (!['.docx', '.txt', '.md'].includes(extension)) throw new ArtifactRestoreError('FILE_ERROR');
  const bytes = await withNativePaths(async broker => {
    const info = await broker.inspect(file);
    if (info.directory || !info.bytes) throw new ArtifactRestoreError('FILE_ERROR');
    const maxBytes = 32 * 1024 ** 2;
    if (info.bytes > maxBytes) throw new ArtifactRestoreError('FILE_LIMIT');
    const anchor = dirname(file), parent = await broker.inspect(anchor);
    const check = { anchor, anchorIdentity: parent.identity, identity: info.identity, maxBytes };
    const expectedSha256 = await broker.hash(file, check);
    const held = await broker.holdSourceFile(file, { ...check, expectedBytes: info.bytes, expectedSha256 });
    try {
      const chunks: Buffer[] = [];
      for (let offset = 0; offset < info.bytes; offset += 1_048_576)
        chunks.push(await broker.readChunk(file, offset, Math.min(1_048_576, info.bytes - offset), check));
      return Buffer.concat(chunks);
    } finally { await broker.releaseHeld(held.leaseId); }
  });
  return extension === '.docx' ? await docxMarkdown(bytes, installRoot) : decodeArtifact(bytes);
}
