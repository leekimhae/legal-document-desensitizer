// Freeze affected inputs, then serialize real Windows/AppContainer acceptance.
import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { closeoutSources } from './task-dashboard.mjs';
const base = 'artifacts/WB-05/';
const groups = [
  ['closeout-runtime-privacy-verified', ['release-recovery', 'release-audit', 'release-publish', 'release-access'].map(n => `tests/product/${n}-engine-session.test.mjs`)],
  ['closeout-signature-native-verified', ['release-sign-intent', 'release-sign-controller', 'release-sign-engine-session', 'release-sign-job', 'signature-native-writer'].map(n => `tests/product/${n}.test.mjs`)],
  ['closeout-rollback-verified', ['tests/product/release-rollback-engine-session.test.mjs']],
];
const signature = JSON.parse(readFileSync('artifacts/T08.4/release-signature-acceptance.json', 'utf8'));
const paths = [...new Set([...closeoutSources, ...Object.keys(signature.sourceSha256),
  ...groups.flatMap(g => g[1]), 'artifacts/WB-05/run-closeout-native.mjs',
  'tools/windows/build-sidecar-host.mjs', 'desktop/native/SidecarHost.cs'])];
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const bindings = Object.fromEntries(paths.map(p => [p, hash(p)]));
const receipt = { task: 'WB-05', startedAt: new Date().toISOString(),
  sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim(),
  bindings, executions: [] };
writeFileSync(base + 'closeout-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n');
for (const [stem, members] of groups) {
  console.log(JSON.stringify({ phase: 'start', stem, at: new Date().toISOString() }));
  const fd = openSync(base + stem + '.log', 'wx');
  let result;
  try { result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...members],
    { stdio: ['ignore', fd, fd], windowsHide: true }); } finally { closeSync(fd); }
  const code = Number.isInteger(result.status) ? result.status : 1;
  writeFileSync(base + stem + '.exit', String(code) + '\n');
  const unchanged = paths.every(p => hash(p) === bindings[p]);
  receipt.executions.push({ stem, members, exitCode: code, signal: result.signal,
    sourceUnchanged: unchanged, finishedAt: new Date().toISOString() });
  writeFileSync(base + 'closeout-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt.executions.at(-1)));
  if (code || !unchanged) process.exit(1);
}
receipt.finishedAt = new Date().toISOString();
writeFileSync(base + 'closeout-source-freeze.json', JSON.stringify(receipt, null, 2) + '\n');
