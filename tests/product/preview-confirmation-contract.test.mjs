import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { caseRequestSchema, matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { verifyPreviewWitnessRecord } from '../../desktop/electron/case/case-controller.ts';
import { canonicalDecision } from '../../desktop/electron/review/decision-journal.ts';

const DIGEST = 'a'.repeat(64);
const request = { protocolVersion: 1, requestId: randomUUID(), workspaceId: 'case-1',
  action: 'review.confirm-preview', expectedPreviewDigest: DIGEST, clientToken: randomUUID() };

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
  const operationId = randomUUID();
  const witness = { previewDigest: DIGEST, contextDigest: 'b'.repeat(64),
    renderDigest: 'c'.repeat(64) };
  const stableDigest = createHash('sha256').update(canonicalDecision(witness)).digest('hex');
  const settled = { seq: 2, workspaceId: 'case-1', action: 'review.confirm-preview',
    operationId, token: randomUUID(), state: 'committed', stableDigest,
    resultPayload: witness };
  const stored = { kind: 'ok', container: { action: 'review.confirm-preview',
    operationId, payload: witness } };
  assert.deepEqual(verifyPreviewWitnessRecord(stored, [settled], 'case-1'), witness);
  assert.throws(() => verifyPreviewWitnessRecord({ kind: 'none' }, [settled], 'case-1'),
    (error) => error.code === 'IDEMPOTENCY_RESULT_UNAVAILABLE');
  assert.throws(() => verifyPreviewWitnessRecord(stored, [], 'case-1'),
    (error) => error.code === 'IDEMPOTENCY_RESULT_UNAVAILABLE');
  assert.throws(() => verifyPreviewWitnessRecord({ kind: 'none' }, [], 'case-1'),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers.includes('PREVIEW_NOT_CONFIRMED'));
  assert.throws(() => verifyPreviewWitnessRecord({ ...stored,
    container: { ...stored.container, operationId: randomUUID() } }, [settled], 'case-1'),
  (error) => error.code === 'IDEMPOTENCY_LEDGER_INVALID');
  assert.throws(() => verifyPreviewWitnessRecord({ ...stored,
    container: { ...stored.container, payload: { ...witness, previewDigest: 'd'.repeat(64) } } },
  [settled], 'case-1'), (error) => error.code === 'IDEMPOTENCY_DIVERGENCE');
});
