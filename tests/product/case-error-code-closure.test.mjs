import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

// WB-03.  The codes this channel may hand back, and what the client does with them.
//
// Why this file exists.  `scan.run` on the case the interface created came back as
// `INVALID_RESPONSE` while Main had actually thrown `BUSY` - a workspace code the case
// channel's closed set did not admit.  The bridge refuses an answer it cannot parse and
// substitutes INVALID_RESPONSE, so a busy workspace reached the lawyer as "响应格式不符合约定".
// The two halves are pinned here: every code the workspace vocabulary carries must be
// admitted (with its own wording, not a generic one), a BUSY answer must survive to the
// client intact, and an unknown code must still be refused - the client check is not relaxed.

const contractUrl = new URL('../../desktop/shared/case-contract.ts', import.meta.url);
const workspaceUrl = new URL('../../desktop/shared/workspace-contract.ts', import.meta.url);
const clientUrl = new URL('../../desktop/shared/case-client.ts', import.meta.url);
const { caseErrorCodeSchema, caseErrorMessages } = await import(contractUrl);
const { workspaceMessages } = await import(workspaceUrl);
const { createCaseBridge } = await import(clientUrl);

const scanRequest = () => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
  action: 'scan.run', policyDigest: 'f'.repeat(64), materialIds: [randomUUID()], timeoutMs: 180_000,
  clientToken: randomUUID() });

test('every code the workspace vocabulary carries is admitted, with its own sentence', () => {
  const missing = Object.keys(workspaceMessages).filter((code) => !caseErrorCodeSchema.safeParse(code).success);
  assert.deepEqual(missing, [],
    `these would reach a lawyer as INVALID_RESPONSE instead of their own sentence: ${missing.join(', ')}`);
  for (const code of Object.keys(workspaceMessages))
    assert.equal(caseErrorMessages[code], workspaceMessages[code],
      `${code} must keep the wording its owner wrote`);
});

test('a busy workspace reaches the client as BUSY', async () => {
  const request = scanRequest();
  const bridge = createCaseBridge(async () => ({ protocolVersion: 1, requestId: request.requestId,
    ok: false, error: { code: 'BUSY', message: workspaceMessages.BUSY } }));
  const answer = await bridge.request(request);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'BUSY',
    'the bridge must pass on an answer it can parse; substituting INVALID_RESPONSE is the defect');
  assert.equal(answer.error.message, '工作区正在处理另一项操作，请稍后重试。');
});

test('an answer the channel cannot vouch for is still refused, not passed through', async () => {
  const request = scanRequest();
  const bridge = createCaseBridge(async () => ({ protocolVersion: 1, requestId: request.requestId,
    ok: false, error: { code: 'NOT_A_CODE', message: 'x' } }));
  const answer = await bridge.request(request);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'INVALID_RESPONSE', 'the client-side check is not relaxed by this change');
});
