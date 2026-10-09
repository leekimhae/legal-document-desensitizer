// WB-06 execution record. Imports the existing cleanup-enforcing launcher.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openSync, closeSync } from 'node:fs';
import { readFile, writeFile, readdir, copyFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const runId = '31030954-972c-4e0d-8cf8-52a9aa1209bc';
const prior = join(repo, 'artifacts/WB-06/candidate-81b5a959-f114-40f3-9ac5-188314433a02');
const moduleRoots = ['desktop', 'python-core', 'tests', 'tools', 'contracts', 'templates', 'demo', 'references'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const save = async (name, value) => writeFile(join(here, name), JSON.stringify(value, null, 2) + '\n');
function command(command, args) {
  const row = spawnSync(command, args, { cwd: repo, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(row.error, undefined);
  assert.equal(row.status, 0, row.stderr);
  return row.stdout;
}
const fixed = [...new Set([
  ...Object.keys(await json(join(prior, 'sources-before.json'))),
  ...Object.keys((await json(join(prior, 'sources-supplement-before.json'))).entries),
  '.npmrc', 'python-core/requirements-markitdown.lock', 'python-core/requirements-mineru.lock',
])];
async function snapshot() {
  const tracked = command('git', ['ls-files', '-z', '--', ...moduleRoots]).split('\0').filter(Boolean);
  // Git's exclude-standard also honors this checkout's local/global exclusions
  // for generated Demo output and Python caches, while detecting new source.
  const discovered = command('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', ...moduleRoots]).split('\0').filter(Boolean);
  const payload = [];
  async function walk(path) {
    for (const entry of await readdir(join(repo, path), { withFileTypes: true })) {
      const next = `${path}/${entry.name}`;
      if (entry.isDirectory()) await walk(next);
      else { assert.equal(entry.isFile(), true, `unexpected payload entry ${next}`); payload.push(next); }
    }
  }
  for (const path of ['out/main', 'out/preload', 'out/renderer']) await walk(path);
  for (const entry of await readdir(join(repo, 'out/native'), { withFileTypes: true })) if (entry.isFile() && /\.exe$/i.test(entry.name)) payload.push(`out/native/${entry.name}`);
  const paths = [...new Set([...fixed, ...tracked, ...discovered, ...payload])].sort();
  return Object.fromEntries(await Promise.all(paths.map(async path => [path, sha(await readFile(join(repo, path)))])));
}
function nativeProcesses() {
  const raw = command('powershell.exe', ['-NoProfile', '-Command',
    "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(SidecarHost|MineruHost|MarkItDownHost|PathBroker|AppContainerHarness|SecretPrompt)\\.exe$' -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match '2026案件脱敏软件|wb05-final-temp-') } | Select-Object ProcessId,ParentProcessId,Name,CreationDate) | ConvertTo-Json -Compress"]);
  const value = raw.trim() ? JSON.parse(raw) : [];
  return Array.isArray(value) ? value : [value];
}
async function workspaceDirectories() {
  const result = {};
  for (const path of ['.runtime', '.runtime/case-engine-recovery', '.runtime/t032-native-fixture']) {
    try { result[path] = (await readdir(join(repo, path), { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).sort(); }
    catch (e) { if (e.code !== 'ENOENT') throw e; result[path] = []; }
  }
  return result;
}
if (process.argv.includes('--preflight')) {
  const sources = await snapshot();
  const added = Object.keys(sources).filter(path => !fixed.includes(path));
  if (added.length) console.log(JSON.stringify({ unexpectedInventory: added }));
  assert.equal(Object.keys(sources).length, 1319);
  console.log(JSON.stringify({ mode: 'read-only-preflight', sourceCount: 1319, inventorySha256: sha(JSON.stringify(sources)) }));
  process.exit(0);
}
async function assertOriginalEvidence() {
  const anchor = await json(join(repo, 'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022/interruption.json'));
  for (const [name, expected] of Object.entries(anchor.originalRawSha256)) {
    assert.equal(sha(await readFile(join(repo, 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d', name))), expected, 'original evidence changed: ' + name);
  }
  return true;
}
const state = { task: 'WB-06', scope: 'local-windows-synthetic-static-followup-after-native-test-failure', runId,
  base: command('git', ['rev-parse', 'HEAD']).trim(), status: 'running', closed: false,
  productionReady: false, powerLossTested: false, startedAt: new Date().toISOString(), endedAt: null,
  orchestratorSha256: sha(await readFile(fileURLToPath(import.meta.url))),
  environment: { platform: process.platform, node: process.version, pnpm: command(process.env.ComSpec, ['/d', '/s', '/c', 'pnpm --version']).trim(), pnpm_config_verify_deps_before_run: 'warn' },
  sourceCount: 0, steps: [], cleanup: {}, failure: null };
let before;
try {
  await assertOriginalEvidence();
  before = await snapshot(); state.sourceCount = Object.keys(before).length;
  assert.equal(state.sourceCount, 1319, 'unexpected source inventory; review before running');
  await save('sources-before.json', before);
  state.cleanup.nativeBefore = nativeProcesses(); assert.equal(state.cleanup.nativeBefore.length, 0);
  state.cleanup.workspaceBefore = await workspaceDirectories();
  await save('status.json', state);
  const launcher = pathToFileURL(join(repo, 'tools/regression/run-isolated-wb05-final.mjs')).href;
  const environment = pathToFileURL(join(repo, 'tools/regression/test-process.mjs')).href;
  const completedRun = join(repo, 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d');
  const oldState = await json(join(completedRun, 'status.json'));
  const completedFull = oldState.steps.find(s => s.name === 'full-regression');
  assert.equal(state.base, 'b10e6efd7154d3b735a2c6d04d0869a93efa7c1e');
  assert.deepEqual(before, await json(join(completedRun, 'sources-before.json')));
  assert.equal(completedFull.exitCode, 0); assert.equal(completedFull.signal, null); assert.equal(completedFull.launchError, null);
  for (const [key,value] of Object.entries({exitCode:0,childExitCode:0,signal:null,failure:null,removed:true,managedCacheRemoved:true})) assert.equal(completedFull.isolated[key],value);
  const completedReport = await json(join(completedRun, 'full-regression-acceptance.json'));
  assert.equal(completedReport.status, 'passed'); assert.equal(completedReport.carriedFromPrevious.length, 0);
  assert.equal(completedReport.measurements.casesRead, 3490); assert.equal(completedReport.measurements.casesPassed, 3490);
  assert.equal(completedReport.measurements.filesMeasured, 414); assert.equal(completedReport.measurements.filesPending, 0);
  const fullBytes = await readFile(join(completedRun, 'full-regression-acceptance.json'));
  assert.equal(sha(fullBytes), sha(await readFile(join(repo, 'artifacts/T09.1/full-regression-acceptance.json'))));
  assert.equal(completedFull.logSha256, sha(await readFile(join(completedRun, 'full-regression.log'))));
  state.completedFullGate = {reference:'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d',reportSha256:sha(fullBytes),sameFrozenSource:true,originalStep:completedFull};
  await save('status.json',state);
  const specs = [
    ...['lint', 'typecheck', 'schema:check', 'build'].map(name => [name.replace(':', '-'), process.env.ComSpec, ['/d', '/s', '/c', `pnpm ${name}`]]),
  ];
  for (const [name, executable, args] of specs) {
    const row = { name, command: executable, args, startedAt: new Date().toISOString(), endedAt: null, seconds: null,
      log: `${name}.log`, isolatedReceipt: `${name}.isolated.json`, exitCode: null };
    state.steps.push(row); await save('status.json', state);
    console.log(`WB06 frozen step: ${name}`);
    const started = performance.now(), fd = openSync(join(here, row.log), 'w');
    const wrapper = `import {runWithIsolatedTemp} from ${JSON.stringify(launcher)}; import {testEnvironment} from ${JSON.stringify(environment)}; const r=await runWithIsolatedTemp({command:${JSON.stringify(executable)},args:${JSON.stringify(args)},cwd:${JSON.stringify(repo)},env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath:${JSON.stringify(join(here, row.isolatedReceipt))}}); console.log(JSON.stringify(r)); process.exitCode=r.exitCode;`;
    let result;
    try { result = spawnSync(process.execPath, ['--input-type=module', '-e', wrapper], { cwd: repo, windowsHide: true, stdio: ['ignore', fd, fd] }); }
    finally { closeSync(fd); }
    row.exitCode = result.status; row.signal = result.signal; row.launchError = result.error?.message ?? null;
    row.endedAt = new Date().toISOString(); row.seconds = (performance.now() - started) / 1000;
    row.logSha256 = sha(await readFile(join(here, row.log)));
    row.isolated = await json(join(here, row.isolatedReceipt));
    if (name === 'full-regression') await copyFile(join(repo, 'artifacts/T09.1/full-regression-acceptance.json'), join(here, 'full-regression-acceptance.json'));
    await save('status.json', state);
    assert.equal(row.exitCode, 0, `${name} failed`); assert.equal(row.signal, null); assert.equal(row.launchError, null);
    for (const [key, value] of Object.entries({ exitCode: 0, childExitCode: 0, signal: null, failure: null, removed: true, managedCacheRemoved: true })) assert.equal(row.isolated[key], value, `${name} ${key}`);
  }
  state.status = 'checks-passed';
} catch (e) { state.status = 'incomplete'; state.failure = String(e.stack ?? e); }
finally {
  try {
    state.originalEvidenceEqual = await assertOriginalEvidence();
    const after = await snapshot(); await save('sources-after.json', after);
    state.sourcesEqual = before !== undefined && JSON.stringify(before) === JSON.stringify(after);
    state.originalFrozenSourcesEqual = JSON.stringify(after) === JSON.stringify(await json(join(repo, 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d', 'sources-before.json')));
    assert.equal(state.originalFrozenSourcesEqual, true);
    state.sourceDrift = before ? [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(p => before[p] !== after[p]) : [];
    state.cleanup.nativeAfter = nativeProcesses(); state.cleanup.workspaceAfter = await workspaceDirectories();
    state.cleanup.addedWorkspaceDirectories = Object.fromEntries(Object.entries(state.cleanup.workspaceAfter).map(([p, names]) => [p, names.filter(n => !state.cleanup.workspaceBefore?.[p]?.includes(n))]));
    assert.equal(state.sourcesEqual, true); assert.equal(state.cleanup.nativeAfter.length, 0);
    assert.ok(Object.values(state.cleanup.addedWorkspaceDirectories).every(names => names.length === 0));
  } catch (e) { state.status = 'incomplete'; state.failure = [state.failure, String(e.stack ?? e)].filter(Boolean).join('\n'); }
  state.endedAt = new Date().toISOString(); await save('status.json', state);
}
console.log(JSON.stringify({ status: state.status, sourceCount: state.sourceCount, sourcesEqual: state.sourcesEqual, steps: state.steps.map(s => [s.name, s.exitCode]), failure: state.failure }));
process.exitCode = state.status === 'checks-passed' ? 0 : 1;
