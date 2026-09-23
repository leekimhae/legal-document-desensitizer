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
