import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { releaseChannel } from '../../desktop/shared/release-contract.ts';
import { installReleaseIpc } from '../../desktop/electron/release/register.ts';

function fixture() {
  const events = new EventEmitter();
  const handlers = new Map();
  const trustedUrl = 'file:///C:/CaseRedactor/index.html';
  const contents = Object.assign(events, {
    mainFrame: { url: trustedUrl }, isDestroyed: () => false,
    ipc: { handle: (name, callback) => handlers.set(name, callback) },
  });
  let calls = 0, cancels = 0;
  const channel = { controller: {
    handle: async (raw, alive) => { calls++; return { alive: alive(), raw }; },
    cancelActive: () => { cancels++; },
  } };
  installReleaseIpc({ webContents: contents }, trustedUrl, channel);
  return { contents, handlers, channel, trustedUrl,
    counts: () => ({ calls, cancels }) };
}

test('release IPC accepts only the main frame of its trusted window', async () => {
  const f = fixture();
  const input = { protocolVersion: 1, requestId: randomUUID(), action: 'release.status',
    workspaceId: 'case-a' };
  const invoke = f.handlers.get(releaseChannel);
  assert.equal(typeof invoke, 'function');
  assert.equal((await invoke({ sender: f.contents, senderFrame: f.contents.mainFrame }, input)).alive,
    true);
  for (const event of [
    { sender: f.contents, senderFrame: { url: f.trustedUrl } },
    { sender: {}, senderFrame: f.contents.mainFrame },
    { sender: f.contents, senderFrame: null },
  ]) {
    const answer = await invoke(event, input);
    assert.equal(answer.ok, false);
    assert.equal(answer.error.code, 'FORBIDDEN');
  }
  assert.equal(f.counts().calls, 1);
});

test('navigation cancels a release job and makes its former page generation stale', async () => {
  const f = fixture();
  let answer;
  const hold = new Promise((resolve) => { answer = resolve; });
  f.channel.controller.handle = async (_raw, alive) => {
    await hold;
    return { alive: alive() };
  };
  const invoke = f.handlers.get(releaseChannel);
  const pending = invoke({ sender: f.contents, senderFrame: f.contents.mainFrame },
    { requestId: randomUUID() });
  f.contents.emit('did-navigate');
  answer();
  assert.equal((await pending).alive, false);
  assert.equal(f.counts().cancels, 1);
});
