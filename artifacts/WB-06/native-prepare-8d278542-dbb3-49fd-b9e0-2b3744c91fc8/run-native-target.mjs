import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {captureInventory} from '../prepare-fix-20261009/source-inventory.mjs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const prior = join(repo, 'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022');
const full = join(repo, 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const save = async (name, value) => writeFile(join(here, name), JSON.stringify(value, null, 2) + '\n');
function command(executable, args) {
  const row = spawnSync(executable, args, { cwd: repo, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(row.error, undefined); assert.equal(row.status, 0, row.stderr);
  return row.stdout;
}
const expectedInventory = sha(JSON.stringify(await captureInventory(repo)));
async function inventory() { const map=await captureInventory(repo);const value={mode:'read-only-current-inventory',sourceCount:Object.keys(map).length,inventorySha256:sha(JSON.stringify(map))};assert.equal(value.sourceCount,1319);assert.equal(value.inventorySha256,expectedInventory);return value;}
function natives() {
  const output = command('powershell.exe', ['-NoProfile', '-Command',
    "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(SidecarHost|MineruHost|MarkItDownHost|PathBroker|AppContainerHarness|SecretPrompt)\\.exe$' -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match '2026案件脱敏软件|wb05-final-temp-') } | Select-Object ProcessId,ParentProcessId,Name,CreationDate) | ConvertTo-Json -Compress"]);
  const value = output.trim() ? JSON.parse(output) : [];
  return Array.isArray(value) ? value : [value];
}
async function directories() {
  const result = {};
  for (const path of ['.runtime', '.runtime/case-engine-recovery', '.runtime/t032-native-fixture']) {
    result[path] = (await readdir(join(repo, path), { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).sort();
  }
  return result;
}
const anchor = await json(join(prior, 'interruption.json'));
async function preserved() {
  const entries = {};
  for (const [name, expected] of Object.entries(anchor.originalRawSha256)) {
    entries['original/' + name] = sha(await readFile(join(full, name)));
    assert.equal(entries['original/' + name], expected);
  }
  for (const name of ['status.json', 'test.log', 'test.isolated.json']) entries['failed-resume/' + name] = sha(await readFile(join(prior, name)));
  const firstDiagnostic = join(repo, 'artifacts/WB-06/readiness-diagnostic-11c6ecb4-4587-47ea-9a0a-104813918056');
  for (const name of ['status.json', 'diagnostic.log', 'diagnostic.isolated.json',
    'prepare-probe.status.json', 'prepare-probe.log', 'prepare-probe-result.json']) {
    entries['first-diagnostic/' + name] = sha(await readFile(join(firstDiagnostic, name)));
  }
  return entries;
}
const state = { task: 'WB-06', scope: 'targeted-original-v1-after-approved-bounded-prepare-fix',
  runId: '8d278542-dbb3-49fd-b9e0-2b3744c91fc8', base: command('git', ['rev-parse', 'HEAD']).trim(),
  status: 'targeted-running', formalAcceptance: false, productionReady: false, powerLossTested: false,
  startedAt: new Date().toISOString(), endedAt: null, filter: '^final region plan',
  expectedSelectedTests: 1, unselectedVariant: 'WB05 v2', productPrepareBudgetMs: {minimum:60000,maximum:120000}, workerAndCleanupDeadlinesUnchanged: true, closed: false };
state.observerSha256 = sha(await readFile(join(here, 'observe-host.mjs')));
state.orchestratorSha256 = sha(await readFile(fileURLToPath(import.meta.url)));
await save('status.json', state);
try {
  state.inventoryBefore = await inventory(); state.evidenceBefore = await preserved();
  state.nativeBefore = natives(); assert.equal(state.nativeBefore.length, 0);
  state.workspaceBefore = await directories(); await save('status.json', state);
  const { runWithIsolatedTemp } = await import(pathToFileURL(join(repo, 'tools/regression/run-isolated-wb05-final.mjs')).href);
  const { testEnvironment } = await import(pathToFileURL(join(repo, 'tools/regression/test-process.mjs')).href);
  state.args = ['--import', pathToFileURL(join(here, 'observe-host.mjs')).href, '--test', '--test-reporter=tap', '--test-concurrency=1',
    '--test-name-pattern=^final region plan', 'tests/product/region-case-chain.test.mjs'];
  await save('status.json', state);
  const receiptPath=join(here,'native-target.isolated.json');const logPath=join(here,'native-target.log');
  const wrapper=`import {runWithIsolatedTemp} from ${JSON.stringify(pathToFileURL(join(repo,'tools/regression/run-isolated-wb05-final.mjs')).href)};import {testEnvironment} from ${JSON.stringify(pathToFileURL(join(repo,'tools/regression/test-process.mjs')).href)};const r=await runWithIsolatedTemp({command:process.execPath,args:${JSON.stringify(state.args)},cwd:${JSON.stringify(repo)},env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath:${JSON.stringify(receiptPath)}});console.log(JSON.stringify(r));process.exitCode=r.exitCode;`;
  const fd=openSync(logPath,'w');let launch;try{launch=spawnSync(process.execPath,['--input-type=module','-e',wrapper],{cwd:repo,windowsHide:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}
  assert.equal(launch.error,undefined);state.isolated=await json(receiptPath);state.launcherExitCode=launch.status;assert.equal(launch.status,0);assert.equal(launch.signal,null);
  const log=await readFile(logPath,'utf8');state.logSha256=sha(await readFile(logPath));state.counts={};
  for(const [key,n] of Object.entries({tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0})){const matches=[...log.matchAll(new RegExp('^# '+key+' (\\d+)\\r?$','gm'))];assert.equal(matches.length,1);state.counts[key]=Number(matches[0][1]);assert.equal(state.counts[key],n,'selected native test count '+key);}
  assert.equal(state.isolated.exitCode, 0); assert.equal(state.isolated.childExitCode, 0);
  assert.equal(state.isolated.signal, null); assert.equal(state.isolated.failure, null);
  assert.equal(state.isolated.removed, true); assert.equal(state.isolated.managedCacheRemoved, true);
  state.status = 'targeted-passed';
} catch (error) { state.status = 'targeted-incomplete'; state.failure = String(error.stack ?? error); }
finally {
  try {
    state.inventoryAfter = await inventory(); state.evidenceAfter = await preserved();
    assert.deepEqual(state.evidenceAfter, state.evidenceBefore);
    assert.equal(sha(await readFile(join(here, 'observe-host.mjs'))), state.observerSha256);
    state.sourcesEqual = true; state.evidenceEqual = true;
    state.nativeAfter = natives(); state.workspaceAfter = await directories();
    assert.equal(state.nativeAfter.length, 0); assert.deepEqual(state.workspaceAfter, state.workspaceBefore);
  } catch (error) { state.status = 'targeted-incomplete'; state.failure = [state.failure, String(error.stack ?? error)].filter(Boolean).join('\n'); }
  state.endedAt = new Date().toISOString(); await save('status.json', state);
}
console.log(JSON.stringify({ status: state.status, formalAcceptance: false, failure: state.failure }));
process.exitCode = state.status === 'targeted-passed' ? 0 : 1;
