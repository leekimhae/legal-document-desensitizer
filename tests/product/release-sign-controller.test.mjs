import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { releaseRequestSchema, releaseResponseSchema, matchesReleaseResponse,
  releaseFailure } from '../../desktop/shared/release-contract.ts';

const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
  action: 'release.sign', releaseId: randomUUID(), manifestSha256: 'a'.repeat(64),
  safetyReportDigest: 'b'.repeat(64), reviewer: 'lawyer-001', clientToken: randomUUID() };
const result = { releaseId: input.releaseId, manifestSha256: input.manifestSha256,
  safetyReportDigest: input.safetyReportDigest, reviewer: input.reviewer,
  signedAt: '2026-10-04T01:00:00.000Z', recordDigest: 'c'.repeat(32) };

test('sign request admits exactly the approved scalar binding', () => {
  assert.equal(releaseRequestSchema.safeParse(input).success, true);
  for (const extra of [{ body: 'secret' }, { target: 'C:\\outside' }, { report: {} }])
    assert.equal(releaseRequestSchema.safeParse({ ...input, ...extra }).success, false);
  for (const key of ['releaseId', 'manifestSha256', 'safetyReportDigest', 'reviewer', 'clientToken']) {
    const broken = { ...input }; delete broken[key];
    assert.equal(releaseRequestSchema.safeParse(broken).success, false);
  }
});
test('sign returns fixed metadata bound to request, never document or ledger', () => {
  const response = { protocolVersion: 1, requestId: input.requestId, ok: true, result };
  assert.equal(releaseResponseSchema.safeParse(response).success, true);
  assert.equal(matchesReleaseResponse(input, response), true);
  assert.equal(matchesReleaseResponse(input, { ...response,
    result: { ...result, manifestSha256: 'd'.repeat(64) } }), false);
  assert.equal(releaseResponseSchema.safeParse({ ...response,
    result: { ...result, line: 'secret' } }).success, false);
});
test('existing signature refusals remain named channel responses', () => {
  for (const code of ['SENSITIVE_SIGN_REPORT_ABSENT', 'SENSITIVE_SIGN_REPORT_DRIFT',
    'SENSITIVE_SIGN_REPORT_BLOCKED', 'SENSITIVE_SIGN_ALREADY_SIGNED',
    'SENSITIVE_SIGN_LEDGER_INVALID', 'SENSITIVE_SIGN_LEDGER_TRUNCATED', 'SENSITIVE_SIGN_REVIEWER_INVALID']) {
    const response = releaseFailure(input.requestId, code);
    assert.equal(releaseResponseSchema.safeParse(response).success, true, code);
    assert.notEqual(response.error.message, code);
  }
});

test('sign controller checks liveness, cancellation and the exact job answer', async () => {
  assert.equal(existsSync('desktop/electron/release/release-sign-controller.ts'), true);
  const { createReleaseSignController } = await import(
    '../../desktop/electron/release/release-sign-controller.ts');
  let calls = 0;
  const controller = createReleaseSignController({ signJob: async () => { calls++; return result; } });
  const signal = new AbortController().signal;
  assert.equal((await controller.sign(input, () => false, signal)).error.code, 'FORBIDDEN');
  assert.equal(calls, 0);
  const aborted = new AbortController(); aborted.abort();
  assert.equal((await controller.sign(input, () => true, aborted.signal)).error.code, 'CANCELLED');
  assert.equal(calls, 0);
  assert.deepEqual((await controller.sign(input, () => true, signal)).result, result);
  const drift = createReleaseSignController({ signJob: async () => ({ ...result,
    manifestSha256: 'd'.repeat(64) }) });
  assert.equal((await drift.sign(input, () => true, signal)).error.code, 'INVALID_RESPONSE');
});

test('signature record digest keeps its pinned 32 hex width; release bindings keep 64', () => {
  const response = { protocolVersion: 1, requestId: input.requestId, ok: true,
    result: { ...result, recordDigest: 'c'.repeat(32) } };
  assert.equal(releaseResponseSchema.safeParse(response).success, true);
  assert.equal(releaseResponseSchema.safeParse({ ...response,
    result: { ...result, recordDigest: 'c'.repeat(64) } }).success, false);
});
test('sign controller preserves a committed signature when cancellation arrives after completion',async()=>{
 const {createReleaseSignController}=await import('../../desktop/electron/release/release-sign-controller.ts');
 const abort=new AbortController(),controller=createReleaseSignController({signJob:async()=>{abort.abort();return result;}});
 assert.equal((await controller.sign(input,()=>true,abort.signal)).ok,true);
});
