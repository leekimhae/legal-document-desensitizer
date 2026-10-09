import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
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
const expectedSources = await json(join(full, 'sources-before.json'));
const expectedInventory = sha(JSON.stringify(expectedSources));
function inventory() {
  const value = JSON.parse(command(process.execPath, [join(prior, 'run-resumed.mjs'), '--preflight']).trim());
  assert.equal(value.sourceCount, 1319); assert.equal(value.inventorySha256, expectedInventory);
  return value;
}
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
  return entries;
}
const state = { task: 'WB-06', scope: 'diagnostic-original-prepareSid-protocol-env-EOF-deadline',
  formalAcceptance: false, base: command('git', ['rev-parse', 'HEAD']).trim(),
  status: 'probe-running', startedAt: new Date().toISOString(), endedAt: null,
  deadlineMs: 60000, changedProductSources: false };
state.probeSha256 = sha(await readFile(join(here, 'prepare-probe.mjs')));
await save('prepare-probe.status.json', state);
try {
  state.inventoryBefore = inventory(); state.evidenceBefore = await preserved();
  state.nativeBefore = natives(); assert.equal(state.nativeBefore.length, 0);
  state.workspaceBefore = await directories(); await save('prepare-probe.status.json', state);
  const { runWithIsolatedTemp } = await import(pathToFileURL(join(repo, 'tools/regression/run-isolated-wb05-final.mjs')).href);
  const { testEnvironment } = await import(pathToFileURL(join(repo, 'tools/regression/test-process.mjs')).href);
  state.isolated = await runWithIsolatedTemp({ command: process.execPath, args: [join(here, 'prepare-probe.mjs')], cwd: repo,
    env: testEnvironment({ ...process.env, pnpm_config_verify_deps_before_run: 'warn' }), receiptPath: join(here, 'prepare-probe.isolated.json') });
  state.result = await json(join(here, 'prepare-probe-result.json'));
  assert.equal(state.result.passed, true); assert.equal(state.isolated.exitCode, 0);
  assert.equal(state.isolated.childExitCode, 0); assert.equal(state.isolated.signal, null); assert.equal(state.isolated.failure, null);
  assert.equal(state.isolated.removed, true); assert.equal(state.isolated.managedCacheRemoved, true);
  state.status = 'probe-passed';
} catch (error) { state.status = 'probe-incomplete'; state.failure = String(error.stack ?? error); }
finally {
  try {
    state.inventoryAfter = inventory(); state.evidenceAfter = await preserved();
    assert.deepEqual(state.evidenceAfter, state.evidenceBefore);
    assert.equal(sha(await readFile(join(here, 'prepare-probe.mjs'))), state.probeSha256);
    state.sourcesEqual = true; state.evidenceEqual = true;
    state.nativeAfter = natives(); state.workspaceAfter = await directories();
    assert.equal(state.nativeAfter.length, 0); assert.deepEqual(state.workspaceAfter, state.workspaceBefore);
  } catch (error) { state.status = 'probe-incomplete'; state.failure = [state.failure, String(error.stack ?? error)].filter(Boolean).join('\n'); }
  state.endedAt = new Date().toISOString(); await save('prepare-probe.status.json', state);
}
console.log(JSON.stringify({ status: state.status, formalAcceptance: false, failure: state.failure }));
process.exitCode = state.status === 'probe-passed' ? 0 : 1;