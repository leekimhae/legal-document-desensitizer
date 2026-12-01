import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/verify-macos-dmg.yml'));
const source = workflow.toString('utf8').replaceAll('\r\n', '\n');
const script = 'tools/macos/verify-macos-dmg-ci.mjs';
const artifact = '15511581448';
const digest = '7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb';

function node(args, env = process.env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

test('验收工作流使用 UTF-8、独立推送分支、run 9 默认输入和 Apple Silicon runner', () => {
  assert.ok(isUtf8(workflow));
  assert.doesNotMatch(source, /^\uFEFF|\t/u);
  assert.match(source, /^name: Verify macOS DMG$/mu);
  assert.match(source, /^  push:\n    branches:\n      - verify\/macos-dmg-run9\n\n/mu);
  assert.match(source, /^  workflow_dispatch:\n    inputs:/mu);
  for (const [key, value] of [['artifact_id', artifact], ['expected_sha256', digest]]) {
    const input = source.match(new RegExp('^      ' + key + ':\\n(?:        [^\\n]*\\n)+', 'mu'));
    assert.ok(input?.[0].includes("default: '" + value + "'"), '输入默认值不符 ' + key);
    assert.ok(source.includes('inputs.' + key + " || '" + value + "'"));
  }
  assert.match(source, /^permissions: \{ contents: write, actions: read \}$/mu);
  assert.match(source, /^  verify-macos-dmg:\n    runs-on: macos-15\n    timeout-minutes: 30$/mu);
  const build = readFileSync(join(root, '.github/workflows/build-macos-dmg.yml'), 'utf8').replaceAll('\r\n', '\n');
  const branches = build.match(/^  push:\n    branches:\n((?:      - [^\n]+\n)+)/mu);
  assert.ok(branches, '构建工作流需要按分支过滤 push');
  for (const line of branches[1].trimEnd().split('\n')) {
    assert.equal(posix.matchesGlob('verify/macos-dmg-run9', line.slice(8).trim()), false, '验收分支会重复触发构建');
  }
});

test('下载指定产物、传播验收退出码、上传报告，并把两份脱敏文件推回证据分支', () => {
  let offset = 0;
  for (const item of [
    'actions/checkout@v4', 'actions/setup-node@v4', "node-version: '24'",
    'curl -fsSL', '.workflow_run.id', '"$source_run" != 46690945822', '/actions/artifacts/${ARTIFACT_ID}/zip',
    'node ' + script, '--dmg "$RUNNER_TEMP/dmg-artifact/法律文书脱敏助手-0.1.0-macOS-arm64.dmg"',
    '--expected-sha256 "$EXPECTED_SHA256"', '--report-dir "$RUNNER_TEMP/verify-report" || result=$?',
    'summary.md" >> "$GITHUB_STEP_SUMMARY"', 'exit "$result"',
    'if: always()', 'actions/upload-artifact@v4', 'retention-days: 14',
    'if: always()', 'refs/heads/ci/macos-dmg-acceptance', 'dest="reports/run-$GITHUB_RUN_ID"',
    'git fetch', 'git checkout', 'cp "$report/report.json" "$report/summary.md" "$dest/"',
    'cp "$report/report.json" "$report/summary.md" latest/', 'git push origin HEAD:ci/macos-dmg-acceptance',
  ]) {
    const index = source.indexOf(item, offset);
    assert.notEqual(index, -1, '缺少步骤或步骤顺序不符 ' + item);
    offset = index + item.length;
  }
  assert.doesNotMatch(source, /git push [^\n]*(?:--force|\+HEAD)/u);
});

test('验收脚本可由 Node 直接解析，并通过仓库锁定版本的 oxlint', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'node_modules/oxlint/package.json'), 'utf8'));
  const cli = join(root, 'node_modules/oxlint', pkg.bin.oxlint);
  for (const args of [['--check', script], [cli, '--deny-warnings', script]]) {
    const result = node(args);
    assert.equal(result.status, 0, result.stderr + result.stdout);
  }
});

test('不匹配的 DMG 摘要产生五项真实报告并阻止安装', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'macos-verify-contract-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const dmg = join(directory, 'fixture.dmg');
  const bytes = Buffer.from('synthetic checksum gate fixture');
  const actual = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(dmg, bytes);
  const reportDir = join(directory, 'report');
  const result = node([script, '--dmg', dmg, '--expected-sha256', '0'.repeat(64), '--report-dir', reportDir]);
  assert.notEqual(result.status, 0, '摘要不匹配必须返回非零退出码');
  const report = JSON.parse(readFileSync(join(reportDir, 'report.json'), 'utf8'));
  assert.equal(report.dmg.sha256, actual);
  assert.equal(report.dmg.bytes, bytes.length);
  assert.deepEqual(report.items.map(({ status }) => status), ['失败', '受阻', '受阻', '受阻', '受阻']);
  const summary = readFileSync(join(reportDir, 'summary.md'), 'utf8');
  for (const content of [actual, '测试项', '实际现象', '证据', '失败', '受阻']) {
    assert.ok(summary.includes(content), '摘要缺少 ' + content);
  }
});

test('下载失败后仍向两种报告写入原始失败阶段和退出码', t => {
  const dir = mkdtempSync(join(tmpdir(), 'macos-verify-download-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const failure = 'download-artifact-zip (exit 22)';
  const result = node([script, '--dmg', join(dir, 'missing.dmg'), '--expected-sha256', digest, '--report-dir', dir],
    { ...process.env, DOWNLOAD_FAILURE: failure });
  assert.equal(result.status, 1);
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
  assert.equal(report.dmg.sha256, null);
  assert.ok(report.items[0].observation.includes(failure));
  assert.deepEqual(report.items.map(row => row.status), ['失败', '受阻', '受阻', '受阻', '受阻']);
  assert.ok(readFileSync(join(dir, 'summary.md'), 'utf8').includes(failure));
});
