import assert from 'node:assert/strict';
import test from 'node:test';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import electronPath from 'electron';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { stages, stageFromHash, safeError, networkSignal } from '../../desktop/renderer/src/shell-model.ts';
import { createStatusTask } from '../../desktop/renderer/src/status-task.ts';
import { ERROR_MESSAGES, failure } from '../../desktop/shared/ipc-contract.ts';
import { installationRoot } from '../../desktop/electron/sidecar/service.ts';

const success = { protocolVersion: 1, requestId: '00000000-0000-4000-8000-000000000001', ok: true,
  result: { application: 'case-redactor', ipcVersion: 1, core: 'not-connected' } };

test('the shared brand header renders the canonical SVG, product name and attribution', async (t) => {
  const server = await createServer({
    configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => server.close());
  const { BrandLockup } = await server.ssrLoadModule('/desktop/renderer/src/BrandLockup.tsx');
  const markup = renderToStaticMarkup(createElement(BrandLockup));
  const logo = await readFile(resolve('desktop/assets/brand-logo.svg'), 'utf8');
  assert.ok(markup.includes(logo.trim()));
  assert.match(markup, /<strong>材料脱敏助手<\/strong>/u);
  assert.match(markup, /<small class="brand-credit">金桥百信（深圳）律师事务所 李金海<\/small>/u);
});

test('the window title and recovery screen use the product name, and the window icon resolves from the installation', async () => {
  const root = installationRoot();
  const [page, recovery, mainWindow, icon] = await Promise.all([
    readFile(resolve(root, 'desktop/renderer/index.html'), 'utf8'),
    readFile(resolve(root, 'desktop/renderer/src/ErrorNotice.tsx'), 'utf8'),
    readFile(resolve(root, 'desktop/electron/window.ts'), 'utf8'),
    readFile(resolve(root, 'desktop/assets/app-icon.png')),
  ]);
  assert.match(page, /<title>材料脱敏助手<\/title>/u);
  assert.match(recovery, /材料脱敏助手 · 离线工作模式/u);
  assert.match(mainWindow, /join\(installationRoot\(\), 'desktop', 'assets', 'app-icon\.png'\)/u);
  assert.match(mainWindow, /existsSync\(icon\) \? \{ icon \}/u);
  assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [512, 512]);
});

test('recognition panel exposes explicit safe retries, busy gating, history, failure focus and ignores unmounted results', {timeout:60000}, async () => {
  await access('desktop/renderer/src/RecognitionPanel.tsx');
  const {build}=await import('vite');
  const dir=resolve('artifacts/candidate-11-wave3/recognition-ui');await mkdir(dir,{recursive:true});
  await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},build:{outDir:dir,emptyOutDir:false,lib:{entry:resolve('tests/product/fixtures/recognition-browser.tsx'),name:'RecognitionTest',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
  await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const output=await new Promise((done,reject)=>{
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electronPath,[resolve('tests/product/fixtures/recognition-electron.cjs'),dir],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
    const timer=setTimeout(()=>{child.kill();reject(new Error('Recognition UI timeout'));},45000);
    child.on('error',reject);child.on('close',code=>{clearTimeout(timer);if(code===0)done(output);else reject(new Error(output));});
  });
  assert.match(output,/recognition-ui-passed/);
});
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('five step routes and the explicit recovery link resolve while unknown input defaults safely', () => {
  assert.deepEqual(stages.map((stage) => stage.id), ['import', 'recognize', 'review', 'publish', 'restore']);
  for (const stage of stages) assert.equal(stageFromHash(`#${stage.id}`), stage);
  assert.equal(stageFromHash('#publish/recover').id, 'publish');
  for (const hash of ['', '#unknown', '#REVIEW', '#%72eview', '#review?path=secret', '#__proto__',
    '#workspace-main', '#restore/path', '#publish/recover?path=secret', '#publish/recover/extra']) {
    assert.equal(stageFromHash(hash).id, 'import');
  }
});

test('five stages retain prerequisites and expose the export and restore actions', () => {
  for (const stage of stages) {
    assert.ok(stage.prerequisite.length > 5);
    assert.ok(stage.action.length > 1);
    assert.equal(stage.available, ['publish', 'restore'].includes(stage.id));
  }
});

test('all IPC errors have fixed safe presentation; unknown values never echo exception data', () => {
  for (const code of Object.keys(ERROR_MESSAGES)) {
    const error = safeError(code);
    assert.equal(error.code, code);
    assert.equal(error.message, ERROR_MESSAGES[code]);
    assert.ok(error.title && error.advice);
  }
  for (const input of ['SYNTHETIC_PRIVATE_PATH', '__proto__', null, new Error('secret'), { code: 'TIMEOUT' }]) {
    assert.deepEqual(safeError(input), safeError('INTERNAL_ERROR'));
  }
});

test('network signal distinguishes online, offline and unavailable', () => {
  assert.equal(networkSignal(true), 'online');
  assert.equal(networkSignal(false), 'offline');
  for (const value of [undefined, null, 0, 'true']) assert.equal(networkSignal(value), 'unknown');
});

test('task starts idle, publishes real success, prevents duplicate in-flight requests', async () => {
  const pending = deferred();
  let calls = 0;
  const task = createStatusTask(() => { calls++; return pending.promise; });
  const updates = [];
  const unsubscribe = task.subscribe(() => updates.push(task.getSnapshot().phase));
  assert.equal(task.getSnapshot().phase, 'idle');
  const first = task.start();
  assert.equal(task.getSnapshot().phase, 'running');
  await task.start();
  assert.equal(calls, 1);
  pending.resolve(success);
  await first;
  assert.equal(task.getSnapshot().phase, 'succeeded');
  assert.deepEqual(updates, ['running', 'succeeded']);
  unsubscribe();
  task.dispose();
  assert.equal(updates.length, 2);
});

test('cancel aborts, becomes terminal immediately, and ignores late success', async () => {
  const pending = deferred();
  let signal;
  const task = createStatusTask((options) => { signal = options.signal; return pending.promise; });
  const first = task.start();
  task.cancel();
  assert.equal(signal.aborted, true);
  assert.equal(task.getSnapshot().phase, 'cancelled');
  task.cancel();
  pending.resolve(success);
  await first;
  assert.equal(task.getSnapshot().phase, 'cancelled');
});

test('retry owns a new generation so a late cancelled result cannot overwrite it', async () => {
  const old = deferred();
  const next = deferred();
  let calls = 0;
  const task = createStatusTask(() => (++calls === 1 ? old.promise : next.promise));
  const first = task.start();
  task.cancel();
  const second = task.start();
  old.resolve(failure(null, 'INTERNAL_ERROR'));
  await first;
  assert.equal(task.getSnapshot().phase, 'running');
  next.resolve(success);
  await second;
  assert.equal(task.getSnapshot().phase, 'succeeded');
});

for (const [code, phase] of [['TIMEOUT', 'timed-out'], ['CANCELLED', 'cancelled'], ['INTERNAL_ERROR', 'failed'], ['TRANSPORT_ERROR', 'failed']]) {
  test(`task maps ${code} to ${phase} and permits explicit retry`, async () => {
    let calls = 0;
    const task = createStatusTask(async () => ++calls === 1 ? failure(null, code) : success);
    await task.start();
    assert.equal(task.getSnapshot().phase, phase);
    assert.equal(task.getSnapshot().errorCode, code);
    await task.start();
    assert.equal(task.getSnapshot().phase, 'succeeded');
    assert.equal(task.getSnapshot().errorCode, null);
  });
}

test('unexpected sync/async transport exceptions are sanitized', async () => {
  for (const request of [() => { throw new Error('SYNTHETIC_PRIVATE_PATH'); }, async () => { throw new Error('SYNTHETIC_PRIVATE_PATH'); }]) {
    const task = createStatusTask(request);
    await task.start();
    assert.deepEqual(task.getSnapshot(), { phase: 'failed', errorCode: 'TRANSPORT_ERROR' });
  }
});

test('cleanup aborts work, ignores old results, and allows StrictMode re-subscription', async () => {
  const pending = deferred();
  let signal;
  let updates = 0;
  const task = createStatusTask((options) => { signal = options.signal; return pending.promise; });
  task.subscribe(() => updates++);
  const first = task.start();
  task.dispose();
  assert.equal(signal.aborted, true);
  pending.resolve(success);
  await first;
  assert.equal(updates, 1);
  assert.equal(task.getSnapshot().phase, 'idle');
  task.subscribe(() => updates++);
  await task.start();
  assert.equal(task.getSnapshot().phase, 'succeeded');
  assert.equal(updates, 3);
});
