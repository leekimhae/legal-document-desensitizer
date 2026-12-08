import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { publishPlanRequest, publishPlanReceiptSchema, publishEngineResultSchema,
  sidecarRequestSchema, sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';
import { SidecarConversation } from '../../desktop/electron/ipc/sidecar-codec.ts';

const id = randomUUID();
const digest = 'a'.repeat(64);
const identity = '00000001:0000000000000001';
const safeText = {
  packagePath: `C:\\case\\02_解析中间产物\\${randomUUID()}\\publish-safe-text`,
  packageIdentity: identity, contextDigest: digest,
  files: [
    { name: `documents/${randomUUID()}.md`, bytes: 10, sha256: digest, identity },
    { name: 'safety-report.json', bytes: 90, sha256: digest, identity },
  ],
};
const params = { releaseId: id, safeText,
  safePages: [{ sha256: digest, bytes: 33, identity }] };
const request = { protocolVersion: 1, type: 'request', requestId: randomUUID(),
  caseId: randomUUID(), jobId: randomUUID(), method: 'publish.plan', params,
  timeoutMs: 120000 };

test('read-only plan admits only sealed internal references', () => {
  assert.deepEqual(publishPlanRequest.parse(request), request);
  assert.deepEqual(sidecarRequestSchema.parse(request), request);
  for (const extra of [{ rootPath: 'C:\\external\\02_Agent脱敏材料' },
    { rootIdentity: identity }, { rootKey: digest }, { sourcePlanDigest: digest },
    { rawOcrPath: 'C:\\case\\raw.txt' }])
    assert.equal(sidecarRequestSchema.safeParse({ ...request, params: { ...params, ...extra } }).success, false);
});

test('plan result binds digests and byte budgets without paths', () => {
  const receipt = { releaseId: id, sourcePlanDigest: digest, indexDigest: digest,
    reportDigest: digest, candidateContentDigest: digest, manifestDigest: digest,
    materialByteSizes: [10, 33], reportBytes: 90,
    indexBytes: 100 };
  assert.deepEqual(publishPlanReceiptSchema.parse(receipt), receipt);
  const result = { engine: 'publish', state: 'complete', operation: 'plan',
    receipt, productionReady: false };
  assert.deepEqual(publishEngineResultSchema.parse(result), result);
  const frame = { protocolVersion: 1, type: 'result', requestId: request.requestId,
    caseId: request.caseId, jobId: request.jobId, sequence: 1, result };
  assert.deepEqual(sidecarMessageSchema.parse(frame), frame);
  for (const bad of [{ ...receipt, rootPath: 'C:\\external' },
    { ...receipt, candidateContentDigest: undefined },
    { ...receipt, candidateContentDigest: 'not-a-digest' },
    { ...receipt, manifestDigest: undefined },
    { ...receipt, manifestDigest: 'not-a-digest' },
    { ...receipt, materialByteSizes: [10, -1] },
    { ...receipt, indexBytes: 32 * 1024 * 1024 + 1 },
    { ...receipt, reportBytes: 32 * 1024 * 1024 + 1 }])
    assert.equal(publishPlanReceiptSchema.safeParse(bad).success, false);
});

test('plan conversation accepts only read-only progress stages', () => {
  const conversation = new SidecarConversation(request);
  for (const [sequence, stage, percent] of [[1, 'starting', 0],
    [2, 'checking', 50], [3, 'complete', 100]]) {
    const progress = { protocolVersion: 1, type: 'progress', requestId: request.requestId,
      caseId: request.caseId, jobId: request.jobId, sequence, stage, percent };
    assert.equal(conversation.accept(progress)?.type, 'progress');
  }
  const refused = new SidecarConversation(request);
  assert.throws(() => refused.accept({ protocolVersion: 1, type: 'progress',
    requestId: request.requestId, caseId: request.caseId, jobId: request.jobId,
    sequence: 1, stage: 'staging-created', percent: 10 }),
  { message: 'PROTOCOL_ERROR' });
});

test('publisher recovery names its adoption target and keeps discard targetless', () => {
  const root = { rootPath: 'C:\\case\\02_Agent脱敏材料',
    rootIdentity: identity, rootKey: digest };
  const frame = (params) => ({ ...request, method: 'publish.recover', params });
  const named = { ...root, adopt: true, releaseId: id,
    expectedPointerSha256: digest, expectedManifestSha256: digest };
  assert.equal(sidecarRequestSchema.safeParse(frame(named)).success, true);
  assert.equal(sidecarRequestSchema.safeParse(frame({ ...named,
    expectedPointerSha256: null })).success, true);
  assert.equal(sidecarRequestSchema.safeParse(frame({ ...root, adopt: false })).success, true);
  for (const params of [{ ...root, adopt: true },
    { ...root, adopt: true, releaseId: 'not-a-version', expectedPointerSha256: digest },
    { ...root, adopt: true, releaseId: id },
    { ...root, adopt: true, releaseId: id, expectedPointerSha256: digest },
    { ...named, expectedManifestSha256: null },
    { ...named, expectedManifestSha256: 'bad' },
    { ...root, adopt: true, releaseId: id, expectedPointerSha256: 'bad' },
    { ...root, adopt: false, releaseId: id },
    { ...root, adopt: false, expectedManifestSha256: digest }])
    assert.equal(sidecarRequestSchema.safeParse(frame(params)).success, false);
});
