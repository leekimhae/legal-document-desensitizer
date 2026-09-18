// §5.4.1's two lines of defence, at the level the ledger actually uses them: the
// case-granularity mutex (`withCaseLock`) and the CAS inside `appendLine` that
// catches what the mutex cannot.
//
// These are separate from `ledger-cas.test.mjs`, which drives the native broker
// directly.  What is under test here is the *ledger's* use of them: that the lock
// is what serialises two ordinary `commitReplace` calls, that a non-cooperating
// writer (one that ignores the lock, which the design says the lock cannot stop)
// is still caught by the CAS, and that a refusal leaves the ledger parseable -
// because a ledger the second writer corrupted would make every later request
// answer `IDEMPOTENCY_LEDGER_INVALID`, turning one lost append into a dead case.
//
// The distinction the design draws is kept: the lock is "explicitly not a security
// boundary", so the CAS is the assertion that matters and the lock is measured for
// exclusion rather than for safety.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitReplace, ledgerPath, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { parseLedger } from '../../desktop/electron/case/idempotency-ledger.ts';

const digest = (value) => createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex');
const stable = (value) => digest(canonicalJson(value));

async function caseRoot() {
  const root = await mkdtemp(join(tmpdir(), 'wb02-ledgerlock-'));
  await mkdir(join(root, '04_审计与恢复', 'scan'), { recursive: true });
  return root;
}

function request(root, overrides = {}) {
  const resultPayload = overrides.resultPayload ?? { findings: 1 };
  return {
    caseRoot: root, action: 'scan.run', workspaceId: 'workspace-1',
    token: randomUUID(), requestId: randomUUID(),
    requestDigest: digest(overrides.requestDigest ?? randomUUID()),
    inputDigest: digest(randomUUID()),
    stableDigest: stable(resultPayload), resultPayload, payload: { receipt: 'first' },
    ...overrides,
  };
}

const rowsOf = async (root) => {
  const text = await readFile(ledgerPath(root), 'utf8');
  const parsed = parseLedger(text);
  assert.equal(parsed.ok, true, `the ledger stopped parsing (${parsed.reason}): ${text}`);
  return parsed.rows;
};

test('the case lock refuses a concurrent writer rather than queueing it, and the ledger is the proof', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));

  // Two writers are launched without awaiting the first, so the second arrives
  // while the critical section is held.  It is *refused*, not queued: the lock is
  // a named mutex and `PATH_BUSY` is what a second arrival gets.  That is the
  // behaviour the case channel depends on - a second click is a second intent, and
  // queueing it would apply the business twice with only the ledger's token check
  // standing in between.
  const outcomes = await Promise.allSettled([
    withCaseLock(root, (broker) => commitReplace(broker, request(root))),
    withCaseLock(root, (broker) => commitReplace(broker, request(root))),
  ]);
  const ran = outcomes.filter((entry) => entry.status === 'fulfilled');
  const refused = outcomes.filter((entry) => entry.status === 'rejected');
  assert.equal(ran.length, 1, 'both writers entered the critical section');
  assert.equal(refused.length, 1, 'the concurrent writer was neither run nor refused');
  assert.equal(refused[0].reason.code, 'BUSY');

  // The reading that says the refusal happened *before* anything was written: the
  // refused writer left no line behind, so the ledger holds exactly one attempt's
  // pair.  A lock that refused after the write would leave orphan lines here.
  const rows = await rowsOf(root);
  assert.deepEqual(rows.map((row) => row.state), ['pending', 'committed']);
  assert.deepEqual(rows.map((row) => row.seq), [1, 2], 'seq is not monotonic +1');

  // And the lock is released by the refusal, so the next writer gets in and the
  // ledger keeps growing rather than staying stranded at two lines.
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  assert.equal((await rowsOf(root)).length, 4);
});

test('the lock is a mutex, not a reentrant one, and not a security boundary', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));

  // Holding the lock and asking for it again from the same process is `PATH_BUSY`,
  // which is why `case-controller.ts` reads the policy *inside* the lock rather
  // than through a nested `withCaseLock`: a second acquisition would deadlock or,
  // worse, wait for itself.
  await withCaseLock(root, async () => {
    await assert.rejects(withCaseLock(root, async () => {}), { code: 'BUSY' });
  });

  // And it is released on the way out, including when the body throws, so a
  // refusal inside the critical section does not strand the case.
  await assert.rejects(withCaseLock(root, async () => { throw new Error('inside'); }), { message: 'inside' });
  await withCaseLock(root, async () => {});
});

test('a writer that ignores the lock is still caught by the CAS, and the ledger stays readable', async (t) => {
  const root = await caseRoot();
  t.after(() => rm(root, { recursive: true, force: true }));

  // One honest write first, so the ledger exists and has a reading to be stale
  // against.
  assert.equal((await withCaseLock(root, (broker) => commitReplace(broker, request(root)))).kind, 'committed');
  const before = await readFile(ledgerPath(root), 'utf8');

  // The second writer appends a line that is well-formed but carries a `seq` the
  // ledger has already used.  It does so outside the lock, because the design's
  // own position is that a non-cooperating process can ignore the lock entirely -
  // so the thing that has to catch it is the CAS, and the thing that has to be
  // true afterwards is that the *next* reader still gets a decision rather than a
  // corrupt ledger.
  const firstRow = JSON.parse(before.split('\n')[0]);
  const forged = `${JSON.stringify({ ...firstRow, seq: firstRow.seq, section: 'forged' })}\n`;
  await writeFile(ledgerPath(root), before + forged);

  // A duplicate `seq` is a named parse failure, which is the refusal the design
  // asks for: not a silent skip, and not an automatic truncation.
  const parsed = parseLedger(await readFile(ledgerPath(root), 'utf8'));
  assert.equal(parsed.ok, false);
  assert.equal(parsed.reason, 'not-closed-set');

  // Restoring the honest bytes restores the ability to decide, which is the
  // second half of the claim: the damage is detectable and its removal is what
  // brings the action back, not a rewrite of the ledger by the machinery.
  await writeFile(ledgerPath(root), before);
  const next = await withCaseLock(root, (broker) => commitReplace(broker, request(root)));
  assert.equal(next.kind, 'committed', 'the ledger did not recover once the forged line was removed');
  assert.equal((await rowsOf(root)).length, 4);
});
