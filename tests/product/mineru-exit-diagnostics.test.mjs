import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { superviseConversation } from '../../desktop/electron/sidecar/supervisor.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));
class Host extends EventEmitter {
  send() {}
  close() { this.emit('close', 0); }
  terminate() { this.emit('close', 1); }
}

async function observeExit({ exitCode, stderrBytes = 0, terminalType = null, observer, abortBeforeStarted = false } = {}) {
  const host = new Host();
  const input = { protocolVersion: 1, type: 'request', method: 'core.status', requestId: randomUUID(),
    jobId: randomUUID(), caseId: randomUUID(), timeoutMs: 5000, params: {} };
  const observations = [], abort = new AbortController();
  const result = superviseConversation(host, input, {
    signal: abort.signal, onPrepared: async () => {}, onExited: async () => {},
    onDiagnostic(source, payload) { observations.push({ source, payload }); observer?.(source, payload); },
  });
  result.catch(() => {});
  const event = async (event, fields) => {
    host.emit('message', { protocolVersion: 1, type: 'host', event, jobId: input.jobId, ...fields });
    await tick();
  };
  await event('prepared', { sid: 'S-1-15-2-1-2-3-4-5-6-7' });
  if (abortBeforeStarted) abort.abort();
  await event('started', { pid: 5644 });
  if (terminalType) {
    host.emit('message', { protocolVersion: 1, type: terminalType, requestId: input.requestId,
      jobId: input.jobId, caseId: input.caseId, sequence: 1,
      ...(terminalType === 'result' ? { result: { core: 'ready' } } : { error: { code: 'MODEL_LOAD_FAILED', message: '模型加载失败。' } }) });
    await tick();
  }
  await event('exited', { exitCode, stderrBytes, treeReaped: true });
  await event('cleaned', { runtimeAclRemoved: true, profileDeleted: true });
  return { observations, result };
}

test('native crash observations retain the real PID, signed exit code and absent terminal', async () => {
  const { observations, result } = await observeExit({ exitCode: -1073741819 });
  await assert.rejects(result, { code: 'TRANSPORT_ERROR' });
  const started = observations.find(row => row.payload.phase === 'started' && row.source === 'main');
  const exited = observations.find(row => row.payload.phase === 'exited');
  assert.equal(started?.payload.pid, 5644);
  assert.equal(exited?.payload.pid, 5644);
  assert.equal(exited?.payload.exitCode, -1073741819);
  assert.equal(exited?.payload.stderrBytes, 0);
  assert.equal(exited?.payload.terminalState, 'none');
});

test('successful terminal and stderr counts remain distinct in exit observations', async () => {
  const { observations, result } = await observeExit({ exitCode: 0, stderrBytes: 37, terminalType: 'result' });
  await assert.rejects(result, { code: 'PROTOCOL_ERROR' });
  const exited = observations.find(row => row.payload.phase === 'exited').payload;
  assert.equal(exited.exitCode, 0);
  assert.equal(exited.stderrBytes, 37);
  assert.equal(exited.terminalState, 'result');
});

test('an error terminal keeps its own state and observers cannot change cleanup outcome', async () => {
  const { observations, result } = await observeExit({ exitCode: 1, terminalType: 'error', observer() { throw Error('observer'); } });
  await assert.rejects(result, { code: 'MODEL_LOAD_FAILED' });
  assert.equal(observations.find(row => row.payload.phase === 'exited').payload.terminalState, 'error');
});

test('a started event arriving after cancellation still records the PID before termination', async () => {
  const { observations, result } = await observeExit({ exitCode: 1, abortBeforeStarted: true });
  await assert.rejects(result, { code: 'CANCELLED' });
  const started = observations.find(row => row.payload.phase === 'started' && row.source === 'main');
  assert.equal(started?.payload.pid, 5644);
  assert.equal(started?.payload.terminalState, 'none');
  assert.equal(observations.find(row => row.payload.phase === 'exited').payload.pid, 5644);
});

test('diagnostic files persist exit facts while accepting historical field sets', async t => {
  const { createMineruDiagnosticTrace, diagnosticPayload, parseMineruDiagnosticPayload } = await import('../../desktop/electron/sidecar/mineru-diagnostics.ts');
  const root = mkdtempSync(join(tmpdir(), 'mineru-exit-diagnostic-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspaceId = randomUUID(), jobId = randomUUID();
  const old = { phase: 'worker-progress', outcome: 'observed', elapsedMs: 4, code: null, osError: null, errno: null, winerror: null, count: 40 };
  assert.equal(parseMineruDiagnosticPayload(old).pid, null);
  const trace = createMineruDiagnosticTrace({ internalRoot: root, workspaceId, jobId });
  trace.note('main', diagnosticPayload('exited', 'failed', { pid: 5644, exitCode: -1073741819, stderrBytes: 0, terminalState: 'none' }));
  trace.finish('failed', 'TRANSPORT_ERROR');
  const [exit] = readFileSync(join(root, '.mineru-diagnostics', workspaceId, jobId + '.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(exit.pid, 5644);
  assert.equal(exit.exitCode, -1073741819);
  assert.equal(exit.stderrBytes, 0);
  assert.equal(exit.terminalState, 'none');
  assert.throws(() => parseMineruDiagnosticPayload({ ...old, stderrBytes: -1 }));
  assert.throws(() => parseMineruDiagnosticPayload({ ...old, terminalState: 'arbitrary-output' }));
});

test('truncation retains one real start and exit after an earlier failure without unbounded growth', async t => {
  const { createMineruDiagnosticTrace, diagnosticPayload } = await import('../../desktop/electron/sidecar/mineru-diagnostics.ts');
  const root = mkdtempSync(join(tmpdir(), 'mineru-truncated-exit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspaceId = randomUUID(), jobId = randomUUID();
  const trace = createMineruDiagnosticTrace({ internalRoot: root, workspaceId, jobId });
  trace.note('main', diagnosticPayload('fault', 'failed', { code: 'TRANSPORT_ERROR' }));
  const progress = diagnosticPayload('worker-progress', 'observed', { count: 40 });
  for (let i = 0; i < 500; i++) trace.note('worker', progress);
  assert.equal(trace.stats().truncated, true);
  const started = diagnosticPayload('started', 'passed', { pid: 5644, terminalState: 'none' });
  const exited = diagnosticPayload('exited', 'failed', { pid: 5644, exitCode: -1073741819, stderrBytes: 0, terminalState: 'none' });
  for (let i = 0; i < 500; i++) {
    trace.note('main', started);
    trace.note('main', exited);
  }
  trace.finish('failed', 'TRANSPORT_ERROR');
  const records = readFileSync(join(root, '.mineru-diagnostics', workspaceId, jobId + '.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.filter(row => row.phase === 'started').length, 1);
  assert.equal(records.filter(row => row.phase === 'exited').length, 1);
  assert.equal(records.find(row => row.phase === 'exited').exitCode, -1073741819);
  assert.equal(records.at(-1).event, 'final');
  assert.ok(records.length <= 256);
  assert.ok(trace.stats().bytes <= 128 * 1024);
});
