// The T06.3 evidence file, graded rather than trusted: every number in it is
// recomputed from the fixture, `status` is recomputed from the checks it carries,
// and the mutation table is required to be an *attribution* - each tampered
// engine names beforehand which checks must be the ones that catch it, and the
// ones that were named are required to have actually failed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SENSITIVE_DECISIONS_VERSION, sensitiveDecisionMessages } from '../../desktop/shared/decision-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import {
  appendDecision, applyDecisions, encodeDecisionJournal, newDecisionJournal, replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import {
  decisionActor, decisionAt, decisionDocuments, decisionLater, decisionPlan, decisionReceipt, decisionSalt,
} from './fixtures/decision-case.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.3/decision-acceptance.json');
const documentsPath = join(root, 'tests/product/fixtures/decision-documents.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');

// The plan carried out again, in this process, from the fixture alone.  Written
// against `decisionPlan` rather than against the runner's own output, so the
// artifact's hash is compared with a fresh reading of the case and not with the
// file it came from.
function carryOut() {
  const listing = buildSensitiveReviewList(decisionReceipt());
  let journal = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  for (const action of decisionPlan(listing.rows)) {
    if (action.kind === 'undo') {
      const standing = replayDecisions(journal, listing, decisionSalt).entries
        .find((entry) => entry.rowId === action.rowId);
      journal = appendDecision(journal, listing, decisionSalt,
        { rowId: action.rowId, kind: 'revoke', actor: decisionActor, at: decisionLater, revokes: standing.seq });
    } else journal = appendDecision(journal, listing, decisionSalt, { rowId: action.rowId,
      kind: action.kind, actor: decisionActor, at: decisionAt, token: action.token ?? null });
  }
  return { journal, listing };
}

test('the T06.3 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.3');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.ok(artifact.checks.length >= 40, 'every individual check must be carried');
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

test('the trail and every measurement are re-derived from the fixture rather than read back', async () => {
  const artifact = await load();
  const { journal, listing } = carryOut();
  const bytes = encodeDecisionJournal(journal);
  assert.equal(artifact.trailSha256, createHash('sha256').update(bytes).digest('hex'),
    'the committed trail must be the one the case produces today');
  const view = replayDecisions(journal, listing, decisionSalt);
  const applied = applyDecisions(decisionDocuments(), listing, journal, decisionSalt);
  const measured = artifact.measurements;
  assert.equal(measured.rowCount, listing.rows.length);
  assert.equal(measured.recordCount, journal.records.length);
  assert.equal(measured.journalBytes, bytes.length);
  assert.equal(measured.documentCount, decisionDocuments().length);
  assert.equal(measured.entityCount, new Set(listing.rows.map((row) => row.entityId)).size);
  assert.equal(measured.undecidedCount, view.stats.undecidedCount);
  assert.equal(measured.keptCount, view.stats.keptCount);
  assert.deepEqual(measured.byKind, view.stats.byKind);
  assert.equal(measured.untouchedCount, applied.stats.untouchedCount);
  assert.equal(measured.substitutedCount, applied.stats.substitutedCount);
  assert.equal(measured.engine.rowCount, measured.rowCount);
  assert.equal(measured.engine.recordCount, measured.recordCount, 'the two implementations carried out the same plan');
  assert.equal(measured.engine.journalBytes, measured.journalBytes);
  // The four acts really happened on this case: a plan that skipped one of them
  // would satisfy every equality above while measuring nothing this task is about.
  for (const kind of ['confirm', 'keep', 'edit', 'revoke'])
    assert.ok(journal.records.some((record) => record.kind === kind), `${kind} must have been taken`);
  assert.ok(view.stats.undecidedCount > 0, 'and a withdrawal must have left a row waiting');
  assert.ok(applied.stats.substitutedCount > 0, 'and something must really have been replaced');
  // kept and undecided are two answers that look the same in the draft: the
  // identity that tells them apart is carried in the artifact as its own number.
  assert.equal(measured.untouchedCount, measured.keptCount + measured.undecidedCount);
});

test('the two languages answer the same bad inputs the same way', async () => {
  const artifact = await load();
  const { refusalAnswers, refusalInputs } = artifact.measurements;
  assert.equal(refusalInputs.length, 5);
  assert.deepEqual(refusalAnswers.engine, refusalAnswers.mainProcess,
    'the same five inputs must be refused by the same names on both sides');
  assert.equal(refusalAnswers.engine.length, 5);
  for (const code of refusalAnswers.engine) assert.ok(code in sensitiveDecisionMessages, code);
  assert.equal(new Set(refusalAnswers.engine).size, 5, 'five inputs, five different names');
  // The names were really *produced* on both sides, which is a different claim
  // from the vocabulary being large enough to contain them.
  assert.equal(artifact.checks.find((check) => check.id === 'every-refusal-code-is-producible').ok, true);
  assert.equal(artifact.checks
    .find((check) => check.id === 'both-languages-refuse-the-same-inputs-by-the-same-name').ok, true);
  // The five the two sides agreed on are a subset of the nine the engine can
  // reach: the cross-language list is a sample of the vocabulary, not all of it.
  const producible = artifact.checks.find((check) => check.id === 'every-refusal-code-is-producible');
  assert.match(producible.detail, /reached 9 of 9/);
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
  // The headline invariant has to be the one that catches the withdrawal
  // mutations - otherwise "it was caught" would be caught by something incidental.
  for (const id of ['the-fold-lets-a-withdrawn-decision-stand'])
    assert.ok(artifact.mutations.find((mutation) => mutation.id === id).caughtBy
      .includes('a-withdrawn-row-is-undecided-and-nothing-comes-back-to-life'), id);
  // And the engine must have been left exactly as it was found.
  for (const id of ['the-sweep-is-green-once-the-engine-is-restored'])
    assert.equal(artifact.checks.find((check) => check.id === id).ok, true, id);
});

test('the evidence is bound to the current engine, mirror, pins and fixture', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 12, '每份被测源码都要被绑定');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^[a-z][a-z0-9-]*\/(?!\/)[^\s]+$/, path);
    assert.doesNotMatch(path, /[A-Za-z]:[\\/]/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  // The pin and both implementations are bound, so a hand-edit of the checked-in
  // vocabulary cannot pass unnoticed either.
  for (const required of ['contracts/review/decision-v1.json', 'contracts/review/decision-journal-v1.json',
    'desktop/shared/decision-contract.ts', 'desktop/shared/review-matching.ts', 'desktop/electron/review/decision-journal.ts',
    'desktop/electron/review/decision-journal-store.ts',
    'python-core/desensitizer_core/sensitive/decisions.py', 'tools/review/decision_harness.py',
    'tests/product/fixtures/decision-documents.json'])
    assert.ok(required in artifact.sourceSha256, `${required} must be bound`);
  const pin = JSON.parse(await readFile(join(root, 'contracts/review/decision-v1.json'), 'utf8'));
  assert.equal(pin.decisionsVersion, SENSITIVE_DECISIONS_VERSION);
  assert.deepEqual(pin.codes, Object.keys(sensitiveDecisionMessages));
  // The vocabulary in the checked-in document must be exactly the codes the
  // engine proved producible, so the pin cannot outlive the implementation.
  const producible = artifact.checks.find((check) => check.id === 'every-refusal-code-is-producible');
  assert.equal(producible.ok, true);
  assert.match(producible.detail, /reached 9 of 9/);
});

test('the artifact records its limitations and no case content', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6);
  // The limitations a reader would otherwise mistake for defects: why the salt is
  // not in the trail, and what the shared layer deliberately cannot check.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('IPC')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('盐')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('哈希')));
  // Work handed to the next boards must be named rather than left implicit.
  for (const token of ['T06.4', 'P06']) assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  // Evidence is measurements and hashes: no absolute path, no environment path,
  // and none of the synthetic case's own text.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  const documents = JSON.parse(await readFile(documentsPath, 'utf8'));
  for (const document of documents) {
    if (document.text.length < 32) continue;
    assert.equal(serialized.includes(document.text), false, `artifact leaked ${document.documentId}`);
  }
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
