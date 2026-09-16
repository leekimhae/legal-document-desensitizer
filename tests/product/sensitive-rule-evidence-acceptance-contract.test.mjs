import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SENSITIVE_POLICY_VERSION, SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.2/sensitive-rule-evidence-acceptance.json');
// Three corpora, each answering a different question: v1 is the baseline the
// improvement is measured against, v2 is the corpus T05.2 was delivered on (so
// its registered survivors are T05.2's own record), and v3 is the corpus the
// harness currently measures, because this acceptance is re-run under each
// rule-set version exactly as the engine acceptance is.
const handedOverCorpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v1.json');
const deliveredCorpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v2.json');
const corpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const corpusOf = async (path) => JSON.parse(await readFile(path, 'utf8'));

test('the T05.2 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.2');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.ok(artifact.checks.length >= 8, 'the artifact must carry the individual checks');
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
  // The baseline it claims to improve on has to be named with its provenance,
  // or "precision improved" is an unfalsifiable statement.
  assert.equal(typeof artifact.baseline.precisionPermille, 'number');
  assert.match(artifact.baseline.source, /T05\.1/);
});

test('the hand-over measurement is recomputed from the two corpus files', async () => {
  const artifact = await load();
  const handedOverCorpus = await corpusOf(handedOverCorpusPath);
  const corpus = await corpusOf(deliveredCorpusPath);
  const recorded = handedOverCorpus.documents.flatMap((document) => document.knownFalsePositive ?? [])
    .filter((entry) => entry.owner === 'T05.2');
  const survivors = corpus.documents.flatMap((document) => document.knownFalsePositive ?? []);

  assert.equal(artifact.measurements.handedOverCount, recorded.length);
  assert.equal(artifact.handedOver.length, recorded.length);
  // T05.1 marked these `owner: T05.2`; if that ever changes the improvement
  // below would be measured against a baseline nobody recorded.
  assert.ok(recorded.length > 0, 'T05.1 must have handed at least one item over');
  for (const [index, entry] of artifact.handedOver.entries()) {
    assert.equal(entry.was, recorded[index].categoryId);
    // A fingerprint identifies the item without reproducing it: this artifact
    // is evidence, not a copy of the synthetic numbers.
    assert.match(entry.fingerprint, /^[0-9a-f]{16}$/);
    assert.equal(entry.fingerprint, digest(recorded[index].text).slice(0, 16));
    assert.match(entry.reason, /[^\s]/, 'every handed-over item keeps its recorded reason');
  }
  const outcomeCount = (name) => artifact.handedOver.filter((entry) => entry.outcome === name).length;
  assert.equal(artifact.measurements.eliminatedCount, outcomeCount('eliminated'));
  assert.equal(artifact.measurements.reclassifiedCount, outcomeCount('reclassified'));
  assert.equal(artifact.measurements.unresolvedCount, outcomeCount('unresolved'));
  assert.equal(artifact.measurements.eliminatedCount + artifact.measurements.reclassifiedCount
    + artifact.measurements.unresolvedCount, recorded.length);
  assert.equal(artifact.measurements.unresolvedCount, 0, 'no handed-over item may be left unaddressed');
  assert.ok(artifact.measurements.eliminatedCount >= 1, 'the reduction T05.2 promised must be visible');
  // A reclassified item is still a false positive, so the two counts have to
  // agree: the corpus may not register fewer than actually survive.
  assert.equal(survivors.length, artifact.measurements.reclassifiedCount + artifact.measurements.unresolvedCount);
  for (const entry of survivors) {
    assert.ok(entry.note && entry.note.length >= 20, 'a surviving false positive must be itemised with its cause');
    assert.ok(entry.owner, 'a surviving false positive must name who owns it');
  }
});

test('the corpus measurements are recomputed rather than repeated', async () => {
  const artifact = await load();
  const corpus = await corpusOf(corpusPath);
  const measurements = artifact.measurements;
  const labels = corpus.documents.flatMap((document) => document.labels);
  const known = corpus.documents.flatMap((document) => document.knownFalsePositive ?? []);
  assert.equal(measurements.corpus, corpus.corpusVersion);
  // The version alone would not say *which file* the numbers came from, so the
  // report's own path is carried through and checked here.
  assert.equal(measurements.corpusPath, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
  assert.equal(measurements.documents, corpus.documents.length);
  // Every labelled span is reported, so the finding count can never be below it.
  assert.ok(measurements.findingCount >= labels.length, `${measurements.findingCount} < ${labels.length}`);
  assert.equal(measurements.recallPermille, 1000);
  assert.equal(measurements.verifiedCount + measurements.unverifiedCount, measurements.findingCount);
  assert.ok(measurements.unverifiedCount > 0, 'the demotion path must be walked by the corpus');
  assert.ok(measurements.precisionPermille > artifact.baseline.precisionPermille,
    `must beat ${artifact.baseline.precisionPermille}‰, got ${measurements.precisionPermille}`);
  assert.equal(measurements.shapeOnlyFalsePositiveCount, 0);
  assert.equal(measurements.integrityOnlyFalsePositiveCount + measurements.shapeOnlyFalsePositiveCount, known.length);
});

test('every probe declares its own outcome, and none was left unmatched', async () => {
  const artifact = await load();
  assert.equal(artifact.probes.length, artifact.measurements.probeCount);
  assert.equal(artifact.measurements.probeMismatchCount, 0);
  assert.ok(artifact.probes.length >= 10, 'the check-character and context vectors must be covered');
  const fingerprints = artifact.probes.map((probe) => probe.fingerprint);
  assert.equal(new Set(fingerprints).size, fingerprints.length, 'probe fingerprints must be unique');
  for (const probe of artifact.probes) {
    assert.match(probe.fingerprint, /^[0-9a-f]{16}$/);
    assert.equal(probe.ok, true, probe.fingerprint);
    assert.equal(typeof probe.findings, 'number');
  }
});

test('the evidence is bound to the current engine sources and to all three corpora', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 13, 'every T05.2 source must be bound');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^python-core\/desensitizer_core\/sensitive\/[a-z_/]+\.py$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  // All three corpora are bound: the baseline the improvement is measured
  // against, the corpus T05.2 was delivered on, and the corpus this re-run
  // measures.  A later edit to any of them invalidates this artifact.
  assert.equal(digest(await readFile(handedOverCorpusPath, 'utf8')),
    artifact.corpusSha256['python-core/tests/fixtures/sensitive-corpus-v1.json']);
  assert.equal(digest(await readFile(deliveredCorpusPath, 'utf8')),
    artifact.corpusSha256['python-core/tests/fixtures/sensitive-corpus-v2.json']);
  assert.equal(digest(await readFile(corpusPath, 'utf8')),
    artifact.corpusSha256['python-core/tests/fixtures/sensitive-corpus-v3.json']);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 5);
  assert.ok(artifact.knownLimitations.some((note) => note.includes('MOD 31-2')), 'the residual cause must be named');
  assert.ok(artifact.knownLimitations.some((note) => note.includes('未验证')), 'the context trade-off must be named');
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.6')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.3')));
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  for (const corpus of [await corpusOf(handedOverCorpusPath), await corpusOf(deliveredCorpusPath),
    await corpusOf(corpusPath)]) {
    for (const document of corpus.documents)
      for (const entry of [...document.labels, ...(document.knownFalsePositive ?? []),
        ...(document.mustMatch ?? []), ...(document.vetoed ?? [])])
        assert.equal(serialized.includes(entry.text), false, `artifact leaked ${entry.categoryId} content`);
  }
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
