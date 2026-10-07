import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { model, page, snapshot, createDashboardServer } from './task-dashboard.mjs';

const evidence = JSON.parse(await readFile(new URL('initial-acceptance.json', import.meta.url), 'utf8'));
const retainedRepair = JSON.parse(await readFile(new URL('repair-verification.json', import.meta.url), 'utf8'));
const reverify = () => ({ task: 'WB-05', status: 'running', activeFinding: 'WB05-03/WB05-04',
  phase: '当前来源复验', updatedAt: new Date().toISOString(), reverificationRequired: true });
const closeoutNames = ['mapping-salt-native', 'runtime-privacy', 'privacy-scanner', 'lint', 'typecheck',
  'schema', 'signature-revalidation', 'dashboard', 'python-io'];
const closeoutPaths = ['desktop/electron/case/commit-store.ts', 'desktop/electron/case/passphrase-record.ts',
  'desktop/electron/paths/native-broker.ts', 'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe',
  'out/native/SidecarHost.exe', 'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/sensitive/recovery.py', 'python-core/desensitizer_core/sensitive/audit.py',
  'python-core/desensitizer_core/sensitive/vault.py', 'python-core/desensitizer_core/sensitive/passphrase.py',
  'tests/product/wb05-mapping-race.test.mjs', 'tests/product/passphrase-record.test.mjs',
  'tests/product/review-salt-boundary.test.mjs', 'tests/product/wb05-runtime-privacy.mjs',
  'tests/product/wb05-runtime-privacy.test.mjs', 'tests/product/release-recovery-engine-session.test.mjs',
  'tests/product/release-audit-engine-session.test.mjs', 'tests/product/release-publish-engine-session.test.mjs',
  'tests/product/release-access-engine-session.test.mjs', 'artifacts/WB-05/task-dashboard.mjs',
  'artifacts/WB-05/task-dashboard.test.mjs', 'python-core/desensitizer_core/sensitive/checked_io.py',
  'python-core/desensitizer_core/publish/atomic_release.py', 'artifacts/WB-05/closeout-audit-probe.py',
  'artifacts/WB-05/closeout-recovery-publish-probe.py',
  'artifacts/WB-05/closeout-version-directory-probe.py',
  'python-core/tests/test_checked_io.py', 'artifacts/WB-05/run-closeout-python.py'];
const closeoutReceipt = () => ({ task: 'WB-05', status: 'verified', productionReady: false,
  generatedAt: new Date().toISOString(), findings: ['WB05-03', 'WB05-04', 'WB05-05', 'WB05-06', 'WB05-07'],
  checks: closeoutNames.map(name => ({ name, label: name, exitCode: 0,
    log: `artifacts/WB-05/${name}.log`, tests: 1, pass: 1, fail: 0, cancelled: 0, skipped: 0 })),
  cleanup: { ownedNativeProcesses: 0, ownedTemporaryRootsRemoved: true, journalCount: 0, leaseCount: 0 },
  bindings: Object.fromEntries([...closeoutPaths, ...closeoutNames.map(name => `artifacts/WB-05/${name}.log`)]
    .map(path => [path, 'a'.repeat(64)])) });

const resumeReceipt = () => ({ task: 'WB-05', status: 'verified', productionReady: false,
  generatedAt: new Date().toISOString(), findings: ['WB05-08', 'WB05-09', 'WB05-10'],
  checks: ['review-salt', 'remaining-python', 'main-read-attacks'].map(name => ({ name,
    log: `artifacts/WB-05/resume-${name}.log`, exitCode: 0, tests: 1, pass: 1, fail: 0, cancelled: 0, skipped: 0 })),
  cleanup: { ownedNativeProcesses: 0, ownedTemporaryRootsRemoved: true, journalCount: 0, leaseCount: 0 },
  bindings: Object.fromEntries(['desktop/electron/case/review-salt.ts',
    'tests/product/wb05-remaining-entries.test.mjs', 'python-core/tests/test_wb05_remaining_io.py',
    'python-core/desensitizer_core/sensitive/checked_io.py', 'python-core/desensitizer_core/sensitive/recovery.py',
    'python-core/desensitizer_core/publish/atomic_release.py',
    'tests/product/release-audit-engine-session.test.mjs', 'tests/product/release-recovery-engine-session.test.mjs',
    'out/native/PathBroker.exe', 'out/native/SidecarHost.exe',
    ...['review-salt', 'remaining-python', 'main-read-attacks'].map(name => `artifacts/WB-05/resume-${name}.log`)]
    .map(path => [path, 'a'.repeat(64)])) });

test('fresh remaining-entry repairs add three scoped cards without closing the unresolved gates', () => {
  const m = model(evidence, Date.now(), null, retainedRepair, closeoutReceipt(), resumeReceipt());
  assert.deepEqual(m.counts, { passed: 11, failed: 0, blocked: 1, pending: 1 });
  assert.equal(m.closed, false);
  assert.match(page(m), /复核盐记录边界/u);
});

test('remaining-entry cards reject incomplete, skipped or unbound verification', () => {
  for (const corrupt of [r => { r.checks[0].skipped = 1; }, r => { r.checks.pop(); },
    r => { delete r.bindings['desktop/electron/case/review-salt.ts']; },
    r => { r.cleanup.ownedNativeProcesses = 1; }]) {
    const receipt = resumeReceipt(); corrupt(receipt);
    assert.throws(() => model(evidence, Date.now(), null, retainedRepair, closeoutReceipt(), receipt), /入口复验/u);
  }
});

test('explicit source revalidation keeps retained repair historical and returns all first three gates to pending', () => {
  const m = model(evidence, Date.now(), reverify(), retainedRepair);
  assert.deepEqual(m.counts, { passed: 0, failed: 0, blocked: 1, pending: 4 });
  assert.equal(m.repairHistorical, true);
  assert.match(page(m), /代码变更后等待当前来源复验/);
  assert.match(page(m), /历史修复复验/);
});
test('closeout receipt adds exactly five independently verified cards without upgrading historical signing', () => {
  const m = model(evidence, Date.now(), reverify(), retainedRepair, closeoutReceipt());
  assert.deepEqual(m.counts, { passed: 5, failed: 0, blocked: 1, pending: 4 });
  assert.equal(m.tasks.length, 10);
  assert.equal(m.tasks.find(task => task.id === 'WB05-03').title, '映射落盘竞态');
  assert.equal(m.tasks.find(task => task.id === 'WB05-04').title, '盐记录读写边界');
  assert.equal(m.tasks.find(task => task.id === 'WB05-05').title, '审计追加边界');
  assert.equal(m.tasks.find(task => task.id === 'WB05-06').title, '恢复暂存边界');
  assert.equal(m.tasks.find(task => task.id === 'WB05-07').title, '发布临时写入边界');
  assert.equal(m.closed, false);
  assert.equal(m.tasks.find(task => task.id === 'all-new-io-entry-attacks-and-runtime-private-content').status, 'pending');
  assert.match(page(m), /未证明实际界面或隔离进程链路可触达/);
  assert.equal(m.tasks.find(task => task.id === 'retained-legacy-seal-replacement').status, 'pending');
  for (const change of [receipt => { receipt.findings.reverse(); }, receipt => { receipt.findings.splice(2); },
    receipt => { receipt.checks.pop(); },
    receipt => { receipt.checks[0].exitCode = 1; }, receipt => { receipt.checks[0].skipped = 1; },
    receipt => { receipt.checks[0].pass = 0; }, receipt => { receipt.cleanup.journalCount = 1; },
    receipt => { receipt.cleanup.ownedTemporaryRootsRemoved = false; },
    receipt => { delete receipt.bindings[closeoutPaths[0]]; },
    receipt => { delete receipt.bindings[receipt.checks[0].log]; }]) {
    const receipt = closeoutReceipt(); change(receipt);
    assert.throws(() => model(evidence, Date.now(), reverify(), retainedRepair, receipt), /收口/);
  }
});

test('HTTP permits historical repair only under explicit revalidation and hashes all new closeout bindings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-revalidation-http-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'artifacts/WB-05'); await mkdir(base, { recursive: true });
  await writeFile(join(base, 'initial-acceptance.json'), JSON.stringify(evidence));
  await writeFile(join(base, 'repair-verification.json'), JSON.stringify(retainedRepair));
  await writeFile(join(base, 'repair-progress.json'), JSON.stringify(reverify()));
  const server = createDashboardServer(root); server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  let response = await fetch(url); assert.equal(response.status, 200);
  assert.match(await response.text(), /代码变更后等待当前来源复验/);
  const receipt = closeoutReceipt();
  for (const path of Object.keys(receipt.bindings)) {
    const bytes = Buffer.from(path);
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), bytes);
    receipt.bindings[path] = createHash('sha256').update(bytes).digest('hex');
  }
  await writeFile(join(base, 'closeout-verification.json'), JSON.stringify(receipt));
  response = await fetch(url); assert.equal(response.status, 200);
  assert.match(await response.text(), /映射落盘竞态/);
  await writeFile(join(root, closeoutPaths[0]), 'source changed');
  assert.equal((await fetch(url)).status, 503);
  await writeFile(join(root, closeoutPaths[0]), Buffer.from(closeoutPaths[0]));
  await writeFile(join(root, receipt.checks[0].log), 'log changed');
  assert.equal((await fetch(url)).status, 503);
  await writeFile(join(root, receipt.checks[0].log), Buffer.from(receipt.checks[0].log));
  const missing = structuredClone(receipt); missing.checks.pop();
  await writeFile(join(base, 'closeout-verification.json'), JSON.stringify(missing));
  assert.equal((await fetch(url)).status, 503);
  await rm(join(base, 'closeout-verification.json'));
  await writeFile(join(base, 'repair-progress.json'), JSON.stringify({ ...reverify(), reverificationRequired: false }));
  assert.equal((await fetch(url)).status, 503);
});
test('repair progress is separate from failed acceptance evidence', () => {
  const progress = { task: 'WB-05', status: 'running', activeFinding: 'WB05-01', phase: '正在修复', updatedAt: new Date().toISOString() };
  const m = model(evidence, Date.now(), progress);
  assert.equal(m.counts.failed, 2);
  assert.match(page(m), /正在修复/);
  assert.match(page(m), /修复阶段登记/);
});

test('verified repair overrides exactly two findings while preserving pending gates', () => {
  const repair = { task: 'WB-05', status: 'verified', productionReady: false,
    generatedAt: new Date().toISOString(), findings: ['WB05-01', 'WB05-02'],
    executions: ['native-repair', 'python-repair', 'signature-board', 'signature-mutations',
      'signature-contract', 'lint', 'typecheck', 'schema', 'dashboard'].map(name =>
      ({ name, label: name, exitCode: 0, log: `${name}.log` })),
    cleanup: { ownedNativeProcesses: 0, ownedTemporaryRootsRemoved: true },
    bindings: Object.fromEntries(['python-core/desensitizer_core/sensitive/signature.py',
      'tools/sensitive/signature-native-writer.mjs', 'tools/sensitive/signature_writer.py',
      'tools/sensitive/prepare-signature-append.py', 'out/native/PathBroker.exe', 'out/native/SidecarHost.exe',
      'desktop/electron/release/release-sign-intent.ts', 'desktop/shared/sensitive-contract.ts',
      'contracts/sensitive/release-signature-v1.json', ...['native-repair', 'python-repair',
        'signature-board', 'signature-mutations', 'signature-contract', 'lint', 'typecheck',
        'schema', 'dashboard'].map(name => `${name}.log`)].map(path => [path, 'a'.repeat(64)])) };
  const m = model(evidence, Date.now(), null, repair);
  assert.deepEqual(m.counts, { passed: 3, failed: 0, blocked: 1, pending: 1 });
  assert.equal(m.closed, false);
  assert.equal(evidence.gates.filter(g => g.status === 'failed').length, 2);
  assert.throws(() => model(evidence, Date.now(), null, { ...repair, executions: [{ exitCode: 1 }] }));
});

test('repair receipt becomes unconfirmed when bound source drifts', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-repair-board-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'artifacts/WB-05'), { recursive: true });
  await writeFile(join(root, 'source.txt'), 'changed');
  await writeFile(join(root, 'artifacts/WB-05/initial-acceptance.json'), JSON.stringify(evidence));
  await writeFile(join(root, 'artifacts/WB-05/repair-verification.json'), JSON.stringify({ bindings: { 'source.txt': 'a'.repeat(64) } }));
  await assert.rejects(snapshot(root), /漂移/);
});
test('registered WB-05 results keep passed, failed, blocked and pending distinct', () => {
  const m = model(evidence, Date.parse('2026-10-06T13:00:00Z'));
  assert.deepEqual(m.counts, { passed: 1, failed: 2, blocked: 1, pending: 1 });
  assert.equal(m.closed, false);
  assert.equal(m.tasks.length, 5);
  assert.equal(m.evidenceAt, evidence.generatedAt);
  const html = page(m);
  for (const label of ['已通过', '需修复', '权限阻塞', '待验收', '645 字节', '40/40', '23/23', '9/9']) assert.ok(html.includes(label));
  assert.match(html, /每 15 秒/);
  assert.match(html, /尚未收口/);
  const visibleText = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '');
  assert.doesNotMatch(visibleText, /\d+%|\d+％/);
});
test('a summary success flag cannot erase failed gates or imply live execution', () => {
  const m = model({ ...evidence, status: 'passed', advanceToWB06: true });
  assert.equal(m.closed, false);
  assert.match(page(m), /展示已登记证据/);
  assert.doesNotMatch(page(m), /WB-05 已完成|验收正在执行/);
});
test('missing, duplicate, foreign or unknown-state gates fail visibly', () => {
  for (const bad of [{ ...evidence, task: 'WB-04b' }, { ...evidence, gates: evidence.gates.slice(1) },
    { ...evidence, gates: [...evidence.gates, evidence.gates[0]] },
    { ...evidence, gates: evidence.gates.map((g, i) => i ? g : { ...g, status: 'magic' }) }]) {
    assert.throws(() => model(bad), /证据/);
  }
});
test('untrusted evidence identifiers are escaped in HTML, and timestamps stay distinct', () => {
  const changed = structuredClone(evidence);
  changed.sourceHead = '<script>alert(1)</script>';
  const html = page(model(changed, Date.parse('2026-10-06T13:00:00Z')));
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /证据更新时间/);
  assert.match(html, /本次读取/);
  assert.match(html, /Asia\/Shanghai|北京时间/);
});
test('snapshot re-reads evidence and does not mutate it', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-dashboard-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'artifacts/WB-05');
  await mkdir(base, { recursive: true });
  const file = join(base, 'initial-acceptance.json');
  const raw = JSON.stringify(evidence);
  await writeFile(file, raw);
  assert.equal((await snapshot(root)).counts.failed, 2);
  assert.equal(await readFile(file, 'utf8'), raw);
  const changed = structuredClone(evidence);
  changed.gates.find(g => g.status === 'blocked').status = 'pending';
  await writeFile(file, JSON.stringify(changed));
  assert.equal((await snapshot(root)).counts.blocked, 0);
  assert.equal((await snapshot(root)).counts.pending, 2);
});
test('HTTP only serves read-only known routes and fails closed on invalid evidence', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-dashboard-http-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'artifacts/WB-05');
  await mkdir(base, { recursive: true });
  const file = join(base, 'initial-acceptance.json');
  await writeFile(file, JSON.stringify(evidence));
  const server = createDashboardServer(root);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await response.text(), /http-equiv="refresh" content="15"/);
  assert.equal((await fetch(url, { method: 'POST', body: 'ignored' })).status, 405);
  assert.equal((await fetch(url + '/anything')).status, 404);
  await writeFile(file, '{broken');
  const invalid = await fetch(url);
  assert.equal(invalid.status, 503);
  assert.match(await invalid.text(), /证据暂不可读/);
});
