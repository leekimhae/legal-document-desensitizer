import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { permissionModel, verifyPermissionEvidence, createPermissionDashboardServer } from './permission-dashboard.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = ['desktop/electron/case/commit-store.ts', 'desktop/electron/paths/native-broker.ts',
  'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe', 'artifacts/WB-05/resume-file-symlink.mjs'];
const rawPath = 'artifacts/WB-05/resume-file-symlink-3ec6bea6-f5db-4555-a993-98dfacc5b9d6.json';
const report = () => ({ task: 'WB-05', productionReady: false, status: 'passed',
  runId: '3ec6bea6-f5db-4555-a993-98dfacc5b9d6', checkedAt: new Date().toISOString(), sourceUnchanged: true,
  before: Object.fromEntries(paths.map(path => [path, sha(path)])),
  after: Object.fromEntries(paths.map(path => [path, sha(path)])),
  results: [
    { attack: 'clean-control', attackCreated: false, synchronized: false, passed: true,
      outsideUnchanged: true, outsideBeforeSha256: sha('outside'), outsideAfterSha256: sha('outside'),
      handleReleased: true, cleanupAbsent: true },
    { attack: 'symlink-after-inspect', attackCreated: true, synchronized: true, code: 'PATH_LINK', passed: true,
      outsideUnchanged: true, outsideBeforeSha256: sha('outside'), outsideAfterSha256: sha('outside'),
      handleReleased: true, cleanupAbsent: true },
  ] });
const base = () => ({ closed: false, tasks: [{ id: 'Main-native-normal-and-replacement', status: 'passed' },
  { id: 'Main-native-file-symlink', status: 'blocked' },
  { id: 'all-new-io-entry-attacks-and-runtime-private-content', status: 'pending' }],
  counts: { passed: 1, failed: 0, blocked: 1, pending: 1 }, evidence: {},
  repairProgress: { activeFinding: 'WB05-01 至 WB05-10', phase: '符号链接权限未收口' } });

test('real symlink acceptance clears only its blocked card and preserves history and remaining gate', () => {
  const original = base(); const m = permissionModel(original, report());
  assert.deepEqual(m.counts, { passed: 2, failed: 0, blocked: 0, pending: 1 });
  assert.equal(m.closed, false);
  assert.equal(original.tasks[1].status, 'blocked');
  assert.match(m.tasks[1].measurement, /PATH_LINK/u);
  assert.equal(m.tasks[2].status, 'pending');
});

test('claimed success rejects uncreated attacks, bad refusal, changed bytes, missing cleanup and source drift', () => {
  for (const corrupt of [r => { r.results[1].attackCreated = false; }, r => { r.results[1].code = 'EPERM'; },
    r => { r.results[1].synchronized = false; }, r => { r.results[1].error = {}; },
    r => { r.results[0].code = 'PATH_LINK'; }, r => { r.results[1].outsideAfterSha256 = sha('changed'); },
    r => { r.results[1].handleReleased = false; }, r => { r.results[1].cleanupAbsent = false; },
    r => { r.results.pop(); }, r => { r.status = 'blocked'; }, r => { r.sourceUnchanged = false; },
    r => { delete r.before[paths[0]]; }, r => { r.after[paths[0]] = sha('changed'); }]) {
    const value = report(); corrupt(value);
    assert.throws(() => permissionModel(base(), value), /符号链接/u);
  }
});

test('registered receipt requires actual exit zero, matching log and current raw source bindings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-permission-receipt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const value = report();
  const files = Object.fromEntries(paths.map(path => [path, path]));
  files[rawPath] = JSON.stringify(value);
  files['artifacts/WB-05/permission-symlink-elevated.log'] = JSON.stringify({ report: rawPath,
    status: value.status, results: value.results }) + '\n';
  files['artifacts/WB-05/permission-symlink-elevated.exit'] = '0\n';
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), bytes);
  }
  const receipt = { task: 'WB-05', status: 'verified', productionReady: false,
    generatedAt: new Date().toISOString(), report: rawPath, exitCode: 0,
    bindings: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])) };
  assert.equal((await verifyPermissionEvidence(root, receipt)).runId, value.runId);
  await writeFile(join(root, 'artifacts/WB-05/initial-acceptance.json'),
    await readFile(new URL('initial-acceptance.json', import.meta.url)));
  await writeFile(join(root, 'artifacts/WB-05/permission-symlink-verification.json'), JSON.stringify(receipt));
  const server = createPermissionDashboardServer(root); server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const response = await fetch(url); assert.equal(response.status, 200);
  assert.match(await response.text(), /真实文件符号链接已建立/u);
  const original = await readFile(join(root, paths[0]));
  await writeFile(join(root, paths[0]), 'changed');
  await assert.rejects(verifyPermissionEvidence(root, receipt), /来源/u);
  assert.equal((await fetch(url)).status, 503);
  await writeFile(join(root, paths[0]), original);
  const missing = structuredClone(receipt); delete missing.bindings[paths[0]];
  await assert.rejects(verifyPermissionEvidence(root, missing), /绑定/u);
  for (const [path, bytes, error] of [
    ['artifacts/WB-05/permission-symlink-elevated.exit', '2\n', /退出/u],
    ['artifacts/WB-05/permission-symlink-elevated.log', JSON.stringify({ report: rawPath, status: 'passed', results: [] }), /日志/u],
  ]) {
    const changed = structuredClone(receipt);
    await writeFile(join(root, path), bytes); changed.bindings[path] = sha(bytes);
    await assert.rejects(verifyPermissionEvidence(root, changed), error);
    await writeFile(join(root, path), files[path]);
  }
});
