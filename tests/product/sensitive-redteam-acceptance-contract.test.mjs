import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SENSITIVE_FOLDING_VERSION, SENSITIVE_FOLD_STATES, SENSITIVE_POLICY_VERSION,
  SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.6/redteam-acceptance.json');
const corpusPath = join(root, 'python-core/tests/fixtures/sensitive-redteam-corpus-v1.json');
const foldPinPath = join(root, 'contracts/sensitive/folding-v1.json');
// The seven aspects the task book names, spelled out here rather than read from
// the artifact: a corpus that renamed an aspect would otherwise be checked
// against its own opinion of what was required.
const REQUIRED_ASPECTS = ['空格', '换行', 'OCR 混淆', '繁简体', '表格', '图片文字', '嵌套实体'];
// The four folds that delete or replace something a rule can lose.  Each has to
// be disabled by at least one probe, because "this fold decided this finding" is
// measured by switching it off, not by reading the attribution field.
const LAYOUT_OR_CHARACTER_FOLDS = ['space', 'newline', 'ocr', 'traditional'];
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const corpusOf = async () => JSON.parse(await readFile(corpusPath, 'utf8'));

test('the T05.6 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.6');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.ok(artifact.checks.length >= 100, 'the artifact must carry the individual checks');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  assert.equal(artifact.ruleSetVersion, SENSITIVE_RULE_SET_VERSION);
  assert.equal(artifact.policyVersion, SENSITIVE_POLICY_VERSION);
  // The fold is a second version axis: the rules did not change, the receipt did,
  // so a reader who checks only the rule set would not see the difference.
  assert.equal(artifact.foldingVersion, SENSITIVE_FOLDING_VERSION);
});

test('the seven aspects the task names are covered exactly once each', async () => {
  const artifact = await load();
  const corpus = await corpusOf();
  assert.equal(artifact.measurements.requirements, REQUIRED_ASPECTS.length);
  assert.equal(artifact.measurements.families, REQUIRED_ASPECTS.length);
  const requirements = artifact.families.map((family) => family.requirement);
  assert.deepEqual([...requirements].sort(), [...REQUIRED_ASPECTS].sort());
  // Both directions: no aspect missing, and none claimed twice or invented.
  assert.equal(new Set(requirements).size, requirements.length);
  assert.equal(new Set(artifact.families.map((family) => family.id)).size, artifact.families.length);
  const caseIds = corpus.families.flatMap((family) => family.cases.map((item) => item.id));
  assert.equal(new Set(caseIds).size, caseIds.length, 'case ids must identify one case');
  for (const family of artifact.families) {
    assert.ok(family.cases.length > 0, `${family.id} must carry material`);
    for (const item of family.cases)
      // The artifact carries counts, never the synthetic text: this is evidence,
      // not a copy of the corpus.
      assert.match(item.id, /^[a-z][a-z0-9-]+$/);
  }
});

test('the corpus totals are recomputed from the file rather than repeated', async () => {
  const artifact = await load();
  const corpus = await corpusOf();
  const cases = corpus.families.flatMap((family) => family.cases);
  const recount = {
    families: corpus.families.length,
    cases: cases.length,
    requirements: corpus.families.length,
    mustMatchCount: cases.reduce((sum, item) => sum + item.mustMatch.length, 0),
    neverMatchCount: cases.reduce((sum, item) => sum + item.neverMatch.length, 0),
    knownMissCount: cases.reduce((sum, item) => sum + (item.knownMisses ?? []).length, 0),
    nestedExpectationCount: cases.reduce((sum, item) => sum + (item.expectNested ?? []).length, 0),
    foldProbeCount: cases.filter((item) => item.foldProbe).length,
    strictControlCount: cases.filter((item) => item.strictControl).length,
  };
  for (const [key, value] of Object.entries(recount))
    assert.equal(artifact.measurements[key], value, `${key} disagrees with the corpus file`);
  // The board's own recount is carried through as well, so the two agree on what
  // "recomputed" means instead of one silently restating the other.
  assert.deepEqual(artifact.measurements.independentRecount, recount);
  assert.equal(artifact.measurements.corpus, corpus.corpusVersion);
  assert.ok(recount.mustMatchCount >= 20, 'every aspect has to declare what it expects to find');
  assert.ok(recount.foldProbeCount >= 10, 'the probes are what turn the fold attribution into a measurement');
  assert.ok(recount.knownMissCount >= 1, 'a deliberately missed case must stay registered, not deleted');
  // Both kinds of control: an empty expectation proves the tolerance set decided
  // the outcome, a non-empty one proves another spelling still works.
  const empties = cases.filter((item) => item.strictControl
    && item.strictControl.expect.length === 0).length;
  assert.ok(empties >= 1 && empties < recount.strictControlCount, `${empties}/${recount.strictControlCount}`);
  assert.ok(cases.filter((item) => item.foldProbe && item.foldProbe.expect.length > 0).length >= 4,
    'the folds that do not remove findings have to be pinned as non-empty expectations');
});

test('the engine-side checks are forwarded whole, and none was cut down', async () => {
  const artifact = await load();
  const corpus = await corpusOf();
  const forwarded = artifact.checks.filter((check) => check.id.startsWith('redteam-'));
  assert.equal(forwarded.length, artifact.measurements.checks,
    'every engine-side check must appear in the artifact, not only be counted');
  assert.equal(artifact.measurements.passedChecks, artifact.measurements.checks);
  assert.ok(forwarded.every((check) => check.ok), 'a forwarded failure would have to be explained');
  // Named, not counted: a case whose checks were dropped would leave the total
  // smaller without saying which material lost its evidence, so every case, every
  // family probe and all three corpus-level claims are required by name.
  for (const item of corpus.families.flatMap((family) => family.cases))
    assert.ok(forwarded.some((check) => check.id.startsWith(`redteam-${item.id}.`)),
      `no forwarded check names ${item.id}`);
  for (const family of corpus.families) {
    const recorded = artifact.families.find((item) => item.id === family.id);
    assert.ok(recorded, `no family entry for ${family.id}`);
    if (family.fold === null || family.fold === undefined) {
      // The aspect is not a fold aspect, and that abstention is written down: an
      // omitted key would be indistinguishable from a family whose declared fold
      // had been deleted, and a family-level probe claim would be a claim about
      // nothing.
      assert.equal(recorded.fold, null, `${family.id} must declare fold=null, not omit the key`);
      assert.ok(!forwarded.some((check) => check.id === `redteam-family.${family.id}.declared-fold-is-probed`),
        `${family.id} declares no fold, so it must not claim one was probed`);
      continue;
    }
    assert.equal(recorded.fold, family.fold, `${family.id}'s declared fold was rewritten`);
    assert.ok(forwarded.some((check) => check.id === `redteam-family.${family.id}.declared-fold-is-probed`),
      `no family-level probe for ${family.id}`);
    // Measured inside the family, not merely somewhere in the corpus: a probe in
    // another family would leave this family's own claim untested.
    assert.ok(recorded.cases.some((item) => item.foldDisabled?.kind === family.fold),
      `${family.id} declares fold=${family.fold} but no material of its own switches it off`);
  }
  for (const id of ['redteam-corpus.requirement-families', 'redteam-corpus.every-fold-kind-is-probed',
    'redteam-corpus.attributions-name-declared-folds'])
    assert.ok(forwarded.some((check) => check.id === id), `${id} is missing`);
});

test('every fold the corpus names is declared, and every one is probed by switching it off', async () => {
  const artifact = await load();
  const corpus = await corpusOf();
  const cases = corpus.families.flatMap((family) => family.cases);
  const attributed = new Set(cases.flatMap((item) => [
    ...item.mustMatch.map((entry) => entry.fold),
    ...(item.foldProbe?.expect ?? []).map((entry) => entry.fold),
    ...(item.strictControl?.expect ?? []).map((entry) => entry.fold),
  ]));
  for (const kind of attributed)
    assert.ok(SENSITIVE_FOLD_STATES.includes(kind), `${kind} is not a fold the contract declares`);
  const probed = new Set(cases.filter((item) => item.foldProbe).map((item) => item.foldProbe.disable));
  for (const kind of LAYOUT_OR_CHARACTER_FOLDS) {
    assert.ok(probed.has(kind), `no material disables ${kind}`);
    assert.ok(artifact.measurements.probedFolds.includes(kind), kind);
  }
  for (const kind of probed)
    assert.ok(SENSITIVE_FOLD_STATES.includes(kind), `${kind} is not a fold the contract declares`);
  // The artifact's own two lists must agree with the file, or "attributed" would
  // be a claim about a different corpus than the one bound below.
  assert.deepEqual([...artifact.measurements.probedFolds].sort(),
    [...probed].sort());
  assert.deepEqual([...artifact.measurements.attributedFolds].sort(),
    [...attributed].sort());
});

test('the evidence is bound to the engine sources, the corpus and the fold pin', async () => {
  const artifact = await load();
  const paths = Object.keys(artifact.sourceSha256);
  assert.ok(paths.length >= 20, `only ${paths.length} sources bound`);
  assert.ok(paths.includes('python-core/desensitizer_core/sensitive/folding.py'),
    'the fold has to be bound, or a fold change would leave the evidence looking fresh');
  assert.ok(paths.includes('python-core/desensitizer_core/sensitive/scan.py'));
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    // A null digest is how the board reports "the list and the tree disagree";
    // accepting it here would make the check above meaningless.
    assert.match(hash, /^[0-9a-f]{64}$/, `unreadable binding for ${path}`);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  assert.equal(digest(await readFile(corpusPath, 'utf8')), artifact.corpusSha256);
  assert.equal(digest(await readFile(foldPinPath, 'utf8')), artifact.foldContractSha256);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = await corpusOf();
  assert.ok(artifact.knownLimitations.length >= 5);
  // Lineage, derived from the contract constants rather than from a literal in a
  // note: the versions move, and a limitation that names a retired version is
  // worse than no note at all.
  assert.ok(artifact.knownLimitations.some((note) => note.includes(SENSITIVE_RULE_SET_VERSION)));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('275')),
    'the traditional table\'s own criterion must be stated with its size');
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  for (const item of corpus.families.flatMap((family) => family.cases)) {
    assert.equal(serialized.includes(item.text), false, `artifact leaked the text of ${item.id}`);
    for (const entry of [...item.mustMatch, ...item.neverMatch, ...(item.foldProbe?.expect ?? []),
      ...(item.strictControl?.expect ?? [])])
      assert.equal(serialized.includes(entry.text), false, `artifact leaked an expectation of ${item.id}`);
    for (const miss of item.knownMisses ?? [])
      assert.equal(serialized.includes(miss.text), false, `artifact leaked a registered miss of ${item.id}`);
  }
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
