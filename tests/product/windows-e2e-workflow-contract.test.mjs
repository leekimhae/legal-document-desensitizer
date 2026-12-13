import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkReleasePayload, watchExercise } from '../../tools/installer/verify-windows-e2e-ci.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = '.github/workflows/verify-windows-e2e.yml';
const script = 'tools/installer/verify-windows-e2e-ci.mjs';
const contract = 'tests/product/windows-e2e-workflow-contract.test.mjs';
const releaseDigest = '6cc40722007eb1d29ebe2ec13b03d4ed71171964b052513c3fc2892b3ab8fd75';

function node(args, env = process.env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function workflowSource() {
  return readFileSync(join(root, workflow), 'utf8').replaceAll('\r\n', '\n').replace(/^ *#.*$/gmu, '');
}

test('Windows 验收工作流与验证脚本使用无 BOM、无 TAB 的 UTF-8', () => {
  for (const file of [workflow, script]) {
    const bytes = readFileSync(join(root, file));
    assert.ok(isUtf8(bytes), file);
    assert.doesNotMatch(bytes.toString('utf8'), /^\uFEFF|\t/u, file);
  }
});

test('手动验收必须指定同一构建的标签、摘要和条目数，保留历史验收分支的独立绑定', () => {
  const source = workflowSource();
  assert.match(source, /^name: *Verify Windows Installer E2E *$/mu);
  assert.match(source, /^ +workflow_dispatch: *\n +inputs:/mu);
  for (const field of ['release_tag', 'expected_sha256', 'expected_entries']) {
    const input = source.match(new RegExp('^      ' + field + ': *\n((?:        [^\n]*\n)+)', 'mu'));
    assert.ok(input, field);
    assert.match(input[1], /^ +required: true$/mu);
    assert.doesNotMatch(input[1], /^ +default:/mu);
  }
  assert.ok(source.includes(releaseDigest));
  const branches = source.match(/^ +push: *\n +branches: *(\[[^\n]*\]|(?:\n +- [^\n]+)+)/mu);
  assert.ok(branches);
  const names = branches[1].replace(/[[\]'"]/gu, '').split(/ *\n +- | *, */u).map(name => name.trim()).filter(Boolean);
  assert.deepEqual(names, ['verify/windows-e2e']);
});

test('按对应构建记录核对包内版本与文件数，拒绝旧数字、错误平台和缺失输入', () => {
  const check = checkReleasePayload;
  const current = { appVersion: '0.1.2', payloadEntries: 16544 };
  assert.equal(check(current, 'v0.1.2-windows', '16544'), 16544);
  assert.equal(check({ appVersion: '0.1.0', payloadEntries: 16543 }, 'v0.1.0-windows', '16543'), 16543);
  for (const n of ['16543', '0', '16544.0', '16544abc', '', undefined])
    assert.throws(() => check(current, 'v0.1.2-windows', n));
  for (const tag of ['v0.1.0-windows', 'v0.1.2-macos', undefined])
    assert.throws(() => check(current, tag, '16544'));
});

test('Windows 作业仅在指定仓库运行，下载 EXE 后即使验收失败也保留证据', () => {
  const source = workflowSource();
  const job = source.split(/^  verify-windows-e2e: *$/mu)[1];
  assert.ok(job);
  assert.match(job, /^    if: github\.repository == 'leekimhae\/legal-document-desensitizer' *$/mu);
  assert.match(job, /^ +runs-on: *['"]?windows-latest['"]? *$/mu);
  assert.match(source, /^ +shell: *pwsh *$/mu);
  assert.match(source, /permissions:\s*(?:\{\s*)?contents: write/u);
  const steps = job.split(/^      - /mu).slice(1);
  const checkout = steps.find(step => step.includes('actions/checkout@v4'));
  assert.ok(checkout?.includes('sparse-checkout:'));
  for (const path of ['tools/installer', 'tools/portable', contract, 'artifacts/T04.4/task3-ui/recognition.png', 'package.json']) {
    assert.ok(checkout.includes(path), path);
  }
  assert.ok(steps.some(step => step.includes('actions/setup-node@v4') && /node-version: *['"]?24['"]?/u.test(step)));
  const downloadIndex = steps.findIndex(step => /\bgh release download\b/iu.test(step));
  assert.ok(downloadIndex >= 0);
  assert.match(steps[downloadIndex], /--pattern\s+["']\*\.exe["']/iu);
  const verificationIndex = steps.findIndex(step => step.includes('node ' + script));
  assert.ok(verificationIndex >= downloadIndex);
  for (const arg of ['--installer', '--report-dir', '--expected-sha256', '--expected-entries', '--release-tag'])
    assert.ok(steps[verificationIndex].includes(arg), arg);
  assert.ok(steps.slice(verificationIndex).some(step => step.includes('GITHUB_STEP_SUMMARY') && step.includes('summary.md')));
  const always = /if:\s*(?:\$\{\{\s*)?always\(\)/u;
  const upload = steps.find(step => step.includes('actions/upload-artifact@v4'));
  assert.ok(upload && always.test(upload) && /retention-days: *14\b/u.test(upload));
  assert.ok(source.includes('ci/windows-e2e-acceptance'));
  const publish = steps.find(step => always.test(step) && /\b(?:git\s+push|gh\s+api)\b/iu.test(step));
  assert.ok(publish && ['latest', 'reports', 'run-', 'report.json', 'summary.md'].every(value => publish.includes(value)));
});

test('仓库锁定的 oxlint 检查验收脚本与本契约', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'node_modules/oxlint/package.json'), 'utf8'));
  const cli = join(root, 'node_modules/oxlint', pkg.bin.oxlint);
  const result = node([cli, '--deny-warnings', script, contract]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('第 3 项在下一项业务调用前留下上一步的完成证据', () => {
  const source = readFileSync(join(root, script), 'utf8');
  const groups = [
    [
      ["await ask('region.final-plan'", '区域脱敏计划'], ["await ask('region.render'", '区域脱敏渲染'],
      ["await ask('review.preview'", '复核预览'], ["await ask('review.confirm-preview'", '复核预览确认'],
      ['return { fields, painted'],
    ],
    [
      ["await ctx.publish('release.plan'", '脱敏发布计划'], ["await ctx.publish('release.publish'", '脱敏发布'],
      ['await ctx.store.businessContext', '脱敏发布核验'], ['await verifyBusinessWord('],
    ],
    [
      ['await api.prepareWordText(', 'Word正文准备'], ['await ctx.channel.controller.withArtifactRestoreMapping(', 'Word复敏映射'],
      ['await api.renderWord(', 'Word渲染'], ['await api.saveWord(', 'Word复敏导出'],
      ['const body = packagedPython(', 'Word正文回读'], ['return word;'],
    ],
  ];
  for (const steps of groups) {
    let start = source.indexOf(steps[0][0]);
    assert.ok(start >= 0, steps[0][0]);
    for (let i = 0; i < steps.length - 1; i++) {
      const [, label] = steps[i];
      const [next] = steps[i + 1];
      const end = source.indexOf(next, start + 1);
      assert.ok(end > start, next);
      assert.ok(source.slice(start, end).includes("ctx.evidence('" + label + "'"), '缺少下一步之前的回执 / ' + label);
      start = end;
    }
  }
});

test('作业上限覆盖所有业务步骤的等待上限和另外四项验收', t => {
  const seen = new Set();
  let exerciseBudgetMs = 0;
  const watch = watchExercise(assert.fail, (label, ms) => {
    assert.ok(Number.isSafeInteger(ms) && ms > 0);
    assert.ok(!seen.has(label), '重复的步骤 / ' + label);
    seen.add(label);
    exerciseBudgetMs += ms;
  });
  t.after(() => watch.stop());
  while (watch.pending !== '业务进程退出') {
    const label = watch.pending;
    watch.completed(label);
    assert.notEqual(watch.pending, label);
  }
  const timeoutMinutes = Number(workflowSource().match(/^ +timeout-minutes: *(\d+) *$/mu)?.[1]);
  // Reserve time for download, installation, vault checks, upgrade/uninstall, and reporting.
  assert.ok(timeoutMinutes * 60_000 >= exerciseBudgetMs + 30 * 60_000,
    '作业总时限不足以容纳各阶段和安装验收');
});

test('第 3 项的发布时限从该步骤开始，重复或无关的进度不能延长等待', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const expired = [];
  const steps = [];
  const watch = watchExercise(label => expired.push(label), (label, timeoutMs) => steps.push({ label, timeoutMs }));
  t.after(() => watch.stop());
  // Allow elapsed time from the preceding work, but keep each real step inside its own limit.
  while (steps.at(-1).label !== '脱敏发布计划') {
    const { label, timeoutMs } = steps.at(-1);
    t.mock.timers.tick(timeoutMs - 1);
    watch.completed(label);
    assert.notEqual(steps.at(-1).label, label);
  }
  const plan = steps.at(-1);
  assert.ok(plan.timeoutMs >= 1_300_000);
  t.mock.timers.tick(plan.timeoutMs - 1);
  watch.completed(plan.label);
  const publish = steps.at(-1);
  assert.equal(publish.label, '脱敏发布');
  assert.ok(publish.timeoutMs >= 1_900_000);
  t.mock.timers.tick(publish.timeoutMs - 1);
  watch.completed('无关输出');
  watch.completed(plan.label);
  watch.completed('Word正文回读');
  assert.deepEqual(expired, []);
  assert.equal(steps.at(-1), publish);
  t.mock.timers.tick(1);
  assert.deepEqual(expired, [publish.label]);
  // Buffered worker output can arrive after the parent has already started killing the process.
  watch.completed(publish.label);
  assert.equal(watch.pending, publish.label);
  assert.equal(steps.at(-1), publish);
});

test('实测摘要不符立即拒绝执行安装器，五项结果写入 JSON 和中文摘要', t => {
  const directory = mkdtempSync(join(realpathSync.native(tmpdir()), 'windows-e2e-contract-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const installer = join(directory, '合成 安装包.exe');
  const reportDir = join(directory, '验收报告');
  const attempted = join(directory, 'attempted');
  const fixture = Buffer.from('synthetic installer checksum fixture');
  const measured = createHash('sha256').update(fixture).digest('hex');
  writeFileSync(installer, fixture);
  // Record even an unsuccessful launch of the invalid EXE on Windows.
  const observer = `import cp from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
for (const method of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync']) {
  const original = cp[method];
  cp[method] = function(command, args, ...rest) {
    if ([command, ...(Array.isArray(args) ? args : [])].some(arg => String(arg).includes(process.env.E2E_FIXTURE_EXE))) {
      writeFileSync(process.env.E2E_LAUNCH_MARKER, method);
      throw new Error('unexpected installer launch');
    }
    return original.call(this, command, args, ...rest);
  };
}
syncBuiltinESMExports();`;
  const preload = 'data:text/javascript,' + encodeURIComponent(observer);
  const result = node(['--import', preload, script, '--installer', installer, '--expected-sha256', '0'.repeat(64),
    '--report-dir', reportDir], { ...process.env, E2E_FIXTURE_EXE: installer, E2E_LAUNCH_MARKER: attempted });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(existsSync(attempted), false, '旧摘要对应的 EXE 被调用');
  assert.ok(existsSync(join(reportDir, 'report.json')), result.stderr);
  const report = JSON.parse(readFileSync(join(reportDir, 'report.json'), 'utf8'));
  assert.equal(report.passed, false);
  assert.equal(report.installer.sha256, measured);
  assert.equal(report.installer.bytes, fixture.length);
  assert.deepEqual(report.items.map(({ id, status }) => [id, status]),
    [[1, 'failed'], [2, 'blocked'], [3, 'blocked'], [4, 'blocked'], [5, 'blocked']]);
  assert.match(JSON.stringify(report.items[0]), /sha[-_ ]?256/iu);
  const summary = readFileSync(join(reportDir, 'summary.md'), 'utf8');
  for (const value of [measured, '测试项', '实际现象', '证据', '失败', '受阻']) assert.ok(summary.includes(value), value);
});
