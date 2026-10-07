import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';

const api = () => import('../../tools/wb05/implementation-dashboard.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const receiptPath = 'artifacts/WB-05/generation-store-verification.json';
test('WB05 board closes only with strict current final evidence and retains local synthetic boundary',async()=>{
 const {applyFinalAcceptance,implementationPage}=await api(),{finalProof}=await import('./fixtures/wb05-final-proof.mjs');
 const model={generatedAt:'2026-10-07T00:00:00Z',stages:[{id:'acceptance',group:'acceptance',title:'正式复验',description:'待复验',status:'pending'}],
   currentSource:false,closed:false,productionReady:false,productIntegrationComplete:false,counts:{scoped:0,historical:2,inProgress:3,pending:1},scopedTests:null};
 const value={...finalProof(),closed:true,status:'passed-local-synthetic'};
 assert.equal(applyFinalAcceptance(model,{current:false,value}).closed,false);
 const accepted=applyFinalAcceptance(model,{current:true,value});assert.equal(accepted.closed,true);assert.equal(accepted.productionReady,false);
 assert.match(implementationPage(accepted),/真实断电未实测/);assert.match(implementationPage(accepted),/productionReady=false/);
 value.sourcesAfter['out/native/PathBroker.exe']='f'.repeat(64);assert.equal(applyFinalAcceptance(model,{current:true,value}).closed,false);
});
test('WB05 board displays current regression file progress without borrowing another run',async()=>{
 const {finalRegressionProgress}=await api(),final={runningStep:'full-regression',runId:'current'},regression={measurements:{filesMeasured:1,filesPending:2,
   byCategory:[{targets:[{channel:'wb05-final-current',measuredAt:'2026-10-07T00:00:00Z'}],pending:['b','c']}]}};
 assert.deepEqual(finalRegressionProgress(final,regression),{measured:1,pending:2});
 regression.measurements.byCategory[0].targets[0].channel='wb05-final-old';assert.equal(finalRegressionProgress(final,regression),null);
 regression.measurements.byCategory[0].targets[0].channel='wb05-final-current';regression.measurements.filesMeasured=2;
 assert.equal(finalRegressionProgress(final,regression),null);
});
async function fixture(t) {
  const a = await api(), root = await mkdtemp(join(tmpdir(), 'wb05-board-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  // Synthetic isolated checkout: bind every fixture source; use real immutable logs.
  for (const path of a.STAGE_SOURCES) {
    const bytes = Buffer.from(`synthetic source ${path}`);
    await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), bytes);
    receipt.sourceBindings[path] = receipt.sourceBindingsAfter[path] = sha(bytes);
  }
  for (const path of a.STAGE_ARTIFACTS) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    let bytes = await readFile(path);
    if (path.endsWith('generation-source-before.json')) {
      const before = JSON.parse(bytes); before.sourceBindings = receipt.sourceBindings;
      bytes = Buffer.from(JSON.stringify(before));
    }
    await writeFile(join(root, path), bytes); receipt.artifactBindings[path] = sha(bytes);
  }
  const save = () => writeFile(join(root, receiptPath), JSON.stringify(receipt)); await save();
  return { a, root, receipt, save };
}

test('WB05 implementation board distinguishes scoped foundation from unfinished product acceptance', async t => {
  const { a, root } = await fixture(t), before = await readFile(join(root, receiptPath));
  const model = await a.implementationSnapshot(root);
  assert.equal(model.currentSource, true); assert.equal(model.scopedTests.passed, 38);
  assert.deepEqual(model.counts, { scoped: 2, historical: 0, inProgress: 3, pending: 1 });
  assert.equal(model.stages.find(s => s.id === 'readers').status, 'in-progress');
  assert.match(model.stages.find(s => s.id === 'readers').description, /容器保存与幂等对账/);
  assert.match(model.stages.find(s => s.id === 'readers').description, /限定文本业务链验证通过/);
  assert.equal(model.stages.find(s=>s.id==='publication').status,'in-progress');
  assert.match(model.stages.find(s=>s.id==='publication').description,/仍待当前来源整体验收/);
  assert.equal(model.closed, false); assert.equal(model.productionReady, false);
  assert.equal(model.productIntegrationComplete, false);
  const html = a.implementationPage(model);
  for (const text of ['仅本阶段验证', '实施中 · 尚未完成', '全部案件读者', '发布与受控授权', '显式副本迁移', '最终产品复验', 'WB05-11', '历史记录'])
    assert.ok(html.includes(text), text);
  assert.deepEqual(await readFile(join(root, receiptPath)), before, 'snapshot is read-only');
});

test('WB05 board downgrades source drift or deletion to history without retaining a current pass', async t => {
  const { a, root } = await fixture(t);
  const path = join(root, a.STAGE_SOURCES[0]); await writeFile(path, 'changed');
  let model = await a.implementationSnapshot(root);
  assert.equal(model.currentSource, false); assert.equal(model.scopedTests, null);
  assert.deepEqual(model.counts, { scoped: 0, historical: 2, inProgress: 3, pending: 1 });
  assert.ok(a.implementationPage(model).includes('需要当前来源复验'));
  await rm(path); model = await a.implementationSnapshot(root); assert.equal(model.currentSource, false);
  assert.equal(model.closed, false);
});

test('WB05 board rejects fabricated completion, incomplete bindings and changed evidence', async t => {
  const { a, root, receipt, save } = await fixture(t), original = structuredClone(receipt);
  for (const patch of [{ closed: true }, { productionReady: true }, { productIntegrationComplete: true },
    { testCount: 39 }, { exitCode: 1 }, { cancelled: 1 }, { generatedAt: 'invalid' },
    { sourceUnchanged: false }, { cleanup: { complete: false } }, { checks: { lint: 0, typecheck: 1, schema: 0 } }]) {
    Object.assign(receipt, patch); await save(); await assert.rejects(a.implementationSnapshot(root));
    Object.assign(receipt, structuredClone(original));
  }
  receipt.sourceBindingsAfter[a.STAGE_SOURCES[0]] = sha('mismatch'); await save();
  await assert.rejects(a.implementationSnapshot(root)); Object.assign(receipt, structuredClone(original));
  receipt.artifactBindings['../outside'] = sha('forbidden'); await save();
  await assert.rejects(a.implementationSnapshot(root)); Object.assign(receipt, structuredClone(original));
  delete receipt.sourceBindings[a.STAGE_SOURCES[0]]; await save();
  await assert.rejects(a.implementationSnapshot(root)); Object.assign(receipt, structuredClone(original));
  await save(); await writeFile(join(root, 'artifacts/WB-05/generation-verified.log'), '# pass 38\n');
  await assert.rejects(a.implementationSnapshot(root));
});

test('WB05 board validates actual exit, test totals and cleanup even when changed evidence is rebound', async t => {
  const { a, root, receipt, save } = await fixture(t);
  for (const [path, bytes] of [
    ['artifacts/WB-05/generation-verified.exit', Buffer.from('1\n')],
    ['artifacts/WB-05/generation-verified.log', Buffer.from('# tests 38\n# pass 38\n# fail 0\n# skipped 1\n')],
    ['artifacts/WB-05/generation-cleanup.json', Buffer.from(JSON.stringify({ nativeProcessCount: 1, nativeProcesses: [{}] }))],
  ]) {
    const original = await readFile(join(root, path)), oldHash = receipt.artifactBindings[path];
    await writeFile(join(root, path), bytes); receipt.artifactBindings[path] = sha(bytes); await save();
    await assert.rejects(a.implementationSnapshot(root));
    await writeFile(join(root, path), original); receipt.artifactBindings[path] = oldHash;
  }
});

test('WB05 board server is GET-only, no-store and refuses corrupt evidence', async t => {
  const { a, root } = await fixture(t), server = a.createImplementationServer(root);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  let response = await fetch(url); assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(response.headers.get('content-security-policy').includes("default-src 'none'"));
  assert.equal((await fetch(url + '/evidence')).status, 200);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  assert.equal((await fetch(url + '/unknown')).status, 404);
  await writeFile(join(root, receiptPath), '{}');
  response = await fetch(url); assert.equal(response.status, 503);
  assert.ok((await response.text()).includes('证据暂不可读'));
});

test('WB05 board refuses duplicate or contradictory test summaries after evidence rebinding', async t => {
  const { a, root, receipt, save } = await fixture(t);
  const path = 'artifacts/WB-05/generation-verified.log', original = await readFile(join(root, path));
  for (const suffix of ['\n# pass 37\n# fail 1\n', '\n# tests 38\n# suites 0\n# pass 38\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n']) {
    const bytes = Buffer.concat([original, Buffer.from(suffix)]);
    await writeFile(join(root, path), bytes); receipt.artifactBindings[path] = sha(bytes); await save();
    await assert.rejects(a.implementationSnapshot(root));
  }
});
