import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createReleaseBridge } from '../../../../../desktop/shared/release-client.ts';
import { releaseChannel, releaseFailure, releaseRequestSchema } from '../../../../../desktop/shared/release-contract.ts';

const root = fileURLToPath(new URL('./', import.meta.url));
const receipt = JSON.parse(readFileSync(resolve(root, 'receipt.json'), 'utf8'));
const request = {
  protocolVersion: 1, requestId: '11111111-1111-4111-8111-111111111111',
  workspaceId: '6c0b6283-3d31-4ec1-addc-cdc81b1176fc', action: 'release.publish',
  releaseId: '17bfe905-f281-42bd-8c3a-c7badd2115ec',
  planDigest: 'a'.repeat(64), expectedPreviewDigest: 'b'.repeat(64),
  reviewer: 'WB08-验收员', clientToken: '22222222-2222-4222-8222-222222222222',
};

test('received UI images keep exact original bytes and PNG dimensions', () => {
  assert.equal(receipt.assets.length, 13);
  for (const asset of receipt.assets) {
    const bytes = readFileSync(resolve(root, asset.path));
    assert.equal(bytes.length, asset.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256);
    assert.equal(bytes.readUInt32BE(16), asset.width);
    assert.equal(bytes.readUInt32BE(20), asset.height);
  }
});

test('Chinese publication reviewer is rejected before Preload invokes Main', async () => {
  const parsed = releaseRequestSchema.safeParse(request);
  assert.equal(parsed.success, false);
  assert.ok(parsed.error.issues.some(issue => issue.path.includes('reviewer')));
  let calls = 0;
  const bridge = createReleaseBridge(async () => { calls += 1; throw Error('must not invoke'); });
  const result = await bridge.request(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'INVALID_REQUEST');
  assert.equal(calls, 0);
});

test('ASCII reviewer reaches the existing IPC boundary without loosening the schema', async () => {
  const corrected = { ...request, reviewer: 'WB08-reviewer' };
  assert.equal(releaseRequestSchema.safeParse(corrected).success, true);
  let calls = 0;
  const bridge = createReleaseBridge(async (channel, input) => {
    calls += 1;
    assert.equal(channel, releaseChannel);
    assert.deepEqual(input, corrected);
    return releaseFailure(input.requestId, 'FORBIDDEN');
  });
  const result = await bridge.request(corrected);
  assert.equal(result.error.code, 'FORBIDDEN');
  assert.equal(calls, 1);
  for (const reviewer of ['', 'WB08 reviewer', 'x'.repeat(65)])
    assert.equal(releaseRequestSchema.safeParse({ ...request, reviewer }).success, false);
});

test('status read is accepted without a reviewer and broad acceptance stays open', async () => {
  const read = { protocolVersion: 1, requestId: request.requestId,
    workspaceId: request.workspaceId, action: 'release.status' };
  assert.equal(releaseRequestSchema.safeParse(read).success, true);
  assert.equal(receipt.publish.outcome, 'INVALID_REQUEST');
  assert.equal(receipt.publish.rawTargetWriteAbsenceVerified, false);
  assert.equal(receipt.plan.waitMinutesUserReported, 13);
  assert.equal(receipt.plan.waitMeasuredByTrace, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});

test('corrected publication UI follows an unpublished status read and matches the planned version', () => {
  assert.equal(receipt.afterFormatRefusal.statusReadUi.completedMessageVisible, true);
  assert.equal(receipt.afterFormatRefusal.statusReadUi.currentVersion, '尚未发布');
  const published = receipt.afterFormatRefusal.correctedPublishUi;
  assert.equal(published.reviewerInput, 'WB08-reviewer');
  assert.equal(published.successMessageReleaseId, receipt.plan.releaseId);
  assert.equal(published.currentVersionReleaseId, receipt.plan.releaseId);
  assert.equal(published.safetyCheckUi, '尚未运行');
  assert.equal(published.rawManifestReceived, false);
  assert.equal(published.rawCurrentPointerReceived, false);
  assert.equal(published.signatureVerified, false);
  assert.equal(published.restartPersistenceVerified, false);
});
