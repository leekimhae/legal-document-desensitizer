import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const reviewChain = '重算最终遮挡计划 → 生成安全图片 → 核对当前文本预览 → 确认当前文本预览 → 检查发布计划 → 发布当前计划';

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
