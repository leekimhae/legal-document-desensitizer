// The `append-files` commit: the third `commitKind`, for a product that is a set
// of immutable files rather than one file that gets replaced.
//
// Why a third kind rather than reusing `append`.  `append` is one file growing -
// the signing ledger and the audit log use it - and its characteristic defect is
// the *half line*: a crash mid-write leaves a partial record, which is why its
// reconciliation slices the segment out of the file with `preStateBytes`.  The
// decision trail and the batch ledger have no such window: each record is its own
// file, named with its sequence number and its own digest, so a record is either
// wholly there or not there at all.  What has to be enforced instead is §4.9.4's
// rule for them - **what is on disk must be a prefix of what is being committed** -
// and that rule is implemented once, in the two journal stores.  This module
// therefore does not write the trail itself: it calls the store's own `commit`,
// and adds around it the four readings a commit owes the ledger.
//
// What the readings mean here (the whole design of this file):
//
//   * the *product* is the set of files this action owns in `04_审计与恢复`, and the
//     observable is a digest over `{name, bytes, sha256}` of each, sorted by name.
//     `name` is in it because a record's name carries its position, so a renamed
//     file is a different product even though its contents still verify.
//   * `preStateDigest` is the tree **before** the write.  It is never null here,
//     unlike a `replace` row: "no trail yet" is the empty tree, which has a digest
//     like any other reading, and using null for it would give the adjudicator two
//     ways to say the same thing.
//   * `intendedWriteDigest` is the tree **as it will be after** the write,
//     computed from the byte strings before any of them is written.  That is what
//     keeps V3 (`artifactDigest ≡ intendedWriteDigest`) meaningful for a tree: the
//     comparison still asks "are the bytes measured after the write the bytes that
//     were assembled before it".
//   * `artifactDigest` is the tree measured after the write, and it is written
//     only into the ledger.  There is no container here to hold it, and a tree
//     that described its own digest would be the self-reference §4.7.4.2.1 refuses.
//
// **The case lock is held across the whole commit**, including the store's write.
// That is not the same lock the store takes: `withCaseLock` locks the case root
// while `workspace-store.transaction` locks the workspace's internal root, so
// nothing here nests one inside itself.  Holding it throughout is what keeps two
// actions that write into one directory - `review.decide` and `batch.apply`, whose
// ledger keys differ and which therefore do not exclude each other - from
// interleaving inside a single commit: their trails overlap, so an append landing
// between another commit's pre-state and its write would read as a product nobody
// produced.
//
// The result is *not* read out of the product by this layer.  §4.7.2 requires that
// a result which "can be recomputed from the product" say so per action, and for
// these two that is the controller's statement: the folded state is a function of
// the trail, the review list and the case's salt, and the controller recomputes it
// on every read.  The ledger keeps a copy in `resultPayload` so a retry of a
// committed intent can be answered by R1 without re-reading the case - and
// `adjudicate` still refuses that copy if it does not recompute to its own
// `stableDigest`.

import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalDecision as canonical } from '../review/decision-journal.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';
import {
  IDEMPOTENCY_MAX_ROWS, admit, adjudicate, buildRow, foldLedger, nextSeq, serializeRow, settleRow,
  type ArtifactObservation, type LedgerRow,
} from './idempotency-ledger.ts';
import { ADMISSION_CODES, appendLine, ledgerWriteFits, readLedger, withCaseLock } from './commit-store.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { appendStorageAdmission, registeredCaseStorage } from './case-storage.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';

const sha256 = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

/** Which files in a shared directory belong to one action.  A list of prefixes
 *  rather than one, because `batch.apply` writes two trails: it appends the batch
 *  record *and* the decision records that record drove, so its product really is
 *  both.  Naming them here rather than deriving them from the intent keeps "which
 *  of these files are mine" answerable before anything has been read. */
export interface AppendTrail {
  directory: string;
  prefixes: readonly string[];
}

export type TreeReading = { kind: 'tree'; digest: string; bytes: number; files: { name: string; text: string }[] }
  | { kind: 'unreadable'; reason: string };

/** The digest of a set of files: name, size and content of each, sorted by name.
 *  Used for the pre-state, the intended state and the measurement after the write,
 *  so "the tree" means one thing on all three sides. */
export function treeOf(files: readonly { name: string; text: string }[]): { digest: string; bytes: number } {
  const entries = files.map((file) => ({ name: file.name,
    bytes: Buffer.byteLength(file.text, 'utf8'), sha256: sha256(file.text) }));
  entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return { digest: sha256(canonical(entries)),
    bytes: entries.reduce((total, entry) => total + entry.bytes, 0) };
}

/** The empty trail's reading.  Named so that "there was nothing here" is a value
 *  rather than a special case at each comparison. */
export const EMPTY_TREE = Object.freeze(treeOf([]));

const belongsTo = (trail: AppendTrail, name: string): boolean =>
  trail.prefixes.some((prefix) => name.startsWith(prefix));

/** Read the tree this action owns.  A missing directory is the empty trail, not an
 *  error: the section exists in the layout, but a case whose trail has never been
 *  written simply has no files in it.
 *
 *  Every file's content is read and hashed, because the name alone is not the
 *  product: a file renamed to match a record it does not hold is exactly what
 *  having the name inside the digest is for. */
export async function readTree(broker: NativePathBroker, caseRoot: string, trail: AppendTrail): Promise<TreeReading> {
  const directory = join(caseRoot, ...trail.directory.split('/'));
  let names: string[];
  try { names = (await readdir(directory)).filter((name) => belongsTo(trail, name)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'tree', ...EMPTY_TREE, files: [] };
    return { kind: 'unreadable', reason: 'readdir' };
  }
  const registered=registeredCaseStorage(broker,caseRoot);
  const root = await broker.inspect(caseRoot,registered?{identity:registered.context.case.rootIdentity}:undefined);
  const files: { name: string; text: string }[] = [];
  for (const name of names.sort()) {
    try {
      const bytes = await broker.read(join(directory, name),
        { anchor: caseRoot, anchorIdentity: root.identity, maxBytes: 1024 * 1024 });
      files.push({ name, text: bytes.toString('utf8') });
    } catch { return { kind: 'unreadable', reason: 'read' }; }
  }
  return { kind: 'tree', ...treeOf(files), files };
}

/** What the body may know about the act it is building.  One field, and it is here
 *  because a decision's record carries a time: the record's own digest covers it, so
 *  an act whose timestamp came from the wall clock could never be reproduced - and
 *  "reproduced exactly" is the whole basis on which a half-written act may be
 *  completed rather than blocked.  The value is the act's **own** acceptance time,
 *  taken from the ledger row that accepted it (the earliest one for this token), so a
 *  retry hours later rebuilds the same bytes. */
export interface AppendAct { startedAt: string; reconciling?: true }

export interface AppendBody {
  inputDigest: string;
  stableDigest: string;
  resultPayload: Record<string, unknown>;
  /** The complete trail as the files it should be, seal first.  The store writes
   *  whichever of them the directory does not have; this module only measures. */
  files: { name: string; text: string }[];
}

export interface AppendRequest {
  caseRoot: string;
  storageContext?:V2StorageContext;
  action: string;
  trail: AppendTrail;
  workspaceId: string;
  token: string;
  requestId: string;
  requestDigest: string;
  /** Runs only on a first run, for the same reason `commitReplace`'s does: a replay
   *  is answered from the ledger and must not compute a second intent.  It is
   *  handed the case lock's broker because everything a write action's precondition
   *  reads has to be read under that lock, and it must not reach for a workspace
   *  transaction of its own. */
  body: (broker: NativePathBroker, act: AppendAct) => Promise<AppendBody>;
  /** Writes whatever part of the trail the directory does not have.  It is the
   *  journal store's own `commit`, so the prefix rule has one implementation. */
  writeTrail: () => Promise<void>;
  /** Whether an act that was **partially** written can be *completed in place*.
   *
   *  Not "re-run": re-running would build a second intent, and a partly applied act
   *  may not be settled by a fresh one.  Completing means writing the files the
   *  original act still owes - possible only when the intent can be **reproduced
   *  exactly**, which is what `resumableProof` checks and why the timestamp the body
   *  needs comes from the ledger rather than from the clock.  `batch.apply` cannot be
   *  completed this way: its records come from a plan recomputed against the trail,
   *  and against a partly advanced trail that plan is smaller, so the original files
   *  cannot be reproduced at all.  A false here means "a partial state blocks". */
  completableFromPartial: boolean;
  /** The name this action's trail failures are reported under.  A store refuses a
   *  directory it cannot reconcile by throwing `SidecarError('INVALID_RESPONSE')`,
   *  which is a transport word for a business condition: the caller says which of
   *  its own codes that means. */
  trailProblemCode: CaseErrorCode;
}

export type AppendOutcome =
  | { kind: 'committed'; payload: Record<string, unknown>; replay: boolean }
  | { kind: 'refused'; code: CaseErrorCode };

const refuse = (code: CaseErrorCode): AppendOutcome => ({ kind: 'refused', code });

/** Whether the files on disk are a proper part of **the intent this row recorded**.
 *
 *  The distinction that matters, and that the first version of this got wrong: it is
 *  not enough that the files belong to something the *current request* would produce.
 *  A recomputation from today's request is a fresh intent, and settling an old
 *  operation with a fresh one is precisely the confusion this whole path exists to
 *  prevent.  So the proof is against the row:
 *
 *    * `inputDigest` - what the original act actually read - must be reproduced
 *      exactly, so a listing, a resolution or a decision state that has moved
 *      since disqualifies the recomputation;
 *    * the tree the recomputation would produce must digest to the row's
 *      `intendedWriteDigest`, byte for byte;
 *    * and every file already present must be one of those files, with the same
 *      bytes, with at least one still missing.
 *
 *  Anything else is not provable, and the answer is then to **keep the evidence and
 *  block** rather than to guess.  `operationId` and `requestDigest` are not compared
 *  here because they are already conditions of reaching this function: the row was
 *  selected by token, and a same-token arrival with a different request digest is
 *  refused as `IDEMPOTENCY_TOKEN_REUSED` before reconciliation runs. */
async function provesOriginalIntent(broker: NativePathBroker, request: AppendRequest,
  observed: TreeReading & { kind: 'tree' }, row: LedgerRow): Promise<boolean> {
  if (observed.files.length === 0 || observed.digest === row.intendedWriteDigest) return false;
  let body: AppendBody;
  try { body = await request.body(broker, { startedAt: row.startedAt, reconciling: true }); } catch { return false; }
  if (body.inputDigest !== row.inputDigest) return false;
  if (treeOf(body.files).digest !== row.intendedWriteDigest) return false;
  const intended = new Map(body.files.map((file) => [file.name, file.text]));
  if (intended.size !== body.files.length) return false;
  for (const file of observed.files)
    if (intended.get(file.name) !== file.text) return false;
  return observed.files.length < intended.size;
}

/** Reconciliation for one unsettled `append-files` row.  Returns the new row list
 *  when the gate opened, or `null` when it stays closed.
 *
 *  Three outcomes and no fourth.  The product is what the row *found*: the attempt
 *  never applied, and `abandoned` is exactly the word for it.  The product is what
 *  the row *meant*: the attempt applied, and the terminal line it never wrote is
 *  backfilled with readings taken from the disk.  The product is a provable **proper
 *  part** of the row's intent: the write stopped in the middle, so it is *finished*
 *  here - the missing files written through the same store - and only then settled
 *  `committed`.  A part that cannot be proven to be this row's is left exactly as it
 *  is: unsettled, the gate closed, nothing written, nothing deleted.  A partly
 *  applied act is not something a later reader may be told did not happen, and it is
 *  not something a guess may complete. */
async function reconcile(broker: NativePathBroker, request: AppendRequest,
  row: LedgerRow, fold: ReturnType<typeof foldLedger>): Promise<{ rows: LedgerRow[]; byteLength: number } | null> {
  const observed = await readTree(broker, request.caseRoot, request.trail);
  if (observed.kind === 'unreadable') return null;
  const verdict = adjudicate(row, fold, observed as ArtifactObservation);
  let settle = verdict.settle;
  if (settle === null && request.completableFromPartial
    && await provesOriginalIntent(broker, request, observed, row)) {
    try { await request.writeTrail(); }
    catch { return null; }
    const completed = await readTree(broker, request.caseRoot, request.trail);
    // The completion has to produce *the* intended tree, or nothing is settled: an
    // act that is only partly applied may not be recorded as done by the code that
    // failed to finish it either.
    if (completed.kind !== 'tree' || completed.digest !== row.intendedWriteDigest) return null;
    settle = 'committed';
  }
  if (settle === null) return null;
  // The terminal row carries the reading taken now, and the verdict decides what
  // that reading *means*: `abandoned` is reserved for a product equal to the
  // pre-state - the attempt really did not apply - and using it for a partly applied
  // act would tell a later reader that nothing happened.
  const finished = await readTree(broker, request.caseRoot, request.trail);
  if (finished.kind !== 'tree') return null;
  const parsed = await readLedger(broker, request.caseRoot);
  if (!parsed.ok) return null;
  await appendLine(broker, request.caseRoot,
    serializeRow(settleRow(row, settle, nextSeq(parsed.rows), finished as ArtifactObservation)));
  const next = await readLedger(broker, request.caseRoot);
  return next.ok ? { rows: next.rows, byteLength: next.byteLength } : null;
}

export async function commitAppendFiles(request: AppendRequest): Promise<AppendOutcome> {
  return await withCaseLock(request.caseRoot, async (broker) => {
    const problem=await appendStorageAdmission(broker,request.caseRoot,request.workspaceId,request.token);if(problem)return refuse(problem);
    const ledger = await readLedger(broker, request.caseRoot);
    if (!ledger.ok) return refuse('IDEMPOTENCY_LEDGER_INVALID');
    let rows = ledger.rows;
    let ledgerBytes = ledger.byteLength;
    let fold = foldLedger(rows);
    const arrival = { workspaceId: request.workspaceId, action: request.action,
      token: request.token, requestDigest: request.requestDigest };
    let admission = admit(fold, arrival);
    if (admission.kind === 'blocked' || admission.kind === 'in-flight') {
      const released = await reconcile(broker, request, admission.row, fold);
      if (released) {
        rows = released.rows;
        ledgerBytes = released.byteLength;
        fold = foldLedger(rows);
        admission = admit(fold, arrival);
      }
    }
    if (admission.kind === 'replay') {
      const observed = await readTree(broker, request.caseRoot, request.trail);
      if (observed.kind === 'unreadable') return refuse('IDEMPOTENCY_LEDGER_INVALID');
      const verdict = adjudicate(admission.row, fold, observed as ArtifactObservation);
      if (verdict.divergent) return refuse('IDEMPOTENCY_DIVERGENCE');
      if (verdict.resultPayload === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
      return { kind: 'committed', payload: verdict.resultPayload, replay: true };
    }
    if (admission.kind !== 'proceed') return refuse(ADMISSION_CODES[admission.kind]);
    if (rows.length > IDEMPOTENCY_MAX_ROWS - 2) return refuse('IDEMPOTENCY_LIMIT');

    // The first-run work: the intent is computed, and refused, before anything is
    // written.  A body that refuses therefore leaves the ledger exactly as it found
    // it, which is why its refusal can be re-sent against the same token.
    // The act's **own** acceptance time, and it is not decoration: a decision's
    // record carries a time and its digest covers it, so an act whose timestamp came
    // from the clock could never be reproduced - and "reproduced exactly" is the only
    // basis on which a half-written act may be completed instead of blocked.  The
    // earliest line for this token is that time, so a retry hours later rebuilds the
    // same bytes, and the ledger is where it is recovered from.
    const own = (fold.byToken.get(request.token) ?? []).map((row) => row.startedAt).sort();
    const act = { startedAt: own.length ? own[0] : new Date().toISOString() };
    const body = await request.body(broker, act);
    const before = await readTree(broker, request.caseRoot, request.trail);
    if (before.kind === 'unreadable') return refuse('IDEMPOTENCY_LEDGER_INVALID');
    const intended = treeOf(body.files);
    const operationId = randomUUID();
    const pending = buildRow({
      schemaVersion: 2, seq: nextSeq(rows), token: request.token, workspaceId: request.workspaceId,
      action: request.action, operationId, requestDigest: request.requestDigest,
      inputDigest: body.inputDigest, preStateDigest: before.digest, preStateBytes: before.bytes,
      commitKind: 'append-files', intendedWriteBytes: intended.bytes, intendedWriteDigest: intended.digest,
      // §4.7.2's `acceptedResult`: the part of the first result that is already
      // determined at acceptance.  For this kind it is the *whole* result - the
      // body computed it before anything was written - and it has to be recorded
      // here rather than only after the write, because there is no container for a
      // crash between the two steps to recover it from.
      acceptedResult: body.resultPayload, state: 'pending', artifactBytes: null, artifactDigest: null,
      resultPayload: {}, stableDigest: null, requestId: request.requestId,
      startedAt: act.startedAt, settledAt: null,
    });
    const line = serializeRow(pending);
    const committed = settleRow(pending, 'committed', pending.seq + 1, { kind: 'tree', ...intended });
    const abandoned = settleRow(pending, 'abandoned', pending.seq + 1, before);
    if (!ledgerWriteFits(ledgerBytes, line, serializeRow(committed)) ||
        !ledgerWriteFits(ledgerBytes, line, serializeRow(abandoned))) return refuse('IDEMPOTENCY_LIMIT');
    await appendLine(broker, request.caseRoot, line);

    try {
      await request.writeTrail();
    } catch (error) {
      // The store's refusal is a statement about the trail, and the caller names
      // it.  The `pending` line stays, which is the design's intent: a half-written
      // trail is exactly the state reconciliation exists to resolve.
      if (error instanceof SidecarError) return refuse(request.trailProblemCode);
      throw error;
    }

    const after = await readTree(broker, request.caseRoot, request.trail);
    if (after.kind === 'unreadable') return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
    // The product has to be the product this act intended.  "The store's write
    // returned" is not the same statement as "the trail is now what was intended",
    // and reporting success on a tree that is only part of it would be the single
    // error this path exists to prevent.  A mismatch is left **unsettled**: the
    // `pending` row stays, the gate stays closed for other tokens, and reconciliation
    // has to resolve it.
    if (after.digest !== intended.digest) return refuse('IDEMPOTENCY_INDETERMINATE');
    const current = await readLedger(broker, request.caseRoot);
    if (!current.ok || !current.rows.length) return refuse('IDEMPOTENCY_LEDGER_INVALID');
    await appendLine(broker, request.caseRoot, serializeRow(settleRow(current.rows[current.rows.length - 1],
      'committed', nextSeq(current.rows), after as ArtifactObservation)));
    return { kind: 'committed', payload: body.resultPayload, replay: false };
  },request.storageContext);
}
