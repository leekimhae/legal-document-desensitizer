// The T07.5 evidence file, graded rather than trusted.
//
// The task's sentence is "complete a search holding permission to one published
// directory and nothing else, and demonstrate the internal area cannot be reached",
// and this file asks the artifact the questions a reader would otherwise have to
// take on faith: is `status` nothing but the aggregate of the checks it carries,
// does each half of that sentence have a check that *fails* when the half is
// broken, is the mutation table an *attribution* - each broken engine naming
// beforehand which checks must be the ones that catch it - and are the hashes still
// the hashes of the files on disk, so that a source edited without re-running the
// acceptance cannot pass as evidence.
//
// Three assertions are about this board in particular.  "The internal area cannot
// be reached" is a *negative* and cannot be measured by asking the boundary nicely:
// the artifact has to show an independent enumeration from above the grant - the
// thing that is there - set beside every request that failed to reach it, because a
// sentence about what a door refuses means nothing without the name of what is
// behind it.  A guard here is unlike the ones above it: `READ_UNSTABLE` cannot be
// provoked by any input, so the artifact has to show it *observed* through a
// mutation aimed at it rather than as a crash.  And the search coordinate is a
// number in a unit, so the artifact has to carry the pair of numbers - code points
// and UTF-16 code units - that only a corpus holding a character outside the basic
// plane can tell apart.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT_ACCESS_GUARD_CODES, AGENT_ACCESS_PROBES, AGENT_ACCESS_VERSION,
} from '../../desktop/shared/agent-access-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T07.5/agent-access-acceptance.json');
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

test('the T07.5 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T07.5');
  assert.equal(artifact.accessVersion, AGENT_ACCESS_VERSION);
  assert.equal(artifact.productionReady, false, 'this layer is not connected to anything yet');
  assert.equal(artifact.ipcConnected, false);
  assert.ok(artifact.checks.length >= 60, `the table is ${artifact.checks.length} checks`);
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

test('a search completes holding one directory, and the internal area is shown to exist', async () => {
  const artifact = await load();
  const engine = artifact.measurements.engine;
  // "Complete a search holding permission to one published directory": the search
  // ran over a release that was really there, and the count of what it read is a
  // number rather than a claim.
  assert.ok(engine.searchScanned > 0, `the search read ${engine.searchScanned} bytes`);
  assert.ok(engine.searchHits >= 5, `the search reported ${engine.searchHits} hits`);
  assert.ok(engine.published.entryCount >= 6, `${engine.published.entryCount} entries were published`);
  assert.ok(checkOf(artifact, 'a-search-finds-every-occurrence-and-no-others').ok);
  // "And the internal area cannot be reached" is a negative, so what has to be
  // shown first is that there *is* an internal area: an independent enumeration
  // from above the grant, with names in it.  A refusal means nothing beside an
  // empty tree - it would be a door that refuses to open onto nothing.
  const tree = engine.internalTree;
  assert.ok(tree.beside.length >= 1, 'something really does sit beside the release');
  assert.ok(tree.inWork.length >= 1, 'and something really does sit in the work area');
  assert.ok(checkOf(artifact, 'the-source-tree-really-does-sit-one-level-above-the-grant').ok);
  // Both halves at once: the named things exist, and a request for each is refused.
  assert.ok(checkOf(artifact, 'the-source-tree-the-release-was-built-from-is-outside-the-grant').ok);
  assert.ok(checkOf(artifact, 'a-relative-path-cannot-climb-out-to-the-source-tree').ok);
  assert.ok(checkOf(artifact, 'a-request-that-climbs-out-is-refused-before-it-lands').ok);
});

test('the boundary is by name before it is by landing, and the battery asks both', async () => {
  const artifact = await load();
  const engine = artifact.measurements.engine;
  // The bookkeeping names are refused *as internal* rather than as absent, and the
  // two answers are a different code on the same request - which is the difference
  // a caller acts on, since "not in the release" would suggest listing it would
  // make it readable.
  const byRequest = new Map(engine.nameAnswers.map((answer) => [answer.request, answer]));
  assert.equal(byRequest.get('manifest.json')?.code, 'SENSITIVE_ACCESS_INTERNAL_ENTRY');
  assert.equal(byRequest.get('VERSIONS')?.code, 'SENSITIVE_ACCESS_INTERNAL_ENTRY');
  // The two boundary documents a version carries, by the names the release now
  // writes them under.  These were `AGENT.MD` and `index.json` until the release
  // shape was settled; the probe battery was renamed with them and this line was
  // not, so it went on asking for a name that no longer exists and read `undefined`
  // as a failure.  The names are spelled out here rather than imported from the
  // contract, because a rename is exactly what this check exists to notice.
  assert.equal(byRequest.get('案件材料索引.md')?.code, 'SENSITIVE_ACCESS_NOT_A_MATERIAL');
  assert.equal(byRequest.get('SAFETY-REPORT.JSON')?.code, 'SENSITIVE_ACCESS_NOT_A_MATERIAL');
  assert.equal(byRequest.get('manifest.json')?.read, false);
  assert.ok(checkOf(artifact, 'a-name-that-reads-the-same-is-the-same-name').ok);
  assert.ok(checkOf(artifact, 'a-material-and-its-boundary-are-told-apart').ok);
  assert.ok(checkOf(artifact, 'the-names-refused-before-the-filesystem-is-asked-are-whole-names-not-substrings').ok);
  // The battery really is the whole battery, and it is the checked-in one rather
  // than a list this board keeps: a probe dropped from either side would leave the
  // artifact describing a battery nobody runs.
  assert.equal(engine.probeCount, AGENT_ACCESS_PROBES.length);
  assert.deepEqual([...new Set(engine.probeCodes)].sort(),
    [...new Set(AGENT_ACCESS_PROBES.map((probe) => probe.code))].sort());
  assert.ok(engine.probeCodes.length >= 5, `${engine.probeCodes.length} distinct codes were seen`);
  assert.ok(checkOf(artifact, 'every-probe-was-refused-with-the-code-it-was-written-against').ok);
  // The search is a door as well as the battery is: a scoped search resolves its
  // scope through the same `resolve`, so the boundary is held in both places.
  assert.ok(checkOf(artifact, 'a-search-scope-is-resolved-the-way-a-request-is').ok);
});

test('a column is a code-point count, and the corpus carries the character that proves it', async () => {
  const artifact = await load();
  const engine = artifact.measurements.engine;
  // The unit is printed in the contract and the corpus can tell the two apart: a
  // pair of numbers for a hit that sits after a character outside the basic plane,
  // differing by exactly one.  Without such a character both units answer the same
  // number and a mutation that swapped them would stay green.
  assert.equal(engine.astralNeedleColumn, 1,
    'the corpus found a needle that sits after a character outside the basic plane');
  assert.ok(engine.astralColumns.length >= 1);
  for (const [points, units] of engine.astralColumns)
    assert.equal(units - points, 1, `code points ${points} and UTF-16 units ${units} differ by one`);
  assert.ok(checkOf(artifact, 'a-column-is-counted-in-code-points-not-in-code-units').ok);
  assert.ok(checkOf(artifact, 'a-hit-is-a-position-and-both-languages-compute-the-same-one').ok);
});

test('the ordering rule is tested where it can be tested, and that is said out loud', async () => {
  const artifact = await load();
  const engine = artifact.measurements.engine;
  const order = engine.entryOrderPair;
  // `pathOrder: utf8-bytes` is a rule about sorting, so it can only be measured
  // against two names that the two orderings disagree about - and the artifact has
  // to carry both numbers, because "there is one such pair in the tree and none in
  // the entries" is the *reason* the rule is tested where it is.
  assert.ok(order.discriminatingCount >= 1,
    `${order.discriminatingCount} pair(s) in the tree separate the two orderings`);
  assert.equal(order.discriminatingInEntries, 0,
    'the reader\u2019s own list happens to contain no such pair');
  // The two lists are the same names in two arrangements, and they really differ.
  assert.notDeepEqual(order.byBytes, order.byUtf16, 'the two orderings really do differ here');
  assert.equal(order.byBytes.length, order.byUtf16.length,
    'the two orderings are arrangements of one set of names');
  assert.deepEqual([...order.byBytes].sort(), [...order.byUtf16].sort(),
    'and of the same names, or this measured two different things');
  // The names are printed with the unprintable characters spelled as codepoints -
  // the corpus holds a private-use character on purpose - so the two orderings are
  // checked by re-deriving them from those spelled names rather than by reading
  // them, which is the only way this stays a measurement.
  const named = (visible) => visible.replace(/U\+([0-9A-F]{4,6})/g,
    (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
  const utf8 = (list) => [...list].sort((left, right) => Buffer.compare(
    Buffer.from(named(left), 'utf8'), Buffer.from(named(right), 'utf8')));
  const utf16 = (list) => [...list].sort((left, right) => {
    // Code *units*, not code points: an astral character is two units and a
    // supplementary name therefore sorts by its surrogate pair.  Comparing code
    // points here would be a third ordering that is neither of the two rules this
    // measurement is about.
    const a = named(left).split('').map((c) => c.charCodeAt(0));
    const b = named(right).split('').map((c) => c.charCodeAt(0));
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  });
  assert.deepEqual(order.byBytes, utf8(order.byBytes),
    'the list named after the byte rule is the byte order');
  assert.deepEqual(order.byUtf16, utf16(order.byUtf16),
    'and the other one is the code-unit order, derived rather than trusted');
  assert.notDeepEqual(utf8(order.byBytes), utf16(order.byUtf16),
    'the two rules really do put these names in different orders');
  // The walked tree is larger than the pair of lists: the lists are the names that
  // make the rule decidable, and a reader has to be able to see that the
  // measurement was narrowed on purpose rather than by an accident of the corpus.
  assert.ok(order.walkedCount > order.byBytes.length,
    `${order.walkedCount} names were walked and ${order.byBytes.length} are shown`);
  assert.ok(checkOf(artifact, 'the-order-rule-cannot-be-falsified-through-what-the-reader-sees').ok);
  assert.ok(checkOf(artifact, 'the-corpus-holds-two-names-the-two-order-rules-disagree-about').ok);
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
  // BUG-10's real empty-junction unit regression independently catches a
  // kind-only landing check; retain the exact failure-set assertion.
  const byId = (id) => artifact.mutations.find((mutation) => mutation.id === id);
  const landing = byId('the-landing-is-judged-by-kind-rather-than-by-component');
  assert.deepEqual(landing.caughtBy, ['a-junction-inside-the-grant-is-judged-by-where-it-lands',
    'the-engine-unit-suite-passes']);
  const walk = byId('the-walk-forgets-which-directories-it-has-entered');
  assert.deepEqual(walk.caughtBy, ['a-junction-pointing-back-at-the-grant-is-entered-once']);
  assert.ok(!walk.caughtBy.includes('the-engine-unit-suite-passes'));
});

test('the guard that no input can provoke is observed through a mutation aimed at it', async () => {
  const artifact = await load();
  for (const code of AGENT_ACCESS_GUARD_CODES) {
    const aimed = artifact.mutations.filter((mutation) => mutation.expectedGuard === code);
    assert.equal(aimed.length, 1, `${code} has one mutation aimed at it`);
    assert.ok(aimed[0].observedGuards.includes(code),
      `${code} must be observed by name rather than as a crash`);
  }
  // The guard is named by the board rather than folded into a crash, so the checks
  // that depend on the case that raised it fail *specifically*.
  assert.ok(!artifact.mutations.some((mutation) => mutation.caughtBy.includes('harness-crash')),
    'a guard must be named rather than folded into a crash');
  assert.ok(checkOf(artifact, 'the-mutated-sweeps-raised-no-other-guard').ok);
  // `READ_UNSTABLE` has no call a caller can reach and no input that provokes it,
  // so the evidence has to show it *firing* - and its failing set is small, which
  // is a measurement rather than a weakness: it now fires at the front door, where
  // the view verifies that each name it hands out resolves back to itself.
  const aimed = artifact.mutations.find((mutation) =>
    mutation.expectedGuard === 'SENSITIVE_ACCESS_READ_UNSTABLE');
  assert.ok(aimed.caughtBy.length >= 1, 'the guard was observed by at least one named check');
  assert.ok(aimed.intent.includes('前门'), 'and where it fires is written down');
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
  assert.ok(artifact.knownLimitations.length >= 10);
  const text = artifact.knownLimitations.join('\n');
  // The limits a reader of this board would otherwise have to discover by reading
  // the corpus: the reader is an empty host with no model in it, the battery can
  // only cover spellings somebody thought of, the ordering rule cannot be tested
  // against the entries, and a file symlink could not be built in this sandbox.
  for (const marker of ['空', '联接', '顺序', '上限'])
    assert.ok(text.includes(marker), `the limits must mention ${marker}`);
  assert.ok(checkOf(artifact, 'the-limits-are-stated-rather-than-implied').ok);
});
