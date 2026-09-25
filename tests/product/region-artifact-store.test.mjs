import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { link, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { readRegionPage, stageRegionProduct,
  verifyRegionManifest } from '../../desktop/electron/case/region-artifact-store.ts';

const python = '.runtime/python/python.exe';
const script = `import json,os,sys
sys.dont_write_bytecode=True
sys.path[:0]=['python-core','python-core/tests']
from pathlib import Path
from unittest.mock import patch
from test_region_worker_products import prepare
from desensitizer_core import sidecar_worker as worker
root=Path(sys.argv[1]); request,job,index,materials=prepare(root)
with patch.object(worker,'_open_verified',side_effect=lambda path,identity,directory=False: os.open(path,os.O_RDONLY)),patch.object(worker,'_case_inputs',return_value=(root,job)):
 plan=worker.case_region_final_plan(request,job)['receipt']
 request['method']='sensitive.region-render'; request['params']['input']['planDigest']=plan['planDigest']
 receipt=worker.case_region_render(request,job)['receipt']
print(json.dumps({'plan':plan,'receipt':receipt},ensure_ascii=False))`;

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-artifact-'));
  await mkdir(join(root, '05_发布暂存'));
  const run = spawnSync(python, ['-B', '-c', script, root], { encoding: 'utf8',
    maxBuffer: 4_000_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  assert.equal(run.status, 0, run.stderr);
  const product = JSON.parse(run.stdout);
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const job = join(root, 'job');
  return { root, broker, job, jobIdentity: (await broker.inspect(job)).identity,
    workspaceId: randomUUID(), ...product };
}

test('Main accepts real painted worker page, stores it by digest and verifies restart read', {
  skip: process.platform !== 'win32' || !existsSync(python),
}, async t => {
  const f = await fixture(t);
  const manifest = await stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt);
  assert.equal(existsSync(join(f.root, '05_发布暂存', 'regions', 'current.commit.json')), false,
    'staged pages alone must not publish a manifest after a pre-rename crash');
  assert.equal(manifest.pages.length, 1);
  assert.equal(manifest.planDigest, f.plan.planDigest);
  const original = await readFile(join(f.job, 'region-output', f.receipt.pages[0].name));
  const first = await readRegionPage(f.broker, f.root, manifest, 'm1', 1);
  assert.deepEqual(first, original);
  const second = new NativePathBroker();
  t.after(() => second.close());
  assert.deepEqual(await readRegionPage(second, f.root, manifest, 'm1', 1), original);
  const stored = join(f.root, '05_发布暂存', 'regions', 'pages', `${manifest.pages[0].sha256}.png`);
  await writeFile(stored, 'tampered');
  await assert.rejects(readRegionPage(second, f.root, manifest, 'm1', 1),
    { code: 'SENSITIVE_REGION_MANIFEST_TAMPERED' });
});

test('Main refuses extra worker output files before copying or committing pages', {
  skip: process.platform !== 'win32' || !existsSync(python),
}, async t => {
  const f = await fixture(t);
  await writeFile(join(f.job, 'region-output', 'extra.txt'), 'private');
  await assert.rejects(stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt),
  { code: 'SENSITIVE_REGION_OUTPUT_INVALID' });
  assert.equal(existsSync(join(f.root, '05_发布暂存', 'regions', 'pages',
    `${f.receipt.pages[0].sha256}.png`)), false);
});

test('Main refuses a replaced worker page and a forged pixel receipt', {
  skip: process.platform !== 'win32' || !existsSync(python),
}, async t => {
  const f = await fixture(t);
  const page = join(f.job, 'region-output', f.receipt.pages[0].name);
  await rm(page);
  const outside = join(f.root, 'outside.png');
  await writeFile(outside, 'unsafe');
  await link(outside, page);
  await assert.rejects(stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt),
  { code: 'SENSITIVE_REGION_OUTPUT_INVALID' });
  await rm(page);
  await writeFile(page, 'unsafe');
  const forged = structuredClone(f.receipt);
  forged.pages[0].changedPixelCount = 0;
  await assert.rejects(stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, forged),
  { code: 'SENSITIVE_REGION_OUTPUT_INVALID' });
});

test('Main refuses an existing content-addressed page whose bytes changed', {
  skip: process.platform !== 'win32' || !existsSync(python),
}, async t => {
  const f = await fixture(t);
  const manifest = await stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt);
  await writeFile(join(f.root, '05_发布暂存', 'regions', 'pages',
    `${manifest.pages[0].sha256}.png`), 'unsafe');
  await assert.rejects(stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt),
  { code: 'SENSITIVE_REGION_MANIFEST_TAMPERED' });
});

test('a committed manifest with a missing safe page cannot be read after restart', {
  skip: process.platform !== 'win32' || !existsSync(python),
}, async t => {
  const f = await fixture(t);
  const manifest = await stageRegionProduct(f.broker, f.root, f.workspaceId,
    f.job, f.jobIdentity, f.plan, f.receipt);
  await rm(join(f.root, '05_发布暂存', 'regions', 'pages',
    `${manifest.pages[0].sha256}.png`));
  const restarted = new NativePathBroker();
  t.after(() => restarted.close());
  await assert.rejects(verifyRegionManifest(restarted, f.root, manifest),
    { code: 'SENSITIVE_REGION_MANIFEST_TAMPERED' });
});
