// Current source freeze; serialize the three Windows/AppContainer groups.
import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { closeoutSources, resumeSources } from './task-dashboard.mjs';
const base = 'artifacts/WB-05/';
const groups = [
  ['resume-python-verified', ['artifacts/WB-05/run-resume-python.py'], 'python'],
  ['resume-runtime-privacy-verified', ['release-recovery', 'release-audit', 'release-publish', 'release-access'].map(n => `tests/product/${n}-engine-session.test.mjs`)],
  ['resume-signature-native-verified', ['release-sign-intent', 'release-sign-controller', 'release-sign-engine-session', 'release-sign-job', 'signature-native-writer'].map(n => `tests/product/${n}.test.mjs`)],
  ['resume-rollback-verified', ['tests/product/release-rollback-engine-session.test.mjs']],
];
const board = JSON.parse(readFileSync('artifacts/T08.4/release-signature-acceptance.json', 'utf8'));
const python = JSON.parse(readFileSync(base + 'resume-python-affected-final.log', 'utf8').split(/\r?\n/u).find(l => l.startsWith('{"errors":')));
const paths = [...new Set([...closeoutSources, ...resumeSources, ...Object.keys(board.sourceSha256),
  ...groups.flatMap(g => g[1]), 'artifacts/WB-05/run-resume-native.mjs',
  'artifacts/WB-05/run-resume-python.py', 'artifacts/WB-05/resume-verification-utils.mjs',
  'artifacts/WB-05/resume-verification-utils.test.mjs', 'artifacts/WB-05/register-resume-verification.mjs',
  'tools/regression/categories.mjs', 'tools/windows/build-sidecar-host.mjs',
  'desktop/native/SidecarHost.cs', 'out/native/SidecarIntegrity.cs',
  ...python.members.map(name => `python-core/tests/${name}`)])];
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const bindings = Object.fromEntries(paths.map(path => [path, hash(path)]));
const receipt = { task: 'WB-05', startedAt: new Date().toISOString(),
  sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim(),
  bindings, executions: [] };
writeFileSync(base + 'resume-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
for (const [stem, members, kind] of groups) {
  console.log(JSON.stringify({ phase: 'start', stem, at: new Date().toISOString() }));
  const fd = openSync(base + stem + '.log', 'wx');
  let result;
  try { result = spawnSync(kind === 'python' ? '.runtime/python/python.exe' : process.execPath,
    kind === 'python' ? ['-X', 'utf8', '-B', ...members] : ['--test', '--test-concurrency=1', ...members],
    { stdio: ['ignore', fd, fd], windowsHide: true }); } finally { closeSync(fd); }
  const code = Number.isInteger(result.status) ? result.status : 1;
  writeFileSync(base + stem + '.exit', String(code) + '\n', { flag: 'wx' });
  const unchanged = paths.every(path => hash(path) === bindings[path]);
  receipt.executions.push({ stem, members, exitCode: code, signal: result.signal,
    sourceUnchanged: unchanged, finishedAt: new Date().toISOString() });
  writeFileSync(base + 'resume-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt.executions.at(-1)));
  if (code || !unchanged) process.exit(1);
}
receipt.finishedAt = new Date().toISOString();
writeFileSync(base + 'resume-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n');
