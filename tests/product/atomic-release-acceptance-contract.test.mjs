// The T07.4 evidence file, graded rather than trusted.
//
// The task's sentence is "stage outside the Agent root on the same volume, make an
// immutable version, then move `current.json` with a single file-replace; recover
// from an interruption and go back without overwriting the release that was safe",
// and this file asks the artifact the questions a reader would otherwise have to
// take on faith: is `status` nothing but the aggregate of the checks it carries,
// does each clause of that sentence have a check that *fails* when the clause is
// broken, is the mutation table an *attribution* - each broken engine naming
// beforehand which checks must be the ones that catch it - and are the hashes still
// the hashes of the files on disk, so that a source edited without re-running the
// acceptance cannot pass as evidence.
//
// Three assertions are about this board in particular.  The interruption is a
// *killed process*, so the artifact has to show eight children that really exited
// where they were told to and, at each of them, a pointer that is byte for byte
// either the old document or the new one - and both answers have to be met, or a
// layer that never moved the pointer would pass.  A version is immutable, so the
// artifact has to show the release that was current before an interruption
// unchanged after it, at every point.  And the recovery of a pointer with two
// candidates is an *abstention* rather than a choice, so the artifact has to show a
// refusal that changed not one byte beside a repair that did.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ATOMIC_RELEASE_VERSION, PUBLISH_GUARD_CODES,
} from '../../desktop/shared/atomic-release-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T07.4/atomic-release-acceptance.json');
const fixturePath = join(root, 'tests/product/fixtures/atomic-release-cases.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const checkOf = (artifact, id) => {
  const check = artifact.checks.find((entry) => entry.id === id);
  assert.ok(check, `${id} must be carried`);
  return check;
};
// The evidence is about a corpus that really does carry text; every piece of it
// long enough to be a value has to be absent from the artifact, which is checked by
// asking the fixture rather than a list of remembered strings.
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const corpusTexts = fixture.releases.flatMap((release) => [release.heading, release.body])
  .filter((text) => typeof text === 'string' && text.trim().length >= 6);

test('the T07.4 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T07.4');
  assert.equal(artifact.releaseVersion, ATOMIC_RELEASE_VERSION);
  assert.equal(artifact.productionReady, false, 'this layer is not connected to anything yet');
  assert.equal(artifact.ipcConnected, false);
  assert.ok(artifact.checks.length >= 70, `the table is ${artifact.checks.length} checks`);
  const failed = artifact.checks.filter((check) => !check.ok);
  assert.equal(artifact.status, failed.length ? 'failed' : 'passed');
  assert.equal(artifact.status, 'passed', `failed: ${failed.map((check) => check.id).join(', ')}`);
});

test('every check explains itself in one line and no two share a name', async () => {
  const artifact = await load();
  const shapeless = artifact.checks.filter((check) => !check.detail?.trim()
    || check.detail.includes('\n') || check.detail.length > 400);
  assert.deepEqual(shapeless.map((check) => check.id), []);
  assert.ok(artifact.checks.every((check) => typeof check.id === 'string' && check.id.trim()));
  // Two measurements wearing one name is a defect the single line above cannot
  // see: a reader keying by id keeps the last, and the one it dropped is the one
  // that might have failed.
  const repeated = [...new Set(artifact.checks.map((check) => check.id))]
    .filter((id) => artifact.checks.filter((check) => check.id === id).length > 1);
  assert.deepEqual(repeated, []);
  assert.ok(checkOf(artifact, 'every-check-explains-itself-in-one-line').ok);
  assert.ok(checkOf(artifact, 'no-two-checks-in-this-table-share-a-name').ok);
});

test('each clause of the task has a check that measurably fails when it is broken', async () => {
  const artifact = await load();
  const byId = (id) => artifact.mutations.find((mutation) => mutation.id === id);
  // "Staged outside the Agent root on the same volume": moving the candidate inside
  // the root leaves everything else looking right.
  assert.ok(byId('the-candidate-is-staged-inside-the-release-root').caughtBy
    .includes('the-candidate-is-a-sibling-of-the-root-on-the-same-volume'));
  assert.ok(checkOf(artifact, 'the-candidate-is-a-sibling-of-the-root-on-the-same-volume').ok);
  // "An immutable version": the number is asked before anything is written, and no
  // publish writes inside a version that is already there.
  assert.ok(byId('a-taken-version-number-is-not-asked-about').caughtBy
    .includes('a-number-that-is-taken-is-refused-having-written-nothing'));
  assert.ok(checkOf(artifact, 'publishing-beside-the-first-release-does-not-rewrite-one-byte-of-it').ok);
  assert.ok(checkOf(artifact, 'the-same-number-in-another-case-is-the-same-number').ok);
  // "One file-replace moves the pointer": writing it in place destroys the state
  // between the write and the swap, which is the state recovery has to recognise.
  assert.ok(byId('the-pointer-is-written-in-place').caughtBy
    .includes('the-pointer-is-written-beside-its-name-and-replaced-in-one-step'));
  assert.ok(byId('the-pointer-is-written-in-place').caughtBy
    .includes('a-version-that-was-committed-but-not-pointed-at-is-kept-and-not-deleted'));
  // "Recover from an interruption": eight killed processes, and the previous
  // release unchanged at every one of them.
  assert.ok(checkOf(artifact, 'eight-killed-children-exit-at-the-points-they-were-told-to').ok);
  assert.ok(checkOf(artifact, 'no-interruption-changes-the-release-that-was-current').ok);
  assert.ok(checkOf(artifact, 'recovery-after-every-interruption-leaves-one-whole-version-current').ok);
  // "Go back without overwriting the release that was safe": a rollback changes one
  // file, and both versions stay available.  The relation a rollback reads used to
  // live in the pointer and now lives in the ledger - the pointer carries no
  // relation between versions at all - so the mutation that blanks it is aimed at
  // the ledger and has to be caught by the ledger's own check.
  assert.ok(byId('the-ledger-does-not-remember-where-the-release-came-from').caughtBy
    .includes('the-ledger-remembers-where-the-release-came-from'));
  assert.ok(checkOf(artifact, 'going-back-changes-one-file-and-no-version').ok);
  assert.ok(checkOf(artifact, 'the-release-left-behind-is-still-available-to-go-back-to').ok);
});

test('the interruption is a killed process, and the pointer is one of two byte strings', async () => {
  const artifact = await load();
  const crashes = artifact.measurements.crashes;
  assert.equal(crashes.length, 8, 'one per checkpoint the contract prints');
  assert.deepEqual(crashes.filter((entry) => entry.seeded !== true).map((entry) => entry.checkpoint), []);
  // A child that ran to completion would leave the same disk as one that was never
  // killed at all, so the exit code is the measurement, not a detail.
  assert.deepEqual(crashes.filter((entry) => entry.exit !== 70).map((entry) => entry.checkpoint), []);
  // The strongest form of "the pointer is never truncated": its bytes are compared
  // with the two documents it could have been, not parsed and examined.
  assert.deepEqual(crashes.filter((entry) => !['previous', 'new'].includes(entry.pointer))
    .map((entry) => `${entry.checkpoint}:${entry.pointer}`), []);
  const kinds = new Set(crashes.map((entry) => entry.pointer));
  assert.deepEqual([...kinds].sort(), ['new', 'previous'],
    'both answers must be met, or the layer never moved the pointer');
  assert.deepEqual(crashes.filter((entry) => entry.stagingInside.length > 0)
    .map((entry) => entry.checkpoint), [], 'a candidate never lands inside the release root');
  assert.ok(crashes.slice(0, 3).every((entry) => entry.stagingOutside.length >= 1),
    'and it really was created, outside, before the rename');
  // The journal is the record of a publish in flight, so it is not idle until the
  // publish is over - and "at rest" is one state rather than a judgement.
  assert.deepEqual(crashes.filter((entry) => (entry.checkpoint === 'done'
    ? entry.journalState !== 'idle' : entry.journalState === 'idle')).map((entry) => entry.checkpoint), []);
  for (const entry of crashes) {
    assert.equal(entry.recovered?.ok, true, `${entry.checkpoint} recovers`);
    assert.equal(entry.recovered.pending === null, entry.checkpoint === 'done',
      `${entry.checkpoint} reports the publish that was in flight`);
    assert.equal(entry.after.staging.length, 0);
    assert.equal(entry.after.strays.length, 0);
    assert.equal(entry.after.journalStray, false);
    assert.equal(entry.after.pointerStandsBehind.length, 1);
    assert.ok(entry.after.versions.every((version) => version.whole));
    assert.equal(entry.after.journal?.state, 'idle');
    // The release that was current before the interruption is byte for byte what it
    // was: this is the whole of "nothing overwrites the release that was safe".
    assert.equal(entry.versionAfterInterruption.treeDigest, entry.versionBefore.treeDigest);
    assert.equal(entry.versionAfterInterruption.manifestDigest, entry.versionBefore.manifestDigest);
    assert.equal(entry.versionAfterRecovery.treeDigest, entry.versionBefore.treeDigest);
  }
});

test('abstention is measured beside the repair it abstains from', async () => {
  const artifact = await load();
  // Two candidates and no pointer: "the one that was current" is a guess, and a
  // guess about which release a reader is handed is worse than a refusal - so the
  // run ends having changed nothing at all.
  assert.ok(checkOf(artifact, 'recovery-refuses-to-guess-between-two-candidates').ok);
  // One candidate and no pointer: the answer is knowable, and it is repaired.
  assert.ok(checkOf(artifact, 'recovery-repairs-the-pointer-when-there-is-exactly-one-candidate').ok);
  // A version edited after publication is a finding, not a condition to route
  // around: a comparison of manifest digests alone would let it keep the pointer.
  assert.ok(checkOf(artifact, 'recovery-does-not-route-around-a-version-edited-after-publication').ok);
  assert.ok(checkOf(artifact, 'recovery-refuses-a-journal-it-cannot-read-and-keeps-the-disk').ok);
  assert.ok(checkOf(artifact, 'a-version-that-was-committed-but-not-pointed-at-is-kept-and-not-deleted').ok);
  // A refusal changes nothing, and recovery is idempotent: run twice, the disk is
  // identical the second time.
  assert.ok(checkOf(artifact, 'recovery-changes-nothing-the-second-time').ok);
});

test('the mutation table is an attribution and not a list of things that broke', async () => {
  const artifact = await load();
  const declared = artifact.mutations.filter((mutation) => !mutation.control);
  const control = artifact.mutations.filter((mutation) => mutation.control);
  assert.ok(declared.length >= 8, `${declared.length} mutations declared a failing set`);
  assert.equal(control.length, 1, 'exactly one control');
  for (const mutation of artifact.mutations) {
    assert.ok(mutation.anchorsUnique, `${mutation.id} must have a unique anchor`);
    assert.ok(mutation.intent?.trim(), `${mutation.id} must say why it exists`);
    assert.equal(mutation.restored, true, `${mutation.id} must restore its file byte for byte`);
  }
  // Every mutation must be caught by *exactly* the checks it named: one more is a
  // check that fired for a reason nobody accounted for, one fewer is a check that
  // did not fire when it should have.
  assert.deepEqual(declared.filter((mutation) => mutation.verdict !== 'caught-as-declared')
    .map((mutation) => `${mutation.id}:${mutation.verdict}`), []);
  assert.deepEqual(declared.filter((mutation) => mutation.unspent.length)
    .map((mutation) => `${mutation.id}:${mutation.unspent.join(',')}`), []);
  assert.equal(control[0].verdict, 'clean-control');
  assert.ok(checkOf(artifact, 'every-mutation-was-caught-by-the-check-that-named-it').ok);
  assert.ok(checkOf(artifact, 'the-sweep-is-green-once-the-engine-is-restored').ok);
});

test('the two guards are observed firing, not asserted to exist', async () => {
  const artifact = await load();
  for (const code of PUBLISH_GUARD_CODES) {
    const aimed = artifact.mutations.filter((mutation) => mutation.expectedGuard === code);
    assert.equal(aimed.length, 1, `${code} has one mutation aimed at it`);
    assert.ok(aimed[0].observedGuards.includes(code),
      `${code} must be observed by name rather than as a crash`);
    assert.ok(checkOf(artifact, `the-${code.replace('SENSITIVE_PUBLISH_', '').toLowerCase()
      .replaceAll('_', '-')}-guard-is-load-bearing-and-was-observed`).ok);
  }
  assert.ok(checkOf(artifact, 'the-mutated-sweeps-raised-no-other-guard').ok);
  // A guard firing must not look like the harness dying: the harness names it and
  // carries on, so the checks that depend on that case fail *specifically*.
  assert.ok(!artifact.mutations.some((mutation) => mutation.caughtBy.includes('harness-crash')),
    'a guard must be named rather than folded into a crash');
  // The one guard a caller can reach is measured in both directions, so it cannot
  // pass on an engine whose guard fires always.
  assert.ok(checkOf(artifact, 'the-guard-that-says-the-candidate-moved-fires-and-only-then').ok);
});

test('the hashes are still the hashes of the files on disk', async () => {
  const artifact = await load();
  const bound = Object.keys(artifact.sourceSha256);
  assert.ok(bound.length >= 10, `${bound.length} sources are bound`);
  const stale = [];
  for (const path of bound) {
    const current = digest(await readFile(join(root, path), 'utf8'));
    if (current !== artifact.sourceSha256[path]) stale.push(path);
  }
  // A source edited after the acceptance ran is the failure this binding exists
  // for: the artifact would otherwise describe a version of the engine nobody can
  // run any more.  The fix is to re-run the acceptance, never to edit the hash.
  assert.deepEqual(stale, [], 'the acceptance must be re-run after these changed');
});

test('the artefact carries no release text and no path to this machine', async () => {
  const artifact = await load();
  const serialised = JSON.stringify(artifact);
  assert.ok(corpusTexts.length >= 3, 'the corpus does carry text to leak');
  const leaked = corpusTexts.filter((text) => serialised.includes(text));
  assert.deepEqual(leaked, [], 'a detail quoting a release is a leak dressed as an explanation');
  assert.ok(!/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(serialised), 'an absolute Windows path leaked');
  assert.ok(!/\.runtime|node_modules/.test(serialised), 'a build path leaked');
  assert.ok(checkOf(artifact, 'the-artefact-carries-no-release-text').ok);
  assert.ok(checkOf(artifact, 'the-artefact-leaks-neither-a-path-nor-a-value').ok);
});

test('the limits are stated rather than implied', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 8);
  const text = artifact.knownLimitations.join('\n');
  // The limits a reader of this board would otherwise have to discover by reading
  // the corpus: the crash injector skips the interpreter's unwinding but not the
  // kernel's writes, `fsync` is asked of two files and not of a directory, only one
  // cross-volume arrangement was ever built, and two candidates is the largest
  // choice recovery was ever asked to abstain from.
  for (const marker of ['断电', 'fsync', '跨卷', '弃权'])
    assert.ok(text.includes(marker), `the limits must mention ${marker}`);
  assert.ok(checkOf(artifact, 'the-limits-are-stated-rather-than-implied').ok);
});
