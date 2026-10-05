// WB-03.  How many requests the workspace channel is running right now.
//
// Why this is a state source rather than another trace.  The workspace controller is single-flight:
// while one request is running, the next one is refused `BUSY` (`workspace-controller.ts:32`).  The
// page draws `打开已有工作区` and `创建工作区` as disabled only while some panel says it is busy, and a
// panel said "not busy" for as long as *its own* `busy` state lasted.  Two ways that claim was false
// while a request was still on the wire - both read from the 15e window run of 2026-09-23
// (`artifacts/WB-02/case-window-review-step-failure.json`, runId 6378753b):
//
//   - `ImportPanel` fires `list-imports` from a mount effect.  Leaving `#workspace` - which 15e does
//     twice in a row - unmounts it while the request is still running, and its unmount cleanup clears
//     the shared flag.
//   - A `list-imports` refused `BUSY` clears it as well, although `BUSY` means the guard is *still*
//     held by someone else.  In that run the refusal (`491c8311`, BUSY) landed 28 ms before the click
//     on `打开已有工作区`, and the click was then refused `BUSY` by the very same holder
//     (`holderAction: list-imports`, `holderHeldMs: 311`).
//
// So the count below is owned by the **request**, not by the component that sent it: it is released in
// the request's `finally`, which runs whether or not the panel is still mounted.  A release is
// therefore never tied to `live()` - the flag a stale instance would clear is not the flag this one
// holds.
//
// This is not an observation record.  The traces (`__wb02WorkspaceTrace` / `__wb02ImportTrace`) stay
// observation-only and are deliberately never read back to decide anything (see
// `tests/product/import-panel-trace.test.mjs`); this module decides the buttons, and is read only by
// `App`.  It carries request ids and nothing else.

const outstanding = new Set<string>();
const listeners = new Set<() => void>();

/** A request is on the wire.  Called **after** the caller's own suppression guard, so a click the
 *  panel swallowed is not counted: this counts what Main was actually asked to run. */
export function noteWorkspaceRequestStarted(requestId: string): void {
  if (outstanding.has(requestId)) return;
  outstanding.add(requestId);
  changed();
}

/** The request settled - either way.  Idempotent, so a double release cannot make the count negative
 *  and leave the buttons usable while a request is still running. */
export function noteWorkspaceRequestFinished(requestId: string): void {
  if (!outstanding.delete(requestId)) return;
  changed();
}

export function workspaceRequestsInFlight(): number {
  return outstanding.size;
}

export function subscribeWorkspaceRequests(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function changed(): void {
  for (const listener of [...listeners]) {
    // One listener throwing must not leave the others unwoken: the buttons are drawn from this.
    try { listener(); } catch { /* the remaining listeners still have to hear it */ }
  }
}
