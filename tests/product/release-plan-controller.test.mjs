import assert from 'node:assert/strict';
import test from 'node:test';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES } from '../../desktop/shared/atomic-release-contract.ts';
import { releasePlanViewSchema } from '../../desktop/shared/release-actions-contract.ts';
import { blockedPlanFromReadiness, candidateBudget, createReleasePlanController }
  from '../../desktop/electron/release/release-plan-controller.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const DIGEST = 'a'.repeat(64);
const CASE = 'case-2026-001';
const request = { protocolVersion: 1, requestId: ID, action: 'release.plan', workspaceId: CASE };
const ready = { ready: true, contextDigest: DIGEST, previewDigest: DIGEST,
  renderDigest: DIGEST, blockers: [] };

test('a current recomputation cannot stand in for lawyer preview confirmation', () => {
  const plan = blockedPlanFromReadiness(ready);
  assert.deepEqual(plan, { publishable: false, releaseId: null, planDigest: null,
    provenance: null, blockers: ['PREVIEW_NOT_CONFIRMED'] });
  assert.ok(releasePlanViewSchema.safeParse(plan).success);
});

test('the read-only controller asks the case controller for fresh disk readiness', async () => {
  const seen = [];
  const alive = () => true;
  const caseController = { async handle(raw, callback) {
    seen.push({ raw, callback });
    return { protocolVersion: 1, requestId: raw.requestId, ok: true,
      result: { ...ready, ready: false, blockers: ['UNDECIDED', 'IMAGE_STALE'] } };
  } };
  const response = await createReleasePlanController(caseController).plan(request, alive);
  assert.equal(response.ok, true);
  assert.deepEqual(response.result.blockers,
    ['UNDECIDED', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_STALE']);
  assert.equal(response.result.releaseId, null);
  assert.equal(response.result.planDigest, null);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].raw.action, 'review.readiness');
  assert.equal(seen[0].raw.workspaceId, CASE);
  assert.equal(seen[0].raw.expectedPreviewDigest, null);
  assert.notEqual(seen[0].raw.requestId, ID);
  assert.equal(seen[0].callback, alive);
});

test('a disk readiness refusal stays named, and a caller cannot add approval fields', async () => {
  const caseController = { async handle(raw) {
    return { protocolVersion: 1, requestId: raw.requestId, ok: false,
      error: { code: 'SENSITIVE_REGION_MANIFEST_TAMPERED', message: 'tampered' } };
  } };
  const controller = createReleasePlanController(caseController);
  const refused = await controller.plan(request, () => true);
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'SENSITIVE_REGION_MANIFEST_TAMPERED');
  const injected = await controller.plan({ ...request, expectedPreviewDigest: DIGEST }, () => true);
  assert.equal(injected.ok, false);
  assert.equal(injected.error.code, 'INVALID_REQUEST');
});

test('the candidate budget reserves the report and index without changing the 512-file limit', () => {
  assert.deepEqual(candidateBudget(Array(510).fill(1), 1, 1), { ok: true });
  assert.deepEqual(candidateBudget([PUBLISH_MAX_FILE_BYTES], PUBLISH_MAX_FILE_BYTES,
    PUBLISH_MAX_FILE_BYTES), { ok: true });
  assert.deepEqual(candidateBudget(Array(511).fill(1), 1, 1),
    { ok: false, code: PUBLISH_STAGE_TOO_MANY_ENTRIES });
  assert.equal(510 + 2, PUBLISH_MAX_ENTRIES);
  for (const sizes of [[PUBLISH_MAX_FILE_BYTES + 1], [1]]) {
    const reportBytes = sizes[0] > PUBLISH_MAX_FILE_BYTES ? 1 : PUBLISH_MAX_FILE_BYTES + 1;
    assert.deepEqual(candidateBudget(sizes, reportBytes, 1),
      { ok: false, code: PUBLISH_STAGE_ENTRY_TOO_LARGE });
  }
  assert.deepEqual(candidateBudget([1], 1, PUBLISH_MAX_FILE_BYTES + 1),
    { ok: false, code: PUBLISH_STAGE_ENTRY_TOO_LARGE });
  assert.deepEqual(candidateBudget([Number.NaN], 1, 1),
    { ok: false, code: 'SENSITIVE_RELEASE_PLAN_INVALID' });
});
