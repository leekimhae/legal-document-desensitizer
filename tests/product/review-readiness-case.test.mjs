import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { host, makeCase, makeController, send } from './fixtures/case-engine-chain.mjs';

test('readiness reads an empty case as named blockers without writing a candidate', {
  skip: process.platform !== 'win32' || !existsSync(host),
}, async () => {
  const info = await makeCase('WB03 就绪空案');
  const controller = await makeController(info);
  const before = await readdir(join(info.caseRoot, '05_发布暂存'));
  const read = (expectedPreviewDigest) => send(controller, { protocolVersion: 1,
    requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'review.readiness', expectedPreviewDigest });
  const first = await read(null);
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.result.ready, false);
  assert.deepEqual(first.result.blockers,
    ['OCR_SOURCE_CHANGED', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED']);
  const second = await read(first.result.previewDigest);
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.deepEqual(second.result.blockers,
    ['OCR_SOURCE_CHANGED', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED']);
  assert.equal(second.result.contextDigest, first.result.contextDigest);
  assert.deepEqual(await readdir(join(info.caseRoot, '05_发布暂存')), before);
});
