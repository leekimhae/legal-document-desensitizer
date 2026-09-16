// The T07.3 evidence file, graded rather than trusted.
//
// The task's sentence is "rebuild the release directory from an allowlist, and
// refuse unknown extensions, links and private file names", and this file asks the
// artifact the questions a reader would otherwise have to take on faith: is
// `status` nothing but the aggregate of the checks it carries, does each half of
// that sentence have a check that *fails* when the half is broken, is the mutation
// table an *attribution* - each broken engine naming beforehand which checks must
// be the ones that catch it - and are the hashes still the hashes of the files on
// disk, so that a source edited without re-running the acceptance cannot pass as
// evidence.
//
// Three assertions are about this board in particular.  A builder is not a copier,
// so the artifact has to show every entry-level verdict derived a second time from
// the pinned vocabulary alone and agreeing path by path - a release copied across
// would satisfy every count in it.  An exclusion and a stop are two different
// answers to two different questions, so the artifact has to show an exclusion that
// leaves every other copy in place beside a stop that leaves an empty target.  And
// the two guards cannot be reached by feeding this layer anything, so the artifact
// has to show them *observed* firing under a mutation aimed at each, with their own
// observation checks green.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  RELEASE_ALLOWLIST_VERSION, RELEASE_GUARD_CODES,
} from '../../desktop/shared/release-allowlist-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T07.3/release-allowlist-acceptance.json');
const fixturePath = join(root, 'tests/product/fixtures/release-allowlist-materials.json');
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
const corpusTexts = fixture.cases.flatMap((entry) => [
  ...(entry.entries ?? []).map((item) => item.text),
  ...(entry.assets ?? []).map((item) => item.text),
  ...Object.values(entry.documents ?? {}),
]).filter((text) => typeof text === 'string' && text.length >= 6);

test('the T07.3 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T07.3');
  assert.equal(artifact.allowlistVersion, RELEASE_ALLOWLIST_VERSION);
  assert.equal(artifact.productionReady, false, 'this layer is not connected to anything yet');
  assert.equal(artifact.ipcConnected, false);
  assert.ok(artifact.checks.length >= 55, `the table is ${artifact.checks.length} checks`);
  const failed = artifact.checks.filter((check) => !check.ok);
  assert.equal(artifact.status, failed.length ? 'failed' : 'passed');
  assert.equal(artifact.status, 'passed', `failed: ${failed.map((check) => check.id).join(', ')}`);
});

test('every check explains itself in one line with a measured value', async () => {
  const artifact = await load();
  const shapeless = artifact.checks.filter((check) => !check.detail?.trim()
    || check.detail.includes('\n') || check.detail.length > 400);
  assert.deepEqual(shapeless.map((check) => check.id), []);
  assert.ok(artifact.checks.every((check) => typeof check.id === 'string' && check.id.trim()));
  // The two hygiene checks and the last one cannot see themselves, so the table
  // describes itself once more here rather than trusting the count it prints.
  assert.ok(checkOf(artifact, 'every-check-explains-itself-in-one-line').ok);
});

test('both halves of the task have a check that measurably fails when the half is broken', async () => {
  const artifact = await load();
  const byId = (id) => artifact.mutations.find((mutation) => mutation.id === id);
  // "Rebuild the directory": a build that acted on a plan it was handed rather
  // than one it recomputed, and an exclusion that became a different exclusion.
  assert.ok(byId('the-plan-is-trusted-rather-than-recomputed').caughtBy
    .includes('the-plan-is-recomputed-rather-than-trusted'));
  assert.ok(byId('the-extension-allowlist-is-not-asked-at-all').caughtBy
    .includes('release-refuses-what-the-fixture-declares'));
  // "Refuse unknown extensions": the same mutation, and the vocabulary check -
  // dropping one code from the five is enough to be caught.
  assert.ok(byId('the-extension-allowlist-is-not-asked-at-all').caughtBy
    .includes('the-five-exclusions-are-each-carried-by-their-own-entry'));
  // "Refuse links": the junction, stopped by *where it lands*.
  assert.ok(byId('a-junction-is-a-place-you-cannot-see').caughtBy
    .includes('a-link-that-lands-elsewhere-stops-the-build'));
  // "Refuse private file names": the ASCII markers stop being whole words.
  assert.ok(byId('a-private-name-is-a-substring-for-ascii-too').caughtBy
    .includes('the-word-rule-and-the-substring-rule-are-two-rules'));
  // And the sentence's own three families are carried by the checks the sweep ran.
  assert.ok(checkOf(artifact, 'release-refuses-what-the-fixture-declares').ok);
  assert.ok(checkOf(artifact, 'junction-stops-for-the-reason-it-declares').ok);
  assert.ok(checkOf(artifact, 'the-word-rule-and-the-substring-rule-are-two-rules').ok);
});

test('the release was rebuilt rather than copied, and every verdict re-derived', async () => {
  const artifact = await load();
  const verdicts = artifact.measurements.engine.verdicts;
  // The second implementation lives in the harness and shares nothing with the
  // engine except the pinned vocabulary.  A release copied across, or a rule that
  // existed only in the code it was testing, would agree with itself here.
  assert.equal(verdicts.mine, verdicts.engine);
  assert.equal(verdicts.engine, verdicts.declared);
  assert.ok(verdicts.mine >= 46, `${verdicts.mine} verdicts were re-derived`);
  assert.deepEqual(verdicts.disagreements, []);
  assert.ok(checkOf(artifact, 'a-second-implementation-reaches-the-same-verdict-on-every-path').ok);
  assert.ok(checkOf(artifact, 'both-implementations-speak-the-same-five-words').ok);
  // The source is not the target: the entries nobody allowed stayed behind.
  assert.ok(checkOf(artifact, 'the-source-is-not-the-target').ok);
  assert.ok(checkOf(artifact, 'every-file-the-fixture-calls-a-copy-is-on-disk').ok);
});

test('an exclusion and a stop are two answers and the artifact shows both', async () => {
  const artifact = await load();
  const stops = artifact.measurements.engine.stops;
  for (const [caseId, code] of [['oversize', 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE'],
    ['flood', 'SENSITIVE_RELEASE_TOO_MANY_ENTRIES'],
    ['hardlink', 'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK'],
    ['junction', 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK']])
    assert.equal(stops[caseId], code, `${caseId} stops with its own code`);
  // A stop writes nothing; an exclusion carries on.  Both are measured, and the
  // pair is what makes the two levels a design rather than an implementation.
  assert.ok(checkOf(artifact, 'nothing-is-written-when-a-build-stops').ok);
  assert.ok(checkOf(artifact, 'release-copies-what-the-fixture-declares').ok);
  assert.ok(checkOf(artifact, 'release-refuses-what-the-fixture-declares').ok);
  assert.ok(checkOf(artifact, 'the-sentence-three-exclusions-each-carry-a-code-of-their-own').ok);
  // A stop is never recorded as one more exclusion.
  assert.ok(checkOf(artifact, 'a-plan-carries-exclusions-and-never-a-stop').ok);
  assert.ok(checkOf(artifact, 'every-case-that-declares-no-stop-reaches-a-record').ok);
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
  assert.ok(checkOf(artifact, 'the-control-mutation-left-the-sweep-green').ok);
  assert.ok(checkOf(artifact, 'the-sweep-is-green-once-the-engine-is-restored').ok);
});

test('the two guards are observed firing, not asserted to exist', async () => {
  const artifact = await load();
  for (const code of RELEASE_GUARD_CODES) {
    const aimed = artifact.mutations.filter((mutation) => mutation.expectedGuard === code);
    assert.equal(aimed.length, 1, `${code} has one mutation aimed at it`);
    assert.ok(aimed[0].observedGuards.includes(code),
      `${code} must be observed by name rather than as a crash`);
    assert.ok(checkOf(artifact, `the-${code.replace('SENSITIVE_RELEASE_', '').toLowerCase()
      .replaceAll('_', '-')}-guard-is-load-bearing-and-was-observed`).ok);
  }
  assert.ok(checkOf(artifact, 'the-mutated-sweeps-raised-no-other-guard').ok);
  // A guard firing must not look like the harness dying: the harness names it and
  // carries on, so the checks that depend on that case fail *specifically*.
  assert.ok(!artifact.mutations.some((mutation) => mutation.caughtBy.includes('harness-crash')),
    'a guard must be named rather than folded into a crash');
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

test('the artefact carries no document text and no path to this machine', async () => {
  const artifact = await load();
  const serialised = JSON.stringify(artifact);
  assert.ok(corpusTexts.length >= 30, 'the corpus does carry text to leak');
  const leaked = corpusTexts.filter((text) => serialised.includes(text));
  assert.deepEqual(leaked, [], 'a detail quoting a document is a leak dressed as an explanation');
  assert.ok(!/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(serialised), 'an absolute Windows path leaked');
  assert.ok(!/\.runtime|node_modules/.test(serialised), 'a build path leaked');
  assert.ok(checkOf(artifact, 'the-artefact-carries-no-document-text').ok);
  assert.ok(checkOf(artifact, 'the-artefact-leaks-neither-a-path-nor-a-value').ok);
});

test('the limits are stated rather than implied', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6);
  const text = artifact.knownLimitations.join('\n');
  // The four limits a reader of this board would otherwise have to discover by
  // reading the corpus: symbolic links were never created, the two bounds are
  // policy rather than measurement, the fold is deliberately not `casefold`, and
  // two directories with two extensions is not a general-purpose publisher.
  for (const marker of ['符号链接', '策略常量', 'casefold', '不是通用的'])
    assert.ok(text.includes(marker), `the limits must mention ${marker}`);
  assert.ok(checkOf(artifact, 'the-limits-are-stated-rather-than-implied').ok);
});
