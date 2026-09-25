import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { makeCase, makeController, send } from './fixtures/case-engine-chain.mjs';

test('region.render refuses without a current scan and creates no image product', async () => {
  const info = await makeCase('图片安全导出门禁');
  const controller = await makeController(info);
  const answer = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'region.render',
    planDigest: '0'.repeat(64), clientToken: randomUUID() });
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  assert.deepEqual(await readdir(join(info.caseRoot, '02_解析中间产物')), []);
});

test('region.plan refuses when no verified OCR source is bound to the case', async () => {
  const info = await makeCase('缺少 OCR 来源');
  const controller = await makeController(info);
  const answer = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'region.plan' });
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
});
