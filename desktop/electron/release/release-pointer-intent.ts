import { createHash, randomUUID } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { publishPointerSchema } from '../../shared/atomic-release-contract.ts';
import { releasePublishedSchema, releaseRollbackViewSchema, releaseRecoverViewSchema }
  from '../../shared/release-actions-contract.ts';
import type { ReleaseRequest } from '../../shared/release-contract.ts';
import { publicationHistoryWitnessSchema } from '../../shared/sidecar-contract.ts';
import { canonicalJson } from '../case/commit-container.ts';
import { appendLine, readLedger } from '../case/commit-store.ts';
import { admit, buildRow, foldLedger, IDEMPOTENCY_MAX_ROWS, nextSeq, serializeRow,
  type LedgerRow } from '../case/idempotency-ledger.ts';
import { PathError, type NativePathBroker } from '../paths/native-broker.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';

type IntentRequest = Extract<ReleaseRequest, { action: 'release.publish' | 'release.rollback' }> |
  Extract<ReleaseRequest, { action: 'release.recover';adopt:true }>;
type Pointer = { releaseId: string; manifestSha256: string };
type Result = z.infer<typeof releasePublishedSchema> | z.infer<typeof releaseRollbackViewSchema> |
  z.infer<typeof releaseRecoverViewSchema>;
type Store = Pick<WorkspaceStore, 'importContext'>;
const actions = new Set(['release.publish', 'release.rollback', 'release.recover']);
const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const resultSchema = (action: string) => action === 'release.publish'
  ? releasePublishedSchema : action === 'release.rollback' ? releaseRollbackViewSchema : releaseRecoverViewSchema;

export class ReleaseIntentError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
const refuse = (code: string): never => { throw new ReleaseIntentError(code); };
export function releaseIntentRequestDigest(input: IntentRequest | Extract<ReleaseRequest,{action:'release.recover';adopt:false}>): string {
  const { requestId: _requestId, clientToken: _clientToken, ...semantic } = input;
  return sha(canonicalJson(semantic));
}
export function pointerBytes(current: Pointer): Buffer {
  return Buffer.from(`${canonicalJson({ schemaVersion: 1, ...current })}\n`, 'utf8');
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
async function boundRead(broker: NativePathBroker, path: string, anchor: string,
  maxBytes: number): Promise<Buffer | null> {
  const root = await broker.inspect(anchor);
  if (!root.directory) throw new PathError('PATH_CHANGED');
  if (!await exists(path)) return null;
  return await broker.read(path, { anchor, anchorIdentity: root.identity, maxBytes });
}
async function readPointer(broker: NativePathBroker, root: string): Promise<Buffer | null> {
  const bytes = await boundRead(broker, join(root, 'current.json'), root, 4096);
  if (bytes !== null) {
    try { publishPointerSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))); }
    catch { throw new PathError('PATH_CHANGED'); }
  }
  return bytes;
}
const digestOf = (bytes: Buffer | null) => bytes === null ? null : sha(bytes);

/** Only this root's scoped siblings are inspected. Existence probes choose the
 * name; Native-bound reads decide the bytes. No parent-wide recovery or deletion. */
async function hasInterruption(broker: NativePathBroker, root: string): Promise<boolean> {
  const names = await publicationLogPaths(root);
  const parent = await broker.inspect(names.parent);
  if (!parent.directory) throw new PathError('PATH_CHANGED');
  const bytes = await boundRead(broker, names.journal, names.parent, 4096);
  if (bytes !== null) {
    let journal: unknown;
    try { journal = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { return refuse('IDEMPOTENCY_INDETERMINATE'); }
    const parsed = z.strictObject({ schemaVersion: z.literal(1),
      releaseVersion: z.literal('atomic-release-v1'), state: z.enum(['idle', 'staging', 'committed']),
      releaseId: z.string().uuid().nullable(), staging: z.string().nullable() }).safeParse(journal);
    if (!parsed.success) return refuse('IDEMPOTENCY_INDETERMINATE');
    if (parsed.data.state !== 'idle') return true;
    if (parsed.data.releaseId !== null || parsed.data.staging !== null)
      return refuse('IDEMPOTENCY_INDETERMINATE');
  }
  if (await exists(`${names.journal}.next`) || await exists(`${names.ledger}.next`) ||
      await exists(join(root, 'current.json.next'))) return true;
  const prefix = `.CaseRedactor.publish-staging-${names.rootKey}-`;
  return (await readdir(names.parent)).some(name => name.startsWith(prefix));
}

async function rowsInLock(broker: NativePathBroker, caseRoot: string): Promise<LedgerRow[]> {
  const ledger = await readLedger(broker, caseRoot);
  if (!ledger.ok) return refuse(ledger.code);
  return ledger.rows;
}
async function settle(broker: NativePathBroker, caseRoot: string, row: LedgerRow,
  state: 'committed' | 'abandoned', bytes: Buffer | null,
  result?: Result, discarded = false, pointerEdge = true): Promise<void> {
  const rows = await rowsInLock(broker, caseRoot);
  if (foldLedger(rows).settled.has(row.operationId)) return;
  if (rows.length >= IDEMPOTENCY_MAX_ROWS) return refuse('IDEMPOTENCY_LIMIT');
  const known = result ?? row.acceptedResult.result;
  const available = state === 'committed' && known !== null;
  const payload = available ? resultSchema(row.action).parse(known) : {};
  const terminal = buildRow({ ...row, seq: nextSeq(rows), state,
    acceptedResult: { ...row.acceptedResult, pointerEdge,
      ...(discarded ? { disposition: 'discarded' } : {}) },
    artifactBytes: bytes?.length ?? null, artifactDigest: digestOf(bytes),
    resultPayload: payload, stableDigest: available ? sha(canonicalJson(payload)) : null,
    settledAt: new Date().toISOString() });
  await appendLine(broker, caseRoot, serializeRow(terminal));
}
function replayResult(row: LedgerRow): Result {
  if (row.stableDigest === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
  if (row.stableDigest !== sha(canonicalJson(row.resultPayload)))
    return refuse('IDEMPOTENCY_DIVERGENCE');
  const parsed = resultSchema(row.action).safeParse(row.resultPayload);
  if (!parsed.success) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
  return parsed.data;
}

/** Caller MUST hold the case lock through admission, external writer,
 * independent observation and settlement. The raw v1 pointer is never wrapped
 * in a CommitContainer and the 23-field WB-02 ledger/CAS remains authoritative. */
export async function openReleasePointerIntent(broker: NativePathBroker, store: Store,
  input: IntentRequest) {
  const { caseRoot, publishRoot } = await store.importContext(input.workspaceId);
  const requestDigest = releaseIntentRequestDigest(input);
  let rows = await rowsInLock(broker, caseRoot);
  const tokenRows = rows.filter(row => row.token === input.clientToken);
  if (tokenRows.some(row => row.workspaceId !== input.workspaceId ||
      row.action !== input.action || row.requestDigest !== requestDigest))
    return refuse('IDEMPOTENCY_TOKEN_REUSED');
  let before = await readPointer(broker, publishRoot);
  const pendingRows = foldLedger(rows).pending.filter(row =>
    row.workspaceId === input.workspaceId && actions.has(row.action))
    .sort((a, b) => Number(b.action === 'release.recover') - Number(a.action === 'release.recover'));
  for (const row of pendingRows) {
    if (digestOf(before) === row.intendedWriteDigest && before?.length === row.intendedWriteBytes) {
      const adoptionEdge = row.action !== 'release.recover' && rows.some(other =>
        other.workspaceId === row.workspaceId && other.action === 'release.recover' &&
        other.seq > row.seq && other.intendedWriteDigest === row.intendedWriteDigest &&
        other.intendedWriteBytes === row.intendedWriteBytes && other.state !== 'abandoned');
      await settle(broker, caseRoot, row, 'committed', before, undefined, false, !adoptionEdge);
    } else if (digestOf(before) === row.preStateDigest &&
        (before?.length ?? null) === row.preStateBytes &&
        (row.action !== 'release.publish' ||
          !await exists(join(publishRoot, 'versions', String(row.acceptedResult.releaseId)))) &&
        (row.action === 'release.recover' || !await hasInterruption(broker, publishRoot))) {
      await settle(broker, caseRoot, row, 'abandoned', before);
    }
  }
  rows = await rowsInLock(broker, caseRoot);
  const decision = admit(foldLedger(rows), { workspaceId: input.workspaceId,
    action: input.action, token: input.clientToken, requestDigest });
  if (decision.kind === 'replay') {
    // A later *recorded* pointer intent can supersede this result. An external
    // edit/deletion cannot. Follow every raw pre-state -> intended-state edge.
    let expected = decision.row.intendedWriteDigest;
    for (const row of rows.filter(row => row.state === 'committed' &&
      row.workspaceId === input.workspaceId && actions.has(row.action) &&
      row.acceptedResult.pointerEdge !== false && row.seq > decision.row.seq)) {
      if (row.preStateDigest !== expected) return refuse('IDEMPOTENCY_DIVERGENCE');
      expected = row.intendedWriteDigest;
    }
    if (digestOf(before) !== expected) return refuse('IDEMPOTENCY_DIVERGENCE');
    return { replay: replayResult(decision.row), resume: null,
      begin: async (_result: Result, _digest: string, _expectedPreState?: Buffer | null) => { refuse('IDEMPOTENCY_DIVERGENCE'); },
      complete: async (_result: Result) => { refuse('IDEMPOTENCY_DIVERGENCE'); } };
  }
  if (decision.kind === 'limit') return refuse('IDEMPOTENCY_LIMIT');
  if (decision.kind === 'token-reused') return refuse('IDEMPOTENCY_TOKEN_REUSED');
  if (decision.kind !== 'proceed' || input.action !== 'release.recover' && foldLedger(rows).pending.some(row =>
      row.workspaceId === input.workspaceId && actions.has(row.action)))
    return refuse('IDEMPOTENCY_INDETERMINATE');
  const resume = [...rows].reverse().find(row => row.token === input.clientToken && row.state === 'abandoned') ?? null;
  if (resume?.acceptedResult.disposition === 'discarded') return refuse('IDEMPOTENCY_ABANDONED');
  if (input.action !== 'release.recover' && await hasInterruption(broker, publishRoot))
    return refuse('IDEMPOTENCY_INDETERMINATE');
  let pending: LedgerRow | null = null;
  return { replay: null, resume,
    async begin(result: Result, inputDigest: string, expectedPreState?: Buffer | null): Promise<void> {
      if (pending !== null) return refuse('DUPLICATE_IN_FLIGHT');
      const parsed = resultSchema(input.action).parse(result);
      if (parsed.current?.releaseId !== input.releaseId) return refuse('IDEMPOTENCY_DIVERGENCE');
      const observed = await readPointer(broker, publishRoot);
      if (digestOf(observed) !== digestOf(before) || observed?.length !== before?.length ||
          expectedPreState !== undefined && (digestOf(observed) !== digestOf(expectedPreState) ||
            observed?.length !== expectedPreState?.length))
        return refuse('IDEMPOTENCY_DIVERGENCE');
      rows = await rowsInLock(broker, caseRoot);
      // Reserve the terminal row before any external writer is admitted.
      if (rows.length + 2 > IDEMPOTENCY_MAX_ROWS) return refuse('IDEMPOTENCY_LIMIT');
      const intended = pointerBytes(parsed.current);
      pending = buildRow({ schemaVersion: 2, seq: nextSeq(rows), token: input.clientToken,
        workspaceId: input.workspaceId, action: input.action, operationId: randomUUID(),
        requestDigest, inputDigest, preStateDigest: digestOf(before), preStateBytes: before?.length ?? null,
        commitKind: 'replace', intendedWriteBytes: intended.length, intendedWriteDigest: sha(intended),
        acceptedResult: { result: input.action === 'release.recover' ? null : parsed,
          releaseId: input.releaseId,
          previousReleaseId: before === null ? null : publishPointerSchema.parse(JSON.parse(before.toString('utf8'))).releaseId }, state: 'pending',
        artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
        requestId: input.requestId, startedAt: new Date().toISOString(), settledAt: null });
      await appendLine(broker, caseRoot, serializeRow(pending));
    },
    async complete(result: Result): Promise<void> {
      if (pending === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
      const parsed = resultSchema(input.action).parse(result);
      const observed = await readPointer(broker, publishRoot);
      if (parsed.current === null || sha(pointerBytes(parsed.current)) !== pending.intendedWriteDigest ||
          digestOf(observed) !== pending.intendedWriteDigest ||
          observed?.length !== pending.intendedWriteBytes) return refuse('IDEMPOTENCY_INDETERMINATE');
      await settle(broker, caseRoot, pending, 'committed', observed, parsed);
    },
  };
}

/** Only an exact independently observed durable publication relation can repair
 * engine history. Renderer intent, directory membership and a raw pointer alone
 * never supply this capability; ordinary discard gets no witness. */
export async function publicationHistoryWitness(broker: NativePathBroker, store: Store,
  workspaceId: string, expectedPointer: Buffer | null) {
  const { caseRoot, publishRoot } = await store.importContext(workspaceId);
  const ledger = foldLedger(await rowsInLock(broker, caseRoot));
  const eligible = [...ledger.pending, ...ledger.settled.values()].filter(row =>
    row.workspaceId === workspaceId && row.state !== 'abandoned' &&
    row.acceptedResult.pointerEdge !== false &&
    (row.action === 'release.publish' || row.action === 'release.recover') &&
    row.intendedWriteDigest === digestOf(expectedPointer) &&
    row.intendedWriteBytes === expectedPointer?.length &&
    Object.hasOwn(row.acceptedResult, 'previousReleaseId'));
  if (expectedPointer === null || eligible.length === 0) return undefined;
  const observed = await readPointer(broker, publishRoot);
  if (digestOf(observed) !== digestOf(expectedPointer) || observed?.length !== expectedPointer.length)
    return refuse('IDEMPOTENCY_DIVERGENCE');
  const pointer = publishPointerSchema.parse(JSON.parse(expectedPointer.toString('utf8')));
  if (pointer.releaseId === null) return undefined;
  const row = eligible.sort((a,b) => b.seq-a.seq)[0]!;
  const witness = publicationHistoryWitnessSchema.safeParse({releaseId:pointer.releaseId,
    manifestSha256:pointer.manifestSha256,expectedPointerSha256:sha(expectedPointer),
    previousReleaseId:row.acceptedResult.previousReleaseId});
  if (!witness.success) return refuse('IDEMPOTENCY_INDETERMINATE');
  return witness.data;
}

/** The engine additionally checks historical publication eligibility and the
 * candidate tree. Main binds the prospective pointer to these exact bytes. */
export async function readRollbackManifestDigest(broker: NativePathBroker, store: Store,
  workspaceId: string, releaseId: string): Promise<string> {
  const { publishRoot } = await store.importContext(workspaceId);
  const bytes = await boundRead(broker, join(publishRoot, 'versions', releaseId, 'manifest.json'),
    publishRoot, 1048576);
  if (bytes === null) return refuse('SENSITIVE_PUBLISH_NO_VERSION');
  let manifest: unknown;
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { return refuse('SENSITIVE_PUBLISH_CANDIDATE_INVALID'); }
  if (!manifest || typeof manifest !== 'object' || !('releaseId' in manifest) ||
      manifest.releaseId !== releaseId) return refuse('SENSITIVE_PUBLISH_CANDIDATE_INVALID');
  return sha(bytes);
}

/** Only after the explicit recovery controller has independently validated its
 * receipt/pointer and preservation checks. Discard keeps candidate versions;
 * it records a human disposition, never treats their existence as no write. */
export async function settleReleasePointerRecovery(broker: NativePathBroker, store: Store,
  workspaceId: string, adopted: boolean): Promise<void> {
  const { caseRoot, publishRoot } = await store.importContext(workspaceId);
  const rows = await rowsInLock(broker, caseRoot);
  const pending = foldLedger(rows).pending.filter(row => row.workspaceId === workspaceId &&
    actions.has(row.action));
  if (pending.length === 0) return;
  if (await hasInterruption(broker, publishRoot)) return refuse('IDEMPOTENCY_INDETERMINATE');
  const bytes = await readPointer(broker, publishRoot);
  for (const row of pending) {
    if (digestOf(bytes) === row.intendedWriteDigest && bytes?.length === row.intendedWriteBytes)
      await settle(broker, caseRoot, row, 'committed', bytes, undefined, false,
        row.action === 'release.recover' || !rows.some(other => other.action === 'release.recover' &&
          other.workspaceId === row.workspaceId && other.seq > row.seq &&
          other.state === 'committed' && other.intendedWriteDigest === row.intendedWriteDigest &&
          other.intendedWriteBytes === row.intendedWriteBytes));
    else if (!adopted) await settle(broker, caseRoot, row, 'abandoned', bytes, undefined, true);
  }
}
