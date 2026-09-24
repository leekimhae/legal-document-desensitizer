import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { caseFailure } from '../../desktop/shared/case-contract.ts';
import { readCaseAction } from '../../desktop/renderer/src/case-read-retry.ts';

const request = () => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: randomUUID(), action: 'scan.receipt' });

test('a read retries BUSY with a new envelope id and stops at the first committed answer', async () => {
  const seen = [];
  const answer = await readCaseAction(request(), async (input) => {
    seen.push(input.requestId);
    return seen.length === 1 ? caseFailure(input.requestId, 'BUSY')
      : { protocolVersion: 1, requestId: input.requestId, ok: true,
        result: { receipt: null, stale: false } };
  }, { retryMs: 0 });
  assert.equal(answer.ok, true);
  assert.equal(seen.length, 2);
  assert.notEqual(seen[0], seen[1]);
});

test('a read does not retry a named non-BUSY refusal', async () => {
  let calls = 0;
  const answer = await readCaseAction(request(), async (input) => {
    calls += 1; return caseFailure(input.requestId, 'SENSITIVE_RESOLUTION_STALE');
  }, { retryMs: 0 });
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_RESOLUTION_STALE');
  assert.equal(calls, 1);
});

test('a case switch stops the read before a BUSY retry', async () => {
  let current = true;
  let calls = 0;
  await assert.rejects(readCaseAction(request(), async (input) => {
    calls += 1; current = false; return caseFailure(input.requestId, 'BUSY');
  }, { retryMs: 0, isCurrent: () => current }), /案件已切换/);
  assert.equal(calls, 1);
});
