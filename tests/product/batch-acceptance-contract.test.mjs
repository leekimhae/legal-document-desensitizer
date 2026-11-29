// The T06.4 evidence file, graded rather than trusted: every number in it is
// recomputed from the fixture, `status` is recomputed from the checks it carries,
// and the mutation table is required to be an *attribution* - each tampered
// engine names beforehand which checks must be the ones that catch it, and the
// ones that were named are required to have actually failed, with nothing else
// failing alongside them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_BATCH_MAX_BATCHES, SENSITIVE_BATCH_RECORD_KEYS, SENSITIVE_BATCH_VERSION,
  SENSITIVE_BATCH_JOURNAL_KEYS, sensitiveBatchMessages,
} from '../../desktop/shared/batch-contract.ts';
import { SENSITIVE_DECISIONS_VERSION } from '../../desktop/shared/decision-contract.ts';
import { SENSITIVE_REVIEW_VERSION, buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import {
  confirmBatch, encodeBatchJournal, newBatchJournal, planBatch, replayBatches,
} from '../../desktop/electron/review/batch-journal.ts';
import {
  encodeDecisionJournal, newDecisionJournal, replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import {
  batchActor, batchAt, batchDocuments, batchReceipt, batchRequests, batchSalt,
} from './fixtures/batch-case.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.4/batch-acceptance.json');
const documentsPath = join(root, 'tests/product/fixtures/batch-documents.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The five acts carried out again, in this process, from the fixture alone.
// Written against `batchRequests` rather than against the runner's own output,
// so the artifact's hashes are compared with a fresh reading of the case and not
// with the file they came from.
function carryOut() {
  const listing = buildSensitiveReviewList(batchReceipt());
  let decisions = newDecisionJournal(listing.resolutionVersion, batchSalt);
  let ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const steps = [];
  for (const request of batchRequests(listing.rows)) {
    const plan = planBatch(listing, decisions, ledger, request, batchSalt);
    const result = confirmBatch(listing, decisions, ledger, request, plan.scopeDigest,
      { actor: batchActor, at: batchAt }, batchSalt);
    decisions = result.decisions;
    ledger = result.batches;
    steps.push(result.applied);
  }
  return { listing, decisions, ledger, steps };
}

test('the T06.4 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.4');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false, 'this layer is not wired to IPC yet');
  assert.equal(artifact.batchVersion, SENSITIVE_BATCH_VERSION);
  assert.equal(artifact.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.equal(artifact.reviewVersion, SENSITIVE_REVIEW_VERSION);
  assert.ok(artifact.checks.length >= 48, 'every individual check must be carried');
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

test('the ledger, the trail and every measurement are re-derived from the fixture', async () => {
  const artifact = await load();
  const { listing, decisions, ledger, steps } = carryOut();
  const ledgerBytes = encodeBatchJournal(ledger);
  const trailBytes = encodeDecisionJournal(decisions);
  assert.equal(artifact.ledgerSha256, hash(ledgerBytes),
    'the committed ledger must be the one the case produces today');
  assert.equal(artifact.trailSha256, hash(trailBytes));

  const measured = artifact.measurements;
  const sum = (pick) => steps.reduce((total, step) => total + pick(step), 0);
  assert.equal(measured.rowCount, listing.rows.length);
  assert.equal(measured.documentCount, batchDocuments().length);
  assert.equal(measured.batchCount, ledger.records.length);
  assert.equal(measured.decisionRecordCount, decisions.records.length);
  assert.equal(measured.affectedTotal, sum((step) => step.affectedCount));
  assert.equal(measured.unchangedTotal, sum((step) => step.unchangedCount));
  assert.equal(measured.selectedTotal, sum((step) => step.selectedCount));
  assert.equal(measured.ledgerBytes, ledgerBytes.length);
  assert.equal(measured.trailBytes, trailBytes.length);
  assert.equal(measured.undecidedAfter, replayDecisions(decisions, listing, batchSalt).stats.undecidedCount);

  // Both implementations carried out the same acts on the same case, so the
  // engine's own numbers have to equal the ones re-derived here - and the act
  // really happened on this case rather than being measured on an empty one.
  for (const key of ['rowCount', 'documentCount', 'batchCount', 'decisionRecordCount',
    'affectedTotal', 'unchangedTotal', 'selectedTotal', 'ledgerBytes', 'trailBytes', 'undecidedAfter'])
    assert.equal(measured.engine[key], measured[key], `the engine disagreed about ${key}`);
  assert.deepEqual(measured.engine.batchesByKind, { merge: 1, replace: 4 });
  assert.deepEqual(measured.engine.methodsUsed, ['confirm', 'token']);
  assert.deepEqual(measured.engine.mergedGroups, [{ into: 'name-1', from: ['name-1', 'name-2'] }]);
  assert.equal(measured.affectedTotal, measured.rowCount, 'every occurrence was settled by an act');
  assert.equal(measured.selectedTotal, measured.affectedTotal + measured.unchangedTotal);
  // The distinction the whole board is about: a selector matched more than it
  // changed, so a preview that merged the two counts would have over-reported.
  assert.ok(measured.unchangedTotal > 0, 'the case is built so the two numbers differ');
  // And the merge is really one of the acts, not four replaces wearing its name.
  assert.equal(replayBatches(ledger, decisions).mergedGroups.length, 1);
});

test('the two languages answer the same bad inputs the same way', async () => {
  const artifact = await load();
  const { refusalAnswers, refusalInputs } = artifact.measurements;
  assert.equal(refusalInputs.length, 5);
  assert.deepEqual(refusalAnswers.engine, refusalAnswers.mainProcess,
    'the same five inputs must be refused by the same names on both sides');
  assert.equal(refusalAnswers.engine.length, 5);
  for (const code of refusalAnswers.engine) assert.ok(code in sensitiveBatchMessages, code);
  assert.equal(new Set(refusalAnswers.engine).size, 5, 'five inputs, five different names');
  assert.equal(refusalAnswers.engine.includes('SENSITIVE_BATCH_MERGE_INCOMPLETE'), true);
  // The names were really *produced* on both sides, which is a different claim
  // from the vocabulary being large enough to contain them.
  const producible = artifact.checks.find((check) => check.id === 'every-refusal-code-is-producible');
  assert.equal(producible.ok, true);
  assert.match(producible.detail, /reached 12 of 12/);
  assert.equal(artifact.checks
    .find((check) => check.id === 'both-languages-refuse-the-same-inputs-by-the-same-name').ok, true);
  assert.equal(artifact.checks
    .find((check) => check.id === 'the-two-languages-answer-the-same-bad-inputs-the-same-way').ok, true);
  // The five the two sides agreed on are a subset of the twelve the engine can
  // reach: the cross-language list is a sample of the vocabulary, not all of it.
  assert.equal(new Set(Object.keys(sensitiveBatchMessages)).size, 12);
});

test('the mutation table is an attribution rather than a body count', async () => {
  const artifact = await load();
  assert.ok(artifact.mutations.length >= 7, '每个可证伪方向都应有自己的变异');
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
    // invariant must not be counted as the probe working, and a check that was
    // named but stayed green is a claim the probe never actually tested - both
    // are mismatches, in opposite directions.
    assert.deepEqual([...mutation.caughtBy].sort(), [...mutation.expectedChecks].sort(),
      `${mutation.id}: 声明与实际失败集必须一致`);
    assert.deepEqual(mutation.unspent, [], `${mutation.id}: 声明的检查必须真的失败`);
    assert.equal(mutation.verdict, 'caught-as-declared');
  }
  // The two claims this board rests on have to be the ones that catch the
  // mutations aimed at them - otherwise "it was caught" would be caught by
  // something incidental.
  const caughtBy = (id) => artifact.mutations.find((mutation) => mutation.id === id).caughtBy;
  assert.ok(caughtBy('the-unchanged-rows-are-counted-as-changed')
    .includes('selected-and-affected-are-not-the-same-number'), 'matched 与改动必须由同一条检查抓住');
  assert.ok(caughtBy('a-batch-does-not-check-the-scope-it-was-shown')
    .includes('a-confirmation-whose-scope-moved-is-refused'), '范围移动必须由它自己的检查抓住');
  assert.ok(caughtBy('a-batch-that-changes-nothing-is-recorded')
    .includes('a-batch-that-changes-nothing-is-refused'), '无内容的批量必须由它自己的检查抓住');
  // A blast radius wider than the prediction is not evidence for the prediction:
  // the seven-check mutation is declared as seven rather than trimmed to the two
  // counts it is really about.
  assert.equal(caughtBy('the-unchanged-rows-are-counted-as-changed').length, 7);
  // And the engine must have been left exactly as it was found.
  for (const id of ['the-sweep-is-green-once-the-engine-is-restored',
    'every-mutation-restored-its-file-byte-for-byte', 'every-mutation-declares-why-it-exists'])
    assert.equal(artifact.checks.find((check) => check.id === id).ok, true, id);
});

test('the evidence is bound to the current engine, mirror, pins and fixture', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 14, '每份被测源码都要被绑定');
  for (const [path, value] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^[a-z][a-z0-9-]*\/(?!\/)[^\s]+$/, path);
    assert.doesNotMatch(path, /[A-Za-z]:[\\/]/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), value, `stale evidence for ${path}`);
  }
  // The pins and both implementations are bound, so a hand-edit of the checked-in
  // vocabulary cannot pass unnoticed either.
  for (const required of ['contracts/review/batch-v1.json', 'contracts/review/batch-journal-v1.json',
    'desktop/shared/batch-contract.ts', 'desktop/shared/review-matching.ts', 'desktop/electron/review/batch-journal.ts',
    'desktop/electron/review/decision-journal.ts',
    'python-core/desensitizer_core/sensitive/batch.py',
    'python-core/desensitizer_core/sensitive/decisions.py',
    'python-core/tests/test_sensitive_batch.py',
    'tools/review/batch_harness.py', 'tools/review/export-batch-contracts.mjs',
    'tests/product/fixtures/batch-case.mjs', 'tests/product/fixtures/batch-case-receipt.json',
    'tests/product/fixtures/batch-documents.json'])
    assert.ok(required in artifact.sourceSha256, `${required} must be bound`);
  // The grader binds the engine and the fixtures but never itself or its own
  // sibling: an evidence file that went stale whenever its reading was edited
  // would be bound to the wrong thing.
  for (const notBound of ['tests/product/batch-acceptance-contract.test.mjs',
    'tests/product/batch-contract.test.mjs'])
    assert.equal(notBound in artifact.sourceSha256, false, `${notBound} must not be bound`);
  const pin = JSON.parse(await readFile(join(root, 'contracts/review/batch-v1.json'), 'utf8'));
  assert.equal(pin.batchVersion, SENSITIVE_BATCH_VERSION);
  assert.deepEqual(pin.codes, Object.keys(sensitiveBatchMessages));
  assert.deepEqual(pin.kinds, ['merge', 'replace']);
  assert.deepEqual(pin.axes, ['entity', 'category', 'document', 'row', 'risk']);
  // The ledger's pin is a JSON Schema rather than a second copy of the contract:
  // it is what the renderer parses a ledger with, so the vocabulary appears as
  // `const` and the record keys as the schema's own `properties` - and both are
  // required to be closed, because a ledger carrying a field nobody declared is
  // a ledger this layer must not read.
  const journalPin = JSON.parse(await readFile(join(root, 'contracts/review/batch-journal-v1.json'), 'utf8'));
  assert.equal(journalPin.properties.batchVersion.const, SENSITIVE_BATCH_VERSION);
  assert.equal(journalPin.additionalProperties, false);
  assert.deepEqual(journalPin.required, [...SENSITIVE_BATCH_JOURNAL_KEYS]);
  assert.equal(journalPin.properties.records.maxItems, SENSITIVE_BATCH_MAX_BATCHES);
  const recordPin = journalPin.properties.records.items;
  assert.equal(recordPin.additionalProperties, false);
  assert.deepEqual(Object.keys(recordPin.properties).sort(), [...SENSITIVE_BATCH_RECORD_KEYS].sort());
  assert.deepEqual(recordPin.required, [...SENSITIVE_BATCH_RECORD_KEYS]);
  assert.equal(recordPin.properties.affectedCount.minimum, 1,
    'a recorded batch always changed something');
});

test('the artifact records its limitations and no case content', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 9);
  // The limitations a reader would otherwise mistake for defects: why the salt is
  // not in the ledger, what the shared layer deliberately cannot check, and what
  // verifying a value binding would still require.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('IPC')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('盐')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('哈希')));
  // Work handed to the next boards must be named rather than left implicit.
  for (const token of ['T06.5', 'T06.6', 'P06'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  // Evidence is measurements and hashes: no absolute path, no environment path,
  // and none of the synthetic case's own text.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  const documents = JSON.parse(await readFile(documentsPath, 'utf8'));
  const values = new Set(buildSensitiveReviewList(batchReceipt()).rows.map((row) => row.text));
  for (const document of documents) {
    if (document.text.length < 32) continue;
    assert.equal(serialized.includes(document.text), false, `artifact leaked ${document.documentId}`);
  }
  for (const value of values) assert.equal(serialized.includes(value), false, `artifact leaked ${value}`);
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
