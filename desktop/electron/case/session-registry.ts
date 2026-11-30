import { randomUUID } from 'node:crypto';

// §4.11.  The existing `generation` in `workspace/register.ts` counts page
// navigations; switching a case produces none of them, so it cannot answer "is
// the case this request started on still the case in front of the lawyer".
// This registry is that answer, and it is shared by both new channels: the
// design's point is that they share *session state*, not a work queue.
export type CaseSessionState = 'open' | 'draining' | 'blocked';

export interface CaseSessionSnapshot {
  workspaceId: string | null;
  epoch: number;
  bootId: string;
  state: CaseSessionState;
}

/** A request's shape, because the fallback table treats the two flags
 *  differently: `blocked` refuses writes *and* work-starters, `draining` refuses
 *  only writes, and both leave side-effect-free reads alone. */
export interface CaseRequestShape {
  writes: boolean;
  startsWork: boolean;
}

export type SwitchOutcome =
  | { ok: true; workspaceId: string; epoch: number }
  | { ok: false; code: 'ISOLATION_REQUIRED' | 'WORKSPACE_DRAINING' };

export interface SwitchSteps {
  /** Opens and validates the new case and recomputes its facts from disk.
   *  Throwing here leaves the session on the old case - which is what the
   *  fallback table asks for, and why it runs before the id changes. */
  prepare: (next: string) => Promise<void>;
}

type Cancel = () => void;
type Reclaim = () => Promise<boolean>;

export class CaseSessionRegistry {
  readonly bootId = randomUUID();
  #workspaceId: string | null = null;
  #epoch = 0;
  #state: CaseSessionState = 'open';
  #switching = false;
  #parsing = false;
  #members = new Map<number, { cancel: Cancel; reclaim: Reclaim }>();
  #nextMember = 1;

  snapshot(): CaseSessionSnapshot {
    return { workspaceId: this.#workspaceId, epoch: this.#epoch, bootId: this.bootId, state: this.#state };
  }

  /** A channel joins the session so that "cancel everything on the old case"
   *  reaches it.  `reclaim` must answer "is the whole tree gone", not "was a
   *  termination signal sent" (§4.5): a `true` without that evidence is the one
   *  reading that would let an orphan run under the new case's name. */
  join(cancel: Cancel, reclaim: Reclaim = async () => true): () => void {
    const key = this.#nextMember++;
    this.#members.set(key, { cancel, reclaim });
    return () => { this.#members.delete(key); };
  }

  /** Step 0 and step 6's counterpart: the door closes before the room is swept,
   *  and opens again only at the end. */
  permits(shape: CaseRequestShape): boolean {
    if(this.#parsing&&(shape.writes||shape.startsWork))return false;
    if (this.#state === 'open') return true;
    if (shape.writes) return false;
    return this.#state === 'draining' ? true : !shape.startsWork;
  }

  /** `task.status` is deliberately outside this: it is exempt from the epoch so
   *  that returning to a case can still read the task that just ended.  It is not
   *  exempt from permission, and the controller compares the three workspace ids
   *  itself rather than returning a record it cannot place. */
  sameEpoch(start: { epoch: number; workspaceId: string | null }): boolean {
    return this.#epoch === start.epoch && this.#workspaceId === start.workspaceId;
  }

  /** Steps 0-2.  Step 0 comes first because the previous design started at
   *  "cancel", and a write arriving during the cancellation was still admitted -
   *  it would then start work on the old case at the exact moment the old case
   *  was being torn down. */
  beginDraining(): boolean {
    if (this.#state !== 'open' || this.#switching||this.#parsing) return false;
    this.#switching = true;
    this.#state = 'draining';
    return true;
  }
  beginParsing(workspaceId:string):boolean{
    if(this.#state!=='open'||this.#switching||this.#parsing||this.#workspaceId!==workspaceId)return false;
    this.#parsing=true;return true;
  }
  endParsing(clean:boolean):void{this.#parsing=false;if(!clean)this.#state='blocked';}

  /** Step 2's judgement.  On a negative verdict the session goes to `blocked`,
   *  *not* back to `open`: an orphan we cannot see is worse than a switch the
   *  lawyer has to retry, and `blocked` is the state that says so. */
  async reclaimAll(): Promise<boolean> {
    for (const member of [...this.#members.values()]) member.cancel();
    let reclaimed = true;
    for (const member of this.#members.values()) {
      if (!(await member.reclaim())) reclaimed = false;
    }
    if (!reclaimed) this.#state = 'blocked';
    return reclaimed;
  }

  /** Steps 4-6.  The facts were recomputed by the caller before this, so a case
   *  that failed to open never reaches here.  Nothing is inherited from the case
   *  before: only the identity and the epoch change. */
  async settle(next: string | null): Promise<{ workspaceId: string | null; epoch: number }> {
    this.#workspaceId = next;
    this.#epoch++;
    this.#state = 'open';
    this.#switching = false;
    return { workspaceId: this.#workspaceId, epoch: this.#epoch };
  }

  /** The fallback table's rows 2 and 3: the case did not change, so the session
   *  goes back to accepting work on the old one. */
  abort(): void {
    if (this.#state === 'draining') this.#state = 'open';
    this.#switching = false;
  }

  /** The sequence as one call, for callers that already know the next id.  It is
   *  the same four primitives in the same order - not a second implementation of
   *  the state machine. */
  async switchTo(next: string, steps: SwitchSteps): Promise<SwitchOutcome> {
    if (!this.beginDraining()) return { ok: false, code: 'WORKSPACE_DRAINING' };
    if (!(await this.reclaimAll())) return { ok: false, code: 'ISOLATION_REQUIRED' };
    try {
      await steps.prepare(next);
    } catch (error) {
      this.abort();
      throw error;
    }
    const settled = await this.settle(next);
    return { ok: true, workspaceId: next, epoch: settled.epoch };
  }

  /** The only way out of `blocked`: re-ask whether the tree is gone.  It is not
   *  reachable by repeating the switch, because repeating it while orphans may
   *  live is exactly what step 2 exists to prevent. */
  async retryReclaim(): Promise<boolean> {
    if (this.#state !== 'blocked') return this.#state === 'open';
    let reclaimed = true;
    for (const member of this.#members.values()) {
      if (!(await member.reclaim())) reclaimed = false;
    }
    if (reclaimed) {
      this.#state = 'open';
      this.#switching = false;
    }
    return reclaimed;
  }
}
