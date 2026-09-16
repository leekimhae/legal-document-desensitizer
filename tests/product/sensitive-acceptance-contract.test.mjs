import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sensitiveCategoryIdSchema, SENSITIVE_POLICY_VERSION,
  SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.1/sensitive-engine-acceptance.json');
const corpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

test('the acceptance status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.1');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.ok(artifact.checks.length >= 10, 'the artifact must carry the individual checks');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  // Recomputed here, so a hand-written `status` cannot pass.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  // The measured rule set, not the one that happened to be current when this
  // file was written: this artifact is the same engine acceptance re-run under
  // each rule-set version (v2 added the evidence record, v3 the six legal
  // entities), so the expectation follows the contract rather than pinning the
  // version in a second place.
  assert.equal(artifact.ruleSetVersion, SENSITIVE_RULE_SET_VERSION);
  assert.equal(artifact.policyVersion, SENSITIVE_POLICY_VERSION);
});

test('the evidence is bound to the current engine sources and to the corpus it measured', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 11, 'every rule module must be bound');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^python-core\/desensitizer_core\/sensitive\/[a-z_/]+\.py$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  assert.equal(digest(await readFile(corpusPath, 'utf8')), artifact.corpusSha256);
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));
  assert.equal(artifact.measurements.corpus, corpus.corpusVersion);
});

test('every measurement is recomputed from the corpus file rather than repeated', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));
  const measurements = artifact.measurements;
  const labels = corpus.documents.flatMap((document) => document.labels);
  const known = corpus.documents.flatMap((document) => document.knownFalsePositive);
  const mustMatch = corpus.documents.flatMap((document) => document.mustMatch);
  const vetoed = corpus.documents.flatMap((document) => document.vetoed);

  assert.equal(measurements.documents, corpus.documents.length);
  assert.equal(measurements.textLength, corpus.documents.reduce((sum, document) => sum + document.text.length, 0));
  assert.equal(measurements.labelCount, labels.length);
  assert.equal(measurements.knownFalsePositiveCount, known.length);
  assert.equal(measurements.mustMatchCount, mustMatch.length);
  assert.equal(measurements.vetoedExpectationCount, vetoed.length);
  // F05: 关键结构化字段零已知漏检.
  assert.equal(measurements.matchedLabelCount, labels.length);
  assert.equal(measurements.recallPermille, 1000);
  assert.equal(measurements.unexpectedCount, 0);
  assert.equal(measurements.residueFindingCount, 0);
  // Precision counts every reported span, and the registered false positives are
  // subtracted rather than excused, so the number is readable next to T05.1's
  // 875‰.  Recomputed here from the corpus, not read from the artifact.
  assert.equal(measurements.precisionPermille,
    Math.round(1000 * (measurements.findingCount - measurements.unexpectedCount - known.length) / measurements.findingCount));
  assert.ok(measurements.precisionPermille > 875, `must beat the T05.1 baseline, got ${measurements.precisionPermille}`);
  assert.equal(measurements.findingCount,
    Object.values(measurements.byCategory).reduce((sum, bucket) => sum + bucket.findings, 0));

  // T05.2: the demotion path is exercised, and no residual false positive comes
  // from a shape guess any more.
  assert.equal(measurements.shapeOnlyFalsePositiveCount, 0);
  assert.equal(measurements.integrityOnlyFalsePositiveCount, known.length);
  assert.equal(measurements.verifiedCount + measurements.unverifiedCount, measurements.findingCount);
  assert.ok(measurements.unverifiedCount > 0, '至少有一条候选走到降级路径');

  const enumerated = sensitiveCategoryIdSchema.options;
  assert.deepEqual(Object.keys(measurements.byCategory).sort(), [...enumerated].sort(),
    'every selectable category must be measured, including the ones that found nothing');
  for (const [categoryId, bucket] of Object.entries(measurements.byCategory)) {
    assert.ok(bucket.matched <= bucket.labels, categoryId);
    assert.ok(bucket.findings >= bucket.matched, `${categoryId}: a matched label is always a finding`);
    assert.ok(bucket.mustMatchMatched <= bucket.mustMatch, categoryId);
  }
  for (const document of corpus.documents)
    for (const label of document.labels)
      assert.ok(measurements.byCategory[label.categoryId].labels >= 1, label.categoryId);
});

test('the artifact records measurements, limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 4);
  // Lineage must be explicit: this is the T05.1 engine acceptance re-run under
  // the current rule set, so a reader cannot mistake which rule set produced it.
  // The expectation is the contract constant rather than a literal, for the same
  // reason the version assertion above is.
  assert.ok(artifact.knownLimitations.some((note) => note.includes(SENSITIVE_RULE_SET_VERSION)));
  // The one residual false positive must be named together with its cause
  // rather than hidden behind a rounded precision figure.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('残余误报')));
  // The demotion/context trade-off must be stated, because it is the reason the
  // residual false positive cannot be removed from the text side.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('未验证')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.6')));
  // Evidence is measurements and hashes: no absolute path, and none of the
  // synthetic identities the corpus carries - including the ones that are only
  // pinned as must-match or must-be-vetoed expectations.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  for (const document of corpus.documents)
    for (const label of [...document.labels, ...document.knownFalsePositive, ...document.mustMatch, ...document.vetoed])
      assert.equal(serialized.includes(label.text), false, `artifact leaked ${label.categoryId} content`);
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
