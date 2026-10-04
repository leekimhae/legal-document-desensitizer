import assert from 'node:assert/strict';
import test from 'node:test';

const subject = await import('../../tools/portable/journey/ui-ipc-observer.mjs').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});

function surface() {
  const handlers = new Map();
  return { handlers, handle(channel, handler) { handlers.set(channel, handler); return this; } };
}

test('actual IPC observer preserves event, raw request, handler receiver and result identity', async () => {
  assert.equal(typeof subject.observeIpcRegistrations, 'function');
  const ipc = surface(), event = {}, request = { action: 'release.publish', reviewer: 'synthetic' };
  const result = { ok: true, result: { releaseId: 'actual-version' } }, receiver = {};
  const records = [], registrations = [], origin = { seq: 3, id: 'publish', kind: 'click', selector: 'button' };
  const restore = subject.observeIpcRegistrations(ipc, { origin: () => origin, record: (row) => records.push(row),
    registered: (channel) => registrations.push(channel) });
  const registrationResult = ipc.handle('case-redactor:release:v1', async function (receivedEvent, raw) {
    assert.equal(this, receiver); assert.equal(receivedEvent, event); assert.equal(raw, request);
    return result;
  });
  assert.equal(registrationResult, ipc);
  assert.deepEqual(registrations, ['case-redactor:release:v1']);
  origin.id = 'later-control';
  // Context is captured at invocation, then stable across the asynchronous response.
  const pending = ipc.handlers.get('case-redactor:release:v1').call(receiver, event, request);
  origin.id = 'another-control';
  assert.equal(await pending, result);
  assert.equal(records.length, 1); assert.equal(records[0].request, request); assert.equal(records[0].response, result);
  assert.equal(records[0].channel, 'caseRelease'); assert.equal(records[0].action, 'release.publish');
  assert.equal(records[0].origin.id, 'later-control');
  restore();
  assert.equal(ipc.handle.name, 'handle');
  assert.equal(await ipc.handlers.get('case-redactor:release:v1').call(receiver, event, request), result);
});

test('actual handler rejection is rethrown unchanged and retained in observation', async () => {
  assert.equal(typeof subject.observeIpcRegistrations, 'function');
  const ipc = surface(), records = [], refusal = new Error('named handler refusal');
  subject.observeIpcRegistrations(ipc, { record: (row) => records.push(row) });
  ipc.handle('case-redactor:case:v1', () => { throw refusal; });
  await assert.rejects(ipc.handlers.get('case-redactor:case:v1')({}, { action: 'region.final-plan' }), (e) => e === refusal);
  assert.equal(records[0].error, refusal); assert.equal(records[0].response, undefined);
});

test('unrelated channels and duplicate installation retain the original registration', async () => {
  assert.equal(typeof subject.observeIpcRegistrations, 'function');
  const ipc = surface(), original = ipc.handle, handler = () => 'untouched';
  const restore = subject.observeIpcRegistrations(ipc, { record() { throw new Error('unexpected observation'); } });
  ipc.handle('unrelated', handler); assert.equal(ipc.handlers.get('unrelated'), handler);
  assert.throws(() => subject.observeIpcRegistrations(ipc, { record() {} }), /already observed/u);
  restore(); assert.equal(ipc.handle, original); restore(); assert.equal(ipc.handle, original);
});
