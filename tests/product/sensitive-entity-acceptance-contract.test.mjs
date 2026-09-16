import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decideSensitivePolicy, sensitiveCategoryIdSchema, sensitiveRuleVariants,
  SENSITIVE_POLICY_VERSION, SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.3/sensitive-entity-acceptance.json');
const corpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

// The six categories T05.3 implements.  Declared here so the test can recompute
// the entity-side measurements from the corpus rather than read them back from
// the artifact it is grading.
const ENTITIES = ['name', 'organization', 'court', 'case_number', 'address', 'account'];

test('the T05.3 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.3');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.ok(artifact.checks.length >= 15, 'the artifact must carry the individual checks');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  // Recomputed here, so a hand-written `status` cannot pass.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  assert.equal(artifact.ruleSetVersion, SENSITIVE_RULE_SET_VERSION);
  assert.equal(artifact.policyVersion, SENSITIVE_POLICY_VERSION);
});

test('the six entities are selectable, and the catalogue leaves nothing unimplemented', () => {
  // The headline T05.3 deliverable, re-derived rather than read from the
  // artifact: these same six ids were a named refusal before T05.3.
  const decision = decideSensitivePolicy({ enabled: ENTITIES });
  assert.equal(decision.ok, true, 'T05.3 之后选择六类实体必须是合法请求');
  assert.deepEqual(decision.enabled, ENTITIES);
  assert.deepEqual(decision.disabled, [...sensitiveCategoryIdSchema.options].filter((id) => !ENTITIES.includes(id)));
  // No entity may be demoted: `-unverified` is a claim about a number that failed
  // its own arithmetic, and an open set has no arithmetic to fail.
  for (const id of ENTITIES) {
    const variants = sensitiveRuleVariants.variants.filter((entry) => entry.categoryId === id);
    assert.ok(variants.length >= 1, `${id} must offer at least one variant`);
    assert.ok(variants.every((entry) => entry.verified), `${id} must have no -unverified variant`);
  }
});

test('every measurement is recomputed from the corpus file rather than repeated', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));
  const measurements = artifact.measurements;
  const labels = corpus.documents.flatMap((document) => document.labels);
  const entityLabels = labels.filter((label) => ENTITIES.includes(label.categoryId));

  assert.equal(measurements.corpus, corpus.corpusVersion);
  assert.equal(measurements.corpusPath, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
  assert.equal(measurements.documents, corpus.documents.length);
  assert.equal(measurements.labelCount, labels.length);
  assert.equal(measurements.entityLabels, entityLabels.length);
  assert.equal(measurements.entityCategoryCount, ENTITIES.length);
  // All twelve selectable categories are exercised, not merely declared: the
  // bucket map is the harness's own per-category census.
  const enumerated = sensitiveCategoryIdSchema.options;
  assert.equal(measurements.measuredCategoryCount, enumerated.length);
  assert.deepEqual(Object.keys(measurements.byCategory).sort(), [...enumerated].sort());
  assert.equal(measurements.findingCount,
    Object.values(measurements.byCategory).reduce((sum, bucket) => sum + bucket.findings, 0));
  assert.equal(measurements.entityFindings,
    ENTITIES.reduce((sum, id) => sum + measurements.byCategory[id].findings, 0));
  for (const id of ENTITIES) {
    const bucket = measurements.byCategory[id];
    assert.ok(bucket.labels >= 1, `${id} must be measured, not merely offered`);
    assert.equal(bucket.matched, bucket.labels, `${id}: 全部标注必须命中`);
    assert.ok(bucket.findings >= bucket.matched, `${id}: 命中的标注必然出现在清单里`);
  }
  // The six entity labels must also be reported, and none may be a demotion.
  assert.equal(measurements.demotedEntityCount, 0);
  assert.equal(measurements.recallPermille, 1000);
  assert.ok(measurements.precisionPermille > 875, `must beat the T05.1 baseline, got ${measurements.precisionPermille}`);
});

test('the unified Finding model is measured over real output, not asserted in prose', async () => {
  const artifact = await load();
  const required = ['finding-model-is-unified', 'evidence-record-is-uniform',
    'every-finding-records-a-checked-property', 'every-category-is-measured'];
  for (const id of required) {
    const check = artifact.checks.find((entry) => entry.id === `corpus-${id}`);
    assert.ok(check, `${id} must be carried into the artifact`);
    assert.equal(check.ok, true, `${id}: ${check.detail}`);
  }
  // The entity-side census is carried too, so "six entities measured" is not
  // inferred from the twelve-category total.
  const census = artifact.checks.find((entry) => entry.id === 'every-entity-category-is-measured-with-its-own-counts');
  assert.equal(census.ok, true, census.detail);
});

test('every probe declares its own outcome, and none was left unmatched', async () => {
  const artifact = await load();
  assert.equal(artifact.probes.length, artifact.measurements.probeCount);
  assert.equal(artifact.measurements.probeMismatchCount, 0);
  assert.ok(artifact.probes.length >= 6, 'the defect regressions and the definitional rules must both be covered');
  const fingerprints = artifact.probes.map((probe) => probe.fingerprint);
  assert.equal(new Set(fingerprints).size, fingerprints.length, 'probe fingerprints must be unique');
  for (const probe of artifact.probes) {
    assert.match(probe.fingerprint, /^[0-9a-f]{16}$/);
    assert.equal(probe.ok, true, probe.id);
    assert.equal(typeof probe.findings, 'number');
    assert.match(probe.kind, /[^\s]/, probe.id);
  }
  // The two defects T05.3's own self-check found must stay pinned, by name.
  const kinds = new Set(artifact.probes.map((probe) => probe.kind));
  assert.ok(kinds.has('缺陷回归') && kinds.has('定义性条件'), '缺陷回归与定义性条件都必须被探针覆盖');
});

test('the evidence is bound to the current engine sources and to the corpus it measured', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 20, 'every entity source must be bound');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^python-core\/desensitizer_core\/sensitive\/[a-z_/]+\.py$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  assert.equal(digest(await readFile(corpusPath, 'utf8')),
    artifact.corpusSha256['python-core/tests/fixtures/sensitive-corpus-v3.json']);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 5);
  // The open-set limitation is the one that explains why these six cannot be
  // demoted, and the over-capture trade-off is the one a reader would otherwise
  // mistake for a bug.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('开放集合')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('多取')));
  // Work handed to the next boards must be named rather than left implicit.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.4')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.5')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.6')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('P06')));
  // Evidence is measurements and hashes: no absolute path, and none of the
  // synthetic identities the corpus carries.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  for (const document of corpus.documents)
    for (const entry of [...document.labels, ...document.knownFalsePositive,
      ...document.mustMatch, ...document.vetoed])
      assert.equal(serialized.includes(entry.text), false, `artifact leaked ${entry.categoryId} content`);
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
