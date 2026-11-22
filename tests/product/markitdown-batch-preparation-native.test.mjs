import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mkdtemp, mkdir, copyFile, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { ParsingBatchService } from '../../desktop/electron/sidecar/parsing-batch-service.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';
import { MarkitdownPrepareGate } from '../../desktop/electron/sidecar/markitdown-prepare.ts';
import { installationRoot } from '../../desktop/electron/sidecar/service.ts';

// Batch recovery checks the offline OCR installation even for all-TXT batches.
// Run this integration target from an ASCII install with the complete offline runtimes.
const supported = process.platform === 'win32' && /^[\x20-\x7e]+$/.test(installationRoot());
for (const cancel of [false, true]) test(`real R4-14 TXT pair: ${cancel ? 'close during shared prepare' : 'convert both'}`,
 {timeout: 180000, skip:supported ? false : 'requires an ASCII Windows offline installation'}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'markitdown-pair-'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0'), publish = join(root, 'publish');
  await mkdir(store.internalRoot); await mkdir(publish);
  const workspace = await store.createV2(publish, 'Synthetic pair');
  const names = ['01-同名甲-合成.txt', '02-同名乙-合成.txt'];
  for (const name of names) {
    await copyFile(new URL('../../artifacts/WB-08/r4-round18-20261122-14/payload/runner/materials/positive/' + name, import.meta.url), join(root, name));
  }
  const imported = await importSelected(store, workspace.workspaceId, names.map(name => join(root, name)));
  const batch = new ParsingBatchService(store);
  t.after(async () => { await batch.close(); await rm(root, {recursive:true, force:true}); });
  let admissions = 0, prepares = 0, starts = 0, preparing = false, overlap = false;
  let ready;
  const waiting = new Promise(resolve => { ready = resolve; });
  const gate = MarkitdownPrepareGate.prototype.acquire, send = NativeHostTransport.prototype.send, emit = NativeHostTransport.prototype.emit;
  t.mock.method(MarkitdownPrepareGate.prototype, 'acquire', function(signal) {
    admissions++;
    if (admissions === 2 && prepares === 1) ready();
    return gate.call(this, signal);
  });
  t.mock.method(NativeHostTransport.prototype, 'send', function(frame) {
    const result = send.call(this, frame);
    if (frame.type === 'host.prepare') {
      overlap ||= preparing; preparing = true; prepares++;
      if (admissions === 2 && prepares === 1) ready();
    }
    return result;
  });
  t.mock.method(NativeHostTransport.prototype, 'emit', function(event, ...args) {
    if (event === 'message' && args[0]?.event === 'started') { starts++; preparing = false; }
    return emit.call(this, event, ...args);
  });
  const start = performance.now();
  const {batchId} = batch.start({workspaceId:workspace.workspaceId, materialIds:imported.documents.map(d => d.materialId), mode:'auto', timeoutMs:840000});
  let closeMs;
  if (cancel) {
    await Promise.race([waiting, batch.drain().then(() => { throw Error('batch finished before the prepare barrier: '+JSON.stringify(batch.status(workspace.workspaceId,batchId))); })]);
    const closeAt = performance.now();
    await batch.close();
    closeMs = Math.round(performance.now() - closeAt);
    assert.ok(closeMs < 25_000, `paired prepare close took ${closeMs} ms`);
  } else await batch.drain();
  const {items} = batch.status(workspace.workspaceId, batchId);
  const elapsedMs = Math.round(performance.now() - start);
  assert.deepEqual(items.map(i => i.state), Array(2).fill(cancel ? 'cancelled' : 'succeeded'), JSON.stringify({admissions,prepares,starts,items}));
  assert.equal(prepares, cancel ? 1 : 2); assert.equal(starts, cancel ? 0 : 2);
  assert.equal(overlap, false); assert.equal(batch.requiresRecovery, false);
  assert.deepEqual(await readdir(join(store.internalRoot, '.sidecar-runtime')), []);
  assert.equal((await readdir(join(store.internalRoot, workspace.workspaceId, '04_审计与恢复'))).some(n => n.startsWith('.path-lease')), false);
  const dir = join(root, 'markitdown-diagnostics'), logs = [];
  for (const name of await readdir(dir)) logs.push((await readFile(join(dir, name), 'utf8')).trim().split('\n').map(JSON.parse));
  assert.equal(logs.length, 2);
  for (const rows of logs) {
    assert.equal(rows.at(-1).event, 'final'); assert.equal(rows.at(-1).code, cancel ? 'CANCELLED' : null);
    assert.ok(rows.every(r => r.firstExpiredPhase === null));
    if (!cancel) assert.deepEqual(rows.filter(r => r.event === 'reached').map(r => r.phase),
      ['prepare','prepared','grant-applied','started','worker-terminal','exited','cleaned']);
  }
  if (cancel) {
    const queued = logs.find(rows => rows.length === 2), active = logs.find(rows => rows.some(r => r.phase === 'cleaned'));
    assert.ok(queued && active);
    assert.ok(queued.at(-1).elapsedMs < active.at(-1).elapsedMs, 'queued sibling must cancel before active native cleanup finishes');
  }
  await store.open(workspace.workspaceId);
  t.diagnostic(JSON.stringify({prepares, starts, elapsedMs, closeMs, attemptMs:items.map(i => i.route?.attempts[0]?.durationMs)}));
});
