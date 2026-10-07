# SDD ledger — plan: docs/superpowers/plans/2026-10-07-wb05-container-reconciliation.md
BASE: fefb931
Pre-flight: Task 1 supplies planned ID, immutable history and ownership proof to Task 2; pending must precede generation creation. Legacy ledger schema 2 remains unchanged; dedicated schema 3 prevents old append consumers silently accepting new metadata.
Ruling: keep current feature checkout and exact staging; approved design/user continuation authorizes this implementation, no new design approval needed. Historical dirt 44 preserved.
Ruling: missing ownership proof for an existing unactivated candidate is uncertain, never automatic deletion; safe refusal may need manual handling. Empty candidate absence can be abandoned and retried.
Ruling: Main private API stays gated until all readers/publication support v2; this stage does not enable UI or migrate data.
Task 1: starting RED.
Task 1 complete: RED 0/5; planned generations, held historical successors, persistent candidate ownership and identity-bound cleanup GREEN 15/15 including existing generation tests.
Task 2 implemented: RED missing private module; first business run exposed v2 legacy gate plus test fixture hook ordering. Fixed product gate and synthetic cleanup hook; kept all failed logs. Cleaned only four verified owned failed roots and their exact test/native child process tree. Business GREEN 10/10; extra competitor/cross-resource missing ledger/ownership gap GREEN 3/3.
Final review: one fresh read-only reviewer found 3 Important, no Critical or Minor. Verified against source and real RED tests (6/6 failed as expected): final releases override operation identity/skip later leases; no ledger byte reservation before activation; reads and concurrent close lack shared lifecycle.
One fix pass: retain durable operation identity, attempt all final releases then close failed Native session; preflight object plus pending+terminal ledger bytes; track accepted reads and reuse close Promise. Review regression GREEN 6/6, typecheck/lint exit 0. No second review requested.
Ruling: accept all 3 Important findings; no deferred review findings. Full product consumers/worker/publication/signing/Agent/migration and WB05-11/12 remain later scope. Long-chain/handle capacity and direct bypass of cooperative locks are not claimed by this phase.
Final scoped source-frozen verification starting; native suites serial, ordinary Windows read-only process/cleanup evidence required.
Final: Ruling: default UI/all business consumers/worker/publication/signing/migration remain gated later scope — no user-facing v2 protocol is enabled by this private Main stage; cost if wrong is mixed-format consumers, so old fixed-path entry points explicitly refuse registered v2 roots.
Final: Ruling: formal WB05-11/12 and long-chain/Native handle capacity were not judged by the reviewer — require later full product acceptance; cost if wrong would be overstating product readiness, so this stage retains closed=false and productionReady=false.
Final: Ruling: historical dirty files and unrelated modules remain outside review and staging — preserve 44 unrelated tracked modifications; cost if wrong is accidental inclusion, controlled by exact staging and staged-file inspection.
Final: Ruling: full noncooperative Native race behavior is not established by a read-only review — this phase checks actual two-process activation and a valid competing successor but does not claim exhaustive bypass analysis; later formal boundaries remain required.

Task 2: complete. Scoped suite 116/116, exit 0, zero failures/cancel/skip/todo; 251 source bindings unchanged; owned roots/recovery/native cleanup complete. Documentation/navigation/local commit closeout follows.
Final: fixed final release identity/all-resource cleanup — release failure tests RED 2 failures→GREEN 2, suite 116/116.
Final: fixed ledger byte reservation/object preflight — capacity tests RED 2 failures→GREEN 2, suite 116/116.
Final: fixed accepted read/shared close lifecycle — close tests RED 2 failures→GREEN 2, suite 116/116.
Final verification: 116/116 plus navigation 3/3, all required exits 0, source 251 unchanged, owned delta/recovery/native 0. Initial producer finalization EISDIR fixed without test rerun; raw exit-1 log retained and original test log/exit unchanged.
Final: no deferred Minor findings. All three Important fixes verified in the single fix pass. Exact staging/local commit only; no push.
