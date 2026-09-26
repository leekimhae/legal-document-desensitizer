import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { releaseChannel, releaseFailure } from '../../desktop/shared/release-contract.ts';
import { createReleaseBridge } from '../../desktop/shared/release-client.ts';

const status = (requestId = randomUUID()) => ({ protocolVersion: 1, requestId,
  action: 'release.status', workspaceId: 'case-2026-001' });
const emptyStatus = { current: null, versions: [], unclaimed: [], issues: [] };
const success = (requestId, result = emptyStatus) => ({ protocolVersion: 1, requestId,
  ok: true, result });

test('release preload bridge exposes one frozen method and invokes only release:v1', async () => {
  const sent = [];
  const bridge = createReleaseBridge(async (channel, input) => {
    sent.push({ channel, input });
    return success(input.requestId);
  });
  assert.equal(Object.isFrozen(bridge), true);
  assert.deepEqual(Object.keys(bridge), ['request']);
  const input = status();
  assert.deepEqual(await bridge.request(input), success(input.requestId));
  assert.deepEqual(sent, [{ channel: releaseChannel, input }]);
});

test('release bridge refuses malformed or unwired requests before invoking Main', async () => {
  let sends = 0;
  const bridge = createReleaseBridge(async () => { sends++; return success(randomUUID()); });
  const input = status();
  for (const bad of [
    { ...input, publicationRoot: 'C:/private/source' },
    { ...input, workspaceId: '../case' },
    { ...input, action: 'release.sign' },
    { ...input, protocolVersion: 2 },
  ]) {
    const answer = await bridge.request(bad);
    assert.equal(answer.ok, false);
    assert.equal(answer.error.code, 'INVALID_REQUEST');
    assert.equal(answer.requestId, input.requestId);
    assert.doesNotMatch(JSON.stringify(answer), /C:\/private/);
  }
  assert.equal(sends, 0);
  assert.equal((await bridge.request({ action: 'release.status' })).requestId, null);
  assert.equal(sends, 0);
});

test('release bridge accepts a matching refusal but rejects wrong ids, shapes and leaked paths', async () => {
  const input = status();
  const refusal = releaseFailure(input.requestId, 'PATH_CHANGED');
  assert.deepEqual(await createReleaseBridge(async () => refusal).request(input), refusal);
  const malformed = [
    success(randomUUID()),
    success(input.requestId, { revoked: true }),
    { ...success(input.requestId), root: 'C:/private/source' },
    { ...success(input.requestId), result: { ...emptyStatus, root: 'C:/private/source' } },
    releaseFailure(randomUUID(), 'PATH_CHANGED'),
  ];
  for (const reply of malformed) {
    const answer = await createReleaseBridge(async () => reply).request(input);
    assert.equal(answer.ok, false);
    assert.equal(answer.error.code, 'INVALID_RESPONSE');
    assert.equal(answer.requestId, input.requestId);
    assert.doesNotMatch(JSON.stringify(answer), /C:\/private/);
  }
});

test('release bridge turns transport exceptions into bounded errors without paths', async () => {
  const input = status();
  const answer = await createReleaseBridge(async () => { throw Error('C:/private/source'); }).request(input);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'INTERNAL_ERROR');
  assert.doesNotMatch(JSON.stringify(answer), /C:\/private/);
});
