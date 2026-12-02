import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { launcherWindowQuery, mountedInstallation, promptDriver, workerEntrySource } from '../../tools/macos/verify-macos-dmg-ci.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/verify-macos-dmg.yml'));
const source = workflow.toString('utf8').replaceAll('\r\n', '\n');
const script = 'tools/macos/verify-macos-dmg-ci.mjs';
const artifact = '15511581448';
const digest = '7b8b12ddc7ebf683605acbe27ee219982ea4ad99d44bfa2dbd7c3497e6612feb';

test('仅按第 9 次映像摘要选择卷内的历史包名和启动入口', () => {
  const historical = /dmg-artifact\/(\p{Script=Han}+)-0\.1\.0-macOS-arm64\.dmg/u.exec(source)[1];
  const entries = ['Applications', historical + '.app'];
  const old = mountedInstallation(entries, digest);
  assert.equal(old.appBundle, '/Applications/' + historical + '.app');
  assert.equal(old.launcher, join(old.contents, 'MacOS', historical));
  assert.equal(mountedInstallation(entries, '0'.repeat(64)).bundleName, '材料脱敏助手.app');
  assert.throws(() => mountedInstallation([...entries, '材料脱敏助手.app'], digest));
  assert.throws(() => mountedInstallation(['../Other.app'], digest));
});

test('worker failures retain closed-set stages and exit facts without free-form output', async () => {
  const { observeWorker } = await import('../../tools/macos/verify-macos-dmg-ci.mjs');
  const { mineruDiagnosticPayloadSchema, diagnosticPayload } = await import('../../desktop/electron/sidecar/mineru-diagnostics.ts');
  const evidence = [];
  const ctx = { evidence: (stage, detail) => evidence.push({ stage, detail }),
    api: { mineruDiagnosticPayloadSchema }, profileWitnesses: new Map() };
  const secret = 'PRIVATE_CONTENT_SHOULD_NOT_APPEAR';
  await assert.rejects(observeWorker(ctx, 'MineruHost', join(tmpdir(), 'missing-worker-profiles'), 'mineru.initialize', onDiagnostic => {
    onDiagnostic('main', { ...diagnosticPayload('exited', 'failed'), code: secret, stderr: secret });
    onDiagnostic('main', diagnosticPayload('exited', 'failed', { code: 'TRANSPORT_ERROR', exitCode: 134,
      terminalState: 'none', stderrBytes: 7 }));
    throw Object.assign(new Error(secret), { code: secret });
  }), { code: 'UNKNOWN_CODE' });
  const output = JSON.stringify(evidence);
  assert.doesNotMatch(output, /PRIVATE_CONTENT_SHOULD_NOT_APPEAR/u);
  assert.ok(evidence.some(({ detail }) => detail.phase === 'exited' && detail.exitCode === 134 &&
    detail.terminalState === 'none' && detail.stderrBytes === 7));
  assert.ok(output.includes('UNKNOWN_CODE'));
});

test('only a silent MineruHost exit without a terminal frame uses its bootstrap code', async () => {
  const { observeWorker } = await import('../../tools/macos/verify-macos-dmg-ci.mjs');
  const { mineruDiagnosticPayloadSchema, diagnosticPayload } = await import('../../desktop/electron/sidecar/mineru-diagnostics.ts');
  for (const [host, stderrBytes, terminalState, expected] of [
    ['MineruHost', 0, 'none', 'first-request'], ['MineruHost', 0, 'error', undefined],
    ['MineruHost', 7, 'none', undefined], ['SidecarHost', 0, 'none', undefined],
  ]) {
    const evidence = [];
    const ctx = { evidence: (_stage, detail) => evidence.push(detail), api: { mineruDiagnosticPayloadSchema },
      profileWitnesses: new Map(), scan: {} };
    await assert.rejects(observeWorker(ctx, host, join(tmpdir(), 'missing-worker-profiles'), 'probe', note => {
      note('main', diagnosticPayload('exited', 'failed', { exitCode: 81, stderrBytes, terminalState }));
      throw Object.assign(new Error(), { code: 'TRANSPORT_ERROR' });
    }), { code: 'TRANSPORT_ERROR' });
    assert.equal(evidence.at(-1).worker.bootstrapStage, expected);
    assert.equal(evidence.at(-1).worker.exitCode, 81);
  }
});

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

test('窗口探针区分不可用窗口表、空表及目标 PID 的可见窗口', () => {
  function windows(raw) {
    const ObjC = { import() {}, castRefToObject: ref => ref, deepUnwrap: ref => ref };
    const $ = { CGWindowListCopyWindowInfo: () => raw };
    return JSON.parse(runInNewContext(launcherWindowQuery + '\nrun(["42"])', { ObjC, $ }));
  }
  for (const missing of [null, {}, [null]]) assert.equal(windows(missing).available, false);
  assert.deepEqual(windows([]), { available: true, populated: false, windows: [] });
  assert.deepEqual(windows([null, { kCGWindowOwnerPID: 42, kCGWindowLayer: 0, kCGWindowNumber: 10 },
    { kCGWindowOwnerPID: 43, kCGWindowLayer: 0, kCGWindowNumber: 11, kCGWindowName: 'private' },
    { kCGWindowOwnerPID: 42, kCGWindowLayer: 1, kCGWindowNumber: 12 }]), { available: true, populated: true, windows: [10] });
});

test('JXA 在按键权限接口缺失或权限不足时，于读取口令前标记 GUI 受阻', () => {
  function confirm(preflight, binding) {
    const $ = { AXIsProcessTrusted: () => true, CGPreflightPostEventAccess: preflight,
      CGEventCreateKeyboardEvent() {}, CGEventPostToPid() {} };
    const ObjC = { import() {}, bindFunction: () => { $.CGPreflightPostEventAccess = binding; } };
    return runInNewContext(promptDriver + '\nrun(["42","confirm"])', { ObjC, $ });
  }
  assert.throws(() => confirm(undefined, undefined), /GUI_API_UNAVAILABLE/u);
  assert.throws(() => confirm(undefined, () => false), /CGPreflightPostEventAccess\(\) = false/u);
});

test('Electron GUI 入口完成模块求值后才等待 ready，后台入口等待完整任务', () => {
  const boot = `export async function installedWorkerEntry() {
    await globalThis.appReady;
    console.log('ready-work-complete');
  }`;
  const url = 'data:text/javascript,' + encodeURIComponent(boot);
  const entry = 'data:text/javascript,' + encodeURIComponent(workerEntrySource(true, url));
  const ordered = `let emitReady;
    globalThis.appReady = new Promise(done => { emitReady = done; });
    await import(${JSON.stringify(entry)});
    emitReady();`;
  const result = node(['--input-type=module', '-e', ordered]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ready-work-complete');
  assert.match(workerEntrySource(false, url), /await installedWorkerEntry\(\)/u);
});

test('导出逐项要求四个合成原值来自 OCR、被识别、以复核代称替换', async () => {
  const { verifySyntheticExport } = await import('../../tools/macos/verify-macos-dmg-ci.mjs');
  const rows = [
    { categoryId: 'name', text: '张测试', suggestedToken: '【姓名1】' },
    { categoryId: 'phone', text: '13800138000', suggestedToken: '【电话1】' },
    { categoryId: 'id_card', text: '110105199001011232', suggestedToken: '【身份证1】' },
    { categoryId: 'email', text: 'ops@example.com', suggestedToken: '【邮箱1】' },
  ];
  const sourceText = rows.map(row => row.text).join('\n');
  const exported = rows.map(row => row.suggestedToken).join('\n');
  const evidence = [];
  const verify = (ocrText, findings, text) => verifySyntheticExport(ocrText, findings, text, {},
    (_stage, detail) => evidence.push(detail.checks));
  await verify(sourceText, rows, exported);
  for (const row of rows) {
    for (const [reason, run] of [
      ['recognized', () => verify(sourceText.replace(row.text, ''), rows, exported)],
      ['detected', () => verify(sourceText, rows.filter(hit => hit !== row), exported)],
      ['originalAbsent', () => verify(sourceText, rows, exported + row.text)],
      ['replacementPresent', () => verify(sourceText, rows, exported.replace(row.suggestedToken, ''))],
    ]) {
      await assert.rejects(run, { code: 'REPLACEMENT_NOT_VERIFIED' });
      assert.equal(evidence.at(-1).find(item => item.category === row.categoryId)[reason], false);
    }
  }
});
