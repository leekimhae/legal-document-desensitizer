// The T05.4 evidence file, graded rather than trusted: every number in it is
// recomputed from the corpus and the bound sources, and `status` is recomputed from
// the checks it carries.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SENSITIVE_NORMALIZATION_VERSION, SENSITIVE_POLICY_VERSION, SENSITIVE_RESOLUTION_VERSION,
  SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.4/sensitive-resolution-acceptance.json');
const caseCorpusPath = join(root, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

test('the T05.4 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.4');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.equal(artifact.normalizationVersion, SENSITIVE_NORMALIZATION_VERSION);
  assert.equal(artifact.ruleSetVersion, SENSITIVE_RULE_SET_VERSION);
  assert.equal(artifact.policyVersion, SENSITIVE_POLICY_VERSION);
  assert.ok(artifact.checks.length >= 28, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  // Recomputed here, so a hand-written `status` cannot pass.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
});

test('the three deliverables are re-derived from the corpus rather than read back', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  const measurements = artifact.measurements;
  const declared = corpus.cases.reduce((sum, item) => ({
    documents: sum.documents + item.documents.length,
    entityCount: sum.entityCount + item.expect.entityCount,
    unifiedEntityCount: sum.unifiedEntityCount + item.expect.unifiedEntityCount,
    conflictCount: sum.conflictCount + item.expect.conflictCount,
    unresolvedMentionCount: sum.unresolvedMentionCount + item.expect.unresolvedMentionCount,
  }), { documents: 0, entityCount: 0, unifiedEntityCount: 0, conflictCount: 0, unresolvedMentionCount: 0 });
  assert.equal(measurements.caseCorpus, corpus.caseCorpusVersion);
  assert.equal(measurements.caseCorpusPath, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
  assert.equal(measurements.cases, corpus.cases.length);
  assert.equal(measurements.documents, declared.documents);
  assert.equal(measurements.entityCount, declared.entityCount);
  assert.equal(measurements.conflictCount, declared.conflictCount);
  assert.equal(measurements.unifiedEntityCount, declared.unifiedEntityCount);
  assert.equal(measurements.unresolvedMentionCount, declared.unresolvedMentionCount);
  // One case must actually unify an entity across files and one must actually
  // upgrade to a lawyer decision: a corpus of four easy cases would satisfy every
  // count above while measuring nothing this task was written for.
  assert.ok(measurements.unifiedEntityCount >= 1, '同实体统一代称必须在语料里被真的测到');
  assert.equal(measurements.conflictCount, 1);
  assert.equal(measurements.unresolvedMentionCount, 1);
  assert.ok(measurements.decidedCaseCount >= 1);
  assert.ok(measurements.decisionRefusalCodeCount >= 3, '决定的三类拒绝码都必须被真实触发');
  assert.ok(measurements.inputRefusalEntryCount >= 5);
  // One measurement per case, with the case's own document count.
  assert.equal(measurements.byCase.length, corpus.cases.length);
  for (const item of corpus.cases) {
    const measured = measurements.byCase.find((entry) => entry.caseId === item.caseId);
    assert.ok(measured, `${item.caseId} must be measured`);
    assert.equal(measured.documents, item.documents.length);
    assert.equal(measured.entityCount, item.expect.entityCount);
    assert.equal(measured.conflictCount, item.expect.conflictCount);
    assert.equal(measured.unresolvedMentionCount, item.expect.unresolvedMentionCount);
    assert.ok(measured.groupOutcomes.length >= 1);
  }
  // The four outcomes a group can have must all appear somewhere, or the group
  // vocabulary is a claim the corpus never exercises.
  const outcomes = new Set(measurements.byCase.flatMap((entry) => entry.groupOutcomes));
  for (const outcome of ['identity', 'single', 'split', 'conflict'])
    assert.ok(outcomes.has(outcome), `${outcome} 结局未被语料覆盖`);
});

test('every probe declares its own outcome, and the three deliverables each have one', async () => {
  const artifact = await load();
  assert.equal(artifact.probes.length, artifact.measurements.probeCount);
  assert.equal(artifact.measurements.probeMismatchCount, 0);
  const fingerprints = artifact.probes.map((probe) => probe.fingerprint);
  assert.equal(new Set(fingerprints).size, fingerprints.length, 'probe fingerprints must be unique');
  for (const probe of artifact.probes) {
    assert.match(probe.fingerprint, /^[0-9a-f]{16}$/);
    assert.equal(probe.ok, true, probe.id);
    assert.match(probe.kind, /[^\s]/, probe.id);
    assert.equal(typeof probe.resolved, 'boolean', probe.id);
  }
  // The three deliverables must each be pinned by a probe of their own, and the
  // three kinds must survive as a set: a probe renamed out of the set would
  // otherwise leave the claim untested while everything still looked green.
  const kinds = new Set(artifact.probes.map((probe) => probe.kind));
  for (const kind of ['交付要求', '决定校验', '归一化', '定义性条件'])
    assert.ok(kinds.has(kind), `${kind} 必须被探针覆盖`);
  assert.ok(artifact.probes.filter((probe) => probe.kind === '交付要求').length >= 3,
    '同实体统一代称、同名异人拆分、冲突升级为决定，三条交付要求各需一条探针');
  // The abstention is pinned by outcome, not by name: exactly the probe that ended
  // unresolved must carry the refusal code.
  const abstained = artifact.probes.filter((probe) => probe.resolved === false);
  assert.ok(abstained.length >= 1);
  for (const probe of abstained) assert.equal(probe.refusal, 'SENSITIVE_RESOLUTION_INCOMPLETE', probe.id);
  // And the decision probe must record what the decision produced.
  const decided = artifact.probes.filter((probe) => probe.afterResolved !== null);
  assert.ok(decided.length >= 1, '律师决定的效果必须被记录在产物里');
  for (const probe of decided) {
    assert.equal(probe.afterResolved, true, probe.id);
    assert.equal(probe.afterConflictCount, 0, probe.id);
  }
});

test('the evidence is bound to the current engine sources and to the corpus it measured', async () => {
  const artifact = await load();
  // The resolution layer delegates to the scanner, so the scanner's sources are
  // bound too: a rule change there moves what a name is anchored to.
  assert.ok(Object.keys(artifact.sourceSha256).length >= 24, 'every source the behaviour passes through must be bound');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_/]+\.py|tools\/sensitive\/sensitive_harness\.py|python-core\/tests\/test_sensitive_(resolution|source_binding)\.py)$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  assert.ok('python-core/desensitizer_core/sensitive/resolution.py' in artifact.sourceSha256);
  assert.equal(digest(await readFile(caseCorpusPath, 'utf8')),
    artifact.caseCorpusSha256['python-core/tests/fixtures/sensitive-case-corpus-v1.json']);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 5);
  // The two limitations a reader would otherwise mistake for bugs: why only a
  // resident ID anchors, and why an unanswered conflict is reported rather than
  // resolved.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('只有身份证')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('未决冲突')));
  // Work handed to the next boards must be named rather than left implicit.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.5')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('T05.6')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('P06')));
  // Evidence is measurements and hashes: no absolute path, no environment path, and
  // none of the synthetic identities the corpus carries.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  for (const item of corpus.cases)
    for (const document of item.documents)
      assert.equal(serialized.includes(document.text), false, `artifact leaked ${item.caseId} content`);
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
