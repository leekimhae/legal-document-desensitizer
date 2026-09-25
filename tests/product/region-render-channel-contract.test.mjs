import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { CASE_WIRED_ACTIONS, caseRequestSchema, caseErrorCodeSchema } from '../../desktop/shared/case-contract.ts';

test('WB-03 final plan, safe render and verified page actions have a closed request surface', () => {
  const base = { protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID() };
  for (const action of ['region.final-plan', 'region.page'])
    assert.ok(CASE_WIRED_ACTIONS.includes(action), action);
  assert.equal(caseRequestSchema.safeParse({ ...base, action: 'region.final-plan' }).success, true);
  assert.equal(caseRequestSchema.safeParse({ ...base, action: 'region.final-plan', path: 'C:/private' }).success, false);
  const page = { ...base, action: 'region.page', renderDigest: 'a'.repeat(64),
    documentId: 'm1', page: 1 };
  assert.equal(caseRequestSchema.safeParse(page).success, true);
  assert.equal(caseRequestSchema.safeParse({ ...page, path: 'C:/private' }).success, false);
  for (const code of ['SENSITIVE_REGION_OUTPUT_INVALID', 'SENSITIVE_REGION_MANIFEST_TAMPERED'])
    assert.equal(caseErrorCodeSchema.safeParse(code).success, true);
});
