import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { releaseRequestSchema, releaseResponseSchema, matchesReleaseResponse }
  from '../../desktop/shared/release-contract.ts';
import { SENSITIVE_RECOVERY_WARNING_FACTS, renderRecoveryWarning }
  from '../../desktop/shared/sensitive-contract.ts';

const workspaceId = randomUUID();
const request = (action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...extra });
const lines = renderRecoveryWarning(2, 3);
const warning = { warningSha256: 'a'.repeat(64), facts: [...SENSITIVE_RECOVERY_WARNING_FACTS],
  warningText: SENSITIVE_RECOVERY_WARNING_FACTS.map(key => lines[key]).join('\n'), recordCount: 2, valueCount: 3 };
const grant = { grantId: 'b'.repeat(32), warningSha256: warning.warningSha256 };
const confirm = () => request('recovery.confirm', { warningSha256: warning.warningSha256,
  warningText: warning.warningText, actor: 'lawyer-001' });
const run = () => request('recovery.run', { grantId: grant.grantId, clientToken: randomUUID() });

test('recovery actions admit closed metadata and cannot carry a key or destination', () => {
  for (const input of [request('recovery.warning'), confirm(), run()]) {
    assert.equal(releaseRequestSchema.safeParse(input).success, true, input.action);
    for (const extra of [{ key: 'secret' }, { target: 'C:\\outside' }, { envelope: {} }])
      assert.equal(releaseRequestSchema.safeParse({ ...input, ...extra }).success, false);
  }
  const input = request('recovery.warning');
  const response = { protocolVersion: 1, requestId: input.requestId, ok: true, result: warning };
  assert.equal(releaseResponseSchema.safeParse(response).success, true);
  assert.equal(matchesReleaseResponse(input, response), true);
  assert.equal(releaseResponseSchema.safeParse({ ...response, result: { ...warning,
    facts: warning.facts.slice(1) } }).success, false);
  assert.equal(releaseResponseSchema.safeParse({ ...response, result: { ...warning,
    warningText: 'empty warning' } }).success, false);
});

async function fixture(options={}) {
  const { createReleaseRecoveryController } = await import(
    '../../desktop/electron/release/release-recovery-controller.ts');
  const stats = { opens: 0, confirmations: 0, runs: 0, cancelled: 0, reclaimed: 0 };
  let drift = false, failRun = false;
  const controller = createReleaseRecoveryController({
    open: async () => {
      stats.opens++;
      return { warning, confirm: async () => { stats.confirmations++; return grant; },
        run: async () => { stats.runs++; if (failRun) throw Object.assign(Error(), { code: 'CANCELLED' });
          return { recordCount: 2, valueCount: 3, target: '04_审计与恢复/recovered-mapping.json',
            operationId: randomUUID(), containerSha256: 'c'.repeat(64) }; },
        checkBinding: async () => { if (drift) throw Object.assign(Error(), { code: 'SENSITIVE_RECOVERY_INPUT_INVALID' }); },
        cancel: () => { stats.cancelled++; }, reclaim: async () => { stats.reclaimed++; return options.reclaim?options.reclaim():true; } };
    },
  });
  return { controller, stats, drift: () => { drift = true; }, failRun: () => { failRun = true; } };
}
const alive = () => true;
const signal = new AbortController().signal;

test('warning and confirmation reuse one live engine; edited text never confirms', async () => {
  const f = await fixture();
  assert.equal((await f.controller.warning(request('recovery.warning'), alive, signal)).ok, true);
  assert.equal((await f.controller.warning(request('recovery.warning'), alive, signal)).ok, true);
  assert.equal(f.stats.opens, 1);
  assert.equal((await f.controller.confirm({ ...confirm(), warningText: 'tampered' }, alive, signal)).error.code,
    'SENSITIVE_RECOVERY_WARNING_DRIFT');
  assert.equal(f.stats.confirmations, 0);
  assert.equal((await f.controller.confirm(confirm(), alive, signal)).ok, true);
  assert.equal((await f.controller.confirm(confirm(), alive, signal)).error.code,
    'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY');
  assert.equal(f.stats.confirmations, 1);
  f.controller.cancelActive();
  assert.equal(await f.controller.reclaim(), true);
});
test('idle navigation cancellation drains automatically and prevents a competing recovery before cleanup',async()=>{
  let finish;const cleanup=new Promise(resolve=>{finish=resolve;});
  const f=await fixture({reclaim:()=>cleanup});
  await f.controller.warning(request('recovery.warning'),alive,signal);
  await f.controller.confirm(confirm(),alive,signal);
  f.controller.cancelActive();
  assert.equal(f.controller.hasLiveWork(),true);
  const reply=f.controller.warning(request('recovery.warning'),alive,signal);
  const observed=await Promise.race([reply,new Promise(resolve=>setImmediate(()=>resolve(null)))]);
  finish(true);await reply;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(observed?.error?.code,'BUSY');
  assert.equal(f.controller.hasLiveWork(),false,'navigation must not need an explicit reclaim call');
  assert.equal((await f.controller.run(run(),alive,signal)).error.code,'SENSITIVE_RECOVERY_GRANT_UNKNOWN');
  assert.equal(f.stats.reclaimed,1);
});
test('automatic navigation cleanup failure leaves the whole release channel isolated',async()=>{
  const f=await fixture({reclaim:()=>false});
  await f.controller.warning(request('recovery.warning'),alive,signal);f.controller.cancelActive();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.controller.hasIsolationFailure(),true);
  assert.equal((await f.controller.warning(request('recovery.warning'),alive,signal)).error.code,'ISOLATION_REQUIRED');
});

test('run spends before invoking engine; cancellation cannot replay a grant', async () => {
  const f = await fixture();
  await f.controller.warning(request('recovery.warning'), alive, signal);
  await f.controller.confirm(confirm(), alive, signal);
  f.failRun();
  assert.equal((await f.controller.run(run(), alive, signal)).error.code, 'CANCELLED');
  assert.equal((await f.controller.run(run(), alive, signal)).error.code, 'SENSITIVE_RECOVERY_GRANT_SPENT');
  assert.equal(f.stats.runs, 1);
  assert.equal(f.stats.reclaimed, 1);
});

test('mapping drift closes the engine and old grants do not survive cancellation or new controller', async () => {
  const f = await fixture();
  await f.controller.warning(request('recovery.warning'), alive, signal);
  await f.controller.confirm(confirm(), alive, signal);
  f.drift();
  assert.equal((await f.controller.run(run(), alive, signal)).error.code, 'SENSITIVE_RECOVERY_INPUT_INVALID');
  assert.equal(f.stats.runs, 0);
  assert.equal(f.stats.reclaimed, 1);
  const fresh = await fixture();
  assert.equal((await fresh.controller.run(run(), alive, signal)).error.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN');
  assert.equal((await fresh.controller.warning(request('recovery.warning'), () => false, signal)).error.code, 'FORBIDDEN');
  assert.equal(fresh.stats.opens, 0);
});

test('dead callers cannot inspect a live confirmation; cancelled live grants cannot run', async () => {
  const f = await fixture();
  await f.controller.warning(request('recovery.warning'), alive, signal);
  await f.controller.confirm(confirm(), alive, signal);
  assert.equal((await f.controller.confirm(confirm(), () => false, signal)).error.code, 'FORBIDDEN');
  f.controller.cancelActive();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await f.controller.run(run(), alive, signal)).error.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN');
  assert.equal(f.stats.runs, 0);
  assert.equal(await f.controller.reclaim(), true);
});
