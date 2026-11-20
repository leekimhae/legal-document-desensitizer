import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { DocumentRoutingService } from '../../desktop/electron/sidecar/document-routing-service.ts';
import { bindSidecarLifetime } from '../../desktop/electron/sidecar/lifetime.ts';
import { withStartupRecovery } from '../../desktop/electron/workspace/workspace-controller.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const request = action => ({ protocolVersion: 1, requestId: randomUUID(), action });

function fixture(t, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let time = 0, handled = 0;
  const calls = [], reports = [];
  const child = phase => ({
    recover: async recovery => { calls.push(phase); await options[phase]?.(recovery); },
    close: options.close ?? (async () => {}),
  });
  const store = { recover: async signal => { calls.push('workspace-scan'); await options.workspace?.(signal); } };
  const router = new DocumentRoutingService(store, {
    now: () => time,
    sidecar: child('markitdown'), mineru: child('mineru'),
    records: { recover: async () => { calls.push('route-records'); await options.records?.(); } },
    onStartupRecovery: rows => { reports.push(rows); },
  });
  const controller = withStartupRecovery(store, {
    handle: async () => { handled++; return 'handled'; },
  }, () => router.recoverStartup());
  return { router, controller, calls, reports, handled: () => handled,
    advance(ms) { time += ms; t.mock.timers.tick(ms); },
    advanceClock(ms) { time += ms; } };
}

test('mount status shares a bounded startup attempt and timeout never admits later requests', async t => {
  const hung = deferred();
  let recoverySignal;
  const f = fixture(t, { mineru: options => { recoverySignal = options.signal; return hung.promise; } });
  const status = f.controller.handle(request('status'));
  const concurrent = f.controller.handle(request('status'));
  await tick();
  f.advance(24_999);
  await tick();
  assert.equal(f.reports.length, 0);
  f.advance(1);
  for (const reply of await Promise.all([status, concurrent])) {
    assert.equal(reply.ok, false);
    assert.equal(reply.error.code, 'WORKSPACE_RECOVERY');
  }
  assert.equal(recoverySignal.aborted, true);
  assert.deepEqual(f.calls, ['markitdown', 'mineru']);
  assert.deepEqual(f.reports.flat().filter(row => row.outcome === 'failed'), [
    { phase: 'mineru', elapsedMs: 25_000, outcome: 'failed', code: 'TIMEOUT' },
    { phase: 'startup', elapsedMs: 25_000, outcome: 'failed', code: 'TIMEOUT' },
  ]);
  hung.resolve();
  await tick();
  assert.equal((await f.controller.handle(request('create'))).error.code, 'WORKSPACE_RECOVERY');
  await assert.rejects(f.router.list(randomUUID()), { code: 'TRANSPORT_ERROR' });
  assert.equal(f.handled(), 0);
  assert.equal(f.reports.length, 1);
  assert.deepEqual(f.calls, ['markitdown', 'mineru']);
});

test('the monotonic deadline also rejects a result that arrives before the timer callback', async t => {
  const records = deferred();
  const f = fixture(t, { records: () => records.promise });
  const status = f.controller.handle(request('status'));
  await tick();
  f.advanceClock(25_001);
  records.resolve();
  assert.equal((await status).error.code, 'WORKSPACE_RECOVERY');
  assert.equal(f.reports[0].at(-1).code, 'TIMEOUT');
  assert.equal(f.handled(), 0);
});

test('startup publishes only closed timing fields and preserves one retry and one shared workspace scan', async t => {
  const secret = 'C:\\Users\\私人姓名\\private material.txt';
  let attempts = 0;
  const f = fixture(t, { markitdown: ({ recoverWorkspaces }) => {
    assert.equal(recoverWorkspaces, false);
    if (++attempts === 1) throw Object.assign(Error(secret), { code: secret, path: secret });
  } });
  assert.equal(await f.controller.handle(request('status')), 'handled');
  assert.deepEqual(f.calls, ['markitdown', 'mineru', 'markitdown', 'workspace-scan', 'route-records']);
  const [rows] = f.reports;
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ['code', 'elapsedMs', 'outcome', 'phase']);
    assert(Number.isSafeInteger(row.elapsedMs) && row.elapsedMs >= 0);
  }
  assert(rows.some(row => row.phase === 'markitdown' && row.code === 'TRANSPORT_ERROR'));
  assert(rows.some(row => row.phase === 'markitdown-retry' && row.outcome === 'passed'));
  assert(!JSON.stringify(rows).includes('私人姓名'));
});

test('normal window close cancels hung recovery and waits at most two seconds for recovery cleanup', async t => {
  const hung = deferred();
  let aborted = false, quits = 0, prevented = 0, closeCalls = 0;
  const f = fixture(t, {
    mineru: ({ signal }) => { signal.addEventListener('abort', () => { aborted = true; }, { once: true }); return hung.promise; },
    close: () => { closeCalls++; return hung.promise; },
  });
  const app = new EventEmitter(), window = new EventEmitter();
  app.quit = () => { quits++; };
  bindSidecarLifetime(app, window, f.router);
  const pending = f.controller.handle(request('status'));
  await tick();
  window.emit('closed');
  for (let i = 0; i < 2; i++) app.emit('before-quit', { preventDefault: () => { prevented++; } });
  assert.equal((await pending).error.code, 'WORKSPACE_RECOVERY');
  assert.equal(aborted, true);
  f.advance(1_999);
  await tick();
  assert.equal(quits, 0);
  f.advance(1);
  await tick();
  assert.equal(quits, 1);
  assert.equal(prevented, 2);
  assert.equal(closeCalls, 2);
  assert.equal(f.reports[0].at(-1).code, 'CANCELLED');
  assert.deepEqual(f.calls, ['markitdown', 'mineru']);
});

test('timeout during the workspace scan prevents route-record recovery and keeps startup blocked', async t => {
  const scan = deferred();
  let signal;
  const f = fixture(t, { workspace: value => { signal = value; return scan.promise; } });
  const status = f.controller.handle(request('status'));
  await tick();
  f.advance(25_000);
  assert.equal((await status).error.code, 'WORKSPACE_RECOVERY');
  assert.equal(signal.aborted, true);
  scan.resolve();
  await tick();
  assert.deepEqual(f.calls, ['markitdown', 'mineru', 'workspace-scan']);
  assert.equal((await f.controller.handle(request('status'))).error.code, 'WORKSPACE_RECOVERY');
});

test('ordinary service cleanup after successful startup still waits for its result', async t => {
  const cleanup = deferred();
  const f = fixture(t, { close: () => cleanup.promise });
  assert.equal(await f.controller.handle(request('status')), 'handled');
  let closed = false;
  const closing = f.router.close().then(() => { closed = true; });
  await tick();
  f.advance(2_001);
  await tick();
  assert.equal(closed, false);
  cleanup.resolve();
  await closing;
});

test('native recovery abort disposes its transport even when close never arrives', async t => {
  const { recoverNativeHost } = await import('../../desktop/electron/sidecar/recovery.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = new EventEmitter(), controller = new AbortController(), sent = [], terminated = [];
  host.send = message => { sent.push(message.type); };
  host.terminate = detach => { terminated.push(detach); };
  const work = recoverNativeHost(host, 'unused', 'unused', 600_000, controller.signal);
  controller.abort();
  await assert.rejects(work, { code: 'CANCELLED' });
  assert.deepEqual(sent, ['host.recover']);
  assert.deepEqual(terminated, [true]);
  for (const event of ['message', 'fault', 'close']) assert.equal(host.listenerCount(event), 0);
  t.mock.timers.tick(600_000);
  assert.deepEqual(terminated, [true]);
});

test('aborting native recovery path validation releases a pending broker request', {
  skip: process.platform !== 'win32' || !existsSync('out/native/PathBroker.exe'),
}, async () => {
  const controller = new AbortController(), broker = new NativePathBroker(controller.signal);
  const inspection = broker.inspect(process.cwd());
  controller.abort();
  await assert.rejects(inspection, { code: 'PATH_IO' });
  await broker.close();
  await assert.rejects(broker.inspect(process.cwd()), { code: 'PATH_IO' });
});
