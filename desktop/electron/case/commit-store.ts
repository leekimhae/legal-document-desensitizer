import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { atomicWrite } from '../workspace/atomic-file.ts';
import { exists } from '../workspace/recovery-io.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';
import { bytesDigest, buildContainer, containerBytes, verifyContainer, type CommitContainer } from './commit-container.ts';
import {
  IDEMPOTENCY_NAME, IDEMPOTENCY_SCHEMA_VERSION, IDEMPOTENCY_SECTION, admit, adjudicate, buildRow,
  foldLedger, nextSeq, parseLedger, serializeRow, settleRow, type ArtifactObservation, type LedgerRow,
} from './idempotency-ledger.ts';
import { SENSITIVE_MAPPING_SECTION } from '../../shared/sensitive-contract.ts';

// §4.7.4.2 / §4.9.4.  Every write action's product is a *container*: the file the
// action owns is replaced whole (temp file + same-directory rename), while the
// bookkeeping line naming it is appended.  The two mechanisms are deliberately
// different because they answer different questions - "what is the state now"
// versus "what has been attempted" - and appending is the only one that survives
// a crash in the middle of the other.
//
// The three on-disk products, and nothing else:
//   policy.set  -> 00_任务配置/policy.commit.json         (replace)
//   scan.run    -> 04_审计与恢复/scan/receipt.commit.json   (replace)
//   resolve.run -> 04_审计与恢复/resolve/receipt.commit.json (replace)
// The policy container lives in the configuration section: the workspace layout's
// `internalDirectories` is the pinned table, and it has no policy section, so
// `WorkspaceStore.read()` would refuse one.  The design's §4.9.4 table names the
// same path as this constant - one path, spelled once here and once there, and
// `tests/product/case-engine-integration.test.mjs` asserts they agree.
/** The one mapping product, which is written through the same container machinery
 *  but whose payload is a ciphertext envelope rather than a receipt (§4.7.4.4). */
export const MAPPING_ARTIFACT = `${SENSITIVE_MAPPING_SECTION}/mapping.json`;

export const CASE_ARTIFACTS = Object.freeze({
  'policy.set': '00_任务配置/policy.commit.json',
  'scan.run': `${IDEMPOTENCY_SECTION}/scan/receipt.commit.json`,
  'resolve.run': `${IDEMPOTENCY_SECTION}/resolve/receipt.commit.json`,
  // The mapping travels through the same commit machinery as the three receipts
  // and differs only in what its container wraps: a ciphertext envelope rather
  // than a receipt.  Leaving it out would mean a second write path for one
  // action, and the ledger's "is this container the one I wrote" comparison
  // would then have nothing to compare against.
  'vault.seal': MAPPING_ARTIFACT,
});

export const ledgerPath = (caseRoot: string): string => join(caseRoot, IDEMPOTENCY_SECTION, IDEMPOTENCY_NAME);

/** The line-ending-normalised SHA-256 the ledger stores for an append product.
 *  Kept local to this module so that "what the digest is over" is written once. */
export const normalizedDigest = (bytes: Buffer): string =>
  createHash('sha256').update(bytes.toString('utf8').replace(/\r\n?/g, '\n'), 'utf8').digest('hex');

export interface CommitRequest {
  caseRoot: string;
  action: keyof typeof CASE_ARTIFACTS;
  workspaceId: string;
  token: string;
  requestId: string;
  requestDigest: string;
  inputDigest: string;
  stableDigest: string;
  resultPayload: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export type CommitOutcome =
  /** `replay` means the ledger already held this intent's result; nothing was written. */
  | { kind: 'committed'; payload: Record<string, unknown>; replay: boolean }
  | { kind: 'refused'; code: CaseErrorCode };

const refuse = (code: CaseErrorCode): CommitOutcome => ({ kind: 'refused', code });

const ADMISSION_CODES: Record<string, CaseErrorCode> = {
  limit: 'IDEMPOTENCY_LIMIT',
  'ledger-invalid': 'IDEMPOTENCY_LEDGER_INVALID',
  blocked: 'IDEMPOTENCY_INDETERMINATE',
  'token-reused': 'IDEMPOTENCY_TOKEN_REUSED',
  'in-flight': 'DUPLICATE_IN_FLIGHT',
};

// `Readonly` rather than the concrete class: this function reads through the
// broker and never mutates it, and `readCommitted` is called from positions that
// hold a read-only reference - `settleRow` inside a ledger fold, for one - where
// widening the parameter here would force those callers to claim a mutability
// they do not have.
async function readArtifact(broker: Readonly<NativePathBroker>, path: string, caseRoot: string): Promise<ArtifactObservation> {
  // Existence is probed with the filesystem for the same reason
  // `workspace-store.ts` does it: the broker's failure vocabulary has no "missing"
  // code, so catching its `PATH_IO` here would read "unreadable" as "absent" and
  // let a broken file be silently replaced.  The *bytes that decide* still come
  // from the broker, with the anchor pinned, so a file swapped between the probe
  // and the read is refused rather than mistaken for something else.
  if (!(await exists(path))) return { kind: 'absent' };
  try {
    const root = await broker.inspect(caseRoot);
    return { kind: 'bytes', bytes: await broker.read(path, { anchor: caseRoot, anchorIdentity: root.identity, maxBytes: 1048576 }) };
  } catch (error) {
    return { kind: 'unreadable', reason: error instanceof PathError ? error.code : 'PATH_IO' };
  }
}

/** Reads the ledger, or reports why it cannot be read.  A missing ledger is a
 *  first write, not a damaged one; a half-written line is a crash and is named
 *  rather than skipped - skipping it would drop the record of an attempt. */
export async function readLedger(broker: NativePathBroker, caseRoot: string): Promise<
  { ok: true; rows: LedgerRow[] } | { ok: false; code: CaseErrorCode; detail: string }> {
  const path = ledgerPath(caseRoot);
  if (!(await exists(path))) return { ok: true, rows: [] };
  let text: string;
  try {
    const root = await broker.inspect(caseRoot);
    text = (await broker.read(path, { anchor: caseRoot, anchorIdentity: root.identity, maxBytes: 1048576 })).toString('utf8');
  } catch (error) {
    return { ok: false, code: 'IDEMPOTENCY_LEDGER_INVALID', detail: error instanceof PathError ? error.code : 'PATH_IO' };
  }
  const parsed = parseLedger(text);
  return parsed.ok ? { ok: true, rows: parsed.rows } : { ok: false, code: 'IDEMPOTENCY_LEDGER_INVALID', detail: parsed.reason };
}

async function appendLine(broker: NativePathBroker, caseRoot: string, line: string): Promise<void> {
  const path = ledgerPath(caseRoot);
  const bytes = Buffer.from(line, 'utf8');
  const root = await broker.inspect(caseRoot);
  if (!(await exists(path))) {
    // The first line creates the file; `append` deliberately cannot, so the two
    // paths stay separate and each one is atomic on its own.
    await broker.writeNew(path, bytes, { anchor: caseRoot, anchorIdentity: root.identity });
    return;
  }
  const fence = { anchor: caseRoot, anchorIdentity: root.identity };
  const before = await readArtifact(broker, path, caseRoot);
  if (before.kind !== 'bytes') throw new WorkspaceError('WORKSPACE_IO');
  // CAS: `identity` answers "is this still the object I opened"; it cannot answer
  // "did the content change while I was deciding", because an in-place append
  // leaves the file index alone.  Both readings therefore travel with the write,
  // and the identity sent is one the broker itself just reported.
  await broker.append(path, bytes, { ...fence, identity: (await broker.inspect(path, fence)).identity,
    expectedBytes: before.bytes.length, expectedDigest: normalizedDigest(before.bytes) });
}

/** The whole of §4.7.4.2 for a `replace` product, inside the case's single-writer
 *  critical section.  Order matters and is the design's: the `pending` line is
 *  written *before* the product changes, so a crash between the two leaves a line
 *  that reconciliation can resolve against what is on disk - the reverse order
 *  would leave a changed product nothing accounts for. */
export async function commitReplace(broker: NativePathBroker, request: CommitRequest): Promise<CommitOutcome> {
  const relative = CASE_ARTIFACTS[request.action];
  const target = join(request.caseRoot, ...relative.split('/'));

  const ledger = await readLedger(broker, request.caseRoot);
  if (!ledger.ok) return refuse(ledger.code);
  let rows = ledger.rows;
  let fold = foldLedger(rows);

  let admission = admit(fold, { workspaceId: request.workspaceId, action: request.action, token: request.token, requestDigest: request.requestDigest });
  if (admission.kind === 'blocked' || admission.kind === 'in-flight') {
    // Neither `blocked` nor `in-flight` is final, and `admit` says so itself: it
    // "decides only what can be decided from the ledger alone", because the
    // reconciliation that releases a `pending` needs the product on disk.  Two
    // different arrivals reach this point and both are settled the same way:
    //   * `blocked` - a *different* token's unsettled `pending` holds the gate;
    //   * `in-flight` - the *same* token's own `pending` is still there.
    // The second one is the crash the design names in R5 (§4.7.4.2 中断点 ②③④):
    // ④ leaves a complete product and no `committed` line, which is exactly the
    // state that must be backfilled and answered with the first result; ②③ leave
    // the pre-state or nothing, which settles `abandoned` and lets the same token
    // re-send (§4.7.4.2: "**允许**：该 `pending` 自己的 `clientToken` 重发（对账路径）").
    // Refusing `in-flight` on sight instead would make a crash unrecoverable: the
    // client's only instrument is the token it already holds, so "retry" would
    // answer `DUPLICATE_IN_FLIGHT` forever and the row would never converge.
    // `DUPLICATE_IN_FLIGHT` therefore stays what R2/R4 name it as - the answer to
    // a request that arrives *while the first one is still running*, which is the
    // case that never reaches this branch because it holds the case lock.
    const released = await reconcile(broker, request.caseRoot, admission.row, fold);
    if (released) {
      rows = released.rows;
      fold = foldLedger(rows);
      admission = admit(fold, { workspaceId: request.workspaceId, action: request.action, token: request.token, requestDigest: request.requestDigest });
    }
  }
  if (admission.kind !== 'proceed') {
    if (admission.kind === 'replay') {
      const verdict = adjudicate(admission.row, fold, await readArtifact(broker, target, request.caseRoot));
      if (verdict.divergent) return refuse('IDEMPOTENCY_DIVERGENCE');
      if (verdict.resultPayload === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
      return { kind: 'committed', payload: verdict.resultPayload, replay: true };
    }
    return refuse(ADMISSION_CODES[admission.kind]);
  }

  const before = await readArtifact(broker, target, request.caseRoot);
  if (before.kind === 'unreadable') return refuse('IDEMPOTENCY_LEDGER_INVALID');
  const preStateDigest = before.kind === 'bytes' ? bytesDigest(before.bytes) : null;
  const preStateBytes = before.kind === 'bytes' ? before.bytes.length : null;

  const operationId = randomUUID();
  const container: CommitContainer = buildContainer({
    action: request.action, operationId, requestDigest: request.requestDigest, inputDigest: request.inputDigest,
    preStateDigest, resultPayload: request.resultPayload, stableDigest: request.stableDigest, payload: request.payload,
  });
  // The bytes are assembled once.  What the `pending` line promises and what the
  // rename publishes are the same Buffer, which is what makes V3 checkable.
  const intended = containerBytes(container);

  await appendLine(broker, request.caseRoot, serializeRow(buildRow({
    schemaVersion: IDEMPOTENCY_SCHEMA_VERSION,
    seq: nextSeq(rows), token: request.token, workspaceId: request.workspaceId, action: request.action,
    operationId, requestDigest: request.requestDigest, inputDigest: request.inputDigest, preStateDigest,
    preStateBytes, commitKind: 'replace', intendedWriteBytes: intended.length,
    intendedWriteDigest: bytesDigest(intended), acceptedResult: {}, state: 'pending',
    artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
    requestId: request.requestId, startedAt: new Date().toISOString(), settledAt: null,
  })));

  // `create` for the first write and `replace` afterwards, chosen from the same
  // fact the pre-state was read from - a `create` against an existing target is
  // `PATH_COLLISION`, and reading that failure as "try the other mode" would turn
  // a concurrent writer into a silent overwrite.
  await atomicWrite(target, intended.toString('utf8'), before.kind === 'bytes' ? 'replace' : 'create');

  const written = await readArtifact(broker, target, request.caseRoot);
  if (written.kind !== 'bytes') return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
  const current = await readLedger(broker, request.caseRoot);
  if (!current.ok || !current.rows.length) return refuse('IDEMPOTENCY_LEDGER_INVALID');
  await appendLine(broker, request.caseRoot, serializeRow(settleRow(current.rows[current.rows.length - 1],
    'committed', nextSeq(current.rows), { kind: 'bytes', bytes: written.bytes })));

  return { kind: 'committed', payload: request.resultPayload, replay: false };
}

/** Reconciliation for one unsettled row: read what is on disk, decide whether the
 *  attempt was applied, and write back the terminal line it is missing.  Returns
 *  the new row list when the gate opened, or `null` when it stays closed. */
async function reconcile(broker: NativePathBroker, caseRoot: string, row: LedgerRow,
  fold: ReturnType<typeof foldLedger>): Promise<{ rows: LedgerRow[] } | null> {
  const relative = CASE_ARTIFACTS[row.action as keyof typeof CASE_ARTIFACTS];
  if (!relative) return null;
  const target = join(caseRoot, ...relative.split('/'));
  const artifact = await readArtifact(broker, target, caseRoot);
  const verdict = adjudicate(row, fold, artifact);
  if (verdict.settle === null) return null;
  // The refusal names it, so it has to hold: a row may only be backfilled as
  // `committed` when the product really is *this* operation's.  `adjudicate` can
  // settle a row that wrote nothing at all - its `preStateDigest` is null and the
  // product position is empty, so "nothing here" is indistinguishable from "the
  // first write never happened" - while a later intent has since put its own
  // container in that same position.  Backfilling then would record this
  // operation as applied and stamp it with somebody else's bytes, and the next
  // arrival of its token would take R1 and be handed a result it never produced.
  // The reading that separates the two is the product's own `operationId`.
  if (verdict.settle === 'committed'
    && (artifact.kind !== 'bytes' || verdict.usability.state !== 'usable'
      || verdict.usability.container.operationId !== row.operationId)) return null;  const parsed = await readLedger(broker, caseRoot);
  if (!parsed.ok) return null;
  await appendLine(broker, caseRoot, serializeRow(settleRow(row, verdict.settle, nextSeq(parsed.rows),
    await readArtifact(broker, target, caseRoot))));
  const next = await readLedger(broker, caseRoot);
  return next.ok ? { rows: next.rows } : null;
}

/** Reads a committed product back.  `verifyContainer` runs first and on its own,
 *  because a container that does not hold together may not be unwrapped - not
 *  even to report its `resultPayload`. */
export async function readCommitted(broker: Readonly<NativePathBroker>, caseRoot: string,
  action: keyof typeof CASE_ARTIFACTS): Promise<{ kind: 'ok'; container: CommitContainer } | { kind: 'none' } | { kind: 'refused'; code: CaseErrorCode }> {
  const relative = CASE_ARTIFACTS[action];
  const target = join(caseRoot, ...relative.split('/'));
  const artifact = await readArtifact(broker, target, caseRoot);
  if (artifact.kind === 'absent') return { kind: 'none' };
  if (artifact.kind === 'unreadable') return { kind: 'refused', code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' };
  const verdict = verifyContainer(artifact.bytes);
  if (!verdict.ok) return { kind: 'refused', code: 'IDEMPOTENCY_LEDGER_INVALID' };
  return { kind: 'ok', container: verdict.container };
}

/** The case-granularity single writer (§5.4.1's first line of defence).  The
 *  second line is the CAS inside `appendLine`; neither substitutes for the other,
 *  and this lock is explicitly not a security boundary - a non-cooperating
 *  process can ignore it entirely. */
export async function withCaseLock<T>(caseRoot: string, operation: (broker: NativePathBroker) => Promise<T>): Promise<T> {
  const broker = new NativePathBroker();
  try {
    try { await broker.lock(caseRoot, 'workspace'); }
    catch (error) { if (error instanceof PathError && error.code === 'PATH_BUSY') throw new WorkspaceError('BUSY'); throw error; }
    return await operation(broker);
  } finally { await broker.close(); }
}
