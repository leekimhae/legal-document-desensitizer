import assert from 'node:assert/strict';
import test from 'node:test';
import { attemptErrorMessage, batchErrorMessage, routeErrorMessage } from '../../desktop/renderer/src/route-failure-message.ts';

const originalFailure = { engine: 'mineru', engineVersion: '3.4.5', durationMs: 571349,
  status: 'failed', jobId: '8a2a9a0c-4548-45fe-a4b3-dd37a95e3c80', errorCode: 'TRANSPORT_ERROR' };
const rejectedFallback = { engine: 'markitdown', engineVersion: '0.1.7', durationMs: 37593,
  status: 'quality-rejected', jobId: '8a81f08f-48db-4452-b7ec-deb063973078',
  errorCode: 'INVALID_RESPONSE', reasons: ['IMAGE_DOMINANT', 'NO_TEXT_LAYER'] };
const failedRoute = { status: 'failed', errorCode: 'INVALID_RESPONSE', attempts: [originalFailure, rejectedFallback],
  sample: { reasons: ['IMAGE_DOMINANT', 'NO_TEXT_LAYER'] } };

test('the rejected fallback reports its real reasons and retains the original MinerU error', () => {
  const message = routeErrorMessage(failedRoute);
  assert.ok(message.startsWith('回退未取得文字，仍需 OCR'));
  for (const value of ['IMAGE_DOMINANT', 'NO_TEXT_LAYER', '首次 MinerU 错误', 'TRANSPORT_ERROR']) assert.ok(message.includes(value), value);
  assert.ok(!message.includes('响应校验未通过'));
  assert.ok(!message.includes('INVALID_RESPONSE'));
});

test('attempt detail applies the same quality explanation without hiding other protocol failures', () => {
  const rejected = attemptErrorMessage(rejectedFallback, true);
  assert.ok(rejected.includes('回退未取得文字，仍需 OCR'));
  assert.ok(rejected.includes('IMAGE_DOMINANT、NO_TEXT_LAYER'));
  const malformed = { ...rejectedFallback, status: 'failed', reasons: undefined };
  assert.match(attemptErrorMessage(malformed), /工作区响应校验未通过。.*INVALID_RESPONSE/u);
  assert.match(routeErrorMessage({ ...failedRoute, attempts: [malformed] }), /工作区响应校验未通过。.*INVALID_RESPONSE/u);
});

test('a later MinerU failure and successful route retain their existing outcome', () => {
  const timedOut = { ...originalFailure, errorCode: 'TIMEOUT' };
  assert.match(routeErrorMessage({ ...failedRoute, attempts: [rejectedFallback, timedOut], errorCode: 'TIMEOUT' }), /TIMEOUT/u);
  assert.ok(!routeErrorMessage({ ...failedRoute, attempts: [rejectedFallback, timedOut], errorCode: 'TIMEOUT' }).includes('回退未取得'));
  assert.equal(routeErrorMessage({ status: 'succeeded', attempts: [] }), '');
});

test('historical attempts use saved sample reasons and never fabricate unavailable reasons', () => {
  const old = { ...rejectedFallback, reasons: undefined };
  assert.ok(routeErrorMessage({ ...failedRoute, attempts: [old] }).includes('IMAGE_DOMINANT、NO_TEXT_LAYER'));
  const message = routeErrorMessage({ ...failedRoute, attempts: [old], sample: null });
  assert.equal(message, '未取得文字，仍需 OCR');
  assert.equal(attemptErrorMessage(old), '未取得文字，仍需 OCR');
});

test('the terminal batch uses bound route evidence and preserves unrelated malformed responses', () => {
  const batch = { errorCode: 'INVALID_RESPONSE', items: [{ state: 'failed', errorCode: 'INVALID_RESPONSE', route: failedRoute }] };
  assert.equal(batchErrorMessage(batch), routeErrorMessage(failedRoute));
  const mixed = { ...batch, items: [...batch.items, { state: 'failed', errorCode: 'INVALID_RESPONSE' }] };
  assert.ok(batchErrorMessage(mixed).includes('回退未取得文字，仍需 OCR'));
  assert.ok(batchErrorMessage(mixed).includes('工作区响应校验未通过'));
  assert.equal(batchErrorMessage({ items: [] }), '');
});
