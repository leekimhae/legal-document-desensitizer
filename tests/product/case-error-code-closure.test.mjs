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

test('too many mentions in a grouping decision produce a Chinese capacity refusal before IPC', async () => {
  const { SENSITIVE_MAX_CASE_FINDINGS } = await import('../../desktop/shared/sensitive-contract.ts');
  const bridge = createCaseBridge(() => assert.fail('an oversized grouping should never be sent'));
  const clusters = [Array.from({ length: SENSITIVE_MAX_CASE_FINDINGS }, (_, index) => `material:${index}`),
    [`material:${SENSITIVE_MAX_CASE_FINDINGS}`]];
  const answer = await bridge.request({ protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
    action: 'resolve.decide', clientToken: randomUUID(), expectedResolutionDigest: 'f'.repeat(64),
    decisions: [{ kind: 'partition', clusters }] });
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED');
  assert.match(answer.error.message, /10 万条.*拆分/u);
});

test('an answer the channel cannot vouch for is still refused, not passed through', async () => {
  const request = scanRequest();
  const bridge = createCaseBridge(async () => ({ protocolVersion: 1, requestId: request.requestId,
    ok: false, error: { code: 'NOT_A_CODE', message: 'x' } }));
  const answer = await bridge.request(request);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'INVALID_RESPONSE', 'the client-side check is not relaxed by this change');
});

// Which vocabularies may travel through this channel, and which may not.
//
// Read from `handle`'s catch: a `CaseRefusal` carries a code the case layer owns (typed, so its
// membership is a compile-time fact), an `EngineRefusal` and a `WorkspaceError` each have their
// code re-checked against the closed set before it is sent, and everything else - notably a
// `SidecarError`, whose codes are the path and engine-transport vocabularies - degrades to
// INTERNAL_ERROR.  That is the applicability boundary, and it is worth pinning: an edit that
// starts passing a transport code through by name is a contract change, and it should have to
// say so here rather than arrive unnoticed.
test('the transport vocabularies are not admitted, and every admitted code has a sentence', async () => {
  const { pathCodes } = await import(new URL('../../desktop/electron/paths/native-broker.ts', import.meta.url));
  assert.ok(pathCodes.length > 0, 'an empty vocabulary would make this check prove nothing');
  const admittedTransports = pathCodes.filter((code) => caseErrorCodeSchema.safeParse(code).success);
  assert.deepEqual(admittedTransports, [],
    'a transport code would now travel by name, but it reaches a lawyer as INTERNAL_ERROR by design');

  // `caseErrorCodeSchema` is a union of *enums*, so its `options` are the two enum schemas, not
  // the codes - reading them as codes asked the message table about "[object Object]" and said
  // every code was wordless.  The codes are one level further in.
  const admitted = caseErrorCodeSchema.options
    .flatMap((member) => (Array.isArray(member?.options) ? member.options : [member]))
    .filter((code) => typeof code === 'string');
  assert.ok(admitted.length > 20, 'the flattened set must be the real vocabulary, not a stub');
  const wordless = admitted.filter((code) => !(typeof caseErrorMessages[code] === 'string'
    && caseErrorMessages[code].length > 0));
  assert.deepEqual(wordless, [], 'these would reach a lawyer as a bare identifier: ' + wordless.join(', '));
});
