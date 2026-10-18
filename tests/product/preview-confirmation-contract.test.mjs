import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { caseRequestSchema, matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { verifyPreviewWitnessRecord } from '../../desktop/electron/case/case-controller.ts';
import { buildContainer, bytesDigest, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { buildRow, settleRow } from '../../desktop/electron/case/idempotency-ledger.ts';
import { canonicalDecision } from '../../desktop/electron/review/decision-journal.ts';

const DIGEST = 'a'.repeat(64);
const request = { protocolVersion: 1, requestId: randomUUID(), workspaceId: 'case-1',
  action: 'review.confirm-preview', expectedPreviewDigest: DIGEST, clientToken: randomUUID() };

function confirmationFixture(seq = 1, previewDigest = DIGEST) {
  const operationId = randomUUID();
  const witness = { previewDigest, contextDigest: 'b'.repeat(64), renderDigest: 'c'.repeat(64) };
  const stableDigest = createHash('sha256').update(canonicalDecision(witness)).digest('hex');
  const container = buildContainer({ action: 'review.confirm-preview', operationId,
    requestDigest: DIGEST, inputDigest: DIGEST, preStateDigest: null,
    resultPayload: witness, stableDigest, payload: witness });
  const bytes = containerBytes(container);
  const pending = buildRow({ schemaVersion: 2, seq, token: randomUUID(), workspaceId: 'case-1',
    action: 'review.confirm-preview', operationId, requestDigest: DIGEST, inputDigest: DIGEST,
    preStateDigest: null, preStateBytes: null, commitKind: 'replace',
    intendedWriteBytes: bytes.length, intendedWriteDigest: bytesDigest(bytes), acceptedResult: {},
    state: 'pending', artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
    requestId: randomUUID(), startedAt: '2026-10-18T00:00:00.000Z', settledAt: null });
  const settled = settleRow(pending, 'committed', seq + 1, { kind: 'bytes', bytes });
  return { witness, stored: { kind: 'ok', container }, pending, settled, rows: [pending, settled] };
}

function replaceStored(fixture, overrides) {
  fixture.stored.container = buildContainer({ ...fixture.stored.container, ...overrides });
}

function replaceSettled(fixture, overrides) {
  fixture.rows[1] = buildRow({ ...fixture.settled, ...overrides });
}

test('lawyer preview confirmation is an explicit, tokened case write', () => {
  const parsed = caseRequestSchema.safeParse(request);
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  assert.equal(caseRequestSchema.safeParse({ ...request, expectedPreviewDigest: null }).success, false);
  assert.equal(caseRequestSchema.safeParse({ ...request, extra: DIGEST }).success, false);
});

test('confirmation response is bound to the digest the lawyer saw', () => {
  const response = { protocolVersion: 1, requestId: request.requestId, ok: true,
    result: { previewDigest: DIGEST, contextDigest: DIGEST, renderDigest: DIGEST } };
  assert.equal(matchesCaseResponse(request, response), true);
  assert.equal(matchesCaseResponse(request, { ...response,
    result: { ...response.result, previewDigest: 'b'.repeat(64) } }), false);
});

test('confirmation requires its exact committed ledger side after restart', () => {
  const { witness, stored, rows } = confirmationFixture();
  assert.deepEqual(verifyPreviewWitnessRecord(stored, rows, 'case-1'), witness);
  assert.throws(() => verifyPreviewWitnessRecord({ kind: 'none' }, rows, 'case-1'),
    { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' });
  assert.throws(() => verifyPreviewWitnessRecord(stored, [], 'case-1'),
    { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' });
  assert.throws(() => verifyPreviewWitnessRecord({ kind: 'none' }, [], 'case-1'),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers.includes('PREVIEW_NOT_CONFIRMED'));
});

test('confirmation uses the latest committed witness rather than an older successful record', () => {
  const older = confirmationFixture();
  const latest = confirmationFixture(3, 'd'.repeat(64));
  const rows = [...older.rows, ...latest.rows];
  assert.deepEqual(verifyPreviewWitnessRecord(latest.stored, rows, 'case-1'), latest.witness);
  assert.throws(() => verifyPreviewWitnessRecord(older.stored, rows, 'case-1'),
    { code: 'IDEMPOTENCY_LEDGER_INVALID' });
});

for (const state of ['pending', 'abandoned']) {
  test(`latest ${state} confirmation cannot fall back to the earlier committed witness`, () => {
    const older = confirmationFixture();
    const latest = confirmationFixture(3, 'd'.repeat(64));
    const rows = [...older.rows, latest.pending];
    if (state === 'abandoned') rows.push(settleRow(latest.pending, 'abandoned', 4, { kind: 'absent' }));
    assert.throws(() => verifyPreviewWitnessRecord(older.stored, rows, 'case-1'),
      { code: 'IDEMPOTENCY_LEDGER_INVALID' });
  });
}

const invalidLedgerCases = [
  ['container action differs', (fixture) => replaceStored(fixture, { action: 'review.preview' })],
  ['container operation differs', (fixture) => replaceStored(fixture, { operationId: randomUUID() })],
  ['ledger operation differs', (fixture) => replaceSettled(fixture, { operationId: randomUUID() })],
  ['folded settlement sequence differs', (fixture) => {
    // foldLedger keys settlements by operation, so a later terminal row for
    // another action must not stand in for the matching confirmation row.
    fixture.rows.push(buildRow({ ...fixture.settled, seq: 3, action: 'review.preview', state: 'abandoned' }));
  }],
];
for (const [name, tamper] of invalidLedgerCases) {
  test(`confirmation rejects invalid ledger binding: ${name}`, () => {
    const fixture = confirmationFixture();
    tamper(fixture);
    assert.throws(() => verifyPreviewWitnessRecord(fixture.stored, fixture.rows, 'case-1'),
      { code: 'IDEMPOTENCY_LEDGER_INVALID' });
  });
}

for (const [name, overrides] of [
  ['another action', { action: 'review.preview' }],
  ['another workspace', { workspaceId: 'case-2' }],
]) {
  test(`confirmation does not borrow ledger rows for ${name}`, () => {
    const { stored, rows } = confirmationFixture();
    const unrelated = rows.map((row) => buildRow({ ...row, ...overrides }));
    assert.throws(() => verifyPreviewWitnessRecord(stored, unrelated, 'case-1'),
      { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' });
  });
}

const divergentCases = [
  ['missing render digest', (fixture) => replaceStored(fixture, {
    payload: { previewDigest: DIGEST, contextDigest: 'b'.repeat(64) } })],
  ['malformed preview digest', (fixture) => replaceStored(fixture, {
    payload: { ...fixture.witness, previewDigest: 'not-a-digest' } })],
  ['extra witness field', (fixture) => replaceStored(fixture, {
    payload: { ...fixture.witness, confirmed: true } })],
  ['changed stored preview digest', (fixture) => replaceStored(fixture, {
    payload: { ...fixture.witness, previewDigest: 'd'.repeat(64) } })],
  ['missing stable digest', (fixture) => replaceSettled(fixture, { stableDigest: null })],
  ['changed stable digest', (fixture) => replaceSettled(fixture, { stableDigest: 'd'.repeat(64) })],
  ['changed ledger result payload', (fixture) => replaceSettled(fixture, {
    resultPayload: { ...fixture.witness, renderDigest: 'd'.repeat(64) } })],
  ['missing ledger result payload', (fixture) => replaceSettled(fixture, { resultPayload: {} })],
  ['ledger payload and stable digest changed together', (fixture) => {
    const resultPayload = { ...fixture.witness, contextDigest: 'd'.repeat(64) };
    replaceSettled(fixture, { resultPayload,
      stableDigest: createHash('sha256').update(canonicalDecision(resultPayload)).digest('hex') });
  }],
];
for (const [name, tamper] of divergentCases) {
  test(`confirmation rejects divergent witness evidence: ${name}`, () => {
    const fixture = confirmationFixture();
    tamper(fixture);
    assert.throws(() => verifyPreviewWitnessRecord(fixture.stored, fixture.rows, 'case-1'),
      { code: 'IDEMPOTENCY_DIVERGENCE' });
  });
}
