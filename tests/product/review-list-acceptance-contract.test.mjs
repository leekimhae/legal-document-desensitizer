// The T06.1 evidence file, graded rather than trusted: every number in it is
// recomputed from the case corpus and the bound sources, `status` is recomputed
// from the checks it carries, and the mutation table is required to be an
// *attribution* - each tampered engine names beforehand which invariant must be
// the one that catches it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SENSITIVE_REVIEW_PENDING_RISKS, SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.1/findings-list-acceptance.json');
const caseCorpusPath = join(root, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
const pinPath = join(root, 'contracts/review/findings-list-v1.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
// The harness carries three probe cases of its own beside the shared corpus.
const PROBE_CASES = 3;

test('the T06.1 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.1');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.reviewVersion, SENSITIVE_REVIEW_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.ok(artifact.checks.length >= 30, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
    assert.equal(check.detail.includes('\n'), false, `${check.id} must be one line`);
  }
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
});

test('the deliverable is re-derived from the corpus rather than read back', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  const { measurements } = artifact;
  assert.equal(measurements.caseCorpus, corpus.caseCorpusVersion);
  assert.equal(measurements.caseCorpusPath, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
  // One measurement per case, four of them the shared corpus in its own order and
  // the rest the harness's probes - which is what makes the levels the corpus does
  // not carry measurable at all.
  assert.equal(measurements.byCase.length, corpus.cases.length + PROBE_CASES);
  assert.deepEqual(measurements.byCase.slice(0, corpus.cases.length).map((entry) => entry.caseId),
    corpus.cases.map((entry) => entry.caseId));
  let rows = 0, pendingDecision = 0;
  for (const item of corpus.cases) {
    const measured = measurements.byCase.find((entry) => entry.caseId === item.caseId);
    assert.ok(measured, `${item.caseId} must be measured`);
    assert.equal(measured.documents, item.documents.length);
    assert.equal(measured.resolved, item.expect.resolved);
    // The layer's "needs a decision" count and the receipt's own unresolved count
    // are the same number, recomputed here from the corpus declaration.
    assert.equal(measured.riskCounts['pending-decision'] ?? 0, item.expect.unresolvedMentionCount);
    // The corpus's `entities` list is a partial declaration - it names the
    // interesting entities, not all of them - so the mention total it implies is a
    // lower bound on the row count, and the exact equality is checked through the
    // level counts below rather than through a number the corpus does not state.
    const mentions = item.expect.entities.reduce((sum, entity) => sum + entity.mentionCount, 0);
    assert.ok(measured.rows >= mentions + item.expect.unresolvedMentionCount, item.caseId);
    for (const categoryId of new Set(item.expect.entities.map((entity) => entity.categoryId)))
      assert.ok(measured.categories.includes(categoryId), `${item.caseId} 缺少类别 ${categoryId}`);
    rows += measured.rows;
    pendingDecision += item.expect.unresolvedMentionCount;
  }
  assert.equal(measurements.rows, measurements.byCase.reduce((sum, entry) => sum + entry.rows, 0));
  // The "needs a decision" total is re-derived two ways: summed per case from the
  // measurements, and bounded below by the corpus's own declared total - the two
  // agree because the probes add one such row of their own.
  const measuredPending = measurements.byCase
    .reduce((sum, entry) => sum + (entry.riskCounts['pending-decision'] ?? 0), 0);
  assert.equal(measurements.pendingDecisionRows, measuredPending);
  assert.ok(measurements.pendingDecisionRows >= pendingDecision && pendingDecision > 0);
  // The probes are the point of the sweep: without them the corpus carries no
  // demoted candidate at all.
  assert.ok(measurements.byCase.length - corpus.cases.length === PROBE_CASES);
  assert.ok(measurements.pendingRows >= pendingDecision);
  assert.ok(measurements.rows > 0 && rows > 0);
  // The two implementations were compared on every selector the sweep enumerates,
  // in both directions, and the enumeration itself was required to agree.
  assert.ok(measurements.comparedSelectors > 100);
  assert.equal(measurements.comparedSelectors, measurements.selectorSweeps);
  assert.equal(measurements.comparedViews, measurements.comparedSelectors);
  assert.equal(measurements.listMismatchCount, 0);
  assert.equal(measurements.viewMismatchCount, 0);
  assert.equal(measurements.refusalMismatchCount, 0);
});

test('every awaiting level is covered, and the refusal vocabulary is producible in both languages', async () => {
  const artifact = await load();
  // The three levels must have been exercised: a sweep over a corpus of cleared
  // cases would satisfy every count above while measuring nothing this task is
  // about.
  for (const level of SENSITIVE_REVIEW_PENDING_RISKS)
    assert.ok(artifact.measurements.byCase.some((entry) => (entry.riskCounts[level] ?? 0) > 0),
      `${level} 必须在某个案件里真的出现过`);
  assert.ok(artifact.measurements.byCase.some((entry) => entry.riskCounts.verified > 0));
  const refusals = artifact.refusals;
  assert.deepEqual(Object.keys(refusals).sort(),
    ['empty-axis', 'unknown-axis', 'unknown-document', 'unusable-input']);
  assert.equal(refusals['unknown-document'], 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
  assert.equal(refusals['empty-axis'], 'SENSITIVE_REVIEW_FILTER_INVALID');
  assert.equal(refusals['unknown-axis'], 'SENSITIVE_REVIEW_FILTER_INVALID');
  assert.equal(refusals['unusable-input'], 'SENSITIVE_REVIEW_INPUT_INVALID');
});

test('the mutation table is an attribution rather than a body count', async () => {
  const artifact = await load();
  assert.ok(artifact.mutations.length >= 8, '每个可证伪方向都应有自己的变异');
  const ids = artifact.mutations.map((mutation) => mutation.id);
  assert.equal(new Set(ids).size, ids.length);
  const controls = artifact.mutations.filter((mutation) => mutation.control);
  assert.equal(controls.length, 1, '需要一个对照组来证明探针不是「总是失败」');
  for (const mutation of artifact.mutations) {
    assert.match(mutation.intent, /[^\s]/, mutation.id);
    assert.equal(mutation.anchorsUnique, true, `${mutation.id} 的锚点必须唯一`);
    if (mutation.control) {
      assert.equal(mutation.ok, true, mutation.id);
      assert.deepEqual(mutation.caughtBy, [], '对照组不应触发任何失败');
      continue;
    }
    assert.equal(mutation.ok, true, mutation.id);
    assert.ok(mutation.expectedChecks.length > 0, `${mutation.id} 必须事先声明会被哪条检查抓住`);
    assert.ok(mutation.caughtBy.length > 0, `${mutation.id} 必须被某条检查抓住`);
    // Caught *where it was predicted*: a mutation that broke an unrelated
    // invariant must not be counted as the probe working.
    for (const caught of mutation.caughtBy)
      assert.ok(mutation.expectedChecks.includes(caught), `${mutation.id} 被 ${caught} 意外抓住`);
    for (const caught of mutation.caughtBy) assert.match(caught, /^sweep-/);
  }
  // The headline invariant has to be the one that catches the two mutations that
  // hide awaiting rows - otherwise "it was caught" would be caught by something
  // incidental.
  for (const id of ['visible-is-matches-only', 'counts-are-hardcoded-to-look-harmless'])
    assert.ok(artifact.mutations.find((mutation) => mutation.id === id).caughtBy
      .includes('sweep-no-awaiting-row-is-hidden'), id);
  // And the engine must have been left exactly as it was found.
  const restored = artifact.checks.find((check) => check.id === 'the-tampered-engine-is-restored-byte-for-byte');
  assert.equal(restored.ok, true);
  assert.equal(artifact.checks.find((check) => check.id === 'the-restored-engine-is-green-again').ok, true);
});

test('the evidence is bound to the current engine, mirror, pin and harness', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 10, '每份被测源码都要被绑定');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^(python-core\/(desensitizer_core\/sensitive\/[a-z_]+\.py|tests\/test_sensitive_(review|source_binding)\.py)|desktop\/shared\/(review|sensitive)-contract\.ts|contracts\/review\/findings-list-v1\.json|tools\/review\/[a-z_-]+\.(py|mjs)|desktop\/shared\/source-binding\.ts|tests\/product\/source-binding\.test\.mjs)$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  // The pin and both implementations are bound, so a hand-edit of the checked-in
  // vocabulary cannot pass unnoticed either.
  assert.ok('contracts/review/findings-list-v1.json' in artifact.sourceSha256);
  assert.ok('desktop/shared/review-contract.ts' in artifact.sourceSha256);
  assert.ok('python-core/desensitizer_core/sensitive/review.py' in artifact.sourceSha256);
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.deepEqual(pin.pendingRisks, [...SENSITIVE_REVIEW_PENDING_RISKS]);
  assert.equal(pin.reviewVersion, SENSITIVE_REVIEW_VERSION);
  // The vocabulary in the checked-in document must be exactly the codes the
  // artefact proved producible, so the pin cannot outlive the implementation.
  const proven = new Set(Object.values(artifact.refusals));
  for (const code of pin.codes) assert.ok(proven.has(code), `${code} 在产物里没有被真实触发过`);
  assert.equal(pin.codes.length, proven.size);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 5);
  // The limitations a reader would otherwise mistake for defects: why the visible
  // list can be longer than the match count, and why an unknown target is refused
  // instead of answered with an empty list.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('命中 ∪ 待确认')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('空清单')));
  // Work handed to the next boards must be named rather than left implicit, and
  // the IPC gap must be stated rather than glossed over.
  for (const token of ['T06.2', 'T06.3', 'T06.4', 'P06', 'artifacts/T05.4/'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  assert.ok(artifact.knownLimitations.some((note) => note.includes('IPC')));
  // Evidence is measurements and hashes: no absolute path, no environment path,
  // and none of the synthetic values the corpus carries.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  const needles = [];
  for (const item of corpus.cases)
    for (const document of item.documents) needles.push(document.text);
  for (const text of needles) {
    // `Buffer.from(<non-hex>, 'hex')` yields an empty buffer, and an empty buffer
    // is a substring of everything - so only needles long enough to be a real
    // leak are searched for.
    if (text.length < 32) continue;
    assert.equal(serialized.includes(text), false, 'artifact leaked corpus content');
  }
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
