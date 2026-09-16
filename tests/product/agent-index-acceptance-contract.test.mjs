// The T07.2 evidence file, graded rather than trusted.
//
// The task's sentence is "T07.2 Agent 索引与说明：自动生成材料索引及仅限脱敏目录的
// 操作边界", and this file asks the artifact the questions a reader would otherwise
// have to take on faith: is `status` nothing but the aggregate of the checks it
// carries, does each half of that sentence have a check that *fails* when the half
// is broken, is the mutation table an *attribution* - each broken engine naming
// beforehand which checks must be the ones that catch it - and are the hashes still
// the hashes of the files on disk, so that a source edited without re-running the
// acceptance cannot pass as evidence.
//
// Three assertions are about this board in particular.  The index is *made by
// walking*, so the artifact has to show the release enumerated twice and the two
// enumerations partitioning it - an index copied from the plan would satisfy every
// count in it.  A link is not a crime but landing outside is, so the artifact has
// to show a real junction onto a real sibling directory being excluded *by where it
// lands*.  And the two guards cannot be reached by feeding this layer anything, so
// the artifact has to show them *observed* firing under a mutation aimed at each,
// with their own observation checks green.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT_INDEX_GUARD_CODES, AGENT_INDEX_REQUEST_CODES, AGENT_INDEX_VERSION,
  agentIndexContract, requestShape,
} from '../../desktop/shared/agent-index-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T07.2/agent-index-acceptance.json');
const fixturePath = join(root, 'tests/product/fixtures/agent-index-materials.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const checkOf = (artifact, id) => {
  const check = artifact.checks.find((entry) => entry.id === id);
  assert.ok(check, `${id} must be carried`);
  return check;
};
// The request battery is recorded verbatim because it is the evidence, and two of
// its entries spell a drive path and a UNC share on purpose.  The hygiene test at
// the end of this file therefore scans the artifact with those strings folded to
// their shape - and says so, rather than being weakened silently.
const withoutRequests = (artifact) => JSON.stringify({
  ...artifact,
  measurements: {
    ...artifact.measurements,
    engine: {
      ...artifact.measurements.engine,
      requests: (artifact.measurements.engine.requests ?? []).map((answer) => ({
        outcome: answer.outcome,
        refusedAtShape: answer.shape?.ok === false,
        requestLength: answer.request.length,
      })),
    },
  },
});

test('the T07.2 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  const failed = artifact.checks.filter((check) => !check.ok);
  assert.equal(artifact.status, failed.length ? 'failed' : 'passed',
    'status must be the aggregate and nothing else');
  assert.equal(artifact.status, 'passed');
  assert.ok(artifact.checks.length >= 55, `a real number of checks, got ${artifact.checks.length}`);
  assert.equal(artifact.task, 'T07.2');
  assert.equal(artifact.agentIndexVersion, AGENT_INDEX_VERSION);
  // The layer is not production-ready, its corpus is synthetic, and it is not
  // wired into the app: all three are written down so a later reader cannot
  // mistake this for a released feature.
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.ipcConnected, false);
});

test('every check explains itself in one line with a measured value', async () => {
  const artifact = await load();
  for (const check of artifact.checks) {
    assert.ok(check.detail.trim(), `${check.id} must say what it measured`);
    assert.ok(!check.detail.includes('\n'), `${check.id} must stay one line`);
    assert.ok(check.detail.length <= 400, `${check.id} must stay readable`);
  }
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'no check is carried twice');
});

test('both halves of the task have a check that measurably fails when the half is broken', async () => {
  const artifact = await load();
  // 「自动生成材料索引」and 「仅限脱敏目录的操作边界」, and the checks that are about
  // each of them.
  const clauses = {
    自动生成材料索引: ['the-index-and-this-files-own-walk-partition-the-release',
      'the-order-of-the-entries-is-the-bytes-of-the-path',
      'the-counts-are-the-sums-of-what-they-name',
      'the-release-is-the-one-the-report-describes',
      'one-body-of-bytes-under-two-names-is-one-alias-group',
      'the-note-the-engine-wrote-passes-the-rule-that-checks-it'],
    仅限脱敏目录的操作边界: ['the-escape-is-refused-by-where-it-lands-and-not-by-being-a-link',
      'the-contents-of-the-directory-outside-never-reach-the-index',
      'a-material-resolves-to-the-spelling-the-index-uses',
      'the-two-languages-read-one-request-the-same-way'],
  };
  const caughtBy = new Set(artifact.mutations.flatMap((mutation) => mutation.caughtBy));
  for (const [clause, ids] of Object.entries(clauses)) {
    for (const id of ids) assert.ok(checkOf(artifact, id).ok, `${clause}: ${id} must be green`);
    // Present and green is not enough - a layer that refused everything, or that
    // copied the plan, would also satisfy "it looked right".  At least one of the
    // clause's checks has to be the *declared* catch of a mutation, so the clause
    // is known to go red when its decision is reversed.
    assert.ok(ids.some((id) => caughtBy.has(id)),
      `${clause}: no mutation is declared to be caught by any of its checks`);
  }
  // The facts a reader can check for themselves are the note's whole point, so the
  // note's two sides are both required to have been broken on purpose: the checks
  // that print one reason per code, and the one that says an exclusion the index
  // makes is a line the note carries.
  assert.ok(checkOf(artifact, 'the-note-states-one-reason-for-every-code-the-layer-can-give').ok);
  assert.ok(checkOf(artifact, 'the-note-names-every-exclusion-and-no-others').ok);
});

test('the index was made by walking rather than copied from the plan', async () => {
  const artifact = await load();
  const partition = checkOf(artifact, 'the-index-and-this-files-own-walk-partition-the-release');
  assert.ok(partition.ok);
  // The two enumerations are the point, and the detail has to be about them: a
  // second enumeration by `listdir`, `commonpath` and file identity, and the
  // directories it refused to walk matching the exclusions one for one.
  assert.match(partition.detail, /独立枚举/, 'the second enumeration is stated');
  assert.match(partition.detail, /没有被走进的目录/, 'the pruned directories are accounted for');
  // A release can be wrong by omission too, so the exclusions have to name things
  // that are really there - which is what makes the partition a statement about
  // this disk rather than about a list.
  assert.ok(checkOf(artifact, 'the-corpus-names-two-things-the-two-orders-disagree-about').ok);
  // And the escape is measured by where it lands, not by being a link: the detail
  // has to name the reader's own link test returning false for it.
  const escape = checkOf(artifact, 'the-escape-is-refused-by-where-it-lands-and-not-by-being-a-link');
  assert.ok(escape.ok);
  assert.match(escape.detail, /islink/, 'the check says the usual link test would not have caught it');
});

test('the mutation table is an attribution and not a list of things that broke', async () => {
  const artifact = await load();
  const mutations = artifact.mutations;
  assert.ok(mutations.length >= 12, `${mutations.length} mutations`);
  const declared = mutations.filter((mutation) => !mutation.control);
  const control = mutations.filter((mutation) => mutation.control);
  assert.equal(declared.length, 12, 'twelve mutations were declared before any was applied');
  assert.equal(control.length, 1, 'exactly one clean control');
  assert.ok(mutations.every((mutation) => mutation.anchorsUnique),
    'every mutation found its anchor exactly once');
  for (const mutation of mutations) {
    assert.ok(mutation.intent && mutation.intent.trim().length > 0,
      `${mutation.id} must declare why it exists`);
    if (mutation.control) continue;
    // The judgement: the failing set is *exactly* the declared set.  More is a
    // wrong attribution - some other check noticed, and the mutation's meaning is
    // not what its declaration says; fewer is a check that was never exercised.
    assert.deepEqual([...mutation.expectedChecks].sort(), [...mutation.caughtBy].sort(),
      `${mutation.id} must fail exactly the checks it declared`);
    assert.equal(mutation.verdict, 'caught-as-declared', `${mutation.id} verdict`);
    assert.ok(mutation.ok, `${mutation.id} must be ok`);
  }
  assert.equal(control[0].verdict, 'clean-control');
  assert.deepEqual(control[0].caughtBy, [], 'the control mutation left the sweep green');
  assert.ok(mutations.every((mutation) => (mutation.applied
    ? mutation.restored === true : mutation.restored === null)),
  'every mutation that wrote to the engine restored it byte for byte');
  assert.ok(mutations.every((mutation) => mutation.applied),
    'and every one of them found its anchor');
});

test('the two guards are observed firing, not asserted to exist', async () => {
  const artifact = await load();
  const observed = [...new Set(artifact.mutations.flatMap((mutation) => mutation.observedGuards))].sort();
  assert.deepEqual(observed, [...AGENT_INDEX_GUARD_CODES].sort(),
    'the two rules that must never fire on a good release are exactly the two that fire when the model is broken');
  for (const code of AGENT_INDEX_GUARD_CODES) {
    const aimed = artifact.mutations.filter((mutation) => mutation.expectedGuard === code);
    assert.equal(aimed.length, 1, `exactly one mutation aims at ${code}`);
    assert.ok(aimed[0].observedGuards.includes(code),
      `${code} must be reported by the run, not inferred from "the sweep went red"`);
    const observation = checkOf(artifact,
      `the-${code.replace('SENSITIVE_AGENT_', '').toLowerCase().replaceAll('_', '-')}`
      + '-guard-is-load-bearing-and-was-observed');
    assert.ok(observation.ok, `${code}: its own observation check must be green`);
  }
  // And no guard fired on the well-formed corpus, which is the same statement from
  // the other side.
  assert.ok(checkOf(artifact, 'no-well-formed-release-raises-a-guard').ok);
  assert.deepEqual(artifact.measurements.engine.guardsRaised, []);
});

test('the two languages answer one battery with one vocabulary', async () => {
  const artifact = await load();
  const answers = artifact.measurements.engine.requests;
  assert.ok(answers.length >= 20, `${answers.length} requests in the battery`);
  // Every outcome is either an acceptance or a code a *request* can be refused
  // with: a request refused with a fault of the release it names would send the
  // reader looking at their own directory for a fault that is in their call.
  for (const answer of answers)
    assert.ok(answer.outcome === 'ok' || AGENT_INDEX_REQUEST_CODES.includes(answer.outcome),
      `${answer.request} was refused with ${answer.outcome}`);
  assert.deepEqual([...new Set(answers.filter((a) => a.outcome !== 'ok').map((a) => a.outcome))].sort(),
    [...AGENT_INDEX_REQUEST_CODES].sort(),
    'the battery provokes every request-level code and no other');
  // The shape stage exists twice, and the two implementations have to read the same
  // battery the same way - a disagreement would mean they disagree about which
  // requests are worth asking the filesystem about at all.
  for (const answer of answers)
    assert.equal(canonical(requestShape(answer.request)), canonical(answer.shape),
      `${answer.request} must be read the same way in both languages`);
  assert.ok(answers.some((answer) => answer.shape?.ok === false),
    'the battery keeps the requests that are refused before any disk is touched');
  // And the note is verified in both languages: the same lie has to produce the
  // same list of named complaints, or "the note matches the index" is a boolean two
  // implementations could agree on while disagreeing about what is wrong.
  const comparisons = artifact.measurements.noteComparisons;
  assert.ok(comparisons.length >= 8, `${comparisons.length} falsified notes`);
  for (const entry of comparisons)
    assert.equal(entry.same, true, `${entry.id} must be judged the same way in both languages`);
  const silent = comparisons.filter((entry) => entry.verdict === 'both-silent');
  assert.equal(silent.length, 1, 'the note as the engine wrote it is the one nobody complains about');
  assert.equal(artifact.measurements.theNoteAsWritten, 0);
  assert.ok(comparisons.filter((entry) => !entry.silent).every((entry) => entry.theirs.length > 0),
    'every falsified note is complained about, or that lie was measuring nothing');
  assert.ok(checkOf(artifact, 'the-two-languages-complain-about-one-note-in-the-same-words').ok);
});

test('the hashes are still the hashes of the files on disk', async () => {
  const artifact = await load();
  const paths = Object.keys(artifact.sourceSha256);
  assert.ok(paths.length >= 10, `${paths.length} bound sources`);
  for (const path of paths)
    assert.equal(artifact.sourceSha256[path], await digest(await readFile(join(root, path), 'utf8')),
      `${path} changed without the acceptance being re-run`);
  assert.equal(artifact.contractSha256,
    createHash('sha256').update(canonical(agentIndexContract), 'utf8').digest('hex'),
    'the contract the evidence is about is the contract on disk');
});

test('the artefact carries no document text and no path to this machine', async () => {
  const artifact = await load();
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const texts = fixture.cases.flatMap((entry) => [
    ...(entry.documents ?? []).map((document) => document.markdown),
    ...(entry.extraDocuments ?? []).map((document) => document.markdown),
  ]).filter((markdown) => markdown.length >= 8);
  for (const text of texts)
    assert.ok(!JSON.stringify(artifact).includes(text), 'a document is quoted in the evidence');
  const scanned = withoutRequests(artifact);
  // A drive path is a single letter at a token boundary - written this way so the
  // `p://` inside `http://` in a limitation is not mistaken for a leak.
  assert.ok(!/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(scanned), 'an absolute Windows path leaked');
  assert.ok(!/\.runtime|node_modules/.test(scanned), 'a build path leaked');
  assert.ok(!scanned.includes(root.split(/[\\/]/).filter(Boolean).pop()), 'the repository path leaked');
  // The material in the sibling directory is outside the release, and outside means
  // outside here too: its bytes must not appear, not even as a digest.
  const outside = fixture.cases.flatMap((entry) => entry.outside ?? [])[0];
  const outsideDigest = createHash('sha256').update(Buffer.from(outside.bytesHex, 'hex')).digest('hex');
  assert.ok(!JSON.stringify(artifact).includes(outsideDigest), 'the outside material leaked as a digest');
  assert.ok(!scanned.includes(outside.path), 'the outside material is named outside the request battery');
  // And the corpus is required to carry both a name above the BMP and a name with a
  // case, or the two printed rules would be claims nothing could falsify.
  const names = fixture.cases.flatMap((entry) => [...(entry.assets ?? []), ...(entry.shadowNames ?? [])
    .flatMap((shadow) => shadow.paths.map((path) => ({ path })))].map((item) => item.path));
  assert.ok(names.some((name) => [...name].some((character) => character.codePointAt(0) > 0xffff)),
    'the corpus must carry an astral name for the byte-order rule to be measurable');
  assert.ok(names.some((name) => name !== name.toLowerCase()),
    'the corpus must carry a name with a case for the folding rule to be measurable');
  assert.ok(checkOf(artifact, 'every-check-explains-itself-in-one-line').ok);
});

test('the limits are stated rather than implied', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6, `${artifact.knownLimitations.length} limitations`);
  for (const limitation of artifact.knownLimitations)
    assert.ok(limitation.trim().length > 20, 'a limitation must say something');
  // The ones a reader of this board most needs: nothing here is wired into the app
  // yet, so the evidence is about a library rather than about a released feature;
  // and both spellings of one name being *both* excluded is a decision rather than
  // an approximation.
  const joined = artifact.knownLimitations.join('\n');
  assert.ok(joined.includes('尚未接入'), 'the un-wired state is stated, not implied');
  assert.ok(joined.includes('都不收录'), 'the same-name decision is stated');
  assert.ok(joined.includes('junction') || joined.includes('目录联接'),
    'the junction rule is stated, and that only this platform was measured');
  assert.ok(checkOf(artifact, 'the-limits-are-stated-rather-than-implied').ok);
});
