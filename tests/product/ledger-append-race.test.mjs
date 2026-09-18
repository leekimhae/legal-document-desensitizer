// §4.7.4.2's step 2 and step 4: two appends of the same ledger, and what each
// failure mode leaves behind.  The design is explicit that a single `write()` is
// *not* atomic at any layer, so the ledger does not promise "all or nothing" - it
// promises "detectably appended", and the integrity gate (§4.7.4.2 a/b/c/d) is
// what turns that into "only a complete, valid, flushed line may enter step 3".
//
// Three races are driven here, all against the real broker over a real case root:
//
//   * two processes appending different lines from the same pre-read.  One wins;
//     the loser's refusal must leave the winner's line intact and the file
//     parseable, because a corrupted ledger blocks the *action*, not just the
//     attempt (R9).
//   * a torn append: a line that was completed and then cut.  This must read as
//     `truncated`, i.e. "this pending is not there", and must never be silently
//     repaired - a repair would discard the record of an attempt.
//   * an append that lands while a reader is mid-parse.  The reader must see
//     either the whole old file or the whole new one, because both are valid
//     terminal states of the file; a torn line is what it must never produce.
//
// The distinction that makes these worth writing down: "the append failed" and
// "the ledger is now unusable" are different outcomes with different refusals, and
// a test that only checked the first would pass for an implementation that left
// the second.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitReplace, ledgerPath, readLedger, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { bytesDigest, canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { buildRow, nextSeq, parseLedger, serializeRow } from '../../desktop/electron/case/idempotency-ledger.ts';

const digest = (value) => createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex');
const stable = (value) => digest(canonicalJson(value));

async function caseRoot() {
  const root = await mkdtemp(join(tmpdir(), 'wb02-race-'));
  await mkdir(join(root, '04_审计与恢复', 'scan'), { recursive: true });
  return root;
}

function request(root, overrides = {}) {
  const resultPayload = overrides.resultPayload ?? { findings: 1 };
  return {
    caseRoot: root, action: 'scan.run', workspaceId: 'workspace-1',
    token: randomUUID(), requestId: randomUUID(),
    requestDigest: digest(overrides.requestDigest ?? randomUUID()),
    inputDigest: digest(randomUUID()), stableDigest: stable(resultPayload),
    resultPayload, payload: { receipt: 'first' }, ...overrides,
  };
}

const rowsOf = async (root) => {
  const text = await readFile(ledgerPath(root), 'utf8');
  const parsed = parseLedger(text);
  assert.equal(parsed.ok, true, `the ledger stopped parsing (${parsed.reason}): ${text}`);
  return parsed.rows;
};

test('two writers racing the same append: the loser is refused, and its refusal is not corruption', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));

  // One committed attempt, so the ledger has a reading both racers can be stale
  // against.
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  const before = await rowsOf(root);

  // Two writers take the *same* pre-read - the same length and digest - and then
  // both append.  This is the ordering in which the CAS is what decides; staggered
  // reads would let the identity check answer instead and prove less.
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const one = new NativePathBroker(); const two = new NativePathBroker();
  t.after(async () => { await one.close(); await two.close(); });
  const anchorOne = (await one.inspect(root)).identity;
  const anchorTwo = (await two.inspect(root)).identity;
  const text = await readFile(ledgerPath(root), 'utf8');
  const fence = {
    anchor: root, anchorIdentity: anchorOne,
    expectedBytes: Buffer.byteLength(text, 'utf8'), expectedDigest: bytesDigest(Buffer.from(text, 'utf8')),
  };
  const identity = (await one.inspect(ledgerPath(root), { anchor: root, anchorIdentity: anchorOne })).identity;
  const line = (seq) => Buffer.from(serializeRow(buildRow({
    schemaVersion: 2, seq, token: randomUUID(), workspaceId: 'workspace-1', action: 'scan.run',
    operationId: randomUUID(), requestDigest: digest('r'), inputDigest: digest('i'),
    preStateDigest: null, preStateBytes: null, commitKind: 'replace', intendedWriteBytes: 1,
    intendedWriteDigest: digest('w'), acceptedResult: {}, state: 'pending', artifactBytes: null,
    artifactDigest: null, resultPayload: {}, stableDigest: null, requestId: randomUUID(),
    startedAt: new Date().toISOString(), settledAt: null,
  })), 'utf8');

  await one.append(ledgerPath(root), line(nextSeq(before)), { ...fence, identity });
  await assert.rejects(
    two.append(ledgerPath(root), line(nextSeq(before)), { ...fence, anchorIdentity: anchorTwo, identity }),
    { code: 'PATH_CHANGED' });

  // The winner's line is there and the loser's bytes are not: a refusal that still
  // appended would be the duplicate this mechanism exists to prevent.  And the
  // file still parses, which is the second claim - the loser's refusal must not
  // have cost the action its ledger.
  const after = await rowsOf(root);
  assert.equal(after.length, before.length + 1, 'the losing append landed anyway');
  assert.deepEqual(after.map((row) => row.seq), [1, 2, 3], 'the winning append did not extend seq by one');
  assert.equal(after[2].state, 'pending');
});

test('a torn append is a named truncation, and is never repaired or absorbed', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  const intact = await readFile(ledgerPath(root), 'utf8');

  // The line was completed and *then* the append was cut, which is the state a
  // crash mid-`write` leaves: the JSON is well-formed but the terminating newline
  // never landed.  `truncated` is the name for that, and it is distinct from
  // `unparsable` (a half-written object) - the two are different crash points and
  // carry different evidence.
  const torn = `${intact}{"schemaVersion":2,"seq":3`;
  await writeFile(ledgerPath(root), torn);
  assert.equal(parseLedger(torn).reason, 'truncated');

  // And the machinery refuses rather than repairing: `readLedger` names it, and
  // the bytes on disk are left exactly as they were.  Auto-truncation would
  // discard the record of an attempt, which is the one thing the design forbids -
  // "截断可能丢掉一条已完成的记录".
  assert.equal((await withCaseLock(root, async (broker) => readLedger(broker, root))).ok, false);
  const refused = await withCaseLock(root, (broker) => commitReplace(broker, request(root)));
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.code, 'IDEMPOTENCY_LEDGER_INVALID');
  assert.equal(await readFile(ledgerPath(root), 'utf8'), torn, 'the torn ledger was rewritten');

  // Removing the torn line is what brings the action back, which is the reading
  // that says the refusal was about the damage and not about a wedged state.
  await writeFile(ledgerPath(root), intact);
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  assert.equal((await rowsOf(root)).length, 4);
});

test('an append landing while a reader parses never yields a torn read', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  const rows = await rowsOf(root);
  // The appended line is a *new* attempt's `pending`, not a settlement of the one
  // already there: settling it would add a second terminal row for an
  // `operationId` that already has one, which the parser refuses as `duplicate`
  // (correctly) and which would make the "before/after" assertion below a test of
  // the duplicate rule instead of a test of tearing.
  const appendedRow = buildRow({
    ...Object.fromEntries(Object.entries(rows[0]).filter(([key]) => key !== 'rowSha256')),
    seq: nextSeq(rows), token: randomUUID(), operationId: randomUUID(), requestId: randomUUID(),
    state: 'pending', artifactBytes: null, artifactDigest: null, resultPayload: {},
    stableDigest: null, settledAt: null, startedAt: new Date().toISOString(),
  });
  const appended = Buffer.from(serializeRow(appendedRow), 'utf8');

  // The writer appends in one `appendFile`, which on this platform is a single
  // write for a line this size; the reader re-reads and re-parses in a loop.  What
  // the reader must never observe is a *torn* line: the file is read as bytes and
  // parsed whole, so every observation is either "before" or "after".
  //
  // This is the property the "+LF" grammar exists for - it makes "complete" a
  // property of the bytes rather than of the reader's timing.
  const observations = [];
  const reading = (async () => {
    for (let i = 0; i < 40; i += 1) {
      const text = await readFile(ledgerPath(root), 'utf8');
      if (text.length) observations.push(parseLedger(text));
      await new Promise((resolve) => setImmediate(resolve));
    }
  })();
  await appendFile(ledgerPath(root), appended);
  await reading;

  assert.ok(observations.length > 0, 'the reader never observed the file');
  for (const seen of observations) {
    assert.equal(seen.ok, true, `a reader saw an unparseable ledger: ${JSON.stringify(seen)}`);
    assert.ok(seen.rows.length === 2 || seen.rows.length === 3,
      `a reader saw ${seen.rows.length} rows, which is neither the before nor the after state`);
  }
  // Both states were actually observed, so the assertion above is not vacuous: a
  // reader that only ever saw the "before" state would satisfy it without ever
  // racing the append.
  assert.ok(observations.some((seen) => seen.rows.length === 2), 'the "before" state was never observed');
  assert.ok(observations.some((seen) => seen.rows.length === 3), 'the "after" state was never observed');
});
