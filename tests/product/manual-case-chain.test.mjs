import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { commitContainerSchema } from '../../desktop/electron/case/commit-container.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeCase, makeController, prepareSid, root,
  scanRequest, send, sha256 } from './fixtures/case-engine-chain.mjs';
import { seedMarkdownRoute } from './fixtures/region-mixed-case.mjs';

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
  await seedMarkdownRoute(info, { materialId: info.materialId, sourceSha256: sha256(Buffer.from(TEXT)), text: TEXT });
  const controller = await makeController(info);
  await successful(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
  const scanContainer = commitContainerSchema.parse(JSON.parse(await readFile(
    join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json'), 'utf8')));
  await successful(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload),
  }));
  const snapshot = await successful(controller, request(info, 'review.snapshot'));
  const row = snapshot.listing.rows[0];
  const contextDigest = await reviewContextDigest(snapshot.listing);
  const edit = (token, decision) => request(info, 'review.decide', { kind: 'edit', rowId: row.rowId,
    token, actor: 'lawyer-1', clientToken: randomUUID(), reviewContextDigest: contextDigest,
    expectedDecisionDigest: decisionTrailDigest(decision) });
  const decided = await successful(controller, edit('【人名1】', snapshot.decision));
  const start = TEXT.indexOf('保密事项');
  const selection = { documentId: info.materialId, start, end: start + '保密事项'.length,
    categoryId: 'name', scope: 'every-unmarked', token: null };
  const plan = await successful(controller, request(info, 'manual.plan', selection));
  assert.equal(plan.hitCount, 1);
  assert.notEqual(plan.token.effective, '【人名1】');
  const collidingPlan = await send(controller,
    request(info, 'manual.plan', { ...selection, token: '【人名1】' }));
  assert.equal(collidingPlan.error?.code, 'SENSITIVE_MANUAL_TOKEN_TAKEN');
  const applied = await successful(controller, request(info, 'manual.apply', {
    ...selection, scopeDigest: plan.planDigest, actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.equal(applied.rules.length, 1);
  assert.equal(applied.documents[0].text.includes('保密事项'), false);
  const reopened = await makeController(info);
  const afterRead = await successful(reopened, request(info, 'manual.state'));
  assert.deepEqual(afterRead, applied);
  const kept = await successful(reopened, request(info, 'manual.revoke', {
    ruleId: applied.rules[0].ruleId, mode: 'keep', actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.deepEqual(kept.keptHits, applied.hits);
  assert.equal(kept.documents[0].text, TEXT);
  const afterKeep = await makeController(info);
  assert.deepEqual(await successful(afterKeep, request(info, 'manual.state')), kept);
  const collidingEdit = await send(afterKeep, edit(plan.token.effective, decided));
  assert.equal(collidingEdit.error?.code, 'SENSITIVE_MANUAL_TOKEN_TAKEN');
  const restored = await successful(afterKeep, request(info, 'manual.revoke', {
    ruleId: applied.rules[0].ruleId, mode: 'restore', actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.deepEqual(restored.documents, applied.documents);
  const revoked = await successful(reopened, request(info, 'manual.revoke', {
    ruleId: applied.rules[0].ruleId, actor: 'lawyer-1', clientToken: randomUUID(),
  }));
  assert.equal(revoked.documents[0].text.includes('保密事项'), true);
  assert.equal(revoked.stats.revokedCount, 1);
  const audit = join(info.caseRoot, '04_审计与恢复');
  const lastRecord = (await readdir(audit)).find((name) => name.startsWith('manual-000004-'));
  assert.ok(lastRecord);
  await unlink(join(audit, lastRecord));
  const missingTail = await send(await makeController(info), request(info, 'manual.state'));
  assert.equal(missingTail.ok, false);
  assert.equal(missingTail.error.code, 'SENSITIVE_MANUAL_JOURNAL_TAMPERED');
});
