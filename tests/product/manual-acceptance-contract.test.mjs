// The T06.6 evidence file, graded rather than trusted.
//
// The task's sentence is "finish the hand-written word rules, delivered and accepted:
// selecting across the whole text and across paragraph breaks, a paragraph map that
// stays faithful, a suggested token, three scopes, coordinates and impact across
// materials, rules stacking, overlaps not leaking, a state that survives stepping back
// and forth, and withdrawing one rule on its own - all passing their tests", and this
// file asks the artifact the questions a reader would otherwise have to take on faith:
// is `status` nothing but the aggregate of the checks it carries, does every clause of
// that sentence have a check that fails when the clause is broken, is the mutation
// table an *attribution* - each broken engine naming beforehand which checks must be
// the ones that catch it - and are the hashes still the hashes of the files on disk, so
// that a source edited without re-running the acceptance cannot pass as evidence.
//
// Two of its assertions are about this board in particular.  Withdrawing one rule must
// be measurably one rule's: the mutation that leaves a withdrawn rule in force has to
// be caught by the checks that say "a revocation released these words" and "nothing
// another rule covered came back", rather than by something incidental.  And the two
// guard codes are not input refusals, so they cannot be reached by feeding the engine a
// request: the artifact has to show them *observed* firing under a mutation aimed at
// them, with their own observation checks green.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_MANUAL_GUARD_CODES, SENSITIVE_MANUAL_SCOPE_LABELS,
  SENSITIVE_MANUAL_VERSION, sensitiveManualContract,
} from '../../desktop/shared/manual-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.6/manual-acceptance.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const checkOf = (artifact, id) => {
  const check = artifact.checks.find((entry) => entry.id === id);
  assert.ok(check, `${id} must be carried`);
  return check;
};

test('the T06.6 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.6');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false, 'this layer is not wired to IPC yet');
  assert.equal(artifact.manualVersion, SENSITIVE_MANUAL_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.equal(artifact.reviewVersion, SENSITIVE_REVIEW_VERSION);
  // The engine's own suite reports one check, the sweep reports its 25, and the rest
  // are the acceptance's.  A sweep that quietly stopped running half its invariants
  // would show up here as a shorter check list.
  assert.ok(artifact.checks.length >= 50, `${artifact.checks.length} checks must be carried`);
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
    assert.equal(check.detail.includes('\n'), false, `${check.id} must be one line`);
    assert.ok(check.detail.length <= 400, `${check.id} must stay a line rather than a report`);
  }
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('every clause of the task has a check that can fail, and all of them are green', async () => {
  const artifact = await load();
  const ran = checkOf(artifact, 'the-sweep-ran-every-check');
  assert.equal(ran.ok, true);
  assert.match(ran.detail, /^(\d+) checks$/);
  assert.ok(Number(ran.detail.split(' ')[0]) >= 25, `the sweep ran ${ran.detail}`);
  // The task's nine clauses, each against the check that measures it.  Naming them
  // here means deleting one is a failing assertion rather than a shorter list nobody
  // counts: full-text and cross-paragraph selecting, a faithful paragraph map, a
  // suggested token, three scopes, coordinates and impact across materials, rules
  // stacking, overlaps not leaking, a state that survives a step change, and one
  // rule's withdrawal.
  const required = [
    'a-cross-paragraph-selection-is-one-hit-with-two-segments',
    'a-selection-may-not-begin-or-end-on-a-newline',
    'the-paragraphs-tile-the-text-and-the-page-map-tiles-it-too',
    'a-hits-segments-rejoin-to-the-hit',
    'the-empty-paragraph-is-a-paragraph-and-contributes-no-segment',
    'the-token-is-the-existing-name-or-minted-from-the-categorys-label',
    'the-three-scopes-are-three-enumerations',
    'the-counts-and-the-pages-are-the-enumerations-own-lengths',
    'half-of-a-value-is-refused-and-the-whole-of-it-is-subsumed',
    'a-phrase-that-occurs-inside-itself-is-refused-rather-than-ordered',
    'two-rules-may-not-cover-the-same-words-and-a-revoke-releases-them',
    'revoking-one-rule-does-not-restore-what-another-has-since-covered',
    'the-draft-is-the-source-minus-the-hits-and-one-token-per-hit',
    'the-trail-survives-a-step-change-and-encodes-to-one-spelling',
    'the-trail-holds-no-selected-words',
    'every-input-refusal-is-producible',
    'no-well-formed-case-raises-a-guard',
  ];
  for (const id of required) {
    const check = checkOf(artifact, id);
    assert.equal(check.ok, true, `${id}: ${check.detail}`);
  }
  // The cross-language half, which no sweep check can make: the same numbers arrived
  // at by two readers, plus the arithmetic recomputed over every plan the engine
  // produced.  Its detail has to be an observation rather than an "ok".
  const arithmetic = checkOf(artifact, 'the-paragraphs-the-segments-and-the-pages-are-the-same-arithmetic-in-both-languages');
  assert.equal(arithmetic.ok, true, arithmetic.detail);
  assert.match(arithmetic.detail, /(\d+) 个段落/);
  assert.match(arithmetic.detail, /(\d+) 个分段/);
  assert.ok(Number(arithmetic.detail.match(/(\d+) 个段落/)[1]) >= 8, arithmetic.detail);
  const scopes = checkOf(artifact, 'the-three-scopes-are-three-different-reaches-of-the-same-words');
  assert.equal(scopes.ok, true, scopes.detail);
  // The three scopes really are three different numbers of hits, and the labels are
  // this layer's own words rather than three settings that happen to be distinct.
  for (const label of ['this-occurrence', 'from-here-on', 'every-material'].map(scope => SENSITIVE_MANUAL_SCOPE_LABELS[scope]))
    assert.ok(scopes.detail.includes(label), `${label} must be named in the measurement`);
  const unmarked = checkOf(artifact, 'an-unmarked-supplement-reaches-other-materials');
  assert.ok(unmarked.ok && unmarked.detail.includes(SENSITIVE_MANUAL_SCOPE_LABELS['every-unmarked']));
  assert.deepEqual(artifact.measurements.scopeHitCounts,
    { 'this-occurrence': 1, 'from-here-on': 2, 'every-material': 5 });
  // The impact across materials, and the draft that may be longer than its source.
  assert.equal(checkOf(artifact, 'a-rule-that-reaches-other-materials-says-so-and-counts-each').ok, true);
  assert.equal(checkOf(artifact, 'withdrawing-one-rule-leaves-every-other-rule-and-word-exactly-as-it-was').ok, true);
  assert.equal(checkOf(artifact, 'a-token-may-be-longer-than-the-words-it-replaces-so-the-draft-may-grow').ok, true);
  assert.equal(checkOf(artifact, 'the-state-is-spelled-one-way-in-both-languages').ok, true);
  assert.equal(checkOf(artifact, 'the-shared-contract-refuses-every-falsified-plan-and-draft').ok, true);
});

test('the mutation table is an attribution rather than a body count', async () => {
  const artifact = await load();
  assert.ok(artifact.mutations.length >= 9, '每个可证伪方向都应有自己的变异');
  const ids = artifact.mutations.map((mutation) => mutation.id);
  assert.equal(new Set(ids).size, ids.length);
  const controls = artifact.mutations.filter((mutation) => mutation.control);
  assert.equal(controls.length, 1, '需要一个对照组来证明探针不是「总是失败」');
  for (const mutation of artifact.mutations) {
    assert.match(mutation.intent, /[^\s]/, mutation.id);
    assert.equal(mutation.anchorsUnique, true, `${mutation.id} 的锚点必须唯一`);
    assert.equal(mutation.restored, true, `${mutation.id} 必须把源码按字节还原`);
    if (mutation.control) {
      assert.equal(mutation.ok, true, mutation.id);
      assert.deepEqual(mutation.caughtBy, [], '对照组不应触发任何失败');
      assert.equal(mutation.verdict, 'clean-control');
      continue;
    }
    assert.equal(mutation.ok, true, mutation.id);
    assert.ok(mutation.expectedChecks.length > 0, `${mutation.id} 必须事先声明会被哪条检查抓住`);
    assert.ok(mutation.caughtBy.length > 0, `${mutation.id} 必须被某条检查抓住`);
    // Caught exactly where it was predicted.  A mutation that broke an unrelated
    // invariant must not be counted as the probe working, and a check that was named
    // but stayed green is a claim the probe never actually tested - both are
    // mismatches, in opposite directions.
    assert.deepEqual([...mutation.caughtBy].sort(), [...mutation.expectedChecks].sort(),
      `${mutation.id}: 声明与实际失败集必须一致`);
    assert.deepEqual(mutation.unspent, [], `${mutation.id}: 声明的检查必须真的失败`);
    assert.equal(mutation.verdict, 'caught-as-declared');
  }
  // The claims this board rests on have to be the ones that catch the mutations aimed
  // at them - otherwise "it was caught" would be caught by something incidental.
  const caughtBy = (id) => artifact.mutations.find((mutation) => mutation.id === id).caughtBy;
  // Withdrawing one rule is one rule's: breaking the fold so a withdrawn rule keeps
  // working must be caught by the checks that measure a revocation's effect, not by a
  // count that happened to move.
  const withdrawn = caughtBy('a-withdrawn-rule-keeps-working');
  assert.ok(withdrawn.includes('revoking-one-rule-does-not-restore-what-another-has-since-covered'), withdrawn);
  assert.ok(withdrawn.includes('two-rules-may-not-cover-the-same-words-and-a-revoke-releases-them'), withdrawn);
  // A scope that reaches backwards is caught by the scope check, and a paragraph map
  // that loses its blank paragraph by the checks that read the map.
  assert.ok(caughtBy('from-here-on-reaches-backwards').includes('the-three-scopes-are-three-enumerations'));
  assert.ok(caughtBy('the-empty-paragraph-stops-being-a-paragraph')
    .includes('the-empty-paragraph-is-a-paragraph-and-contributes-no-segment'));
  assert.ok(caughtBy('the-empty-paragraph-stops-being-a-paragraph')
    .includes('a-hits-segments-rejoin-to-the-hit'));
  // Overlaps: refusing every selection that crosses a line break would delete the
  // cross-paragraph requirement, so it must be caught by the check that measures it.
  assert.ok(caughtBy('a-selection-may-not-cross-a-line-break')
    .includes('a-cross-paragraph-selection-is-one-hit-with-two-segments'));
  // The existing token is reused rather than minted afresh.
  assert.deepEqual(caughtBy('the-existing-token-is-not-reused'),
    ['the-token-is-the-existing-name-or-minted-from-the-categorys-label']);
  // The two guards are the task's prohibition turned into code, so they have to be
  // observed firing rather than asserted to exist - and they are not input refusals,
  // so a mutation of the draft's own splicing is the only way to reach one.
  const guardCheck = {
    SENSITIVE_MANUAL_HIT_NOT_REPLACED: 'the-hit-not-replaced-guard-is-load-bearing-and-was-observed',
    SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED: 'the-plain-text-changed-guard-is-load-bearing-and-was-observed',
  };
  for (const guard of SENSITIVE_MANUAL_GUARD_CODES) {
    assert.ok(artifact.mutations.some((mutation) => mutation.expectedGuard === guard
      && mutation.observedGuards.includes(guard)), `${guard} must be observed firing`);
    const observed = checkOf(artifact, guardCheck[guard]);
    assert.equal(observed.ok, true, `${guard}: ${observed.detail}`);
    // A guard firing on a well-formed script is what the named check asserts cannot
    // happen, so a mutation that reaches one fails *that* check and nothing else.
    const reached = artifact.mutations.find((mutation) => mutation.expectedGuard === guard);
    assert.deepEqual(reached.caughtBy, ['no-well-formed-case-raises-a-guard'], reached.id);
  }
  // And the engine must have been left exactly as it was found, with the sweep green
  // and no guard left that would fire on honest input.
  for (const id of ['the-sweep-is-green-once-the-engine-is-restored',
    'every-mutation-restored-its-file-byte-for-byte', 'every-mutation-declares-why-it-exists',
    'the-mutated-sweeps-raised-no-other-guard', 'every-mutation-was-caught-by-the-check-that-named-it',
    'the-control-mutation-left-the-sweep-green',
    'eight-mutations-were-declared-before-any-of-them-was-applied'])
    assert.equal(checkOf(artifact, id).ok, true, id);
});

test('the evidence is bound to the current engine, contracts, pins and fixture', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 12, '每份被测源码都要被绑定');
  for (const [path, value] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^[a-z][a-z0-9-]*\/(?!\/)[^\s]+$/, path);
    assert.doesNotMatch(path, /[A-Za-z]:[\\/]/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), value, `stale evidence for ${path}`);
  }
  for (const required of ['python-core/desensitizer_core/sensitive/manual.py',
    'python-core/tests/test_sensitive_manual.py',
    'desktop/shared/manual-contract.ts',
    'tools/review/manual_harness.py',
    'tools/review/export-manual-contracts.mjs', 'tools/review/make-manual-fixtures.mjs',
    'contracts/review/manual-v1.json', 'contracts/review/manual-plan-v1.json',
    'contracts/review/manual-draft-v1.json',
    'tests/product/fixtures/manual-materials.json',
    'desktop/renderer/src/ManualRulePanel.tsx', 'desktop/renderer/src/manual.css'])
    assert.ok(required in artifact.sourceSha256, `${required} must be bound`);
  // The grader binds the engine and the fixtures but never itself or its own siblings:
  // an evidence file that went stale whenever the way it is read was edited would be
  // bound to the wrong thing.
  for (const notBound of ['tools/review/run-manual-acceptance.mjs',
    'tests/product/manual-acceptance-contract.test.mjs',
    'tests/product/manual-contract.test.mjs', 'tests/product/manual-panel.test.mjs'])
    assert.equal(notBound in artifact.sourceSha256, false, `${notBound} must not be bound`);
  // The pins really are the contracts, so a hand-edit of either cannot pass: the
  // vocabulary pin is compared key by key against the module the panel imports.
  const pin = JSON.parse(await readFile(join(root, 'contracts/review/manual-v1.json'), 'utf8'));
  for (const key of Object.keys(pin))
    assert.deepEqual(pin[key], JSON.parse(JSON.stringify(sensitiveManualContract[key])), key);
  assert.deepEqual(pin.guardCodes, [...SENSITIVE_MANUAL_GUARD_CODES]);
  assert.equal(pin.maxSelectionLength, 200);
  // The shape pin carries the paragraph map as a required key, so a plan whose
  // paragraphs have no `textStart` is a document the renderer refuses to read.
  const shape = JSON.parse(await readFile(join(root, 'contracts/review/manual-plan-v1.json'), 'utf8'));
  const paragraph = shape.properties.materials.items.properties.paragraphs.items;
  assert.equal(paragraph.additionalProperties, false);
  assert.deepEqual([...paragraph.required].slice().sort(), ['index', 'length', 'textStart'].sort());
  assert.equal(paragraph.properties.textStart.minimum, 0);
  assert.equal(artifact.contractSha256,
    createHash('sha256').update(JSON.stringify(sensitiveManualContract)).digest('hex'),
    'the artifact must name the contract it was produced under');
});

test('the artifact records its limitations and no case content', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 9, `${artifact.knownLimitations.length} limitations`);
  // The limitations a reader would otherwise mistake for defects: the missing IPC
  // channel, the coordinates-without-words trail, the two extra scopes being
  // enumerations rather than settings, the two layers of overlap, and why a token may
  // be longer than the words it replaces.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('IPC')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('valueDigest')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('crossMaterialHitCount')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('ENTITY_PARTIAL')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('HITS_OVERLAP')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('跨段') || note.includes('换行')));
  // The words this layer's two guards exist for have to be named rather than implied.
  for (const token of ['HIT_NOT_REPLACED', 'PLAIN_TEXT_CHANGED'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  // Work handed to the next boards must be named rather than left implicit.
  for (const token of ['T06.6', 'P06'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  // Evidence is measurements and fingerprints.  The synthetic corpus is still a
  // corpus: a party's name or a number in the artifact would be a leak dressed as a
  // measurement.
  const corpus = JSON.parse(await readFile(join(root, 'tests/product/fixtures/manual-materials.json'), 'utf8'));
  const texts = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'text' && typeof value === 'string') texts.add(value);
      walk(value);
    }
  };
  walk(corpus);
  const long = [...texts].filter((text) => text.length >= 6);
  assert.ok(long.length >= 4, 'the fixture really carries text to leak');
  for (const text of long) assert.equal(serialized.includes(text), false, `artifact leaked ${text}`);
});
