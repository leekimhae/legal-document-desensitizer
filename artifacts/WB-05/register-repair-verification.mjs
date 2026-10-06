// Preserve initial-acceptance.json; register only source-bound WB05-01/02 repair.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { snapshot } from './task-dashboard.mjs';
const root = process.cwd(), base = 'artifacts/WB-05/';
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const specs = [
  ['native-repair', '原生签署与攻击', 'repair-native-verified', 'node'],
  ['python-repair', 'Python 签署与纯入口', 'repair-python-verified', 'python'],
  ['signature-board', '签署验收生产者', 'repair-signature-verified', 'board'],
  ['signature-mutations', '变异及无行为对照', 'repair-mutations-final', 'mutations'],
  ['signature-contract', '契约与证据检查', 'repair-contract-verified', 'node'],
  ['lint', '代码检查', 'repair-lint-verified', 'exit'],
  ['typecheck', '类型检查', 'repair-typecheck', 'exit'],
  ['schema', 'IPC 契约', 'repair-schema-verified', 'exit'],
  ['dashboard', '看板检查', 'repair-dashboard-verified', 'node'],
];
const executions = [];
for (const [name, label, stem, kind] of specs) {
  const exitCode = Number((await readFile(`${base}${stem}.exit`, 'utf8')).trim());
  assert.equal(exitCode, 0, name);
  const log = `${base}${stem}.log`, text = await readFile(log, 'utf8');
  assert.ok(text.length > 0, name);
  let reading = 'exit 0';
  if (kind === 'node') {
    const tests = Number(text.match(/ℹ tests (\d+)/)?.[1]);
    assert.ok(tests > 0, name);
    assert.match(text, new RegExp(`ℹ pass ${tests}(?:\r?\n|$)`));
    for (const field of ['fail', 'cancelled', 'skipped']) assert.match(text, new RegExp(`ℹ ${field} 0(?:\r?\n|$)`));
    reading = `${tests}/${tests}`;
  } else if (kind === 'python') {
    const tests = Number(text.match(/Ran (\d+) tests/)?.[1]);
    assert.ok(tests > 0, name); assert.match(text, /\bOK\b/); assert.doesNotMatch(text, /FAILED|skipped=/);
    reading = `${tests}/${tests}`;
  } else if (kind === 'board') {
    const result = text.match(/passed \((\d+)\/(\d+) checks\)/);
    assert.ok(result); assert.equal(result[1], result[2]); reading = `${result[1]}/${result[2]}`;
  } else if (kind === 'mutations') {
    const rows = await json(`${base}repair-mutation-measurements-final.json`);
    assert.equal(rows.length, 11); assert.equal(new Set(rows.map(r => r.id)).size, 11);
    for (const row of rows) {
      assert.equal(row.applied, true); assert.equal(row.restored, true);
      assert.equal(Array.isArray(row.observed), true);
      assert.equal(row.observed.length === 0, row.id === 'M11');
    }
    reading = '11/11';
  }
  executions.push({ name, label, reading, exitCode, log });
}
const board = await json('artifacts/T08.4/release-signature-acceptance.json');
assert.equal(board.status, 'passed'); assert.ok(board.checks.every(c => c.ok));
for (const row of await json(`${base}repair-mutation-measurements-final.json`)) {
  const declared = board.mutations.find(m => m.id === row.id);
  assert.ok(declared, row.id);
  assert.deepEqual([...row.observed].sort(), [...declared.observed].sort(), row.id);
}
const cleanup = await json(`${base}repair-cleanup.json`);
assert.equal(cleanup.ownedNativeProcesses, 0); assert.equal(cleanup.ownedTemporaryRootsRemoved, true);
const sources = [
  ...Object.keys(board.sourceSha256),
  'desktop/electron/release/release-sign-intent.ts', 'desktop/electron/case/commit-store.ts',
  'desktop/electron/release/release-sign-engine-session.ts', 'desktop/electron/release/release-sign-job.ts',
  'contracts/sensitive/release-signature-v1.json', 'contracts/ipc/release-response-v1.json',
  'out/native/PathBroker.exe', 'out/native/SidecarHost.exe', '.runtime/python/python.exe',
  'python-core/tests/test_sensitive_io_split.py', 'tests/product/signature-native-writer.test.mjs',
  'python-core/tests/test_signature_snapshot.py', 'python-core/tests/test_signature_worker.py',
  'tests/product/sensitive-signature-contract.test.mjs',
  'tests/product/release-sign-intent.test.mjs', 'tests/product/release-sign-controller.test.mjs',
  'tests/product/sensitive-signature-acceptance-contract.test.mjs', 'tools/regression/categories.mjs',
  `${base}task-dashboard.mjs`, `${base}task-dashboard.test.mjs`, `${base}register-repair-verification.mjs`,
  `${base}initial-acceptance.json`, `${base}repair-cleanup.json`,
  `${base}repair-mutation-measurements-final.json`, 'artifacts/T08.4/release-signature-acceptance.json',
  ...executions.map(e => e.log), ...specs.map(s => `${base}${s[2]}.exit`),
];
const bindings = {};
for (const path of new Set(sources)) bindings[path] = createHash('sha256').update(await readFile(path)).digest('hex');
const receipt = { task: 'WB-05', status: 'verified', productionReady: false,
  generatedAt: new Date().toISOString(), findings: ['WB05-01', 'WB05-02'],
  sourceHeadAtRegistration: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim(),
  executions, cleanup, bindings,
  remaining: ['Windows file symlink attack not created (EPERM)', 'Other I/O/privacy runtime entrances',
    'WB-06 fresh full candidate verification; previous T09.1 receipt has three stale membership/source-binding checks',
    'Other historical source-bound boards require candidate refresh before full acceptance'] };
await writeFile(`${base}repair-verification.json`, JSON.stringify(receipt, null, 2) + '\n');
const view = await snapshot(root);
assert.deepEqual(view.counts, { passed: 3, failed: 0, blocked: 1, pending: 1 });
const progress = { task: 'WB-05', status: 'verified', activeFinding: 'WB05-01 / WB05-02',
  phase: '两项缺口修复复验已登记；WB-05 其余门禁仍未完成', updatedAt: receipt.generatedAt };
await writeFile(`${base}repair-progress.json`, JSON.stringify(progress, null, 2) + '\n');
console.log(JSON.stringify({ registered: true, findings: receipt.findings, counts: view.counts }));
