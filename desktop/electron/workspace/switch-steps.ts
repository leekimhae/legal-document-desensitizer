// WB-03.  Where a *workspace* action went, step by step.
//
// Why this is not the case channel's record.  `review.snapshot` and the workspace switch travel two
// different channels, and the switch's own question - "did Main receive the click, and which of
// §4.11's four steps did it reach" - is not answerable from the case channel's records.  A run that
// watched only the case channel had to read "no snapshot of 乙 within sixty seconds" as its evidence,
// which cannot tell "the product refused" from "the click never became a request".
//
// This module is deliberately free of any `electron` import, so the recorder can be read and driven
// under plain `node --test`: the wiring lives in `register.ts`, the reading lives here.
//
// Observation only: nothing below reads these records back, and no branch depends on them.  They are
// written **beside** the sequence, never in place of it - `beginDraining`'s verdict, the reclaim's,
// the response's shape and the settle are exactly what production does.

export interface WorkspaceStepRecord {
  /** Monotonic in this process; a gap means a record was dropped. */
  seq: number;
  /** The renderer's own id, so Main and the page can be matched on one value. */
  requestId: string | null;
  action: string;
  /** `received` is written before any branch - so "Main never saw it" and "Main refused it" are
   *  different readings.  The four named steps are §4.11's, each with a start and a result. */
  step: 'received' | 'beginDraining' | 'reclaimAll' | 'open' | 'settle' | 'answered';
  /** For the step records: what the step answered.  `outcome` is the product's own word - the
   *  verdict of the predicate, or the refusal code, or `ok`.  Never a message. */
  outcome: 'started' | 'ok' | 'refused' | 'skipped';
  code: string | null;
  /** The case the action was *about*, when it is knowable at this point: for `open` that is the id
   *  the response carried, for the others the session's own id.  `null` is honest. */
  workspaceId: string | null;
  at: number;
}

/** The four named steps, in the order §4.11 runs them.  A run localizes on the first one missing -
 *  an order asserted from the sequence, not from the prose. */
export const WORKSPACE_SWITCH_STEPS = ['received', 'beginDraining', 'reclaimAll', 'open', 'settle', 'answered'] as const;

const STEPS: WorkspaceStepRecord[] = [];
let dropped = 0;
let seq = 0;
const CAPACITY = 64;

/** Read by the acceptance board.  Returns the live array, as the case channel's reader does. */
export function readWorkspaceStepRecords(): WorkspaceStepRecord[] { return STEPS; }
export function readWorkspaceStepDropped(): number { return dropped; }

/** Test seam, same spirit as the case channel's: "the record did not happen" must be observable
 *  without making the producer unreachable. */
let recorder: (record: Omit<WorkspaceStepRecord, 'seq' | 'at'>) => void = push;
export function setWorkspaceStepRecorderForTest(next?: (record: Omit<WorkspaceStepRecord, 'seq' | 'at'>) => void): void {
  recorder = next ?? push;
}

function push(record: Omit<WorkspaceStepRecord, 'seq' | 'at'>): void {
  seq += 1;
  STEPS.push({ ...record, seq, at: Date.now() });
  if (STEPS.length > CAPACITY) { STEPS.shift(); dropped += 1; }
}

/** Observation is wrapped for the same reason the case channel wraps its own: a recorder that can
 *  change the answer it observes is not one. */
export function noteWorkspaceStep(record: Omit<WorkspaceStepRecord, 'seq' | 'at'>): void {
  try { recorder(record); } catch { /* observe only */ }
}

// ---------------------------------------------------------------------------------------------
// The single-flight guard's own record: **who held it** when a request was refused `BUSY`.
//
// Why this is separate from the step record above.  The step record answers "where did *this*
// switch go".  A refusal at `open` answers "you cannot start" - and the question a refusal raises
// is the *other* request: the one already inside the guard.  That request's own steps belong to a
// different call of the same handler, so it cannot be read out of the refused request's sequence
// at all.  Above all it must not be *inferred* from which panel happens to be mounted: a mount
// condition is a guess about the producer, and this board has already been wrong once by naming a
// holder before reading one (2026-09-23 retraction).
//
// So the guard itself records, at both ends, the request that is inside it:
//   `held`     - this request just took the guard (it becomes the holder);
//   `refused`  - this request was turned away, and `holder*` is *who was inside at that moment*;
//   `released` - the holder left the guard.
// The refusal record therefore carries the holder's **own** `action` and `requestId`, read from the
// guard's live variable rather than reconstructed afterwards.  Identifiers and timing only: no
// message, no path, and nothing that could come from a material.
// ---------------------------------------------------------------------------------------------

export interface WorkspaceGuardRecord {
  /** Monotonic in this process; a gap means a record was dropped. */
  seq: number;
  kind: 'held' | 'refused' | 'released';
  /** The request this record is about - the one taking the guard, or the one being refused. */
  action: string | null;
  requestId: string | null;
  /** Only on `refused`: the request that was inside the guard at that instant.  `null` means the
   *  guard was held but its holder was not observable - honest, and never replaced by a guess. */
  holderAction: string | null;
  holderRequestId: string | null;
  /** How long the holder had been inside, in ms, at the moment of the refusal.  `null` when the
   *  holder is not observable. */
  holderHeldMs: number | null;
  /** The refusal's own code, so a `BUSY` from this guard is not confused with one from elsewhere. */
  code: string | null;
  at: number;
}

const GUARD: WorkspaceGuardRecord[] = [];
let guardDropped = 0;
let guardSeq = 0;
const GUARD_CAPACITY = 64;

export function readWorkspaceGuardRecords(): WorkspaceGuardRecord[] { return GUARD; }
export function readWorkspaceGuardDropped(): number { return guardDropped; }

let guardRecorder: (record: Omit<WorkspaceGuardRecord, 'seq' | 'at'>) => void = pushGuard;
export function setWorkspaceGuardRecorderForTest(next?: (record: Omit<WorkspaceGuardRecord, 'seq' | 'at'>) => void): void {
  guardRecorder = next ?? pushGuard;
}

function pushGuard(record: Omit<WorkspaceGuardRecord, 'seq' | 'at'>): void {
  guardSeq += 1;
  GUARD.push({ ...record, seq: guardSeq, at: Date.now() });
  if (GUARD.length > GUARD_CAPACITY) { GUARD.shift(); guardDropped += 1; }
}

export function noteWorkspaceGuard(record: Omit<WorkspaceGuardRecord, 'seq' | 'at'>): void {
  try { guardRecorder(record); } catch { /* observe only */ }
}
