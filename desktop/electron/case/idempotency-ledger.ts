import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalJson, bytesDigest, verifyContainer, type CommitContainer } from './commit-container.ts';

// WB-02, §4.7.2 / §4.7.4.  The ledger is what makes "retry" a word with a
// meaning.  A digest comparison answers "you thought you were changing A, is it
// B on disk now"; it cannot answer "this is the second time you are asking" -
// between two clicks nothing on disk changed, so the digests are byte-identical
// and both clicks pass.  Only "one user intent, one token" separates a retry from
// a second intent, and only the ledger survives a restart.
export const IDEMPOTENCY_SCHEMA_VERSION = 2;
export const IDEMPOTENCY_SECTION = '04_审计与恢复';
export const IDEMPOTENCY_NAME = '.idempotency.jsonl';
/** The closed row shape.  §4.9.4 enumerates the same 23 names and asserts the two
 *  lists are the same list, not two lists that happen to overlap. */
export const IDEMPOTENCY_ROW_KEYS = ['schemaVersion', 'seq', 'token', 'workspaceId', 'action',
  'operationId', 'requestDigest', 'inputDigest', 'preStateDigest', 'preStateBytes', 'commitKind',
  'intendedWriteBytes', 'intendedWriteDigest', 'acceptedResult', 'state', 'artifactBytes',
  'artifactDigest', 'resultPayload', 'stableDigest', 'requestId', 'startedAt', 'settledAt',
  'rowSha256'] as const;
/** Capacity, per case.  There is no expiry: an expired idempotency record is
 *  permission to apply twice.  When the cap is reached writing is refused and a
 *  person is asked to act, which is the opposite of what the dispatcher does with
 *  its 4096-entry `seen` set on purpose - losing one entry there is harmless,
 *  losing one here means the outcome becomes undecidable. */
export const IDEMPOTENCY_MAX_ROWS = 4096;
// `append-files` is WB-03's third kind, and it is not a synonym for `append`:
// `append` is one file growing (the signing ledger, the audit log - it has a
// half-line window and `preStateBytes` is how the segment is cut out of it),
// while `append-files` is a *directory* of immutable files whose integrity rule
// is that what is on disk is a prefix of what is being committed.  That rule has
// no half-line window at all - a file is either wholly there or not there - which
// is why the decision trail and the batch ledger use it (§4.7.5's left column,
// WB-03's second decision).
export const COMMIT_KINDS = ['replace', 'append', 'append-files'] as const;
export const LEDGER_STATES = ['pending', 'committed', 'abandoned'] as const;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const jsonObject = z.record(z.string(), z.unknown());
export const ledgerRowSchema = z.strictObject({
  schemaVersion: z.literal(IDEMPOTENCY_SCHEMA_VERSION),
  seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  token: z.uuid(),
  workspaceId: z.string().min(1).max(64),
  action: z.string().min(1).max(64),
  operationId: z.uuid(),
  requestDigest: digest,
  inputDigest: digest,
  preStateDigest: digest.nullable(),
  preStateBytes: z.number().int().min(0).nullable(),
  commitKind: z.enum(COMMIT_KINDS),
  intendedWriteBytes: z.number().int().min(0),
  intendedWriteDigest: digest,
  acceptedResult: jsonObject,
  state: z.enum(LEDGER_STATES),
  artifactBytes: z.number().int().min(0).nullable(),
  artifactDigest: digest.nullable(),
  resultPayload: jsonObject,
  stableDigest: digest.nullable(),
  requestId: z.uuid(),
  startedAt: z.string().min(20).max(30),
  settledAt: z.string().min(20).max(30).nullable(),
  rowSha256: digest,
});
export type LedgerRow = z.infer<typeof ledgerRowSchema>;
export type LedgerInput = Omit<LedgerRow, 'rowSha256'>;

const sha256Hex = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

/** `rowSha256` = sha256(canonical(row without `rowSha256`)).  This is what makes
 *  "a whole line" and "a half line or an edited line" mechanically separable. */
export function rowSelfDigest(row: Record<string, unknown>): string {
  const unsigned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (key !== 'rowSha256') unsigned[key] = value;
  return sha256Hex(canonicalJson(unsigned));
}

export function buildRow(input: LedgerInput): LedgerRow {
  return ledgerRowSchema.parse({ ...input, rowSha256: rowSelfDigest(input) });
}

/** One line, LF-terminated, keys sorted.  Nothing here normalises line endings:
 *  the caller assembled the string, and re-normalising at the writer would make
 *  the digest depend on a form that never reached the disk. */
export function serializeRow(row: LedgerRow): string {
  return `${canonicalJson(row)}\n`;
}

export type LedgerParseFailure = 'truncated' | 'unparsable' | 'not-closed-set' | 'sequence' | 'duplicate';
export type LedgerParse = { ok: true; rows: LedgerRow[] } | { ok: false; reason: LedgerParseFailure };

/** Parse, then check the four properties a usable ledger has.  A ledger that
 *  cannot be read is not evidence that nothing happened - it is the absence of
 *  evidence, which is exactly why every failure here is a named refusal and never
 *  a silent skip or an automatic truncation: truncating can discard a record of
 *  something that already happened. */
export function parseLedger(text: string): LedgerParse {
  if (text.length === 0) return { ok: true, rows: [] };
  if (!text.endsWith('\n')) return { ok: false, reason: 'truncated' };
  const rows: LedgerRow[] = [];
  const seen = new Set<string>();
  for (const line of text.slice(0, -1).split('\n')) {
    if (line.length === 0) return { ok: false, reason: 'unparsable' };
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { return { ok: false, reason: 'unparsable' }; }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return { ok: false, reason: 'not-closed-set' };
    const keys = Object.keys(parsed as Record<string, unknown>);
    if (keys.length !== IDEMPOTENCY_ROW_KEYS.length || keys.some((key) => !IDEMPOTENCY_ROW_KEYS.includes(key as never)))
      return { ok: false, reason: 'not-closed-set' };
    const row = ledgerRowSchema.safeParse(parsed);
    if (!row.success) return { ok: false, reason: 'not-closed-set' };
    if (rowSelfDigest(row.data as unknown as Record<string, unknown>) !== row.data.rowSha256)
      return { ok: false, reason: 'unparsable' };
    if (rows.length > 0 && row.data.seq !== rows[rows.length - 1].seq + 1)
      return { ok: false, reason: 'sequence' };
    if (rows.length === 0 && row.data.seq !== 1) return { ok: false, reason: 'sequence' };
    // An `operationId` names one application of one intent, so it appears at most
    // once per state: `pending` first, then the terminal row that settles it.
    const marker = `${row.data.operationId}\u0000${row.data.state}`;
    if (seen.has(marker)) return { ok: false, reason: 'duplicate' };
    seen.add(marker);
    rows.push(row.data);
  }
  return { ok: true, rows };
}

export interface LedgerFold {
  rows: LedgerRow[];
  /** Terminal rows, keyed by `operationId`. */
  settled: Map<string, LedgerRow>;
  /** `pending` rows with no terminal row for the same `operationId`. */
  pending: LedgerRow[];
  /** Unsettled `pending` rows keyed by `${workspaceId}\u0000${action}` - the gate's
   *  key is the action, not the case, because one action's undecidable outcome is
   *  not another action's. */
  unsettled: Map<string, LedgerRow>;
  byToken: Map<string, LedgerRow[]>;
}

export const gateKey = (workspaceId: string, action: string): string => `${workspaceId}\u0000${action}`;

export function foldLedger(rows: LedgerRow[]): LedgerFold {
  const settled = new Map<string, LedgerRow>();
  for (const row of rows) if (row.state !== 'pending') settled.set(row.operationId, row);
  const pending = rows.filter((row) => row.state === 'pending' && !settled.has(row.operationId));
  const unsettled = new Map<string, LedgerRow>();
  for (const row of pending) unsettled.set(gateKey(row.workspaceId, row.action), row);
  const byToken = new Map<string, LedgerRow[]>();
  for (const row of rows) byToken.set(row.token, [...(byToken.get(row.token) ?? []), row]);
  return { rows, settled, pending, unsettled, byToken };
}

// ---- 受理时的闸门 ----------------------------------------------------------
export type Admission =
  | { kind: 'proceed' }
  | { kind: 'limit' }
  | { kind: 'ledger-invalid'; reason: LedgerParseFailure }
  | { kind: 'blocked'; row: LedgerRow }
  | { kind: 'token-reused'; row: LedgerRow }
  | { kind: 'replay'; row: LedgerRow }
  | { kind: 'in-flight'; row: LedgerRow };

export interface AdmissionInput { workspaceId: string; action: string; token: string; requestDigest: string }

/** R1-R3, R8, R9 and the new-intent gate, in the order the design fixes.  This
 *  decides only what can be decided from the ledger alone - the reconciliation
 *  that can release a pending row needs the product on disk, so it is `adjudicate`'s
 *  job and the caller runs it before treating `blocked` as final. */
export function admit(fold: LedgerFold, input: AdmissionInput): Admission {
  if (fold.rows.length >= IDEMPOTENCY_MAX_ROWS) return { kind: 'limit' };
  const tokenRows = fold.byToken.get(input.token) ?? [];
  const foreign = tokenRows.find((row) => row.action !== input.action || row.requestDigest !== input.requestDigest);
  if (foreign) return { kind: 'token-reused', row: foreign };
  const committed = tokenRows.find((row) => row.state === 'committed');
  if (committed) return { kind: 'replay', row: committed };
  const pending = tokenRows.find((row) => row.state === 'pending');
  if (pending && !fold.settled.has(pending.operationId)) return { kind: 'in-flight', row: pending };
  const gate = fold.unsettled.get(gateKey(input.workspaceId, input.action));
  if (gate && gate.token !== input.token) return { kind: 'blocked', row: gate };
  return { kind: 'proceed' };
}

// ---- 对账（§4.7.4.3）-------------------------------------------------------
export type ArtifactObservation =
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: string }
  | { kind: 'bytes'; bytes: Buffer }
  /** The product of an `append-files` action is a directory, and what can be
   *  measured about it is a digest and a size rather than bytes: the files are
   *  individually canonical and their own names carry their sequence number and
   *  digest, so the reading that matters is over the set, not over any one file.
   *  `digest` is `sha256(canonical([{name, bytes, sha256}...]))` over the files
   *  this action owns, sorted by name - computed by the same module that reads the
   *  trail, so "what the tree is" has one definition.  */
  | { kind: 'tree'; digest: string; bytes: number };

export type ApplyJudgement = 'committed' | 'not-applied' | 'indeterminate';
export type RetrievalJudgement = 'from-artifact' | 'from-ledger' | 'unavailable';
export type Usability =
  | { state: 'usable'; container: CommitContainer }
  /** An `append-files` product that is this operation's own.  It carries no
   *  container, so it cannot answer "here is the first result" - the caller
   *  recomputes the result from the product, and the contract says so per action
   *  (§4.7.2's `resultPayload` note).  Kept as its own state rather than folded
   *  into `usable` precisely so that no caller can reach for a `container` that is
   *  not there. */
  | { state: 'usable-tree'; digest: string }
  | { state: 'foreign' }
  | { state: 'absent' }
  | { state: 'unusable'; reason: 'tampered' | 'digest-mismatch' | 'incomplete' | 'unreadable' }
  /** Nothing on disk is this operation's, and the ledger holds no terminal row
   *  for it either: the observation is not a file, and not a usable object.  Kept
   *  apart from `absent` deliberately - a `pending` whose product was deleted must
   *  not be settled as "applied" merely because the position is empty. */
  | { state: 'unknown' };

export interface Adjudication {
  operationId: string;
  apply: ApplyJudgement;
  retrieval: RetrievalJudgement;
  usability: Usability;
  /** The first result itself, when one can be returned.  Never a recomputation. */
  resultPayload: Record<string, unknown> | null;
  /** The row's `resultPayload` exists but does not recompute to its `stableDigest`. */
  divergent: boolean;
  /** The terminal row a `pending` needs so it stops being re-derived, or `null`
   *  when the ledger already holds it.  The caller appends it with `settleRow()`
   *  and a `seq` from `nextSeq()`; building the line here would freeze a `seq`
   *  before the ledger's length is known. */
  settle: 'committed' | 'abandoned' | null;
  /** Whether the `(workspaceId, action)` gate stays closed after this pass. */
  block: boolean;
}

function payloadRecomputes(row: LedgerRow, payload: Record<string, unknown>): boolean {
  if (row.stableDigest === null) return false;
  return sha256Hex(canonicalJson(payload)) === row.stableDigest;
}

function usabilityOf(row: LedgerRow, settled: LedgerRow | undefined, artifact: ArtifactObservation): Usability {
  if (artifact.kind === 'absent') return { state: 'absent' };
  if (artifact.kind === 'unreadable') return { state: 'unusable', reason: 'unreadable' };
  if (artifact.kind === 'tree') {
    // Only an `append-files` row can have a tree product.  A tree read against a
    // row of another kind is a mismatched observation, and calling it usable would
    // let one kind's product answer for another kind's operation.
    if (row.commitKind !== 'append-files') return { state: 'unusable', reason: 'tampered' };
    // A tree carries no `operationId`, so "is this position still mine" is
    // answered by the row's own recorded reading.  A tree that is not the one this
    // row produced is reported as a digest mismatch, which is the same word the
    // container path uses for the same statement: the product on disk disagrees
    // with the ledger.
    if (settled && settled.artifactDigest !== artifact.digest)
      return { state: 'unusable', reason: 'digest-mismatch' };
    return { state: 'usable-tree', digest: artifact.digest };
  }
  const verified = verifyContainer(artifact.bytes);
  // V1 first and on its own: a container that does not hold together is not a
  // product, so it may not be unwrapped, used as a `preState`, or cited as proof
  // that "the state on disk is consistent" - all of which need it to be usable.
  if (!verified.ok) return { state: 'unusable', reason: verified.reason };
  if (verified.container.operationId !== row.operationId) {
    // The gate guarantees a product can only be replaced after its own operation
    // has settled, so this is the normal sequence after a later intent - not a
    // failure, and not a reason to block.
    return { state: 'foreign' };
  }
  if (settled && (verified.artifactDigest !== settled.artifactDigest
    || artifact.bytes.length !== settled.artifactBytes)) {
    // V2: the external whole-file digest against the ledger's.  Only required
    // while the product on disk is this operation's own container.
    return { state: 'unusable', reason: 'digest-mismatch' };
  }
  return { state: 'usable', container: verified.container };
}

/** V3: within one row, `artifactDigest ≡ intendedWriteDigest` and
 *  `artifactBytes ≡ intendedWriteBytes`.  A rename does not change content, so a
 *  mismatch means the bytes measured after the write are not the bytes that were
 *  assembled before it. */
function rowAgreesWithItself(row: LedgerRow): boolean {
  return row.artifactDigest === row.intendedWriteDigest && row.artifactBytes === row.intendedWriteBytes;
}

/** V4: the row's own record of what it measured on disk has to be the product on
 *  disk.  V2 makes the same comparison while the position is this operation's own
 *  container, so the two agree there; the difference is the `foreign` case.  A
 *  later intent may lawfully overwrite the position, and V2 must not then call the
 *  product broken - but the settled row's `artifactDigest` / `artifactBytes` are
 *  still read as "the product this operation produced, as it was measured".  A
 *  product that disagrees with that record is not that product: the file was
 *  altered in place after the fact, or the backfill was stamped with bytes that
 *  were never this operation's.  Reported as `digest-mismatch`, the only V-word
 *  there is for "the file disagrees with the ledger". */
const artifactMatchesLedger = (row: LedgerRow, artifact: ArtifactObservation): boolean => {
  if (artifact.kind === 'tree')
    return artifact.digest === row.artifactDigest && artifact.bytes === row.artifactBytes;
  return artifact.kind === 'bytes' && bytesDigest(artifact.bytes) === row.artifactDigest
  && artifact.bytes.length === row.artifactBytes;
};

const artifactIsPreState = (row: LedgerRow, artifact: ArtifactObservation): boolean => {
  // A tree's pre-state is always a reading rather than an absence: "the trail
  // before this operation" is the empty trail when nothing was there, and the
  // empty trail has a digest like any other.  `preStateDigest` is therefore never
  // null for an `append-files` row, which is why the two branches do not overlap.
  if (artifact.kind === 'tree') return artifact.digest === row.preStateDigest;
  if (row.preStateDigest === null) return artifact.kind === 'absent';
  return artifact.kind === 'bytes' && bytesDigest(artifact.bytes) === row.preStateDigest;
};

const artifactIsIntended = (row: LedgerRow, artifact: ArtifactObservation, usability: Usability): boolean => {
  if (artifact.kind === 'tree')
    return usability.state === 'usable-tree' && artifact.bytes === row.intendedWriteBytes
      && artifact.digest === row.intendedWriteDigest;
  return usability.state === 'usable' && artifact.kind === 'bytes'
  && artifact.bytes.length === row.intendedWriteBytes && usability.container.operationId === row.operationId
  && bytesDigest(artifact.bytes) === row.intendedWriteDigest;
};

/** The three judgements, kept orthogonal on purpose.  "Return the result that was
 *  already produced" and "the file on disk can still be used" are different
 *  statements: the first is a book of something that happened, the second is a
 *  claim about a file.  Neither implies the other, in either direction. */
export function adjudicate(row: LedgerRow, fold: LedgerFold, artifact: ArtifactObservation): Adjudication {
  const settled = fold.settled.get(row.operationId);
  // V4 runs before any other verdict: it is not a judgement about what should be
  // done next but a statement that the file no longer is what the row says it is,
  // and every other branch is a decision *about* that file.
  const ledgerMismatch = !!settled && artifact.kind === 'bytes' && !artifactMatchesLedger(settled, artifact);
  const observed = ledgerMismatch ? { state: 'unusable', reason: 'digest-mismatch' } as const
    : usabilityOf(row, settled, artifact);
  // An observation of nothing at all, with nothing settled either, is not a
  // product and may not be read as the pre-state: a `pending` whose file was
  // deleted would then settle as "not applied ... unless it never applied in the
  // first place", which is the reading that lets a second application proceed
  // over the second intent's product.
  const usability: Usability = observed.state === 'absent' && !settled && row.preStateDigest === null
    ? { state: 'unknown' } : observed;
  const base = { operationId: row.operationId, usability, divergent: false, settle: null as 'committed' | 'abandoned' | null };

  let apply: ApplyJudgement;
  if (settled) apply = rowAgreesWithItself(settled) ? 'committed' : 'indeterminate';
  else if (artifactIsIntended(row, artifact, usability)) apply = 'committed';
  else if (artifactIsPreState(row, artifact)) apply = 'not-applied';
  else apply = 'indeterminate';

  // Settlement is needed when the product says the business did happen and the
  // ledger has not recorded it yet - the row that "business finished, commit row
  // not written yet" crashes into.  The backfilled readings come from the disk,
  // so it is idempotent and changes no business byte.
  if (!settled && apply === 'committed') base.settle = 'committed';
  else if (!settled && apply === 'not-applied') base.settle = 'abandoned';

  // --- judgement B: which first result, if any, can be handed back -----------
  const divergent = !!settled && Object.keys(settled.resultPayload).length > 0
    && !payloadRecomputes(settled, settled.resultPayload);
  let retrieval: RetrievalJudgement;
  let resultPayload: Record<string, unknown> | null = null;
  if (divergent) retrieval = 'unavailable';
  else if (usability.state === 'usable') { retrieval = 'from-artifact'; resultPayload = usability.container.resultPayload; }
  else if (settled && Object.keys(settled.resultPayload).length > 0) {
    retrieval = 'from-ledger'; resultPayload = settled.resultPayload;
  } else retrieval = 'unavailable';

  return { ...base, apply, retrieval, resultPayload, divergent,
    block: apply === 'indeterminate' && !settled };
}

function rowToInput(row: LedgerRow): LedgerInput {
  const { rowSha256: _ignored, ...rest } = row;
  return rest;
}

/** Backfill for a `pending` that the product shows was applied, so the next
 *  admission of the same token takes R1 instead of re-deriving anything.
 *
 *  The backfilled terminal row is the only record of the first result: once it is
 *  written, `admit` answers `replay` and `adjudicate` reads the result back from
 *  here.  So the payload and its digest have to be carried onto the terminal row
 *  from the product - a settled row that records the artifact but not the result
 *  looks committed and can hand nothing back, which is exactly the state this
 *  backfill exists to prevent.  The readings come from the container that is on
 *  disk, never from a recomputation. */
export function settleRow(row: LedgerRow, state: 'committed' | 'abandoned', seq: number,
  artifact: ArtifactObservation): LedgerRow {
  const observed = state === 'committed' && artifact.kind === 'bytes' ? verifyContainer(artifact.bytes) : null;
  const container = observed?.ok ? observed.container : null;
  const mine = container !== null && container.operationId === row.operationId;
  // An `append-files` product has no container to hold the first result, so for
  // that kind the result can only come from the one place §4.7.2 provides for it:
  // `acceptedResult`, written with the `pending` line precisely so that a crash
  // before the terminal line does not lose it.  Promoting it here is not inventing
  // a result - it is the same object the acceptance recorded, and the digest is
  // recomputed from it rather than carried, because `stableDigest` is defined as
  // the canonical digest of the payload and computing it is what makes the two
  // agree by construction.
  const accepted = state === 'committed' && artifact.kind === 'tree'
    && row.acceptedResult && Object.keys(row.acceptedResult).length > 0
    ? row.acceptedResult as Record<string, unknown> : null;
  const settled = state === 'committed';
  const asBytes = settled && artifact.kind === 'bytes';
  const asTree = settled && artifact.kind === 'tree';
  return buildRow({ ...rowToInput(row), seq, state,
    artifactBytes: asBytes ? artifact.bytes.length : asTree ? artifact.bytes : row.artifactBytes,
    artifactDigest: asBytes ? bytesDigest(artifact.bytes) : asTree ? artifact.digest : row.artifactDigest,
    // A `committed` settlement is only ever produced for a product that is this
    // operation's own container, so the container's payload is the result.  When
    // that does not hold - a caller settling `committed` over something else - the
    // payload is left as it was rather than filled with a guess: an invented
    // result is worse than a missing one, because `adjudicate` reports the missing
    // one as `IDEMPOTENCY_RESULT_UNAVAILABLE` and reports an invented one as the
    // answer.
    resultPayload: mine ? container.resultPayload : (accepted ?? row.resultPayload),
    stableDigest: mine ? container.stableDigest
      : (accepted ? sha256Hex(canonicalJson(accepted)) : row.stableDigest),
    settledAt: new Date().toISOString() });
}

/** The next `seq` in a ledger being appended to.  Kept here so "monotonic +1" has
 *  one definition rather than one per call site. */
export const nextSeq = (rows: LedgerRow[]): number => (rows.length === 0 ? 1 : rows[rows.length - 1].seq + 1);
