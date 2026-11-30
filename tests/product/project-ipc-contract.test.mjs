import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createProjectBridge, projectChannel, projectFailure } from '../../desktop/shared/project-contract.ts';

const workspaceId = randomUUID();
const request = action => ({ protocolVersion: 1, requestId: randomUUID(), action,
  ...(action === 'list' ? {} : { workspaceId }) });
const project = { workspaceId, caseLabel: '测试案', publishRootName: '2026-11-30_13-40', status: 'in-progress' };

function answer(input, result, extra = {}) {
  return { protocolVersion: 1, requestId: input.requestId, ok: true, result, ...extra };
}

test('project bridge only accepts UUID targets and cannot submit confirmation or paths', async () => {
  const bridge = createProjectBridge(() => assert.fail('unexpected IPC'));
  for (const input of [{ ...request('list'), workspaceId }, { ...request('remove'), confirmed: true },
    { ...request('remove'), workspaceId: '../elsewhere' }, { ...request('copy-directory'), path: 'C:/x' }]) {
    assert.equal((await bridge.request(input)).error.code, 'INVALID_REQUEST');
  }
});

test('project replies are action-specific and carry only the requested result', async () => {
  for (const [action, result] of [['list', { projects: [project] }], ['copy-directory', { copied: true }],
    ['remove', { cancelled: true }], ['remove', { workspace: null }]]) {
    const input = request(action);
    const bridge = createProjectBridge(async (channel, raw) => {
      assert.equal(channel, projectChannel);
      assert.deepEqual(raw, input);
      return answer(raw, result);
    });
    assert.deepEqual(await bridge.request(input), answer(input, result));
  }
});

test('absolute paths, wrong actions, wrong request IDs and extra fields cannot cross the project bridge', async () => {
  for (const [action, result, extra] of [
    ['copy-directory', { copied: true, publishRoot: 'C:/private' }], ['copy-directory', { copied: false }],
    ['copy-directory', { workspace: null }], ['list', { projects: [{ ...project, publishRootName: 'C:/private' }] }],
    ['list', { projects: [{ ...project, caseLabel: 'C:/private/案' }] }],
    ['remove', { cancelled: true, workspace: null }], ['remove', { workspace: null }, { requestId: randomUUID() }],
    ['remove', { workspace: { workspaceId, caseLabel: '测试案', revision: 1, publication: 'unpublished' } }],
    ['remove', { workspace: null }, { path: 'C:/private' }],
  ]) {
    const input = request(action);
    const bridge = createProjectBridge(async () => answer(input, result, extra));
    assert.equal((await bridge.request(input)).error.code, 'INVALID_RESPONSE');
  }
});

test('project errors are correlated and expose only fixed workspace messages', async () => {
  const input = request('remove');
  const busy = projectFailure(input.requestId, 'BUSY');
  assert.deepEqual(await createProjectBridge(async () => busy).request(input), busy);
  const leaked = { ...busy, error: { ...busy.error, message: 'C:/private' } };
  assert.equal((await createProjectBridge(async () => leaked).request(input)).error.code, 'INVALID_RESPONSE');
});
