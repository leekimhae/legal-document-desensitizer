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
const runId = 'a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022';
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

const previous = join(repo, 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d');
const original = await json(join(previous, 'sources-before.json'));
const current = await snapshot();
await save('sources-at-interruption.json', current);
assert.equal(Object.keys(current).length, 1319);
assert.deepEqual(current, original, 'source drift since completed full');
const native = nativeProcesses(); assert.equal(native.length, 0);
const workspace = await workspaceDirectories();
const originalStatus = await json(join(previous, 'status.json'));
assert.deepEqual(workspace, originalStatus.cleanup.workspaceBefore);
const hashes = Object.fromEntries(await Promise.all(['status.json', 'test.log', 'test.isolated.json', 'full-regression-acceptance.json', 'full-regression.log', 'full-regression.isolated.json', 'sources-before.json'].map(async name => [name, sha(await readFile(join(previous, name)))])));
await save('interruption.json', {task:'WB-06',status:'interrupted',closed:false,productionReady:false,powerLossTested:false,observedAt:new Date().toISOString(),reason:'original orchestrator and native processes absent; product-test completion receipt unavailable',previousRun:'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d',base:command('git',['rev-parse','HEAD']).trim(),sourcesEqual:true,sourceCount:1319,originalRawSha256:hashes,native,workspaceEqual:true});
console.log(JSON.stringify({sourceCount:1319,sourcesEqual:true,native:0,workspaceEqual:true}));
