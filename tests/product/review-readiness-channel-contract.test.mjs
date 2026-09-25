import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { CASE_WIRED_ACTIONS, caseErrorCodeSchema, caseErrorMessages,
  caseRequestSchema, caseResponseSchema,
  matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { sensitiveRegionCodeSchema } from '../../desktop/shared/region-contract.ts';

test('image storage refusals belong to the case channel, not the Python region engine', () => {
  for (const code of ['SENSITIVE_REGION_OUTPUT_INVALID',
    'SENSITIVE_REGION_MANIFEST_TAMPERED']) {
    assert.equal(caseErrorCodeSchema.safeParse(code).success, true);
    assert.equal(sensitiveRegionCodeSchema.safeParse(code).success, false);
    assert.ok(caseErrorMessages[code].length > 0);
  }
});

test('read-only review.readiness has a strict request and paired response', () => {
  assert.ok(CASE_WIRED_ACTIONS.includes('review.readiness'));
  const request = { protocolVersion: 1, requestId: randomUUID(),
    action: 'review.readiness', workspaceId: randomUUID(), expectedPreviewDigest: null };
  assert.equal(caseRequestSchema.safeParse(request).success, true);
  assert.equal(caseRequestSchema.safeParse({ ...request, clientToken: randomUUID() }).success, false);
  const result = { ready: false, contextDigest: 'a'.repeat(64),
    previewDigest: 'b'.repeat(64), renderDigest: null,
    blockers: ['PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED'] };
  const response = { protocolVersion: 1, requestId: request.requestId,
    ok: true, result };
  assert.equal(caseResponseSchema.safeParse(response).success, true);
  assert.equal(matchesCaseResponse(request, response), true);
  assert.equal(matchesCaseResponse(request, { ...response, result: { ...result, ready: true } }), false);
});
