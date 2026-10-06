// Register measured, current-source repairs; retain the original failures.
import assert from 'node:assert/strict';
import { readFile, writeFile, copyFile, constants } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeoutChecks, closeoutSources, closeoutFindings, model, snapshot } from './task-dashboard.mjs';
const base = 'artifacts/WB-05/';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const sha = async p => createHash('sha256').update(await readFile(p)).digest('hex');
const specs = [
  ['mapping-salt-native', '映射与盐记录原生检查', 'closeout-mapping-salt-final', 'node'],
  ['runtime-privacy', '真实隔离流程与隐私', 'closeout-runtime-privacy-verified', 'node'],
  ['privacy-scanner', '隐私扫描、看板与导航联合检查', 'closeout-tools', 'node'],
  ['lint', '代码检查', 'closeout-lint', 'exit'],
  ['typecheck', '类型检查', 'closeout-typecheck', 'exit'],
  ['schema', '接口契约', 'closeout-schema', 'exit'],
  ['signature-revalidation', '原生签署复验', 'closeout-signature-native-verified', 'node'],
  ['dashboard', '隐私扫描、看板与导航联合检查', 'closeout-tools', 'node'],
  ['python-io', 'Python 受影响集合', 'closeout-python-verified', 'python'],
  ['rollback', '真实隔离回滚对照', 'closeout-rollback-verified', 'node'],
  ['signature-board', '当前签署验收生产者', 'closeout-signature-board', 'board'],
  ['signature-mutations', '签署变异与无行为对照', 'closeout-signature-mutations', 'mutations'],
  ['signature-contract', '签署契约与证据', 'closeout-signature-contract', 'node'],
];
const executions = [];
const pythonMembers = [];
for (const [name, label, stem, kind] of specs) {
  const rawExit = (await readFile(base + stem + '.exit', 'utf8')).trim();
  assert.match(rawExit, /^\d+$/u, name);
  const exitCode = Number(rawExit);
  assert.equal(exitCode, 0, name);
  const log = base + stem + '.log', text = await readFile(log, 'utf8');
  assert.ok(text.length > 0, name);
  let tests = 0;
  if (kind === 'node') {
    tests = Number(text.match(/ℹ tests (\d+)/u)?.[1]);
    assert.ok(tests > 0, name);
    assert.match(text, new RegExp(`ℹ pass ${tests}(?:\\r?\\n|$)`, 'u'));
    for (const field of ['fail', 'cancelled', 'skipped']) assert.match(text, new RegExp(`ℹ ${field} 0(?:\\r?\\n|$)`, 'u'));
  } else if (kind === 'python') {
    const summary = JSON.parse(text.split(/\r?\n/u).find(l => l.startsWith('{"errors":')));
    tests = summary.tests;
    assert.ok(tests > 0 && summary.passed === tests && !summary.failures && !summary.errors && !summary.skipped);
    assert.match(text, /\bOK\b/u);
    assert.ok(Array.isArray(summary.members) && summary.members.every(m => /^test_[a-z_]+\.py$/u.test(m)));
    pythonMembers.push(...summary.members.map(m => `python-core/tests/${m}`));
  } else if (kind === 'board') {
    const result = text.match(/passed \((\d+)\/(\d+) checks\)/u);
    assert.ok(result); assert.equal(result[1], result[2]); tests = Number(result[1]);
  } else if (kind === 'mutations') {
    const rows = await json(base + 'closeout-signature-mutations.json');
    assert.equal(rows.length, 11);
    assert.equal(new Set(rows.map(r => r.id)).size, 11);
    const board = await json('artifacts/T08.4/release-signature-acceptance.json');
    for (const row of rows) {
      assert.equal(row.applied, true); assert.equal(row.restored, true);
      assert.ok(Array.isArray(row.observed));
      assert.equal(row.observed.length === 0, row.id === 'M11');
      assert.deepEqual([...row.observed].sort(), [...board.mutations.find(r => r.id === row.id).observed].sort());
    }
    tests = rows.length;
  }
  executions.push({ name, label, log, exitCode, tests, pass: tests, fail: 0, cancelled: 0, skipped: 0,
    reading: tests ? `${tests}/${tests}` : 'exit 0' });
}
const freeze = await json(base + 'closeout-source-freeze.json');
assert.equal((await readFile(base + 'closeout-native-queue.exit', 'utf8')).trim(), '0');
assert.equal((await readFile(base + 'closeout-registration-tests.exit', 'utf8')).trim(), '0');
assert.match(await readFile(base + 'closeout-registration-tests.log', 'utf8'), /ℹ pass 4(?:\r?\n|$)/u);
assert.ok(freeze.finishedAt);
assert.equal(freeze.executions.length, 3);
for (const item of freeze.executions) assert.ok(item.exitCode === 0 && item.sourceUnchanged === true && item.signal === null);
for (const [p, hash] of Object.entries(freeze.bindings)) assert.equal(await sha(p), hash, p);
const cleanup = await json(base + 'closeout-cleanup.json');
assert.ok(cleanup.ownedNativeProcesses === 0 && cleanup.ownedTemporaryRootsRemoved === true && cleanup.journalCount === 0 && cleanup.leaseCount === 0);
const board = await json('artifacts/T08.4/release-signature-acceptance.json');
assert.equal(board.status, 'passed'); assert.ok(board.checks.every(c => c.ok));
const paths = new Set([...closeoutSources, ...Object.keys(freeze.bindings), ...Object.keys(board.sourceSha256),
  ...pythonMembers, 'tools/regression/categories.mjs',
  'contracts/sensitive/release-signature-v1.json', 'contracts/ipc/release-response-v1.json',
  'desktop/electron/release/release-sign-intent.ts',
  'desktop/electron/release/release-sign-engine-session.ts', 'desktop/electron/release/release-sign-job.ts',
  base + 'initial-acceptance.json',
  ...executions.map(e => e.log), ...specs.map(s => base + s[2] + '.exit'),
  base + 'closeout-source-freeze.json', base + 'closeout-cleanup.json',
  base + 'closeout-signature-mutations.json', 'artifacts/T08.4/release-signature-acceptance.json',
  base + 'register-closeout-verification.mjs', base + 'register-closeout-verification.test.mjs',
  base + 'closeout-registration-tests.log', base + 'closeout-registration-tests.exit',
  base + 'closeout-native-queue.log', base + 'closeout-native-queue.exit',
  base + 'closeout-boundary-inventory.json', base + 'closeout-red-residue-cleanup.json',
  base + 'closeout-salt-fixture-cleanup.json', base + 'closeout-interrupted-fixture-cleanup.json',
  base + 'closeout-restore-fixture-cleanup.json']);
const bindings = {};
for (const p of paths) bindings[p] = await sha(p);
const common = { task: 'WB-05', status: 'verified', productionReady: false, generatedAt: new Date().toISOString(),
  sourceHeadAtRegistration: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim(),
  cleanup, bindings, remaining: ['Windows file symlink not created (EPERM)',
    'Remaining entry-by-entry attack coverage and independent content-change windows',
    'WB-06 fresh full regression and other historical source-bound boards'] };
const checks = executions.filter(e => closeoutChecks.includes(e.name));
assert.equal(checks.length, closeoutChecks.length);
const repairNames = { 'signature-revalidation': 'native-repair', 'python-io': 'python-repair',
  'signature-board': 'signature-board', 'signature-mutations': 'signature-mutations',
  'signature-contract': 'signature-contract', lint: 'lint', typecheck: 'typecheck', schema: 'schema', dashboard: 'dashboard' };
const repairExecutions = executions.filter(e => e.name in repairNames).map(e => ({ ...e, name: repairNames[e.name] }));
assert.equal(repairExecutions.length, 9);
const closeoutReceipt = { ...common, findings: closeoutFindings, checks };
const repairReceipt = { ...common, findings: ['WB05-01', 'WB05-02'], executions: repairExecutions };
const progress = { task: 'WB-05', status: 'verified',
  activeFinding: 'WB05-01 / WB05-02 / WB05-03 / WB05-04 / WB05-05 / WB05-06 / WB05-07',
  phase: '七项修复已完成当前来源复验；文件符号链接及剩余逐入口覆盖仍待验收', updatedAt: common.generatedAt };
const prospective = model(await json(base + 'initial-acceptance.json'), Date.now(), progress, repairReceipt, closeoutReceipt);
assert.deepEqual(prospective.counts, { passed: 8, failed: 0, blocked: 1, pending: 1 });
assert.equal(prospective.closed, false);
// Never overwrite the historical receipt; repeated invocation must not erase its archive.
try { await copyFile(base + 'repair-verification.json', base + 'repair-verification-before-io.json', constants.COPYFILE_EXCL); }
catch (error) { if (error.code !== 'EEXIST') throw error; }
await writeFile(base + 'closeout-verification.json', JSON.stringify(closeoutReceipt, null, 2) + '\n');
await writeFile(base + 'repair-verification.json', JSON.stringify(repairReceipt, null, 2) + '\n');
await writeFile(base + 'repair-progress.json', JSON.stringify(progress, null, 2) + '\n');
const view = await snapshot(process.cwd());
assert.deepEqual(view.counts, { passed: 8, failed: 0, blocked: 1, pending: 1 });
assert.equal(view.closed, false);
console.log(JSON.stringify({ registered: true, counts: view.counts, closed: view.closed }));
