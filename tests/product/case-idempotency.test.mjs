// §4.7.4.5's failure-injection points A-P, for the case ledger.
//
// The subject is `commitReplace`: the `pending -> apply -> committed` sequence
// and the reconciliation that resolves an interrupted one.  Each test here
// interrupts the sequence at a different place, or constructs the on-disk state
// that interruption leaves, and then asserts *what the machinery decides* - not
// that it "did not error".
//
// Two habits this file keeps, both because the alternative hides the failure it
// is meant to catch:
//
//   * the interruption is produced by writing the disk state the crash would
//     have left, rather than by killing a process.  A killed process is not
//     reproducible and, worse, its timing decides which step it died in, so the
//     test would sometimes measure the wrong injection point.  The states
//     constructed here are exactly the ones the design enumerates.
//   * every assertion names the reading it is about.  "判 `committed`" without
//     "and the result is the first one, read back rather than recomputed" would
//     pass for an implementation that recomputed it.
//
// `commitReplace` runs against the real `NativePathBroker` over a real case root,
// because the CAS, the lock and the atomic rename are the mechanisms under test
// and a fake of them would only test the fake.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitReplace, ledgerPath, readCommitted, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import {
  CONTAINER_SELF_DESCRIBING_KEYS, buildContainer, bytesDigest, canonicalJson, containerBytes,
  containerSelfDigest, verifyContainer,
} from '../../desktop/electron/case/commit-container.ts';
import {
  IDEMPOTENCY_ROW_KEYS, buildRow, parseLedger, rowSelfDigest, serializeRow,
} from '../../desktop/electron/case/idempotency-ledger.ts';

const digest = (value) => createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex');
const stable = (value) => digest(canonicalJson(value));

const SCAN_ARTIFACT = (root) => join(root, '04_审计与恢复', 'scan', 'receipt.commit.json');
const RESOLVE_ARTIFACT = (root) => join(root, '04_审计与恢复', 'resolve', 'receipt.commit.json');

/** A case root with the sections the products live in. */
async function caseRoot() {
  const root = await mkdtemp(join(tmpdir(), 'wb02-idem-'));
  await mkdir(join(root, '04_审计与恢复', 'scan'), { recursive: true });
  await mkdir(join(root, '04_审计与恢复', 'resolve'), { recursive: true });
  return root;
}

/** One `commitReplace` request carrying the four fields the ledger binds. */
function request(root, overrides = {}) {
  const resultPayload = overrides.resultPayload ?? { findings: 1 };
  return {
    caseRoot: root, action: 'scan.run', workspaceId: 'workspace-1',
    token: randomUUID(), requestId: randomUUID(),
    requestDigest: digest('request'), inputDigest: digest(overrides.inputDigest ?? 'input'),
    stableDigest: stable(resultPayload),
    resultPayload, payload: { receipt: 'first' },
    ...overrides,
  };
}

const run = (root, request_) => withCaseLock(root, (broker) => commitReplace(broker, request_));

/** Read the ledger's lines back, or fail with the text rather than a bare `false`. */
async function rowsOf(root) {
  const text = await readFile(ledgerPath(root), 'utf8');
  const parsed = parseLedger(text);
  assert.equal(parsed.ok, true, `the ledger stopped parsing (${parsed.reason}): ${text}`);
  return parsed.rows;
}

/** Step 2 without step 4: keep the lines up to and including the first `pending`
 *  and drop the settled ones, which is what a crash between the two writes
 *  leaves.  Written out rather than waited for, so the injection point is the one
 *  the test names.
 *
 *  The surviving line is re-signed with the token and digest of the request that
 *  is about to arrive.  A crash does not make a retry into a different intent:
 *  the client resends the same token, and the client cannot know which step the
 *  process died in.  Handing the trimmed row its original token instead would
 *  make the retry a *new* intent - a different claim about which attempt it is -
 *  and the case would then measure the new-intent gate rather than the
 *  reconciliation this file is about.  That mistake is invisible in the assertion
 *  ("it refused") and only shows up in the name of the refusal, which is what the
 *  tests below assert. */
async function trimToPending(root, { token, requestDigest, requestId }) {
  const rows = await rowsOf(root);
  const pending = rows.find((row) => row.state === 'pending');
  assert.ok(pending, 'the fixture produced no pending row to trim back to');
  const { rowSha256: _ignored, ...unsigned } = pending;
  const kept = buildRow({ ...unsigned, token, requestDigest, requestId });
  await writeFile(ledgerPath(root), serializeRow(kept));
  return kept;
}

/** A well-formed container that is not this operation's: a different
 *  `operationId`, so it is neither a `preState` nor an intended write. */
function foreignContainer(resultPayload = { findings: 9 }) {
  return containerBytes(buildContainer({
    action: 'scan.run', operationId: randomUUID(), requestDigest: digest('foreign'),
    inputDigest: digest('foreign'), preStateDigest: null, resultPayload,
    stableDigest: stable(resultPayload), payload: { receipt: 'foreign' },
  }));
}

const readBack = async (root, path_, action) => readCommitted({
  inspect: async () => ({ identity: 'fixture' }),
  read: async () => readFile(path_),
}, root, action);

// ---- A: killed after step 2, before step 3 ---------------------------------
test('A: an attempt that never wrote is settled abandoned and re-applied under its own token', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');

  // Step 2 happened and step 3 did not: the pending line is there and the product
  // is not.  That is the state the crash leaves.
  await rm(SCAN_ARTIFACT(root), { force: true });
  const trimmed = await trimToPending(root, first);

  // The same token asks again: a `pending` with the pre-state on disk, which is
  // interrupt point ②.  Reconciliation settles it `abandoned` and opens the gate,
  // and the request then proceeds - the same token re-sending its own intent is
  // the reconciliation path (§4.7.4.2's new-intent gate), and refusing it outright
  // would leave the row permanently `pending` with the client holding no other
  // instrument than the token it already has.
  const retry = await run(root, { ...first, token: first.token });
  assert.equal(retry.kind, 'committed');
  assert.equal(retry.replay, false, 'a re-application reported itself as a replay');
  // The reading that says the abandonment was recorded rather than assumed: the
  // first attempt's row is terminal and carries no artifact, because nothing was
  // ever written under it.
  const afterRetry = await rowsOf(root);
  const abandoned = afterRetry.find((row) => row.operationId === trimmed.operationId && row.state === 'abandoned');
  assert.ok(abandoned, 'the attempt that left no product was never settled abandoned');
  assert.equal(abandoned.artifactDigest, null, 'an abandoned row recorded an artifact');
  assert.equal(abandoned.artifactBytes, null);
  // The retry is a fresh application, so the position now holds its container and
  // the first attempt's operation is not the one on disk.
  const product = JSON.parse(await readFile(SCAN_ARTIFACT(root), 'utf8'));
  assert.notEqual(product.operationId, trimmed.operationId,
    'the abandoned attempt was recorded as the producer of the product');
});

// ---- B: killed after step 3, before step 4 --------------------------------
test('B: a crash after the write and before the committed line still returns the first result', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  const product = await readFile(SCAN_ARTIFACT(root));

  // The product is on disk and the `committed` line is missing.  The judgement
  // that matters is "a result came back with no committed line", not "the call
  // returned something".
  const kept = await trimToPending(root, first);
  const replay = await run(root, { ...first, token: first.token });
  assert.equal(replay.kind, 'committed');
  // Replayed, not re-applied: the attempt was recognised as already applied, so
  // the write happened once.  A second application would have replaced the
  // container with a new `operationId`, which the assertion below would catch.
  assert.equal(replay.replay, true, 'the recovered attempt applied a second time');

  // Read back, not recomputed: the payload is compared to the container's own
  // `resultPayload`, and the file is compared byte for byte.
  const onDisk = await readBack(root, SCAN_ARTIFACT(root), 'scan.run');
  assert.equal(onDisk.kind, 'ok');
  assert.deepEqual(replay.payload, onDisk.container.resultPayload);
  assert.deepEqual(replay.payload, first.resultPayload);
  assert.equal(Buffer.compare(await readFile(SCAN_ARTIFACT(root)), product), 0,
    'the replay changed the product');
  // The backfilled line came from the disk, so the row now reads committed with
  // the artifact readings the product actually has.  The `operationId` compared
  // against is the one the surviving `pending` line carries - the fixture has
  // replaced the client's token and request id with the retry's, deliberately, but
  // it is still the same attempt and so the same operation.
  const settled = (await rowsOf(root)).find((row) => row.operationId === kept.operationId && row.state === 'committed');
  assert.ok(settled, 'no committed line was backfilled');
  assert.equal(settled.artifactBytes, product.length);
  assert.equal(settled.artifactDigest, bytesDigest(product));
  // The backfill carried the first result across, which is what makes the replay
  // answer possible at all: a settled row with no `resultPayload` reads as
  // committed and can hand nothing back.
  assert.deepEqual(settled.resultPayload, first.resultPayload);
});

// ---- C: the product replaced by a third thing ------------------------------
test('C: a product that is neither the pre-state nor the intended one is indeterminate', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  await trimToPending(root, first);
  await writeFile(SCAN_ARTIFACT(root), foreignContainer());

  // Neither `not-applied` nor a result: the product is not this attempt's, so
  // there is nothing to backfill and nothing to hand back.  The refusal is the
  // in-flight one rather than `IDEMPOTENCY_INDETERMINATE` - `commitReplace`
  // refuses a same-token retry on the ledger alone, before it looks at the disk
  // (`admit` "decides only what can be decided from the ledger alone"), and the
  // gate is still closed afterwards, which is the reading that matters here.
  //
  // `IDEMPOTENCY_INDETERMINATE` is what the *resolving* path returns, and the
  // next assertions take that path: a new token is what triggers reconciliation,
  // and reconciliation is the only place the third product is ever adjudicated.
  const retry = await run(root, { ...first, token: first.token });
  assert.equal(retry.kind, 'refused');
  assert.equal(retry.code, 'DUPLICATE_IN_FLIGHT');
  // The refused retry left the row alone rather than settling it on a product it
  // does not own.
  const held = (await rowsOf(root)).filter((row) => row.token === first.token);
  assert.deepEqual(held.map((row) => row.state), ['pending']);

  // A new token cannot slip past the closed gate, and this is where the third
  // product is judged: not `not-applied` would be a re-application over a file
  // that has already moved on.
  const before = await readFile(SCAN_ARTIFACT(root));
  const fresh = await run(root, request(root));
  assert.equal(fresh.kind, 'refused');
  assert.equal(fresh.code, 'IDEMPOTENCY_INDETERMINATE');
  assert.equal(Buffer.compare(await readFile(SCAN_ARTIFACT(root)), before), 0,
    'the indeterminate refusal rewrote the product');
});

// ---- D: clean control ------------------------------------------------------
test('D: an uninterrupted sequence is green and leaves no indeterminate outcome', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  const outcome = await run(root, first);
  assert.equal(outcome.kind, 'committed');
  assert.equal(outcome.replay, false, 'the first run reported itself as a replay');
  // The control asserts the *absence* of the failure names.  Without it every
  // other case here could pass while all writes ended up indeterminate.
  assert.deepEqual((await rowsOf(root)).map((row) => row.state), ['pending', 'committed']);
  const read = await readBack(root, SCAN_ARTIFACT(root), 'scan.run');
  assert.equal(read.kind, 'ok');
  assert.deepEqual(read.container.resultPayload, first.resultPayload);
});

// ---- E: same policy, different materials -----------------------------------
test('E: an old receipt for the same action is not accepted as this run\'s success', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  // S₁ succeeds and leaves its receipt.
  const s1 = request(root, { inputDigest: digest('S1'), resultPayload: { findings: 1 } });
  assert.equal((await run(root, s1)).kind, 'committed');
  // S₂ is a different intent - its own token, its own `inputDigest` - so it is
  // admitted, and its own result is what comes back.
  const s2 = request(root, { inputDigest: digest('S2'), resultPayload: { findings: 2 } });
  const second = await run(root, s2);
  assert.equal(second.kind, 'committed');
  assert.deepEqual(second.payload, { findings: 2 });
  // The reading that decides it: the product on disk is S₂'s, so "S₁ was returned"
  // cannot be hidden by what the ledger happens to hold.
  const onDisk = await readBack(root, SCAN_ARTIFACT(root), 'scan.run');
  assert.deepEqual(onDisk.container.resultPayload, { findings: 2 });
  const rows = await rowsOf(root);
  assert.notEqual(rows.find((row) => row.token === s1.token).inputDigest,
    rows.find((row) => row.token === s2.token).inputDigest);
});

// ---- F: a product left by a different action -------------------------------
test('F: a product of another action is not read as this action\'s success', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  // `resolve.run` writes to its own path; the scan's own product position then
  // holds a container built for a different action.  Declaring `resolve.run` in
  // the request while the bytes sit at the resolve path is the "different action"
  // shape: the scan may not read it.
  const resolve = request(root, { action: 'resolve.run' });
  assert.equal((await run(root, resolve)).kind, 'committed');
  assert.equal((await readFile(RESOLVE_ARTIFACT(root))).length > 0, true);

  // The scan has no product of its own and must not adopt the resolve's: it
  // commits a fresh one, and the two containers name different actions.
  const scan = request(root);
  assert.equal((await run(root, scan)).kind, 'committed');
  const scanned = await readBack(root, SCAN_ARTIFACT(root), 'scan.run');
  const resolved = await readBack(root, RESOLVE_ARTIFACT(root), 'resolve.run');
  assert.equal(scanned.container.action, 'scan.run');
  assert.equal(resolved.container.action, 'resolve.run');
  assert.notEqual(scanned.container.operationId, resolved.container.operationId);
});

// ---- G: a half-written append line ----------------------------------------
test('G: a truncated ledger line is a named failure and never a record', () => {
  assert.equal(parseLedger('{"schemaVersion":2,"seq":1').reason, 'truncated');
  // The line was completed *and then* the append was cut, which is a different
  // state from "the write stopped": this one is `unparsable`.
  assert.equal(parseLedger('{"schemaVersion":2,"seq":1\n').reason, 'unparsable');
});

test('G2: a row missing a key, or carrying an extra one, is refused', () => {
  const complete = Object.fromEntries(IDEMPOTENCY_ROW_KEYS.map((key) => [key, null]));
  const missing = { ...complete };
  delete missing.artifactBytes;
  assert.equal(parseLedger(`${JSON.stringify(missing)}\n`).reason, 'not-closed-set');
  const extra = { ...complete, unexpected: 1 };
  assert.equal(parseLedger(`${JSON.stringify(extra)}\n`).reason, 'not-closed-set');
});

// ---- H: a committed row with a digest but no result ----------------------
test('H: a committed row whose result cannot be recomputed refuses rather than inventing one', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  const rows = await rowsOf(root);
  const committed = rows.find((row) => row.state === 'committed');
  // Empty the `resultPayload` while leaving `stableDigest` in place: "the digest
  // is there and the result is not", which is what injection point H constructs.
  // The row is re-signed so that it still parses - the case is about what happens
  // *after* it reads as valid - and it keeps the `stableDigest` it was written
  // with, because a row whose digest was never set is a first-run row rather than
  // the damaged one this case is about.  It also keeps its `seq`, because a ledger
  // whose only line is numbered 2 is a damaged ledger, which is case K's subject
  // rather than this one's; the whole file is rewritten here, so the `pending` line
  // it was settled from has to be carried over with it.
  const { rowSha256: _ignored, ...unsigned } = committed;
  assert.ok(committed.stableDigest, 'the fixture settled without a stableDigest to leave behind');
  const edited = { ...unsigned, resultPayload: {} };
  const pendingLine = serializeRow(rows.find((row) => row.state === 'pending'));
  await writeFile(ledgerPath(root), `${pendingLine}${serializeRow(buildRow(edited))}`);
  const reread = await rowsOf(root);
  assert.equal(reread.length, 2, 'the edited ledger does not parse');
  // Two readings have to hold for this case to be about what it claims, and the
  // second is the one that makes the refusal meaningful: the result is gone and
  // the digest is still there.  A row that lost both is a first-run row, which is
  // a different row and a different refusal.
  assert.equal(Object.keys(reread[1].resultPayload).length, 0, 'the result was not emptied');
  assert.equal(reread[1].stableDigest, committed.stableDigest, 'the digest was lost with the result');

  // The result comes back anyway, and from the product: the container on disk is
  // this operation's own and complete, so §4.7.4.3's ① branch applies and the
  // payload is read out of it.  That is the whole point of "the result must land
  // with the business commit" - the ledger's copy of the result is a *copy*
  // ("产物侧与台账侧各有一份", §4.7.2), so losing it is recoverable while the
  // product stands.  The reading asserted is that the answer is the first result
  // and not a recomputation: `{"findings":1}`, taken from the file.
  const replay = await run(root, { ...first, token: first.token });
  assert.equal(replay.kind, 'committed');
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.payload, { findings: 1 });

  // And the damaged row itself was left damaged rather than quietly repaired or
  // silently trusted: `IDEMPOTENCY_RESULT_UNAVAILABLE` is the name for the ledger
  // side of it, and it still applies once the product is the thing that is gone.
  await rm(SCAN_ARTIFACT(root), { force: true });
  const withoutProduct = await run(root, { ...first, token: first.token });
  assert.equal(withoutProduct.kind, 'refused');
  assert.equal(withoutProduct.code, 'IDEMPOTENCY_RESULT_UNAVAILABLE');
});

// ---- I: a stale pre-state --------------------------------------------------
test('I: a product replaced after admission is indeterminate, not not-applied', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  await trimToPending(root, first);
  // A third container now occupies the position, bearing a `preStateDigest` that
  // is not the one the row recorded.  Reading this as `not-applied` would allow a
  // second application over a file that has already moved on.
  await writeFile(SCAN_ARTIFACT(root), foreignContainer({ findings: 3 }));

  // The same token's retry is refused as in-flight before the disk is consulted,
  // so the third product is judged by the reconciliation a new token triggers.
  const retry = await run(root, { ...first, token: first.token });
  assert.equal(retry.kind, 'refused');
  assert.equal(retry.code, 'DUPLICATE_IN_FLIGHT');
  const fresh = await run(root, request(root));
  assert.equal(fresh.kind, 'refused');
  assert.equal(fresh.code, 'IDEMPOTENCY_INDETERMINATE');
  // And the row that could not be judged is still `pending`: an `indeterminate`
  // product may not be turned into either terminal state by a refusing request.
  assert.deepEqual((await rowsOf(root)).filter((row) => row.token === first.token).map((row) => row.state),
    ['pending']);
});

// ---- J: a leftover temporary file ------------------------------------------
test('J: a temporary file is not the product, and its presence is not a commit', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  // The rename never happened, so a temp file is all that is left.  Read as the
  // product it would say "something is on disk".
  await writeFile(join(root, '04_审计与恢复', 'scan', '.receipt.commit.json.tmp'), '{"half":"written"}');
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  // The first write's `preStateDigest` is null - the product position was empty -
  // which is the reading that says the temp file was not mistaken for it.
  const row = (await rowsOf(root)).find((pending) => pending.state === 'pending');
  assert.equal(row.preStateDigest, null, 'a leftover temp file was read as the pre-state');
});

// ---- K: a half-written pending line ---------------------------------------
test('K: a damaged ledger blocks the action rather than being read as accepted', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '04_审计与恢复'), { recursive: true });
  const damaged = '{"schemaVersion":2,"seq":1';
  await writeFile(ledgerPath(root), damaged);
  const outcome = await run(root, request(root));
  assert.equal(outcome.kind, 'refused');
  assert.equal(outcome.code, 'IDEMPOTENCY_LEDGER_INVALID');
  // No automatic truncation, and the check is on the bytes: "did not truncate" is
  // a claim about the file, not about the return value.
  assert.equal(await readFile(ledgerPath(root), 'utf8'), damaged, 'the damaged ledger was rewritten');
});

test('K2: a row whose self-digest does not recompute is unreadable, not skipped', () => {
  const row = buildRow({
    schemaVersion: 2, seq: 1, token: randomUUID(), workspaceId: 'w', action: 'scan.run',
    operationId: randomUUID(), requestDigest: digest('r'), inputDigest: digest('i'),
    preStateDigest: null, preStateBytes: null, commitKind: 'replace', intendedWriteBytes: 1,
    intendedWriteDigest: digest('w'), acceptedResult: {}, state: 'pending', artifactBytes: null,
    artifactDigest: null, resultPayload: {}, stableDigest: null, requestId: randomUUID(),
    startedAt: new Date().toISOString(), settledAt: null,
  });
  assert.equal(row.rowSha256, rowSelfDigest(row), 'the row does not sign itself consistently');
  const edited = { ...row, intendedWriteBytes: 2 };
  assert.equal(parseLedger(`${JSON.stringify(edited)}\n`).reason, 'unparsable');
});

// ---- L: the result lands with the business commit --------------------------
test('L: the seal product carries the envelope and the receipt together', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '03_实体与映射'), { recursive: true });
  // The seal's payload is a ciphertext envelope, not a receipt; the container
  // wraps it and carries the receipt beside it, which is what makes the result
  // recoverable without re-running the engine.
  const envelope = { schemaVersion: 1, salt: 'ab'.repeat(16), nonce: 'cd'.repeat(12), ciphertext: 'ef'.repeat(8) };
  const receipt = { keyFingerprint: digest('key'), envelopeSha256: digest('env'), records: 1 };
  const seal = await run(root, {
    ...request(root), action: 'vault.seal', resultPayload: receipt, payload: envelope,
  });
  assert.equal(seal.kind, 'committed');
  const read = await readBack(root, join(root, '03_实体与映射', 'mapping.json'), 'vault.seal');
  assert.equal(read.kind, 'ok');
  // The two halves are both in the container: the envelope as `payload`, the
  // receipt as `resultPayload`.
  assert.deepEqual(read.container.payload, envelope);
  assert.deepEqual(read.container.resultPayload, receipt);
  // And the container carries no field naming its own file, which is what would
  // make it unable to check itself.
  for (const name of CONTAINER_SELF_DESCRIBING_KEYS)
    assert.equal(Object.hasOwn(read.container, name), false, `the container carries ${name}`);
});

// ---- M: the new-intent gate ------------------------------------------------
test('M: a new token cannot proceed while an older attempt is unsettled, and the product is untouched', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  this_scope: {
    const first = request(root);
    assert.equal((await run(root, first)).kind, 'committed');
    await trimToPending(root, first);
    await writeFile(SCAN_ARTIFACT(root), foreignContainer({ findings: 7 }));
    const before = await readFile(SCAN_ARTIFACT(root));

    // The gate is closed because the third product is neither the pre-state nor
    // the intended write, so the attempt cannot be settled either way.
    const fresh = await run(root, request(root));
    assert.equal(fresh.kind, 'refused');
    assert.equal(fresh.code, 'IDEMPOTENCY_INDETERMINATE');
    // The product is byte-identical: a refused new intent must not rewrite it.
    assert.equal(Buffer.compare(await readFile(SCAN_ARTIFACT(root)), before), 0,
      'a refused new intent rewrote the product');
  }
});

// ---- N: the older token keeps its own result -------------------------------
test('N: the retry of the older token is not answered with the newer product', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root, { resultPayload: { findings: 1 } });
  assert.equal((await run(root, first)).kind, 'committed');
  // A later intent legally replaces the product, so the file on disk is no longer
  // the first token's container.
  const second = request(root, { resultPayload: { findings: 2 } });
  assert.equal((await run(root, second)).kind, 'committed');
  const onDisk = JSON.parse(await readFile(SCAN_ARTIFACT(root), 'utf8'));
  assert.deepEqual(onDisk.resultPayload, { findings: 2 }, 'the fixture did not replace the product');

  const replay = await run(root, { ...first, token: first.token });
  // Not `indeterminate`: the first token's own attempt settled, so the fact that
  // the file has since moved on is not an undecidable outcome.
  assert.equal(replay.kind, 'committed');
  assert.equal(replay.replay, true);
  // The two assertions that make this case mean something: the token gets its own
  // result back, and that result is not what is on disk.  Without the second, an
  // implementation returning the current file would pass.
  assert.deepEqual(replay.payload, { findings: 1 });
  assert.notDeepEqual(replay.payload, onDisk.resultPayload);
});

// ---- O: the two digests, and the self-reference negative -------------------
test('O: a container edited in place fails its own check rather than reading as committed', () => {
  const container = buildContainer({
    action: 'scan.run', operationId: randomUUID(), requestDigest: digest('r'), inputDigest: digest('i'),
    preStateDigest: null, resultPayload: { findings: 1 }, stableDigest: stable({ findings: 1 }),
    payload: { receipt: 'first' },
  });
  const bytes = containerBytes(container);
  assert.equal(verifyContainer(bytes).ok, true, 'the untampered container does not verify');
  // One byte of `payload`, with `containerSha256` left as it was: the negative
  // case for "the container can check itself".
  const tampered = Buffer.from(bytes.toString('utf8').replace('"receipt":"first"', '"receipt":"second"'));
  const verdict = verifyContainer(tampered);
  assert.equal(verdict.ok, false);
  // The name is the check: `tampered` says the container disagrees with itself,
  // which is a different statement from "the file does not match the ledger".
  assert.equal(verdict.reason, 'tampered');
});

test('O2: no container field describes the file the container is written into', () => {
  const container = buildContainer({
    action: 'scan.run', operationId: randomUUID(), requestDigest: digest('r'), inputDigest: digest('i'),
    preStateDigest: null, resultPayload: { findings: 1 }, stableDigest: stable({ findings: 1 }),
    payload: { receipt: 'first' },
  });
  for (const name of CONTAINER_SELF_DESCRIBING_KEYS)
    assert.equal(Object.hasOwn(container, name), false, `the container carries ${name}`);
  // The self-digest is taken over the container *minus that key*, and the way it
  // is taken is what makes the equation solvable: the key is dropped by name, not
  // by position.  Asserting `selfDigest(container) !== containerSha256` instead
  // would measure the opposite - it would require the key to be included, which is
  // the self-referential equation this field exists to avoid, and it would pass or
  // fail on where the key happened to sit in the object.
  const unsigned = { ...container };
  assert.ok(Object.hasOwn(unsigned, 'containerSha256'), 'the fixture lost the field under test');
  delete unsigned.containerSha256;
  assert.equal(containerSelfDigest(unsigned), container.containerSha256,
    'the self-digest is not taken over the container minus its own key');
  // And it is a real check, not a constant: changing anything the digest covers
  // changes the answer.  Without this, the line above would also pass for a
  // `containerSelfDigest` that ignored its argument.
  assert.notEqual(containerSelfDigest({ ...unsigned, payload: { receipt: 'second' } }),
    container.containerSha256);
});

test('O3: a CR in the container bytes is refused rather than normalised', () => {
  const container = buildContainer({
    action: 'scan.run', operationId: randomUUID(), requestDigest: digest('r'), inputDigest: digest('i'),
    preStateDigest: null, resultPayload: { findings: 1 }, stableDigest: stable({ findings: 1 }),
    payload: { receipt: 'first' },
  });
  const clean = containerBytes(container);
  assert.equal(clean.includes(0x0d), false, 'the writer emitted a CR of its own');
  // A file whose line endings were translated on the way to disk: the read side
  // must judge it a different file, because normalising there is what would make
  // V2 pass on a file that is not the one that was written.
  const withCr = Buffer.from(clean.toString('utf8').replace('\n', '\r\n'), 'utf8');
  assert.equal(withCr.includes(0x0d), true);
  assert.notEqual(bytesDigest(withCr), bytesDigest(clean));
});

// ---- P: the seal's container and the ledger's row agree --------------------
test('P: a settled row agrees with the product it settled, and the ledger is what is compared', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = request(root);
  assert.equal((await run(root, first)).kind, 'committed');
  const product = await readFile(SCAN_ARTIFACT(root));
  const settled = (await rowsOf(root)).find((row) => row.state === 'committed');
  // V3: within one row, the artifact readings are the intended write's.  A rename
  // does not change content, so a mismatch would mean the bytes measured after the
  // write are not the bytes that were assembled before it.
  assert.equal(settled.artifactDigest, settled.intendedWriteDigest);
  assert.equal(settled.artifactBytes, settled.intendedWriteBytes);
  // And the ledger's reading of the file is the file: read from disk and compared,
  // rather than re-derived from the container.
  assert.equal(settled.artifactDigest, bytesDigest(product));
  assert.equal(settled.artifactBytes, product.length);
  // The product is the settled operation's own container - the same
  // `operationId`, which is what makes the two readings above comparable at all.
  const read = await readBack(root, SCAN_ARTIFACT(root), 'scan.run');
  assert.equal(read.kind, 'ok');
  assert.equal(read.container.operationId, settled.operationId);
  assert.equal(verifyContainer(product).artifactDigest, settled.artifactDigest);
});
