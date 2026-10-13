import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const directory = fileURLToPath(new URL('.', import.meta.url));
const script = join(directory, 'show-existing.ps1');
function run(body) {
  const source = `$ErrorActionPreference='Stop'\n. ([scriptblock]::Create((Get-Content -LiteralPath '${script.replaceAll("'", "''")}' -Raw -Encoding UTF8))) -DefinitionsOnly\n${body}`;
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
}

test('only exact executable main processes with known command lines and Chrome top-level windows are shown', () => {
  const result = run(`
$target='C:\\Known\\runtime\\electron\\electron.exe'
$processes=@(
 [pscustomobject]@{ProcessId=10;ExecutablePath=$target.ToUpperInvariant();CommandLine='electron.exe C:\\trace'},
 [pscustomobject]@{ProcessId=11;ExecutablePath=$target;CommandLine='electron.exe --type=renderer'},
 [pscustomobject]@{ProcessId=12;ExecutablePath=$target;CommandLine=$null},
 [pscustomobject]@{ProcessId=13;ExecutablePath='C:\\Other\\electron.exe';CommandLine='electron.exe C:\\trace'},
 [pscustomobject]@{ProcessId=14;ExecutablePath=$target;CommandLine='electron.exe "--type=gpu-process"'},
 [pscustomobject]@{ProcessId=15;ExecutablePath=$target;CommandLine='   '},
 [pscustomobject]@{ProcessId=16;ExecutablePath=$target;CommandLine='electron.exe --type utility'}
)
$windows=@(
 [pscustomobject]@{ProcessId=10;Handle=101;ClassName='Chrome_WidgetWin_1';Minimized=$false},
 [pscustomobject]@{ProcessId=10;Handle=102;ClassName='Chrome_WidgetWin_1';Minimized=$true},
 [pscustomobject]@{ProcessId=10;Handle=103;ClassName='OtherClass';Minimized=$false}
)
foreach($id in 11..16){$windows+= [pscustomobject]@{ProcessId=$id;Handle=($id+100);ClassName='Chrome_WidgetWin_1';Minimized=$false}}
$calls=New-Object 'System.Collections.Generic.List[string]'
$result=Show-Wb08ExistingWindows -ExpectedExecutable $target -Processes $processes -Windows $windows -ShowAction {param($handle,$command) $calls.Add("show:$handle/$command"); return $true} -ForegroundAction {param($handle) $calls.Add("front:$handle")}
[ordered]@{result=$result;calls=@($calls.ToArray())}|ConvertTo-Json -Depth 5
`);
  assert.deepEqual(result.calls, ['show:101/5', 'show:102/9', 'front:102']);
  assert.equal(result.result.matchedWindows, 2);
  assert.equal(result.result.visibleWindows, 2);
});

test('missing command lines and failed visibility do not produce a success count or foreground unrelated windows', () => {
  const result = run(`
$target='C:\\Known\\electron.exe'
$processes=@([pscustomobject]@{ProcessId=20;ExecutablePath=$target;CommandLine='electron.exe C:\\trace'})
$windows=@([pscustomobject]@{ProcessId=20;Handle=201;ClassName='Chrome_WidgetWin_1';Minimized=$false})
$calls=New-Object 'System.Collections.Generic.List[string]'
$result=Show-Wb08ExistingWindows -ExpectedExecutable $target -Processes $processes -Windows $windows -ShowAction {param($handle,$command) $calls.Add('show');return $false} -ForegroundAction {param($handle) $calls.Add('front')}
[ordered]@{result=$result;calls=@($calls.ToArray())}|ConvertTo-Json -Depth 5
`);
  assert.deepEqual(result.calls, ['show']);
  assert.equal(result.result.matchedWindows, 1);
  assert.equal(result.result.visibleWindows, 0);
});

test('helper launch wrapper preserves UTF8 and does not change execution policy or invoke products', () => {
  const command = readFileSync(join(directory, 'show-existing.cmd'), 'utf8');
  const source = readFileSync(script, 'utf8');
  assert.match(command, /WB08_TRACE_DIR=%~dp0/);
  assert.match(command, /-Raw -Encoding UTF8/);
  assert.doesNotMatch(command + source, /ExecutionPolicy|Stop-Process|taskkill|Start-Process|host\.recover|host\.prepare|Set-Acl|Remove-Item/i);
  assert.match(source, /Get-CimInstance Win32_Process/);
  assert.match(source, /Chrome_WidgetWin_1/);
});

test('complete PowerShell 5.1 helper compiles native bindings and enumerates without showing windows when CIM has no candidates', () => {
  const result = run(`
$fullScript=[IO.File]::ReadAllText('${script.replaceAll("'", "''")}',[Text.Encoding]::UTF8)
$env:WB08_TRACE_DIR='C:\\WB08-no-real-candidates'
$script:seenFilter=$null
function Get-CimInstance {
 param([string]$ClassName,[string]$Filter)
 if($ClassName -ne 'Win32_Process'){throw 'Unexpected CIM class'}
 $script:seenFilter=$Filter
 return @()
}
function Get-Content {
 param([string]$LiteralPath,[switch]$Raw,[string]$Encoding)
 if($LiteralPath -ne 'C:\\WB08-no-real-candidates\\target.json' -or -not $Raw -or $Encoding -ne 'UTF8'){throw 'Unexpected file read'}
 return '{"installRoot":"C:\\\\WB08-no-real-install"}'
}
$messages=@(& ([scriptblock]::Create($fullScript)))
[ordered]@{compiled=($null -ne ('Wb08VisibleWindows' -as [type]));zero=($messages -contains '匹配工作台窗口：0；当前可见：0');filter=$script:seenFilter}|ConvertTo-Json
`);
  assert.equal(result.compiled, true);
  assert.equal(result.zero, true);
  assert.equal(result.filter, "Name = 'electron.exe'");
});
