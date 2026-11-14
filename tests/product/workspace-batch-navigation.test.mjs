import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { workspaceChannel } from '../../desktop/shared/workspace-contract.ts';
import { createWorkspaceController } from '../../desktop/electron/workspace/workspace-controller.ts';
import { bindSidecarLifetime } from '../../desktop/electron/sidecar/lifetime.ts';

// installWorkspaceIpc accepts a controller; its native dialog and app factory are unused here.
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'electron') return { url: 'data:text/javascript,export const app = null, dialog = null', shortCircuit: true };
  return next(specifier, context);
} });
const { installWorkspaceIpc } = await import('../../desktop/electron/workspace/register.ts');
hooks.deregister();

const trustedUrl = 'file:///app/index.html';
async function fixture() {
  const workspaceId = randomUUID(), batchId = randomUUID();
  const contents = new EventEmitter();
  contents.mainFrame = { url: trustedUrl + '#recognize' };
  contents.getURL = () => contents.mainFrame.url;
  contents.isDestroyed = () => false;
  let handle;
  contents.ipc = { handle(channel, listener) { assert.equal(channel, workspaceChannel); handle = listener; } };
  const admission = Promise.withResolvers();
  const session = { beginParsing: () => true, reclaimAll: () => admission.promise, endParsing() {} };
  const stops = [];
  const batch = {
    start(input, id) { return { workspaceId, batchId: id, state: 'running', items: input.materialIds.map(materialId => ({ materialId, state: 'queued' })) }; },
    drain: async () => {},
    close: async () => { stops.push('close'); },
    cancelActive() { stops.push('cancelActive'); },
    cancel(id, batchIdToCancel) { assert.equal(id, workspaceId); assert.equal(batchIdToCancel, batchId); stops.push('explicit'); },
  };
  const store = { create: async () => ({ workspaceId, caseLabel: '导航测试', revision: 1, publication: 'unpublished' }) };
  const controller = createWorkspaceController(store, async () => 'fixture', undefined, undefined, undefined, batch, session);
  const window = Object.assign(new EventEmitter(), { webContents: contents });
  bindSidecarLifetime(new EventEmitter(), window, batch);
  installWorkspaceIpc(window, trustedUrl, controller);
  const request = (input, frame = contents.mainFrame) => handle({ sender: contents, senderFrame: frame },
    { protocolVersion: 1, requestId: randomUUID(), ...input });
  assert.equal((await request({ action: 'create', caseLabel: '导航测试' })).ok, true);
  const stop = frame => request({ action: 'route-batch-cancel', workspaceId, batchId }, frame);
  const start = () => request({ action: 'route-batch', requestId: batchId, workspaceId, materialIds: [randomUUID()], mode: 'auto', timeoutMs: 1000 });
  return { window, contents, stops, stop, start, admit: () => admission.resolve(true) };
}

// Electron supplies details on did-start-navigation and positional arguments on did-navigate-in-page.
function startNavigation(contents, url, isSameDocument) {
  const details = { url, isMainFrame: true, isSameDocument, frame: contents.mainFrame };
  contents.emit('did-start-navigation', details, url, isSameDocument, true, 1, 1);
}

test('review and recognize hash links preserve a pending batch admission, and explicit stop reaches it', async () => {
  const { contents, stops, stop, start, admit } = await fixture();
  const pending = start();
  for (const hash of ['#review', '#recognize']) {
    const url = trustedUrl + hash;
    startNavigation(contents, url, true);
    contents.mainFrame.url = url;
    contents.emit('did-navigate-in-page', {}, url, true, 1, 1);
  }
  admit();
  const reply = await pending;
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.equal(reply.parsingBatch.state, 'running');
  assert.deepEqual(stops, []);
  assert.equal((await stop()).ok, true);
  assert.deepEqual(stops, ['explicit']);
});

test('a different document invalidates the outstanding request and untrusted IPC cannot stop the batch', async () => {
  const { contents, stops, stop, start, admit } = await fixture();
  assert.equal((await stop({ url: contents.mainFrame.url })).error.code, 'FORBIDDEN');
  const pending = start();
  startNavigation(contents, 'file:///other/index.html', false);
  contents.mainFrame.url = 'file:///other/index.html#review';
  admit();
  assert.equal((await pending).error.code, 'FORBIDDEN');
  assert.equal((await stop()).error.code, 'FORBIDDEN');
  assert.deepEqual(stops, []);
});

test('an admitted batch survives document reload and closes once with its owning window', async () => {
  const { window, contents, stops, start, admit } = await fixture();
  admit();
  assert.equal((await start()).parsingBatch.state, 'running');
  startNavigation(contents, trustedUrl, false);
  assert.deepEqual(stops, []);
  contents.emit('destroyed');
  window.emit('closed');
  assert.deepEqual(stops, ['close']);
});
