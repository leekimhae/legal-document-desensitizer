import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { defaultPolicy, digestOf, makeCase, makeController, send } from './fixtures/case-engine-chain.mjs';

test('navigation records a completed write as cancelled without the refusal catch overwriting it', async () => {
  const info = await makeCase('导航取消任务状态');
  const controller = await makeController(info);
  const id = randomUUID();
  const request = { protocolVersion: 1, requestId: id, workspaceId: info.workspaceId,
    action: 'policy.set', policy: defaultPolicy(),
    expectedPolicyDigest: digestOf(defaultPolicy()), clientToken: randomUUID() };
  let checks = 0;
  const answer = await controller.handle(request, () => ++checks === 1);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'FORBIDDEN');
  const status = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'task.status', targetRequestId: id });
  assert.equal(status.ok, true);
  assert.equal(status.result.state, 'cancelled');
  assert.equal(status.result.code, 'CANCELLED');
});
