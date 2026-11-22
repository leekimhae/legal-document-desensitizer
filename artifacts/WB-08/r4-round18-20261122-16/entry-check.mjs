import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';

const roundRun = /r4-round18(?:-network)?-(\d{8}-\d{2})(?![0-9])/giu;
const scriptType = /\.(?:ps1|psm1|psd1|cs|py|js|mjs|cjs|cmd|bat|sh|vbs|wsf)$/iu;
const quote = value => "'" + value.replaceAll("'", "''") + "'";

export function assertCurrentRunnerScripts(files, run) {
  let checked = 0;
  for (const [name, content] of files) {
    if (!scriptType.test(name)) continue;
    let script = content.toString('utf8');
    // The synthetic scan preserves the watermark of the pinned input, independent of deployment.
    if (name === 'src/materials.py') {
      script = script.replace(/^FIXTURE_ORIGIN = "r4-round18-20261121-07"\r?$/mu, '');
    }
    for (const match of script.matchAll(roundRun)) {
      assert.equal('r4-round18-' + match[1], run, 'R18_STALE_RUN_SCOPE ' + name);
    }
    checked++;
  }
  return checked;
}

export function verifyRunnerEntry(runnerDirectory, {guestRoot, configSha}) {
  const command = [
    "$ErrorActionPreference='Stop'",
    "$ProgressPreference='SilentlyContinue'",
    "Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1')",
    "$guestRoot=" + quote(guestRoot),
    "$localDir=" + quote(path.resolve(runnerDirectory)),
    String.raw`
function Read-Statements([string]$Leaf){
    $file=[IO.Path]::Combine($localDir,$Leaf)
    $tokens=$null;$errors=$null
    $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw 'R18_LOCAL_ENTRY_PARSE'}
    $ast.EndBlock.Statements | ForEach-Object {$_.Extent.Text}
}
function Join-Path([string]$Path,[string]$ChildPath){
    if($Path -cne $Root -or $ChildPath -cnotin 'runner-config.json','run-config.json'){throw 'R18_LOCAL_ENTRY_PATH'}
    [IO.Path]::Combine($localDir,$ChildPath)
}
$runner=@(Read-Statements 'runner.ps1')
if($runner[2] -cne '$configPath=Join-Path $Root ''runner-config.json''' -or
    $runner[3] -cne 'if((Get-FileHash -LiteralPath $configPath).Hash.ToLowerInvariant() -cne $ConfigSha){throw ''CONFIG_SHA''}' -or
    $runner[4] -cne '$config=[IO.File]::ReadAllText($configPath)|ConvertFrom-Json' -or
    $runner[5] -cnotmatch '^if\(\$Root -cne \$config\.guestRoot -or \$config\.run -cne ''r4-round18-\d{8}-\d{2}''\)\{throw ''RUN_SCOPE''\}$'){
    throw 'R18_LOCAL_ENTRY_SHAPE'
}
$guards=[scriptblock]::Create(($runner[2..5] -join [Environment]::NewLine))
function Verify-Guards([string]$Root,[string]$ConfigSha,[string]$Expected){
    $observed='PASS'
    try{& $guards}catch{$observed=$_.Exception.Message}
    if($observed -cne $Expected){throw ('R18_LOCAL_ENTRY_EXPECTED_'+$Expected+'_GOT_'+$observed)}
}`,
    "Verify-Guards $guestRoot " + quote(configSha) + " 'PASS'",
    "Verify-Guards $guestRoot ('0'*64) 'CONFIG_SHA'",
    "Verify-Guards ($guestRoot+'-scope-probe') " + quote(configSha) + " 'RUN_SCOPE'",
    String.raw`
$context=@(Read-Statements 'run-context.ps1')
if($context[0] -cne '$R18Config=[IO.File]::ReadAllText((Join-Path $RunDir ''run-config.json''))|ConvertFrom-Json' -or
    $context[1] -cnotmatch '^if\(\$R18Config\.run -cne ''r4-round18-\d{8}-\d{2}'' -or \$R18Config\.round -ne 18 -or \$R18Config\.outputName -cne ''WB08-R4-Round18-\d{8}-\d{2}''\)\{throw ''R18_RUN_CONFIGURATION_DIFFERS''\}$'){
    throw 'R18_LOCAL_RUN_CONTEXT_SHAPE'
}
$Root=$guestRoot
$RunDir=$guestRoot
& ([scriptblock]::Create(($context[0..1] -join [Environment]::NewLine)))
'PASS'`,
  ].join('\n');
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = spawnSync(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(command, 'utf16le').toString('base64')], {encoding: 'utf8', windowsHide: true, timeout: 15000});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'PASS', 'R18_LOCAL_ENTRY_INVALID_OUTPUT');
  return {runnerConfig: 'PASS', wrongConfigSha: 'CONFIG_SHA', wrongGuestRoot: 'RUN_SCOPE', runConfig: 'PASS'};
}
