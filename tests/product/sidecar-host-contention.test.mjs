import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { superviseConversation } from '../../desktop/electron/sidecar/supervisor.ts';
const { SHARED_ACL_CLEANUP_TIMEOUT_MS } = await import('../../desktop/electron/sidecar/service.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));

for (const expire of [false, true]) test(`shared runtime ACL cleanup ${expire ? 'still has a hard deadline' : 'survives a 50 second MinerU lock wait'}`, async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setInterval'] });
  class Host extends EventEmitter {
    killed = false;
    send() {}
    close() { this.emit('close', 0); }
    terminate() { this.killed = true; this.emit('close', 1); }
  }
  const host = new Host(), identity = { protocolVersion: 1, requestId: randomUUID(), caseId: randomUUID(), jobId: randomUUID() };
  const pending = superviseConversation(host, { ...identity, type: 'request', method: 'core.status', params: {}, timeoutMs: 1000 }, {
    signal: new AbortController().signal, onPrepared: async () => {}, onExited: async () => {},
    cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
  });
  pending.catch(() => {});
  const event = (event, extra = {}) => host.emit('message', { protocolVersion: 1, type: 'host', jobId: identity.jobId, event, ...extra });
  event('prepared', { sid: 'S-1-15-2-1-2-3-4-5-6-7' }); await tick();
  event('started', { pid: 123 }); await tick();
  host.emit('message', { ...identity, type: 'result', sequence: 1, result: { core: 'ready' } }); await tick();
  event('exited', { exitCode: 0, stderrBytes: 0, treeReaped: true }); await tick();
  now = 50000; t.mock.timers.tick(10); await tick();
  assert.equal(host.killed, false);
  if (expire) {
    now = 120001; t.mock.timers.tick(10); await tick();
    await assert.rejects(pending, { code: 'ISOLATION_REQUIRED' });
    assert.equal(host.killed, true);
  } else {
    event('cleaned', { runtimeAclRemoved: true, profileDeleted: true });
    assert.equal((await pending).type, 'result');
  }
});

test('real ordinary conversions survive MinerU ACL contention with current service code', () => {
  const log = readFileSync('artifacts/T04.2/ordinary-concurrency-fixed.log', 'utf8');
  assert.match(log, /"status":"passed","formats":\["txt","docx","html","pdf"\]/);
  let exited;
  const waits = [];
  for (const line of log.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    const event = JSON.parse(line);
    if (event.channel !== 'ordinary-observation') continue;
    if (event.event === 'exited') exited = Date.parse(event.time);
    if (event.event === 'cleaned' && exited !== undefined) { waits.push(Date.parse(event.time) - exited); exited = undefined; }
  }
  assert.ok(waits.some(wait => wait > 30000 && wait < SHARED_ACL_CLEANUP_TIMEOUT_MS));
  const proof = JSON.parse(readFileSync('artifacts/T03.2/sidecar-service-acceptance.json', 'utf8'));
  const source = 'desktop/electron/sidecar/service.ts';
  assert.equal(proof.sourceSha256[source], createHash('sha256').update(readFileSync(source, 'utf8').replace(/\r\n/g, '\n')).digest('hex'));
});
