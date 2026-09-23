import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { commitContainerSchema } from '../../desktop/electron/case/commit-container.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeCase, makeController, prepareSid, root,
  scanRequest, send } from './fixtures/case-engine-chain.mjs';

const TEXT = '此处保密事项需要处理。电话 13800000000。\n';
const request = (info, action, rest = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: info.workspaceId, action, ...rest });
const successful = async (controller, input) => {
  const response = await send(controller, input);
  assert.equal(response.ok, true, `${input.action}: ${JSON.stringify(response)}`);
  return response.result;
};

test('manual plan, append, restart read and revoke cross the real Main and Sidecar path', {
  skip: process.platform !== 'win32' || !existsSync(host), timeout: 900_000,
}, async () => {
  const info = await makeCase('人工选词接线', { text: TEXT });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
  const controller = await makeController(info);
  await successful(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
  const scanContainer = commitContainerSchema.parse(JSON.parse(await readFile(
    join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json'), 'utf8')));
  await successful(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload),
  }));
  const start = TEXT.indexOf('保密事项');
  const selection = { documentId: info.materialId, start, end: start + '保密事项'.length,
    categoryId: 'name', scope: 'this-occurrence', token: null };
  const plan = await successful(controller, request(info, 'manual.plan', selection));
  assert.equal(plan.hitCount, 1);
  const applied = await successful(controller, request(info, 'manual.apply', {
    ...selection, scopeDigest: plan.planDigest, actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.equal(applied.rules.length, 1);
  assert.equal(applied.documents[0].text.includes('保密事项'), false);
  const reopened = await makeController(info);
  const afterRead = await successful(reopened, request(info, 'manual.state'));
  assert.deepEqual(afterRead, applied);
  const revoked = await successful(reopened, request(info, 'manual.revoke', {
    ruleId: applied.rules[0].ruleId, actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.equal(revoked.documents[0].text.includes('保密事项'), true);
  assert.equal(revoked.stats.revokedCount, 1);
  const audit = join(info.caseRoot, '04_审计与恢复');
  const lastRecord = (await readdir(audit)).find((name) => name.startsWith('manual-000002-'));
  assert.ok(lastRecord);
  await unlink(join(audit, lastRecord));
  const missingTail = await send(await makeController(info), request(info, 'manual.state'));
  assert.equal(missingTail.ok, false);
  assert.equal(missingTail.error.code, 'SENSITIVE_MANUAL_JOURNAL_TAMPERED');
});
