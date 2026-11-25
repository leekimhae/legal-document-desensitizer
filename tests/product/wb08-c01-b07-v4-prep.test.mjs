import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const tool = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const archive = new URL('c01-b07-guest-v4-prep-20261125/', wb08);
const previous = new URL('c01-b07-guest-v3-prep-20261125/', wb08);
const run = 'c01-b07-guest-v4-20261125';
const v4DeploymentCommit = '6837542d9bb66c03df710f0bd3c6c60c06d25aec';
const guestRoot = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\${run}`;
const command = `cmd.exe /d /c ${win32.join(guestRoot, 'run-b07-v4.cmd')}`;
const readBytes = (name, dir = archive) => readFile(new URL(name, dir));
const readJson = async (name, dir) => JSON.parse(await readBytes(name, dir));
const pin = data => ({ bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });

test('B07 -V4 waits for a regular current.json before signaling V1 on Enter', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb08-b07-v4-enter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const harness = String.raw`
$ErrorActionPreference = 'Stop'
$ast = [Management.Automation.Language.Parser]::ParseFile($env:B07_LAUNCHER, [ref]$null, [ref]$null)
$enterLoop = $ast.Find({ param($node)
    $node -is [Management.Automation.Language.WhileStatementAst] -and
        $node.Condition.Extent.Text -eq '!$process.HasExited' -and
        $node.Body.Extent.Text.Contains('[ConsoleKey]::Enter')
}, $true)
if (!$enterLoop) { throw 'V1 Enter loop missing' }
# Replace only console input. Run the launcher's real loop and filesystem operations.
$keyPoll = '[Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter'
$loop = [scriptblock]::Create($enterLoop.Extent.Text.Replace($keyPoll, '(Read-TestEnter)'))
$step = 'v1-ready'
function Read-TestEnter {
    $script:attempts++
    if (Test-Path -LiteralPath $signalPath) { throw 'Signal was already written before the next Enter' }
    if ($script:attempts -eq 2) {
        if ($blockedByDirectory) { [IO.Directory]::Delete($target) }
        [IO.File]::WriteAllText($target, '{}')
    }
    if ($script:attempts -gt 2) { throw 'Enter did not advance after current.json was published' }
    $true
}
$runtime = @{ messages = ([IO.File]::ReadAllText($env:B07_MESSAGES) | ConvertFrom-Json) }
$process = @{ HasExited = $false }
foreach ($blockedByDirectory in $false, $true) {
    $scenario = Join-Path $env:B07_TEST_ROOT "$blockedByDirectory"
    $runRoot = Join-Path $scenario 'b07-interactive'
    $signals = Join-Path $scenario 'signals'
    $fixtureDir = Join-Path $scenario 'fixture'
    $target = Join-Path $runRoot 'case\02_Agent脱敏材料\current.json'
    $signalPath = Join-Path $signals "$step.signal"
    $null = New-Item -ItemType Directory -Path $signals
    $null = New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force
    if ($blockedByDirectory) { $null = New-Item -ItemType Directory -Path $target }
    $script:attempts = 0
    $output = & { param([switch]$V4) . $loop } -V4 6>&1
    if ($script:attempts -ne 2) { throw "Early Enter advanced before a regular current.json existed (directory: $blockedByDirectory)" }
    if (!(Test-Path -LiteralPath $signalPath -PathType Leaf) -or (Get-Item -LiteralPath $signalPath).Length -ne 0) {
        throw 'Expected one empty v1-ready.signal after current.json was published'
    }
    $reminders = @($output | Where-Object { "$_" -match '不要关闭.*候选 09.*single.txt.*safeV1.*安全预览.*发布当前计划.*再按 Enter' })
    if ($reminders.Count -ne 1) { throw 'Expected a Chinese reminder after the premature Enter' }
    $reminder = "$($reminders[0])"
    if (!$reminder.Contains((Join-Path $runRoot 'case')) -or !$reminder.Contains((Join-Path $fixtureDir 'single.txt'))) {
        throw 'The reminder did not show both exact paths'
    }
}
Write-Output 'V4_ENTER_GUARD_OK'
`;
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powershell, [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(harness, 'utf16le').toString('base64'),
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      B07_LAUNCHER: fileURLToPath(new URL('run-b07-v2.ps1', tool)),
      B07_MESSAGES: fileURLToPath(new URL('b07-v4-messages.json', tool)),
      B07_TEST_ROOT: root,
    },
    timeout: 15000,
    windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'V4_ENTER_GUARD_OK');
});

test('B07 v4 handoff pins Candidate 09, the guarded launcher, and fresh fixture digests', async () => {
  const [manifest, handoff, v3, v2, candidate, cmd, launcher, messages, report] = await Promise.all([
    readJson('evidence-manifest.json'), readJson('handoff.json'), readJson('handoff.json', previous),
    readJson('c01-b07-guest-v2-prep-20261125/ordinary-result.json', wb08),
    readJson('paddle-20261122-09/candidate.json', wb08), readBytes('run-b07-v4.cmd', tool),
    execFileSync('git', ['show', `${v4DeploymentCommit}:tools/wb08/b07-probe/run-b07-v2.ps1`], {
      cwd: new URL('../../', import.meta.url),
    }),
    readJson('b07-v4-messages.json', tool),
    readFile(new URL('../../docs/verification/WB08-C01-B07-v4客机接力部署-20261125.md', import.meta.url)),
  ]);
  const files = ['.gitattributes', 'handoff.json', 'smoke-readback.json', 'host-before.json', 'host-after.json',
    'guest-before.json', 'guest-after.json', 'protection-comparison.json', 'final-readback.json'];
  assert.deepEqual((await readdir(archive)).sort(), [...files, 'evidence-manifest.json'].sort());
  assert.equal(manifest.run, run);
  assert.deepEqual(Object.keys(manifest.files).sort(), files.sort());
  for (const name of files) assert.deepEqual(pin(await readBytes(name)), manifest.files[name], name);

  assert.equal(handoff.root, guestRoot);
  assert.equal(handoff.command, command);
  assert.ok(report.toString().split(/\r?\n/u).includes(command));
  assert.equal(handoff.state, 'READY_FOR_MANUAL_PUBLICATIONS');
  assert.equal(handoff.b07, 'BACKEND_UNVERIFIED');
  assert.equal(handoff.formalStarts, 0);
  assert.equal(handoff.runRoot, win32.join(guestRoot, 'b07-interactive'));
  assert.equal(handoff.signalDirectory, win32.join(guestRoot, 'signals'));
  assert.equal(handoff.publishParent, win32.join(guestRoot, 'b07-interactive', 'case'));
  assert.equal(handoff.expectedV1File, win32.join(handoff.publishParent, '02_Agent脱敏材料', 'current.json'));
  assert.equal(handoff.fixture, win32.join(guestRoot, 'fixture', 'fixture.json'));
  assert.equal(handoff.material, win32.join(guestRoot, 'fixture', 'single.txt'));
  assert.equal(handoff.candidate.productCommit, candidate.productCommit);
  assert.equal(handoff.candidate.sourceZip, v3.candidate.sourceZip);
  assert.equal(handoff.candidate.readOnly, true);
  assert.deepEqual(handoff.candidate.zip, { bytes: candidate.bytes, sha256: candidate.sha256 });
  assert.equal(handoff.candidate.portableManifest.sha256, candidate.payloadManifestSha256);
  assert.deepEqual(handoff.candidate.keyFiles, candidate.pins);
  assert.equal(handoff.candidate.keyFiles.length, 15);
  assert.equal(handoff.candidate.electronSha256, candidate.pins.find(row => row.path === 'runtime/electron/electron.exe').sha256);
  assert.equal(handoff.candidate.version, '44.1.1');
  assert.equal(handoff.candidate.electron, win32.join(guestRoot, 'bootstrap', 'CaseRedactor-Paddle', 'runtime', 'electron', 'electron.exe'));
  const fixtureFiles = handoff.fixtureBinding.files;
  assert.deepEqual(Object.keys(handoff.fixtureBinding).sort(), ['fields', 'files']);
  assert.deepEqual(handoff.fixtureBinding.fields, ['original', 'safeV1', 'safeV2']);
  assert.deepEqual(Object.keys(fixtureFiles).sort(), ['fixture.json', 'single.txt']);
  for (const [name, hash] of Object.entries(fixtureFiles)) {
    assert.match(hash, /^[a-f0-9]{64}$/u);
    assert.notEqual(hash, v3.fixtureBinding.files[name]);
  }
  assert.notEqual(fixtureFiles['fixture.json'], v2.fixtureSha256);
  assert.notEqual(fixtureFiles['single.txt'], v2.materialSha256);

  const cmdText = cmd.toString();
  assert.match(cmdText, /run-b07-v2\.ps1" -Root "%~dp0\." -V4 -Smoke/u);
  assert.match(cmdText, /:interactive\r?\n[^\r\n]+run-b07-v2\.ps1" -Root "%~dp0\." -V4\r?\n/u);
  const runtime = { machine: 'DESKTOP-NTBK127', account: 'DESKTOP-NTBK127\\小李', session: 1,
    archive: handoff.candidate.sourceZip, electron: handoff.candidate.electron, messages };
  for (const [name, bytes] of [
    ['run-b07-v4.cmd', Buffer.from(cmdText.replace(/\r?\n/gu, '\r\n'))],
    ['tools/wb08/b07-probe/run-b07-v2.ps1', Buffer.from(launcher.toString().replace(/\r\n/gu, '\n'))],
    ['runtime.json', Buffer.from(JSON.stringify(runtime, null, 2) + '\n')],
  ]) {
    assert.deepEqual(handoff.launchFiles.find(row => row.name === name), { name, ...pin(bytes) });
  }
});

test('B07 v4 ran one ordinary-session Main smoke and independently verified cleanup', async () => {
  const [smoke, final] = await Promise.all([readJson('smoke-readback.json'), readJson('final-readback.json')]);
  const { execution, probe, cleanup, outputBytes } = smoke;
  assert.equal(smoke.dispatches, 1);
  assert.equal(smoke.b07, 'BACKEND_UNVERIFIED');
  assert.equal(execution.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(execution.session, 1);
  assert.equal(execution.elevated, false);
  assert.equal(execution.integrityRid, 8192);
  assert.equal(execution.formalStarts, 0);
  assert.equal(execution.materialCount, 1);
  assert.equal(execution.smokeCommand, `${command} --smoke`);
  assert.equal(execution.commandExitCode, 0);
  assert.equal(execution.probeExitCode, 0);
  assert.equal(probe.status, 'MAIN_BRIDGE_ONLY');
  assert.equal(probe.appExit, 'CLOSED');
  assert.equal(probe.reply.action, 'release.status');
  assert.equal(probe.reply.ok, false);
  assert.equal(probe.reply.code, 'WORKSPACE_CONFLICT');
  assert.equal(probe.reply.uiObservation, 'BEFORE_AND_AFTER');
  assert.deepEqual(JSON.parse(outputBytes['result.json']), probe);
  assert.equal(outputBytes['stderr.log'], '');
  assert.equal(outputBytes['exit-code.txt'].trim(), '0');
  for (const [name, expected] of Object.entries(execution.files)) {
    assert.deepEqual(pin(Buffer.from(outputBytes[name])), expected);
  }
  assert.equal(cleanup.lastTaskResult, 0);
  assert.equal(cleanup.remaining, false);
  assert.equal(final.remaining, false);
  assert.equal(final.smokeDispatched, true);
  assert.equal(final.interactiveStarted, false);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(final.relatedTasks, []);
  assert.equal(final.transportScratch.remaining, false);
  for (const receipt of [execution, final]) {
    assert.equal(receipt.interactiveRunExists, false);
    assert.equal(receipt.signalDirectoryExists, false);
  }
});

test('B07 v4 protection matches across both machines and all three historical handoffs', async () => {
  const [hostBefore, hostAfter, guestBefore, guestAfter, comparison, final, v3Host, v3Guest, v3Final] = await Promise.all([
    ...['host-before.json', 'host-after.json', 'guest-before.json', 'guest-after.json', 'protection-comparison.json',
      'final-readback.json'].map(name => readJson(name)),
    ...['host-after.json', 'guest-after.json', 'final-readback.json'].map(name => readJson(name, previous)),
  ]);
  assert.deepEqual({ ...hostBefore, run: v3Host.run }, v3Host);
  assert.deepEqual(hostAfter, hostBefore);
  assert.deepEqual(guestBefore.protection, v3Guest.protection);
  assert.deepEqual(guestAfter.protection, guestBefore.protection);
  assert.equal(guestAfter.protection.releases, 7);
  assert.equal(guestAfter.protection.cases, 49);
  assert.deepEqual(guestBefore.v2Handoff, v3Guest.v2Handoff);
  assert.deepEqual(guestAfter.v2Handoff, guestBefore.v2Handoff);
  assert.deepEqual(guestAfter.v3Handoff, guestBefore.v3Handoff);
  assert.match(guestBefore.v3Handoff.root.path, /\\c01-b07-guest-v3-20261125$/u);
  assert.ok(guestBefore.v3Handoff.fileCount > 0);
  for (const tasks of [guestBefore.historicalTasks, guestAfter.historicalTasks, final.preExistingTasks]) {
    assert.deepEqual(tasks, v3Final.preExistingTasks);
    assert.equal(tasks.length, 19);
    assert.ok(tasks.every(task => task.state === 'Ready'));
  }
  for (const key of ['baselineHost', 'baselineGuest', 'host', 'guest', 'oldV1Handoff', 'oldV2Handoff', 'oldV3Handoff', 'historicalTasks']) {
    assert.equal(comparison[key], 'MATCH', key);
  }
  assert.equal(comparison.b07, 'BACKEND_UNVERIFIED');
});
