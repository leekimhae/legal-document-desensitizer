// Produce successor receipts only from complete measurements and unchanged sources.
import assert from 'node:assert/strict';
import { readFile, writeFile, copyFile, constants } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { closeoutChecks, closeoutSources, closeoutFindings, resumeSources, model, snapshot } from './task-dashboard.mjs';
import { measured, current, sha } from './resume-verification-utils.mjs';
const base = 'artifacts/WB-05/';
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const specs = [
  ['mapping-salt-native', '映射、两类盐与台账', 'resume-mapping-salt-final', 'node'],
  ['runtime-privacy', '真实隔离流程、逐入口读取与隐私', 'resume-runtime-privacy-verified', 'node'],
  ['privacy-scanner', '隐私扫描、看板与导航联合检查', 'resume-tools', 'node'],
  ['lint', '代码检查', 'resume-lint', 'exit'],
  ['typecheck', '类型检查', 'resume-typecheck', 'exit'],
  ['schema', '接口契约', 'resume-schema', 'exit'],
  ['signature-revalidation', '当前宿主原生签署', 'resume-signature-native-verified', 'node'],
  ['dashboard', '隐私扫描、看板与导航联合检查', 'resume-tools', 'node'],
  ['python-io', 'Python 受影响集合', 'resume-python-verified', 'python'],
  ['rollback', '真实隔离回滚对照', 'resume-rollback-verified', 'node'],
  ['receipt-guards', '证据反例检查', 'resume-registration-tests', 'node'],
];
const executions = [];
for (const [name, label, stem, kind] of specs) {
  const log = base + stem + '.log';
  executions.push({ name, label, log, ...measured(await readFile(log, 'utf8'), await readFile(base + stem + '.exit', 'utf8'), kind) });
}
const freeze = await json(base + 'resume-source-freeze.json');
assert.ok(freeze.finishedAt && freeze.executions.length === 4);
assert.ok(freeze.executions.every(e => e.exitCode === 0 && e.signal === null && e.sourceUnchanged === true));
assert.equal((await readFile(base + 'resume-native-queue.exit', 'utf8')).trim(), '0');
await current(freeze.bindings);
const mapping = await json(base + 'resume-mapping-source-freeze.json');
assert.equal(mapping.exitCode, 0); assert.equal(mapping.sourceUnchanged, true);
await current(mapping.bindings);
const board = await json('artifacts/T08.4/release-signature-acceptance.json');
assert.equal(board.status, 'passed'); assert.ok(board.checks.every(c => c.ok));
await current(board.sourceSha256);
// The pure signature producer and mutation sources are unchanged. Retain those
// measured runs, while signature integration uses the newly built host above.
const previous = await json(base + 'resume-before-repair-verification.json');
for (const name of ['signature-board', 'signature-mutations', 'signature-contract']) {
  const execution = previous.executions.find(e => e.name === name);
  assert.ok(execution && execution.exitCode === 0);
  assert.equal(await sha(execution.log), previous.bindings[execution.log]);
  executions.push(execution);
}
const cleanup = await json(base + 'resume-cleanup.json');
assert.ok(cleanup.ownedNativeProcesses === 0 && cleanup.ownedTemporaryRootsRemoved === true &&
  cleanup.journalCount === 0 && cleanup.leaseCount === 0);
const paths = new Set([...closeoutSources, ...resumeSources, ...Object.keys(freeze.bindings),
  ...Object.keys(mapping.bindings), ...Object.keys(board.sourceSha256), ...executions.map(e => e.log),
  ...specs.map(s => base + s[2] + '.exit'), base + 'initial-acceptance.json',
  base + 'resume-source-freeze.json', base + 'resume-cleanup.json', base + 'resume-mapping-source-freeze.json',
  base + 'resume-native-queue.log', base + 'resume-native-queue.exit',
  'artifacts/T08.4/release-signature-acceptance.json', base + 'resume-before-repair-verification.json',
  base + 'register-resume-verification.mjs', base + 'resume-verification-utils.mjs',
  base + 'resume-verification-utils.test.mjs', base + 'resume-boundary-inventory.json',
  base + 'resume-file-symlink.mjs', base + 'resume-file-symlink-native.log',
  base + 'resume-file-symlink-native.exit', base + 'resume-file-symlink-89932e1d-bf6a-4f64-91c3-5f71fc276965.json']);
const bindings = {};
for (const path of paths) bindings[path] = await sha(path);
const common = { task: 'WB-05', status: 'verified', productionReady: false, generatedAt: new Date().toISOString(),
  sourceHeadAtRegistration: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim(),
  cleanup, bindings, remaining: ['Actual Windows file symlink is blocked by EPERM',
    'Non-cooperating target content comparison / candidate-directory content through final promotion',
    'WB-06 fresh full candidate verification'] };
const checks = executions.filter(e => closeoutChecks.includes(e.name));
assert.equal(checks.length, closeoutChecks.length);
const repairNames = { 'signature-revalidation': 'native-repair', 'python-io': 'python-repair',
  'signature-board': 'signature-board', 'signature-mutations': 'signature-mutations',
  'signature-contract': 'signature-contract', lint: 'lint', typecheck: 'typecheck', schema: 'schema', dashboard: 'dashboard' };
const repair = { ...common, findings: ['WB05-01', 'WB05-02'],
  executions: executions.filter(e => e.name in repairNames).map(e => ({ ...e, name: repairNames[e.name] })) };
assert.equal(repair.executions.length, 9);
const closeout = { ...common, findings: closeoutFindings, checks };
const renames = { 'mapping-salt-native': 'review-salt', 'python-io': 'remaining-python', 'runtime-privacy': 'main-read-attacks' };
const resume = { ...common, findings: ['WB05-08', 'WB05-09', 'WB05-10'],
  checks: executions.filter(e => e.name in renames).map(e => ({ ...e, name: renames[e.name] })) };
const progress = { task: 'WB-05', status: 'verified', updatedAt: common.generatedAt,
  activeFinding: 'WB05-01 至 WB05-10', phase: '十项定点修复已复验；符号链接权限与剩余内容变更门禁未收口' };
const initial = await json(base + 'initial-acceptance.json');
const prospective = model(initial, Date.now(), progress, repair, closeout, resume);
assert.deepEqual(prospective.counts, { passed: 11, failed: 0, blocked: 1, pending: 1 });
assert.equal(prospective.closed, false);
// Archive original receipts before publishing; never mutate historical measurements.
for (const stem of ['closeout-verification', 'repair-verification']) {
  try { await copyFile(base + stem + '.json', base + 'resume-before-' + stem + '.json', constants.COPYFILE_EXCL); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}
for (const [path, value] of [['closeout-verification', closeout], ['repair-verification', repair],
  ['resume-entries-verification', resume], ['repair-progress', progress]])
  await writeFile(base + path + '.json', JSON.stringify(value, null, 2) + '\n');
const view = await snapshot(process.cwd());
assert.deepEqual(view.counts, prospective.counts);
console.log(JSON.stringify({ registered: true, counts: view.counts, closed: view.closed }));
