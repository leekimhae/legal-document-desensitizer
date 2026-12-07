import assert from 'node:assert/strict';
import { workspaceRequestSchema } from '../../desktop/shared/workspace-contract.ts';
import { PDF_OCR_TIMEOUT_MS } from '../../desktop/shared/pdf-ocr-limits.ts';

test('workspace routing action admits bounded modes and rejects path, workspace injection and missing timeout', () => {
  const base={protocolVersion:1,requestId:randomUUID(),action:'route-material',materialId:randomUUID(),mode:'auto',timeoutMs:840000};
  assert.equal(workspaceRequestSchema.safeParse(base).success,true);
  assert.equal(workspaceRequestSchema.safeParse({protocolVersion:1,requestId:randomUUID(),action:'list-routes'}).success,true);
  assert.equal(workspaceRequestSchema.safeParse({...base,timeoutMs:PDF_OCR_TIMEOUT_MS}).success,true);
  for(const extra of [{mode:'unknown'},{materialId:'not-uuid'},{timeoutMs:undefined},{timeoutMs:0},{timeoutMs:PDF_OCR_TIMEOUT_MS+1},{path:'C:/private'},{workspaceId:randomUUID()}]) assert.equal(workspaceRequestSchema.safeParse({...base,...extra}).success,false);
});
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const module = await import('../../desktop/electron/ipc/dispatcher.ts').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});
const status = { application: 'case-redactor', ipcVersion: 1, core: 'not-connected' };
const request = (extra = {}) => ({
  protocolVersion: 1, requestId: randomUUID(), method: 'app.status', params: {}, timeoutMs: 200, ...extra,
});
const cancel = (targetRequestId) => ({ protocolVersion: 1, requestId: randomUUID(), targetRequestId });
function dispatcher(handler = async () => status) {
  assert.equal(typeof module.createDispatcher, 'function', 'IPC dispatcher is not implemented');
  return module.createDispatcher(handler);
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('valid status request returns a schema-bound result with its correlation ID', async () => {
  const server = dispatcher();
  const input = request();
  assert.deepEqual(await server.request(input), {
    protocolVersion: 1, requestId: input.requestId, ok: true, result: status,
  });
  server.dispose();
});

test('malformed, unknown and version-mismatched requests never execute handlers', async () => {
  let executions = 0;
  const server = dispatcher(() => { executions++; return status; });
  for (const [input, code] of [
    [null, 'INVALID_REQUEST'],
    [request({ protocolVersion: 2 }), 'UNSUPPORTED_VERSION'],
    [request({ method: 'files.read' }), 'UNKNOWN_METHOD'],
    [request({ params: { path: 'C:/private/case' } }), 'INVALID_REQUEST'],
    [request({ extra: true }), 'INVALID_REQUEST'],
    [request({ timeoutMs: '10' }), 'INVALID_REQUEST'],
    [request({ timeoutMs: 0 }), 'INVALID_REQUEST'],
    [request({ timeoutMs: 30_001 }), 'INVALID_REQUEST'],
    [request({ requestId: 'C:/private/case' }), 'INVALID_REQUEST'],
  ]) {
    const result = await server.request(input);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
    assert.doesNotMatch(JSON.stringify(result), /private|path|files\.read/);
  }
  assert.equal(executions, 0);
  server.dispose();
});

test('invalid handler output and exceptions cannot leak private details', async () => {
  for (const [handler, code] of [
    [() => ({ ...status, path: 'C:/private/case' }), 'INVALID_RESPONSE'],
    [() => { throw new Error('secret C:/private/case'); }, 'INTERNAL_ERROR'],
    [async () => { throw { secret: 'private-case' }; }, 'INTERNAL_ERROR'],
  ]) {
    const server = dispatcher(handler);
    const result = await server.request(request());
    assert.equal(result.error.code, code);
    assert.doesNotMatch(JSON.stringify(result), /secret|private|stack/);
    server.dispose();
  }
});

test('timeout aborts work once and discards a late successful result', async () => {
  const job = deferred();
  let signal;
  const server = dispatcher((context) => { signal = context.signal; return job.promise; });
  const input = request({ timeoutMs: 15 });
  const response = await server.request(input);
  assert.equal(response.error.code, 'TIMEOUT');
  assert.equal(signal.aborted, true);
  job.resolve(status);
  await delay(0);
  assert.equal(response.error.code, 'TIMEOUT');
  assert.equal((await server.cancel(cancel(input.requestId))).result.cancelled, false);
  server.dispose();
});

test('cancellation settles the target and separately acknowledges whether it was active', async () => {
  const job = deferred();
  let signal;
  const server = dispatcher((context) => { signal = context.signal; return job.promise; });
  const input = request();
  const pending = server.request(input);
  await delay(0);
  const cancellation = cancel(input.requestId);
  assert.deepEqual(await server.cancel(cancellation), {
    protocolVersion: 1, requestId: cancellation.requestId, ok: true, result: { cancelled: true },
  });
  assert.equal((await pending).error.code, 'CANCELLED');
  assert.equal(signal.aborted, true);
  assert.equal((await server.cancel(cancel(input.requestId))).result.cancelled, false);
  job.resolve(status);
  server.dispose();
});

test('a window cannot cancel another window request even if it knows the ID', async () => {
  const job = deferred();
  const first = dispatcher(() => job.promise);
  const second = dispatcher();
  const input = request();
  const pending = first.request(input);
  assert.equal((await second.cancel(cancel(input.requestId))).result.cancelled, false);
  job.resolve(status);
  assert.equal((await pending).ok, true);
  first.dispose(); second.dispose();
});

test('duplicate IDs never execute again, including after cancellation and completion', async () => {
  const server = dispatcher();
  const input = request();
  assert.equal((await server.request(input)).ok, true);
  assert.equal((await server.request(input)).error.code, 'DUPLICATE_REQUEST');
  const cancellation = cancel(randomUUID());
  assert.equal((await server.cancel(cancellation)).ok, true);
  assert.equal((await server.cancel(cancellation)).result.cancelled, false);
  assert.equal((await server.cancel({ ...cancel(randomUUID()), surprise: 1 })).error.code, 'INVALID_REQUEST');
  server.dispose();
});

test('closing a document aborts pending work and blocks new calls', async () => {
  let signal;
  const job = deferred();
  const server = dispatcher((context) => { signal = context.signal; return job.promise; });
  const pending = server.request(request());
  await delay(0);
  server.dispose();
  assert.equal((await pending).error.code, 'CANCELLED');
  assert.equal(signal.aborted, true);
  assert.equal((await server.request(request())).error.code, 'FORBIDDEN');
  job.resolve(status);
});

test('cancelled but uncooperative handlers still occupy execution slots', async () => {
  const job = deferred();
  const server = dispatcher(() => job.promise);
  const requests = Array.from({ length: 32 }, () => request({ timeoutMs: 10_000 }));
  const pending = requests.map((input) => server.request(input));
  await delay(0);
  for (const input of requests) await server.cancel(cancel(input.requestId));
  assert.equal((await server.request(request())).error.code, 'RESOURCE_LIMIT');
  assert.equal((await Promise.all(pending)).every((item) => item.error.code === 'CANCELLED'), true);
  job.resolve(status);
  await delay(0);
  assert.equal((await server.request(request())).ok, true);
  server.dispose();
});

test('request-ID budget rejects excess traffic without evicting replay protection', async () => {
  const server = dispatcher();
  const first = request();
  await server.request(first);
  for (let index = 1; index < 4096; index++) {
    assert.equal((await server.request(request())).ok, true);
  }
  assert.equal((await server.request(request())).error.code, 'RESOURCE_LIMIT');
  assert.equal((await server.request(first)).error.code, 'DUPLICATE_REQUEST');
  server.dispose();
});

test('document replacement does not release execution capacity still held by old handlers', async () => {
  assert.equal(typeof module.createExecutionBudget, 'function', 'window execution budget is not implemented');
  const budget = module.createExecutionBudget();
  const job = deferred();
  const first = module.createDispatcher(() => job.promise, budget);
  const pending = Array.from({ length: 32 }, () => first.request(request({ timeoutMs: 10_000 })));
  await delay(0);
  first.dispose();
  await Promise.all(pending);
  const replacement = module.createDispatcher(() => status, budget);
  assert.equal((await replacement.request(request())).error.code, 'RESOURCE_LIMIT');
  job.resolve(status);
  await delay(0);
  assert.equal((await replacement.request(request())).ok, true);
  replacement.dispose();
});

test('admitted work remains cancellable after request-ID capacity and no-op cancel traffic', async () => {
  const job = deferred();
  let waiting = false;
  let signal;
  const server = dispatcher((context) => {
    if (!waiting) return status;
    signal = context.signal;
    return job.promise;
  });
  for (let index = 0; index < 4095; index++) await server.request(request());
  waiting = true;
  const input = request({ timeoutMs: 10_000 });
  const pending = server.request(input);
  await delay(0);
  try {
    for (let index = 0; index < 4096; index++) await server.cancel(cancel(randomUUID()));
    const cancellation = cancel(input.requestId);
    assert.equal((await server.cancel(cancellation)).result?.cancelled, true);
    assert.equal((await pending).error.code, 'CANCELLED');
    assert.equal(signal.aborted, true);
    assert.equal((await server.cancel(cancellation)).error.code, 'DUPLICATE_REQUEST');
  } finally { server.dispose(); job.resolve(status); }
});
