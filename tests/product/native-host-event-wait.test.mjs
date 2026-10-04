import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForHostEvent } from '../../tools/acceptance/native-host-event-wait.mjs';

test('expected protocol refusal still waits for process exit and cleanup', async () => {
  for (const name of ['exited', 'cleaned']) {
    const events = [{ event: 'failed', code: 'HOST_PROTOCOL' }];
    const expected = { event: name, treeReaped: true };
    setTimeout(() => events.push(expected), 10);
    assert.equal(await waitForHostEvent({ events, name, timeoutMs: 500, pollMs: 1 }), expected);
  }
});

test('unexpected refusal prevents preparing or starting a worker', async () => {
  for (const name of ['prepared', 'started']) {
    await assert.rejects(waitForHostEvent({ events: [{ event: 'failed', code: 'HOST_INTEGRITY' }], name, timeoutMs: 50, pollMs: 1 }), /HOST_INTEGRITY/);
  }
});

test('waiting for the refusal returns its exact event', async () => {
  const refusal = { event: 'failed', code: 'HOST_PROTOCOL' };
  assert.equal(await waitForHostEvent({ events: [refusal], name: 'failed', timeoutMs: 50, pollMs: 1 }), refusal);
});

test('missing exit after refusal times out and terminates the host', async () => {
  let terminated = 0;
  await assert.rejects(waitForHostEvent({ events: [{ event: 'failed', code: 'HOST_PROTOCOL' }], name: 'exited', timeoutMs: 10, pollMs: 1, terminate: () => terminated++ }), /Timeout exited/);
  assert.equal(terminated, 1);
});
