import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { publishSealedRequest, publishEngineResultSchema, sidecarRequestSchema,
  sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';
import { PUBLISH_CHECKPOINTS } from '../../desktop/shared/atomic-release-contract.ts';

const id = randomUUID();
const jobId = randomUUID();
const caseJobId = randomUUID();
const digest = 'a'.repeat(64);
const native = '00000001:0000000000000001';
const documentId = randomUUID();
const safeText = {
  packagePath: `C:\\Cases\\internal\\02_解析中间产物\\${caseJobId}\\publish-safe-text`,
  packageIdentity: native, contextDigest: digest,
  files: [
    { name: `documents/${documentId}.md`, bytes: 0, sha256: digest, identity: native },
    { name: 'safety-report.json', bytes: 123, sha256: digest, identity: native },
  ],
};
const request = { protocolVersion: 1, type: 'request', method: 'publish.publish',
  requestId: randomUUID(), caseId: randomUUID(), jobId, timeoutMs: 120000,
  params: { rootPath: 'C:\\Cases\\external\\02_Agent脱敏材料', rootIdentity: native,
    rootKey: digest, releaseId: id, sourcePlanDigest: digest, indexDigest: digest,
    reportDigest: digest, safeText, safePages: [{ sha256: digest, bytes: 33, identity: native }] } };

test('sealed publisher frame carries only exact safe file references', () => {
  assert.deepEqual(publishSealedRequest.parse(request), request);
  assert.deepEqual(sidecarRequestSchema.parse(request), request);
  for (const params of [
    { ...request.params, rawOcrPath: 'C:\\Cases\\internal\\ocr.txt' },
    { ...request.params, safeText: { ...safeText, files: [...safeText.files,
      { name: 'raw.txt', bytes: 1, sha256: digest, identity: native }] } },
    { ...request.params, safeText: { ...safeText, packagePath: 'C:\\Cases\\internal\\raw' } },
    { ...request.params, safeText: { ...safeText,
      packagePath: 'C:\\Cases\\internal\\02_解析中间产物\\not-a-job\\publish-safe-text' } },
    { ...request.params, safePages: [{ sha256: digest, bytes: 33, identity: native,
      pagePath: 'C:\\Cases\\internal\\raw.png' }] },
  ]) assert.equal(sidecarRequestSchema.safeParse({ ...request, params }).success, false);
});

test('publisher result is bound to the current pointer and all engine checkpoints', () => {
  const result = { engine: 'publish', state: 'complete', operation: 'publish',
    productionReady: false,
    receipt: { current: { releaseId: id, manifestSha256: digest },
      reached: [...PUBLISH_CHECKPOINTS] } };
  assert.deepEqual(publishEngineResultSchema.parse(result), result);
  const frame = { protocolVersion: 1, type: 'result', sequence: 1,
    requestId: request.requestId, caseId: request.caseId, jobId, result };
  assert.deepEqual(sidecarMessageSchema.parse(frame), frame);
  assert.equal(publishEngineResultSchema.safeParse({ ...result,
    receipt: { ...result.receipt, reached: result.receipt.reached.slice(0, -1) } }).success, false);
  assert.equal(publishEngineResultSchema.safeParse({ ...result,
    receipt: { ...result.receipt, localPath: 'C:\\Cases\\internal\\ocr.txt' } }).success, false);
});
