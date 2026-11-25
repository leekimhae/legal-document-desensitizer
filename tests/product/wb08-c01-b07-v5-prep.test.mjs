import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const reviewChain = '重算最终遮挡计划 → 生成安全图片 → 核对当前文本预览 → 确认当前文本预览 → 检查发布计划 → 发布当前计划';
const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const archive = new URL('c01-b07-guest-v5-prep-20261125/', wb08);
const previous = new URL('c01-b07-guest-v4-prep-20261125/', wb08);
const run = 'c01-b07-guest-v5-20261125';
const v5DeploymentCommit = '8d7423bba34215ca279bf3aadd0d7edada88b63d';
const guestRoot = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\${run}`;
const command = `cmd.exe /d /c ${win32.join(guestRoot, 'run-b07-v5.cmd')}`;
const readBytes = (name, dir = archive) => readFile(new URL(name, dir));
const readJson = async (name, dir) => JSON.parse(await readBytes(name, dir));
const pin = bytes => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });

test('B07 -V5 ignores Enter until a regular V1 current.json exists, then signals once', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb08-b07-v5-enter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const harness = String.raw`
$ErrorActionPreference = 'Stop'
$ast = [Management.Automation.Language.Parser]::ParseFile($env:B07_LAUNCHER, [ref]$null, [ref]$null)
if (!($ast.ParamBlock.Parameters.Name.VariablePath.UserPath -contains 'V5')) { throw 'Missing -V5 launcher switch' }
$enterLoop = $ast.Find({ param($node)
    $node -is [Management.Automation.Language.WhileStatementAst] -and
        $node.Condition.Extent.Text -eq '!$process.HasExited' -and
        $node.Body.Extent.Text.Contains('[ConsoleKey]::Enter')
}, $true)
$keyPoll = '[Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter'
$loop = [scriptblock]::Create($enterLoop.Extent.Text.Replace($keyPoll, '(Read-TestEnter)'))
$runtime = @{ messages = ([IO.File]::ReadAllText($env:B07_MESSAGES) | ConvertFrom-Json) }
$step = 'v1-ready'
$process = @{ HasExited = $false }

function Read-TestEnter {
    if (Test-Path -LiteralPath $signalPath) { throw 'A signal was written before V1 publication' }
    $script:attempts++
    switch ($script:attempts) {
        2 { [void][IO.Directory]::CreateDirectory($target) }
        3 { [IO.Directory]::Delete($target); [IO.File]::WriteAllText($target, '{}') }
    }
    if ($script:attempts -gt 3) { throw 'The Enter after V1 publication was ignored' }
    $true
}

$runRoot = Join-Path $env:B07_TEST_ROOT 'b07-interactive'
$signals = Join-Path $env:B07_TEST_ROOT 'signals'
$fixtureDir = Join-Path $env:B07_TEST_ROOT 'fixture'
$target = Join-Path $runRoot 'case\02_Agent脱敏材料\current.json'
$signalPath = Join-Path $signals 'v1-ready.signal'
[void][IO.Directory]::CreateDirectory($signals)
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $target))
$script:attempts = 0
$output = & { param([switch]$V5) . $loop } -V5 6>&1
if ($script:attempts -ne 3) { throw 'Early Enter advanced before a regular current.json existed' }
if ((Get-Item -LiteralPath $signalPath).Length -ne 0) { throw 'Expected an empty V1 ready signal' }
$reminders = @($output | Where-Object { "$_" -like '*V1 尚未发布*' })
if ($reminders.Count -ne 2) { throw 'Expected a reminder on both early Enter attempts' }
foreach ($reminder in $reminders) {
    foreach ($expected in (Join-Path $runRoot 'case'), (Join-Path $fixtureDir 'single.png'), $env:B07_REVIEW_CHAIN) {
        if (!("$reminder".Contains($expected))) { throw 'The reminder omitted a path or the OCR review chain' }
    }
}
Write-Output 'V5_ENTER_GUARD_OK'
`;
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powershell, [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(harness, 'utf16le').toString('base64'),
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      B07_LAUNCHER: fileURLToPath(new URL('run-b07-v2.ps1', probe)),
      B07_MESSAGES: fileURLToPath(new URL('b07-v5-messages.json', probe)),
      B07_REVIEW_CHAIN: reviewChain,
      B07_TEST_ROOT: root,
    },
    timeout: 15000,
    windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'V5_ENTER_GUARD_OK');
});

test('B07 v5 launcher and operator messages identify the sole PNG and OCR review chain', async () => {
  const messages = JSON.parse(await readFile(new URL('b07-v5-messages.json', probe)));
  const cmd = await readFile(new URL('run-b07-v5.cmd', probe), 'utf8');
  assert.match(cmd, /run-b07-v2\.ps1" -Root "%~dp0\." -V5 -Smoke/u);
  assert.match(cmd, /:interactive\r?\n[^\r\n]+run-b07-v2\.ps1" -Root "%~dp0\." -V5\r?\n/u);
  assert.ok(messages.start.includes('single.png'));
  assert.ok(messages.v1.includes('single.png'));
  assert.ok(messages.v1.includes(reviewChain));
  assert.ok(messages.earlyEnter.includes(reviewChain));
  assert.ok(Object.values(messages).every(message => !message.includes('single.txt')));
  assert.match(messages.v2, /safeV2.*检查发布计划.*按 Enter.*G3.*发布当前计划/u);
});

test('B07 v5 receipts bind the frozen Candidate 09 and archive the fresh PNG fixture only by digest', async () => {
  const [manifest, handoff, v4, candidate, messages, report] = await Promise.all([
    readJson('evidence-manifest.json'), readJson('handoff.json'), readJson('handoff.json', previous),
    readJson('paddle-20261122-09/candidate.json', wb08), readJson('b07-v5-messages.json', probe),
    readFile(new URL('../../docs/verification/WB08-C01-B07-v5客机接力部署-20261125.md', import.meta.url), 'utf8'),
  ]);
  const files = ['.gitattributes', 'handoff.json', 'smoke-readback.json', 'host-before.json', 'host-after.json',
    'guest-before.json', 'guest-after.json', 'protection-comparison.json', 'final-readback.json'];
  assert.deepEqual((await readdir(archive)).sort(), [...files, 'evidence-manifest.json'].sort());
  assert.equal(manifest.run, run);
  assert.deepEqual(Object.keys(manifest.files).sort(), files.sort());
  for (const name of files) {
    const bytes = await readBytes(name);
    assert.deepEqual(pin(bytes), manifest.files[name], name);
    assert.doesNotMatch(bytes.toString(), /case\.b[2-9]{4}@mesh\.test|TEST-SAFE-V[12]-[a-f0-9]+/u, name);
  }
  assert.equal(handoff.root, guestRoot);
  assert.equal(handoff.command, command);
  assert.ok(report.split(/\r?\n/u).includes(command));
  assert.equal(handoff.state, 'READY_FOR_MANUAL_PUBLICATIONS');
  assert.equal(handoff.b07, 'BACKEND_UNVERIFIED');
  assert.equal(handoff.formalStarts, 0);
  assert.equal(handoff.runRoot, win32.join(guestRoot, 'b07-interactive'));
  assert.equal(handoff.signalDirectory, win32.join(guestRoot, 'signals'));
  assert.equal(handoff.publishParent, win32.join(handoff.runRoot, 'case'));
  assert.equal(handoff.expectedV1File, win32.join(handoff.publishParent, '02_Agent脱敏材料', 'current.json'));
  assert.equal(handoff.fixture, win32.join(guestRoot, 'fixture', 'fixture.json'));
  assert.equal(handoff.material, win32.join(guestRoot, 'fixture', 'single.png'));
  assert.deepEqual(Object.keys(handoff.fixtureBinding).sort(), ['fields', 'files']);
  assert.deepEqual(handoff.fixtureBinding.fields, ['original', 'safeV1', 'safeV2']);
  assert.deepEqual(Object.keys(handoff.fixtureBinding.files).sort(), ['fixture.json', 'single.png']);
  for (const sha of Object.values(handoff.fixtureBinding.files)) assert.match(sha, /^[a-f0-9]{64}$/u);
  assert.notEqual(handoff.fixtureBinding.files['fixture.json'], v4.fixtureBinding.files['fixture.json']);
  assert.equal(handoff.candidate.productCommit, candidate.productCommit);
  assert.equal(handoff.candidate.sourceZip, v4.candidate.sourceZip);
  assert.equal(handoff.candidate.readOnly, true);
  assert.deepEqual(handoff.candidate.zip, { bytes: candidate.bytes, sha256: candidate.sha256 });
  assert.equal(handoff.candidate.portableManifest.sha256, candidate.payloadManifestSha256);
  assert.deepEqual(handoff.candidate.keyFiles, candidate.pins);
  assert.equal(handoff.candidate.keyFiles.length, 15);
  assert.equal(handoff.candidate.electronSha256, candidate.pins.find(row => row.path === 'runtime/electron/electron.exe').sha256);
  assert.equal(handoff.candidate.version, '44.1.1');
  assert.equal(handoff.candidate.electron, win32.join(guestRoot, 'bootstrap', 'CaseRedactor-Paddle', 'runtime', 'electron', 'electron.exe'));

  const frozenSources = ['run-b07-v2.ps1', 'evidence.mjs', 'renderer.mjs'].map(name => {
    const path = `tools/wb08/b07-probe/${name}`;
    const source = execFileSync('git', ['show', `${v5DeploymentCommit}:${path}`], {
      cwd: new URL('../../', import.meta.url), encoding: 'utf8',
    });
    return [path, Buffer.from(source.replace(/\r\n/gu, '\n'))];
  });
  const cmd = (await readBytes('run-b07-v5.cmd', probe)).toString().replace(/\r?\n/gu, '\r\n');
  const runtime = { machine: 'DESKTOP-NTBK127', account: 'DESKTOP-NTBK127\\小李', session: 1,
    archive: handoff.candidate.sourceZip, electron: handoff.candidate.electron, messages };
  for (const [name, bytes] of [
    ['run-b07-v5.cmd', Buffer.from(cmd)],
    ...frozenSources,
    ['runtime.json', Buffer.from(JSON.stringify(runtime, null, 2) + '\n')],
  ]) {
    assert.deepEqual(handoff.launchFiles.find(row => row.name === name), { name, ...pin(bytes) });
  }
});

test('B07 v5 prepared one guest PNG and ran one ordinary-session Main smoke with independent cleanup', async () => {
  const [handoff, smoke, final, before] = await Promise.all(['handoff.json', 'smoke-readback.json', 'final-readback.json',
    'guest-before.json'].map(name => readJson(name)));
  const { execution, probe: result, cleanup, outputBytes } = smoke;
  assert.deepEqual(before.candidateProcesses, []);
  assert.equal(smoke.bridge.state, 'READY');
  assert.ok(Number.isFinite(Date.parse(smoke.bridge.utc)));
  assert.ok(Date.parse(before.utc) <= Date.parse(execution.startedUtc));
  assert.equal(smoke.dispatches, 1);
  assert.equal(smoke.b07, 'BACKEND_UNVERIFIED');
  assert.equal(execution.machine, 'DESKTOP-NTBK127');
  assert.equal(execution.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(execution.session, 1);
  assert.equal(execution.elevated, false);
  assert.equal(execution.integrityRid, 8192);
  assert.equal(execution.formalStarts, 0);
  assert.equal(execution.materialCount, 1);
  assert.deepEqual(execution.image, { format: 'PNG', width: 1200, height: 400, dpi: 96, font: 'Arial', fontPoints: 36,
    fontStyle: 'Bold', foreground: '#000000', background: '#FFFFFF', textRenderingHint: 'AntiAliasGridFit', emailOnOwnLine: true });
  assert.equal(execution.materialSha256, handoff.fixtureBinding.files['single.png']);
  assert.equal(execution.fixtureSha256, handoff.fixtureBinding.files['fixture.json']);
  assert.equal(execution.electronVersion, handoff.candidate.version);
  assert.equal(execution.smokeCommand, `${command} --smoke`);
  assert.equal(execution.commandExitCode, 0);
  assert.equal(execution.probeExitCode, 0);
  assert.equal(result.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.reply.action, 'release.status');
  assert.equal(result.reply.ok, false);
  assert.equal(result.reply.code, 'WORKSPACE_CONFLICT');
  assert.equal(result.reply.uiObservation, 'BEFORE_AND_AFTER');
  assert.deepEqual(JSON.parse(outputBytes['result.json']), result);
  assert.equal(outputBytes['stderr.log'], '');
  assert.equal(outputBytes['exit-code.txt'].trim(), '0');
  for (const [name, bytes] of Object.entries(outputBytes)) assert.deepEqual(pin(Buffer.from(bytes)), execution.files[name]);
  assert.equal(cleanup.lastTaskResult, 0);
  assert.equal(cleanup.remaining, false);
  assert.equal(cleanup.logonType, 'Interactive');
  assert.equal(cleanup.runLevel, 'Limited');
  assert.match(cleanup.argumentSha256, /^[a-f0-9]{64}$/u);
  assert.equal(cleanup.task, execution.task);
  assert.equal(final.task, execution.task);
  assert.equal(final.remaining, false);
  assert.equal(final.transportScratch.remaining, false);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(final.relatedTasks, []);
  assert.equal(final.smokeDispatched, true);
  assert.equal(final.interactiveStarted, false);
  for (const receipt of [execution, final]) {
    assert.equal(receipt.interactiveRunExists, false);
    assert.equal(receipt.signalDirectoryExists, false);
  }
});

test('B07 v5 matches the established protection and verifies the four old handoffs stayed unchanged', async () => {
  const [hostBefore, hostAfter, guestBefore, guestAfter, comparison, final, v4Host, v4Guest] = await Promise.all([
    ...['host-before.json', 'host-after.json', 'guest-before.json', 'guest-after.json', 'protection-comparison.json',
      'final-readback.json'].map(name => readJson(name)),
    readJson('host-after.json', previous), readJson('guest-after.json', previous),
  ]);
  assert.deepEqual(hostAfter, hostBefore);
  assert.deepEqual({ ...hostBefore, run: v4Host.run }, v4Host);
  assert.deepEqual(guestAfter.protection, guestBefore.protection);
  assert.deepEqual(guestBefore.protection, v4Guest.protection);
  assert.equal(guestAfter.protection.releases, 7);
  assert.equal(guestAfter.protection.cases, 49);
  assert.deepEqual(guestAfter.protection.zip, hostAfter.packagePin);
  for (const version of [2, 3, 4]) {
    const key = `v${version}Handoff`;
    assert.deepEqual(guestAfter[key], guestBefore[key]);
    assert.equal(guestBefore[key].algorithm, 'WB08-HANDOFF-METADATA-TREE-V1');
    assert.equal(guestBefore[key].root.path, win32.join(win32.dirname(guestRoot), `c01-b07-guest-v${version}-20261125`));
    assert.match(guestBefore[key].treeSha256, /^[a-f0-9]{64}$/u);
    assert.ok(guestBefore[key].fileCount > 0);
    if (v4Guest[key]) {
      for (const field of ['root', 'fileCount', 'directoryCount', 'byteLength', 'linkCount']) {
        assert.deepEqual(guestBefore[key][field], v4Guest[key][field], `${key}.${field}`);
      }
    }
  }
  for (const tasks of [guestBefore.historicalTasks, guestAfter.historicalTasks, final.preExistingTasks]) {
    assert.deepEqual(tasks, v4Guest.historicalTasks);
    assert.equal(tasks.length, 19);
    assert.ok(tasks.every(task => task.state === 'Ready'));
  }
  for (const key of ['baselineHost', 'baselineGuest', 'host', 'guest', 'oldV1Handoff', 'oldV2Handoff', 'oldV3Handoff',
    'oldV4Handoff', 'historicalTasks']) assert.equal(comparison[key], 'MATCH', key);
  assert.equal(comparison.historicalReadyTaskCount, 19);
  assert.equal(comparison.b07, 'BACKEND_UNVERIFIED');
});
