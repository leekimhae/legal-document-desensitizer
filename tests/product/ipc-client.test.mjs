import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createDispatcher } from '../../desktop/electron/ipc/dispatcher.ts';
const module = await import('../../desktop/shared/ipc-client.ts').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const status = { application: 'case-redactor', ipcVersion: 1, core: 'not-connected' };
function bridge(invoke) {
  assert.equal(typeof module.createBridge, 'function', 'IPC bridge is not implemented');
  return module.createBridge(invoke);
}
function client(api) {
  assert.equal(typeof module.createClient, 'function', 'IPC client is not implemented');
  return module.createClient(api);
}
const success = (requestId) => ({ protocolVersion: 1, requestId, ok: true, result: status });

test('preload permits only named API calls and rejects extra fields before sending', async () => {
  let sent = 0;
  const api = bridge(async (channel, payload) => {
    sent++;
    assert.equal(channel, 'case-redactor:request:v1');
    assert.equal(payload.method, 'app.status');
    assert.deepEqual(payload.params, {});
    return success(payload.requestId);
  });
  assert.deepEqual(Object.keys(api).sort(), ['cancel', 'getStatus']);
  assert.equal((await api.getStatus({ requestId: randomUUID() })).ok, true);
  assert.equal((await api.getStatus({ requestId: randomUUID(), path: '/private' })).error.code, 'INVALID_REQUEST');
  assert.equal((await api.getStatus(null)).error.code, 'INVALID_REQUEST');
  assert.equal((await api.cancel({ requestId: randomUUID(), targetRequestId: 'bad' })).error.code, 'INVALID_REQUEST');
  assert.equal(sent, 1);
});

test('malformed, mismatched and thrown responses become safe typed errors', async () => {
  for (const invoke of [
    async () => success(randomUUID()),
    async (_channel, input) => ({ ...success(input.requestId), secret: '/private' }),
    async () => ({ secret: '/private' }),
  ]) {
    const result = await bridge(invoke).getStatus({ requestId: randomUUID() });
    assert.equal(result.error.code, 'INVALID_RESPONSE');
    assert.doesNotMatch(JSON.stringify(result), /private|secret|stack/);
  }
  const result = await bridge(() => { throw new Error('C:/private secret'); }).getStatus({ requestId: randomUUID() });
  assert.equal(result.error.code, 'TRANSPORT_ERROR');
  assert.doesNotMatch(JSON.stringify(result), /private|secret|stack/);
});

test('preload times out a silent transport and sends bounded best-effort cancellation', async () => {
  const cancellations = [];
  const api = bridge((channel, payload) => {
    if (channel === 'case-redactor:cancel:v1') cancellations.push(payload);
    return new Promise(() => {});
  });
  const requestId = randomUUID();
  assert.equal((await api.getStatus({ requestId, timeoutMs: 10 })).error.code, 'TIMEOUT');
  assert.equal(cancellations.length, 1);
  assert.equal(cancellations[0].targetRequestId, requestId);
});

test('Renderer AbortSignal cancels through the actual bridge and dispatcher', async () => {
  let aborted = false;
  const server = createDispatcher(({ signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { aborted = true; resolve(status); }, { once: true });
  }));
  const api = bridge((channel, input) => channel.endsWith('request:v1') ? server.request(input) : server.cancel(input));
  const controller = new AbortController();
  const pending = client(api).getStatus({ signal: controller.signal });
  await delay(0);
  controller.abort();
  assert.equal((await pending).error.code, 'CANCELLED');
  await delay(0);
  assert.equal(aborted, true);
  server.dispose();
});

test('pre-aborted requests perform no IPC and bad renderer responses are rejected', async () => {
  let sent = 0;
  const api = { getStatus: async () => { sent++; return success(randomUUID()); }, cancel: async () => {} };
  const controller = new AbortController();
  controller.abort();
  assert.equal((await client(api).getStatus({ signal: controller.signal })).error.code, 'CANCELLED');
  assert.equal(sent, 0);
  assert.equal((await client(api).getStatus()).error.code, 'INVALID_RESPONSE');
});

test('renderer deadline works even when a broken bridge never responds', async () => {
  let target;
  const api = {
    getStatus: async () => new Promise(() => {}),
    cancel: async (input) => { target = input.targetRequestId; throw new Error('private'); },
  };
  const result = await client(api).getStatus({ timeoutMs: 10 });
  assert.equal(result.error.code, 'TIMEOUT');
  assert.equal(target, result.requestId);
});

test('successful calls remove AbortSignal listeners and never send late cancellation', async () => {
  let cancelled = false;
  const controller = new AbortController();
  const api = { getStatus: async (input) => success(input.requestId), cancel: async () => { cancelled = true; } };
  assert.equal((await client(api).getStatus({ signal: controller.signal })).ok, true);
  controller.abort();
  await delay(0);
  assert.equal(cancelled, false);
});

test('aborting a silent bridge clears the renderer deadline timer immediately', async (t) => {
  const nativeClear = globalThis.clearTimeout;
  let cleared = 0;
  t.mock.method(globalThis, 'clearTimeout', (timer) => { cleared++; nativeClear(timer); });
  const controller = new AbortController();
  const api = { getStatus: () => new Promise(() => {}), cancel: async () => ({}) };
  const pending = client(api).getStatus({ timeoutMs: 10, signal: controller.signal });
  await delay(0);
  controller.abort();
  assert.equal((await pending).error.code, 'CANCELLED');
  assert.equal(cleared, 1, 'aborted client retained its deadline timer');
});
