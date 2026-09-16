// The T07.1 evidence file, graded rather than trusted.
//
// The task's sentence is "finish safe-Markdown generation, delivered and accepted:
// clearing external links, hidden data, dangerous URIs and out-of-directory
// resource references", and this file asks the artifact the questions a reader
// would otherwise have to take on faith: is `status` nothing but the aggregate of
// the checks it carries, does every clause of that sentence have a check that
// *fails* when the clause is broken, is the mutation table an *attribution* -
// each broken engine naming beforehand which checks must be the ones that catch it
// - and are the hashes still the hashes of the files on disk, so that a source
// edited without re-running the acceptance cannot pass as evidence.
//
// Two assertions are about this board in particular.  The two guard codes are not
// input refusals, so they cannot be reached by feeding the engine a document: the
// artifact has to show them *observed* firing under a mutation aimed at each, with
// their own observation checks green.  And the coordinates this layer publishes are
// code points rather than UTF-16 units, which is the kind of statement that is true
// until a corpus stops carrying an astral character - so the corpus is required to
// carry one, and the artifact has to say so.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SAFE_MARKDOWN_GUARD_CODES, SAFE_MARKDOWN_VERSION, safeMarkdownContract,
} from '../../desktop/shared/safe-markdown-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T07.1/safe-markdown-acceptance.json');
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

test('the T07.1 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  const failed = artifact.checks.filter((check) => !check.ok);
  assert.equal(artifact.status, failed.length ? 'failed' : 'passed',
    'status must be the aggregate and nothing else');
  assert.equal(artifact.status, 'passed');
  assert.ok(artifact.checks.length >= 50, `a real number of checks, got ${artifact.checks.length}`);
  assert.equal(artifact.task, 'T07.1');
  assert.equal(artifact.publishVersion, SAFE_MARKDOWN_VERSION);
  // The layer is not production-ready and its corpus is synthetic; both are
  // written down so a later reader cannot mistake this for a released feature.
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.syntheticOnly, true);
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

test('every clause of the task has a check that measurably fails when the clause is broken', async () => {
  const artifact = await load();
  // The four families the task names, and the checks that are about each of them.
  const clauses = {
    外链: ['a-refused-link-keeps-its-label-and-loses-its-destination',
      'a-refused-image-goes-whole', 'a-bare-url-goes-whole-and-the-punctuation-after-it-stays'],
    隐藏数据: ['an-invisible-character-is-removed-one-codepoint-at-a-time',
      'a-hidden-element-takes-its-body-and-an-unterminated-one-takes-the-rest',
      'a-hidden-element-takes-the-words-it-was-hiding', 'a-comment-goes-with-its-delimiters'],
    危险URI: ['a-disguised-destination-is-read-through-and-the-disguise-is-named',
      'every-kind-and-every-family-is-carried-by-the-corpus'],
    目录外资源引用: ['a-reference-inside-the-release-is-kept-and-one-outside-it-is-refused',
      'every-reference-is-either-kept-or-refused'],
  };
  const caughtBy = new Set(artifact.mutations.flatMap((mutation) => mutation.caughtBy));
  for (const [clause, ids] of Object.entries(clauses)) {
    for (const id of ids) assert.ok(checkOf(artifact, id).ok, `${clause}: ${id} must be green`);
    // Present and green is not enough - "nothing of this kind survived" is a claim
    // a layer that deleted everything would also satisfy.  At least one of the
    // clause's checks has to be the *declared* catch of a mutation, so the clause
    // is known to go red when its decision is reversed.
    assert.ok(ids.some((id) => caughtBy.has(id)),
      `${clause}: no mutation is declared to be caught by any of its checks`);
  }
  // The blanket clause is the one every family shares.
  assert.ok(checkOf(artifact, 'the-safe-text-contains-no-vector-the-corpus-carried').ok);
});

test('the mutation table is an attribution and not a list of things that broke', async () => {
  const artifact = await load();
  const mutations = artifact.mutations;
  assert.ok(mutations.length >= 10, `${mutations.length} mutations`);
  const declared = mutations.filter((mutation) => !mutation.control);
  const control = mutations.filter((mutation) => mutation.control);
  assert.equal(declared.length, 11, 'eleven mutations were declared before any was applied');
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
  assert.ok(mutations.every((mutation) => mutation.restored === true),
    'every mutation restored its file byte for byte');
});

test('the two guards are observed firing, not asserted to exist', async () => {
  const artifact = await load();
  const observed = [...new Set(artifact.mutations.flatMap((mutation) => mutation.observedGuards))].sort();
  assert.deepEqual(observed, [...SAFE_MARKDOWN_GUARD_CODES].sort(),
    'the two rules that must never fire on good input are exactly the two that fire when the model is broken');
  for (const code of SAFE_MARKDOWN_GUARD_CODES) {
    const aimed = artifact.mutations.filter((mutation) => mutation.expectedGuard === code);
    assert.equal(aimed.length, 1, `exactly one mutation aims at ${code}`);
    assert.ok(aimed[0].observedGuards.includes(code),
      `${code} must be reported by the run, not inferred from "the sweep went red"`);
    const observation = checkOf(artifact,
      `the-${code.replace('SENSITIVE_PUBLISH_', '').toLowerCase().replaceAll('_', '-')}`
      + '-guard-is-load-bearing-and-was-observed');
    assert.ok(observation.ok, `${code}: its own observation check must be green`);
  }
  // And no guard fired on the well-formed corpus, which is the same statement from
  // the other side: the acceptance's own sweep check has to be green too.
  assert.ok(checkOf(artifact, 'no-well-formed-case-raises-a-guard').ok);
  assert.deepEqual(artifact.measurements.engine.guardsRaised, []);
});

test('every refinement was handed a lie and refused it for its own reason', async () => {
  const artifact = await load();
  const falsified = artifact.measurements.falsified;
  assert.ok(falsified.length >= 40, `${falsified.length} falsified documents`);
  const notRefused = falsified.filter((entry) => !entry.refused);
  assert.deepEqual(notRefused, [], `these were not refused: ${notRefused.map((e) => e.id).join(', ')}`);
  const wrong = falsified.filter((entry) => entry.verdicted !== 'refused-for-its-own-reason');
  assert.deepEqual(wrong, [],
    `refused for the wrong reason: ${wrong.map((e) => `${e.id}(${e.observedReason})`).join(', ')}`);
  assert.ok(falsified.some((entry) => entry.target === 'report'), 'the reports were fed lies too');
  assert.ok(falsified.some((entry) => entry.target === 'pin'), 'and so was the pin');
  assert.ok(checkOf(artifact, 'every-refinement-is-handled-a-lie-and-refuses-it-for-its-own-reason').ok);
});

test('the hashes are still the hashes of the files on disk', async () => {
  const artifact = await load();
  const paths = Object.keys(artifact.sourceSha256);
  assert.ok(paths.length >= 10, `${paths.length} bound sources`);
  for (const path of paths)
    assert.equal(artifact.sourceSha256[path], await digest(await readFile(join(root, path), 'utf8')),
      `${path} changed without the acceptance being re-run`);
  assert.equal(artifact.contractSha256, createHash('sha256').update(canonical(safeMarkdownContract), 'utf8').digest('hex'),
    'the contract the evidence is about is the contract on disk');
});

test('the artefact carries no document text and no absolute path', async () => {
  const artifact = await load();
  const serialised = JSON.stringify(artifact);
  const fixture = JSON.parse(await readFile(join(root, 'tests/product/fixtures/safe-markdown-materials.json'), 'utf8'));
  const texts = fixture.cases.flatMap((entry) => entry.documents.map((document) => document.markdown));
  for (const text of texts)
    assert.ok(!serialised.includes(text), 'a document is quoted in the evidence');
  // A drive path is a single letter at a token boundary - written this way so the
  // `p://` inside `http://` in a limitation is not mistaken for a leak.
  assert.ok(!/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(serialised), 'an absolute Windows path leaked');
  assert.ok(!/\.runtime|node_modules/.test(serialised), 'a build path leaked');
  assert.ok(!serialised.includes(root.split(/[\\/]/).filter(Boolean).pop()), 'the repository path leaked');
  // The corpus is required to carry an astral character, or "offsets are code
  // points" would be a claim nothing could falsify.
  assert.ok(texts.some((text) => Array.from(text).length !== text.length),
    'the corpus must carry an astral character for the code-point rule to be measurable');
});

test('the limits are stated rather than implied', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6, `${artifact.knownLimitations.length} limitations`);
  for (const limitation of artifact.knownLimitations)
    assert.ok(limitation.trim().length > 20, 'a limitation must say something');
  // The one a reader of this board most needs: nothing here is wired into the app
  // yet, so the evidence is about a library rather than about a released feature.
  const joined = artifact.knownLimitations.join('\n');
  assert.ok(joined.includes('尚未接入'), 'the un-wired state is stated, not implied');
  assert.ok(joined.includes('NOT_CONVERGED') || joined.includes('收敛'),
    'the refusal-on-non-convergence rule is stated');
  assert.ok(checkOf(artifact, 'the-limits-are-stated-rather-than-implied').ok);
});
