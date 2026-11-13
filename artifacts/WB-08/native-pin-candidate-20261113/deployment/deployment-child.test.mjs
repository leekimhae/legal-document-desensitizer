import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const child = new URL('./deploy-component-r4.ps1', import.meta.url);
test('fixed R4 child has no timeout, kill, deletion or arbitrary CLI scope', () => {
  const source = readFileSync(child, 'utf8');
  assert.match(source, /C:\\WB08独立验收-R4-20261113/);
  assert.match(source, /7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6/);
  assert.doesNotMatch(source, /\.Kill\(|Stop-Process|Remove-Item|TimeoutSeconds|BudgetSeconds/);
});

function ps(body) {
  const script = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Set-StrictMode -Version Latest
  $tokens=$null; $errors=$null
  $ast=[Management.Automation.Language.Parser]::ParseFile($env:WB08_CHILD_SOURCE,[ref]$tokens,[ref]$errors)
  if($errors.Count){throw ($errors|Out-String)}
  foreach($fn in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){Invoke-Expression $fn.Extent.Text}
  function Must-Fail([scriptblock]$Action,[string]$Pattern){$caught=$false;try{&$Action}catch{if($_.Exception.Message -notmatch $Pattern){throw};$caught=$true};if(-not $caught){throw 'EXPECTED_REJECTION'}}
  function Require([bool]$Test,[string]$Message){if(-not $Test){throw $Message}}
  function Pin([string]$Path){$s=[IO.File]::OpenRead($Path);try{return @{bytes=$s.Length;sha256=(Get-StreamSha $s)}}finally{$s.Dispose()}}
  function Temp-Root { $path=Join-Path ([IO.Path]::GetTempPath()) ('wb08-child-test-'+[guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($path);return $path }
  ${body}
  Write-Output 'SYNTHETIC_PASS'`;
  const result = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
  ], { encoding: 'utf8', timeout: 30000, env: { ...process.env, WB08_CHILD_SOURCE: fileURLToPath(child), WB08_COMPONENT_SOURCE: fileURLToPath(new URL('../component-manifest.json', import.meta.url)), WB08_EXPECTED_CONFIG: Buffer.from(JSON.stringify({
    NewRoot: 'C:\\WB08独立验收-R4-20261113', GuestRoot: 'C:\\Users\\Public\\Documents\\WB08-Acceptance',
    ToolRoot: 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tools\\component-r4-20261113',
    Identity: 'DESKTOP-NTBK127\\小李', Profile: 'C:\\Users\\小李',
    SoftwareRoot: 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
  }), 'utf8').toString('base64') } });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /SYNTHETIC_PASS/);
}

test('Windows PowerShell5 parses child without running its main body', () => ps(`
  Require ($ast.ParamBlock.Parameters.Count -eq 0) 'CLI_PARAMETERS_FORBIDDEN'
  Require ($ast.FindAll({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst]},$false).Count -ge 16) 'FUNCTIONS_MISSING'
`));

test('PS5 file context preserves UTF8 BOM Chinese paths and the source filename', () => {
  assert.deepEqual([...readFileSync(child).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  ps(`
    Require ([IO.Path]::GetFullPath($ast.GetScriptBlock().File) -ieq [IO.Path]::GetFullPath($env:WB08_CHILD_SOURCE)) 'SCRIPT_FILE_CONTEXT_LOST'
    foreach($statement in $ast.EndBlock.Statements){
      if($statement -is [Management.Automation.Language.AssignmentStatementAst] -and $statement.Left.Extent.Text.StartsWith('$Scope')){Invoke-Expression $statement.Extent.Text}
    }
    $expected=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:WB08_EXPECTED_CONFIG))|ConvertFrom-Json
    foreach($property in $expected.PSObject.Properties){Require ($Scope[$property.Name] -ceq $property.Value) ('UTF8_CONFIG_MISMATCH_'+$property.Name)}
    Require ($Scope.ZipCount -eq 30475 -and $Scope.ZipBytes -eq 2352511633 -and $Scope.SoftwareFiles -eq 30448 -and $Scope.SoftwareBytes -eq 3848758592) 'FIXED_COUNTS_DRIFT'
  `);
});

test('identity and ACL guards reject wrong SID/profile/session/elevation/owner/permissions', () => ps(`
  $Scope=@{Identity='DESKTOP-NTBK127\\小李';Sid='S-1-5-21-2495684262-3924623351-999977332-1001';Profile='C:\\Users\\小李'}
  $good=@{identity=$Scope.Identity;sid=$Scope.Sid;userProfile=$Scope.Profile;sessionId=1;userInteractive=$true;tokenElevation=$false;isInRoleAdministrator=$false;tokenIntegrityRid=8192}
  Assert-Identity ([pscustomobject]$good)
  foreach($key in @('identity','sid','userProfile','sessionId','userInteractive','tokenElevation','isInRoleAdministrator','tokenIntegrityRid')){
    $bad=$good.Clone();$bad[$key]=switch($key){'sessionId'{0}'userInteractive'{$false}'tokenElevation'{$true}'isInRoleAdministrator'{$true}'tokenIntegrityRid'{12288}default{'WRONG'}}
    Must-Fail {Assert-Identity ([pscustomobject]$bad)} 'FIXED_ORDINARY_INTERACTIVE_IDENTITY_REQUIRED'
  }
  $allow=[pscustomobject]@{IdentityReference=[pscustomobject]@{Value=$Scope.Sid};AccessControlType=[Security.AccessControl.AccessControlType]::Allow;FileSystemRights=[Security.AccessControl.FileSystemRights]::Modify}
  Assert-RootAcl $Scope.Sid @($allow) @('S-1-5-32-545')
  Must-Fail {Assert-RootAcl 'WRONG_OWNER' @($allow) @()} 'OWNER_SID'
  Must-Fail {Assert-RootAcl $Scope.Sid @() @()} 'EXPLICIT_USER_MODIFY'
  $deny=[pscustomobject]@{IdentityReference=[pscustomobject]@{Value='S-1-5-32-545'};AccessControlType=[Security.AccessControl.AccessControlType]::Deny;FileSystemRights=[Security.AccessControl.FileSystemRights]::Write}
  Must-Fail {Assert-RootAcl $Scope.Sid @($allow,$deny) @('S-1-5-32-545')} 'MODIFY_DENIED'
`));

test('real main producer-to-guard statements add SID before the identity assertion', () => ps(`
  $Scope=@{Identity='FIXTURE\\ordinary';Sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;Profile='C:\\fixture'}
  function Get-TokenFacts {return [pscustomobject]@{identity=$Scope.Identity;userProfile=$Scope.Profile;sessionId=1;userInteractive=$true;tokenElevation=$false;isInRoleAdministrator=$false;tokenIntegrityRid=8192}}
  $producer=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.AssignmentStatementAst] -and $n.Extent.Text -ceq '$facts=Get-TokenFacts'},$true))
  $addition=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.PipelineAst] -and $n.Extent.Text.StartsWith('$facts|Add-Member -NotePropertyName sid')},$true))
  Require ($producer.Count -eq 1 -and $addition.Count -eq 1) 'PRODUCER_PIPELINE_MISSING'
  Invoke-Expression $producer[0].Extent.Text
  Require (-not ($facts.PSObject.Properties.Name -contains 'sid')) 'FIXTURE_PRODUCER_MUST_NOT_INVENT_SID'
  Must-Fail {Assert-Identity $facts} 'sid|property'
  Invoke-Expression $addition[0].Extent.Text
  Assert-Identity $facts
`));

test('ZIP plan rejects escapes, aliases, extra members, symlinks and inconsistent totals', () => ps(`
  $Scope=@{NewRoot=(Temp-Root);Outer='WB08终测-20261112';ZipCount=2;ExpandedBytes=2}
  foreach($name in @('../escape','/absolute','WB08终测-20261112/../escape','WB08终测-20261112/a:b','WB08终测-20261112/a\\b','WB08终测-20261112/NUL.txt','WB08终测-20261112/a.','WB08终测-20261112//b')){Must-Fail {Get-ZipDestination $name} 'ZIP_UNSAFE_PATH|ZIP_PATH_ESCAPE'}
  $a=[pscustomobject]@{FullName='WB08终测-20261112/a';Length=1;ExternalAttributes=32}
  $b=[pscustomobject]@{FullName='WB08终测-20261112/b';Length=1;ExternalAttributes=32}
  $null=Get-ZipPlan ([pscustomobject]@{Entries=@($a,$b)})
  Must-Fail {Get-ZipPlan ([pscustomobject]@{Entries=@($a)})} 'ENTRY_COUNT'
  $b.FullName='WB08终测-20261112/A';Must-Fail {Get-ZipPlan ([pscustomobject]@{Entries=@($a,$b)})} 'DUPLICATE'
  $b.FullName='WB08终测-20261112/a/child';Must-Fail {Get-ZipPlan ([pscustomobject]@{Entries=@($a,$b)})} 'COLLISION'
  $b.FullName='WB08终测-20261112/b';$b.ExternalAttributes=[BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]2684354560),0)
  Must-Fail {Get-ZipPlan ([pscustomobject]@{Entries=@($a,$b)})} 'NONREGULAR'
  $b.ExternalAttributes=32;$b.Length=2;Must-Fail {Get-ZipPlan ([pscustomobject]@{Entries=@($a,$b)})} 'EXPANDED_BYTES'
`));

test('same read-locked handle hashes and extracts a tiny ZIP, never overwriting a file', () => ps(`
  Add-Type -AssemblyName System.IO.Compression
  $root=Temp-Root;$dest=Join-Path $root 'new';[void][IO.Directory]::CreateDirectory($dest)
  $zip=Join-Path $root 'input.zip';$s=[IO.File]::Open($zip,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
  $z=[IO.Compression.ZipArchive]::new($s,[IO.Compression.ZipArchiveMode]::Create,$true);$e=$z.CreateEntry('WB08终测-20261112/a.txt');$writer=[IO.StreamWriter]::new($e.Open(),[Text.UTF8Encoding]::new($false));$writer.Write('fixture');$writer.Dispose();$z.Dispose();$s.Dispose()
  $Scope=@{NewRoot=$dest;Outer='WB08终测-20261112';ZipCount=1;ExpandedBytes=7};$Report=@{extractedFiles=0}
  $locked=Open-PinnedRead $zip (Pin $zip) 'FIXTURE'
  try{
    Must-Fail {$other=[IO.File]::Open($zip,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite);$other.Dispose()} 'used by another process|being used|另一个进程'
    $archive=[IO.Compression.ZipArchive]::new($locked,[IO.Compression.ZipArchiveMode]::Read,$true)
    try{Require ((Expand-PinnedArchive $archive) -eq 1) 'EXTRACTION_COUNT';Must-Fail {Expand-PinnedArchive $archive} 'already exists|已存在'}finally{$archive.Dispose()}
  }finally{$locked.Dispose()}
  Require ([IO.File]::ReadAllText((Join-Path $dest 'WB08终测-20261112/a.txt')) -ceq 'fixture') 'WRONG_CONTENT'
`));

test('four-file overlay checks every source and A4 before pin before any replacement', () => ps(`
  $root=Temp-Root;$Scope=@{OverlayRoot=(Join-Path $root 'overlay');SoftwareRoot=(Join-Path $root 'software')};$Pinned=@()
  foreach($name in @('a','b','c','d')){
    $before=Join-Path $Scope.SoftwareRoot $name;$after=Join-Path $Scope.OverlayRoot $name
    [void][IO.Directory]::CreateDirectory($Scope.SoftwareRoot);[void][IO.Directory]::CreateDirectory($Scope.OverlayRoot)
    [IO.File]::WriteAllText($before,('before-'+$name));[IO.File]::WriteAllText($after,('after-'+$name))
    $Pinned+=@{path=$name;before=(Pin $before);after=(Pin $after)}
  }
  [IO.File]::WriteAllText((Join-Path $Scope.OverlayRoot 'b'),'WRONG_SOURCE')
  Must-Fail {Apply-FixedOverlay} 'OVERLAY_SOURCE_PIN'
  Require ([IO.File]::ReadAllText((Join-Path $Scope.SoftwareRoot 'a')) -ceq 'before-a') 'PARTIAL_WRITE_ON_SOURCE_FAILURE'
  [IO.File]::WriteAllText((Join-Path $Scope.OverlayRoot 'b'),'after-b');[IO.File]::WriteAllText((Join-Path $Scope.SoftwareRoot 'd'),'WRONG_BEFORE')
  Must-Fail {Apply-FixedOverlay} 'A4_BEFORE_PIN'
  Require ([IO.File]::ReadAllText((Join-Path $Scope.SoftwareRoot 'a')) -ceq 'before-a') 'PARTIAL_WRITE_ON_BEFORE_FAILURE'
  [IO.File]::WriteAllText((Join-Path $Scope.SoftwareRoot 'd'),'before-d')
  $lockedSources=Open-OverlaySources
  try {Must-Fail {$w=[IO.File]::Open((Join-Path $Scope.OverlayRoot 'a'),[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite);$w.Dispose()} 'used by another process|being used|另一个进程'} finally {foreach($s in $lockedSources){$s.Dispose()}}
  Require ((Apply-FixedOverlay) -eq 4) 'OVERLAY_COUNT'
  foreach($name in @('a','b','c','d')){Require ([IO.File]::ReadAllText((Join-Path $Scope.SoftwareRoot $name)) -ceq ('after-'+$name)) 'WRONG_OVERLAY_CONTENT'}
  [IO.File]::WriteAllText((Join-Path $Scope.OverlayRoot 'extra'),'foreign')
  Must-Fail {Open-OverlaySources} 'OVERLAY_FILE_SET'
`));

test('component manifest guard checks all four pinned entries and fixed no-model scope', () => ps(`
  $assignment=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -ceq '$Pinned'},$false))
  Require ($assignment.Count -eq 1) 'FIXED_PINS_ASSIGNMENT_MISSING';Invoke-Expression $assignment[0].Extent.Text
  $manifest=[IO.File]::ReadAllText($env:WB08_COMPONENT_SOURCE,[Text.Encoding]::UTF8)|ConvertFrom-Json
  Assert-ComponentManifest $manifest
  $bad=($manifest|ConvertTo-Json -Depth 10)|ConvertFrom-Json;$bad.entries[0].after.sha256=('f'*64)
  Must-Fail {Assert-ComponentManifest $bad} 'COMPONENT_ENTRY_PIN'
  $bad=($manifest|ConvertTo-Json -Depth 10)|ConvertFrom-Json;$bad.entries=$bad.entries[0..2]
  Must-Fail {Assert-ComponentManifest $bad} 'COMPONENT_SCOPE'
  $bad=($manifest|ConvertTo-Json -Depth 10)|ConvertFrom-Json;$bad.instructions.completeCandidate=$true
  Must-Fail {Assert-ComponentManifest $bad} 'COMPONENT_SCOPE'
`));

test('owner readback covers four targets and eleven runtime/code directories', () => ps(`
  $root=Temp-Root;$Scope=@{SoftwareRoot=$root;Sid=[IO.Directory]::GetAccessControl($root).GetOwner([Security.Principal.SecurityIdentifier]).Value};$Pinned=@()
  foreach($dir in @('out/native','runtime/electron','.runtime/python','.runtime/markitdown-0.1.7','.runtime/mineru-3.4.5-cpu/python','python-core/desensitizer_core','tools/mineru','references/mineru')){[void][IO.Directory]::CreateDirectory((Join-Path $root $dir.Replace('/','\\')))}
  foreach($name in @('out/native/MineruHost.exe','references/mineru/ocr-policy.json','使用说明.txt','便携清单.json')){[IO.File]::WriteAllText((Join-Path $root $name.Replace('/','\\')),'fixture');$Pinned+=@{path=$name}}
  Require ((Read-DeploymentOwners).Count -eq 15) 'OWNER_READBACK_COUNT'
  $Scope.Sid='S-1-0-0';Must-Fail {Read-DeploymentOwners} 'OWNER_SID_MISMATCH'
`));

test('PENDING report stays readable and its held guard prevents name replacement', () => ps(`
  $root=Temp-Root;$Scope=@{ReportPath=(Join-Path $root 'report.json')};$Report=[ordered]@{status='PENDING';updatedAtUtc=$null}
  $reservation=[IO.FileStream]::new($Scope.ReportPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::ReadWrite)
  try{$ReportStream=[IO.FileStream]::new($Scope.ReportPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)}finally{$reservation.Dispose()}
  try{Write-DeploymentReport;Require (([IO.File]::ReadAllText($Scope.ReportPath)|ConvertFrom-Json).status -ceq 'PENDING') 'PENDING_NOT_READABLE';Must-Fail {[IO.File]::Move($Scope.ReportPath,(Join-Path $root 'moved.json'))} 'used by another process|being used|另一个进程';$Report.status='FINISHED';Write-DeploymentReport}finally{$ReportStream.Dispose()}
  Require (([IO.File]::ReadAllText($Scope.ReportPath)|ConvertFrom-Json).status -ceq 'FINISHED') 'FINAL_REPORT'
`));

test('natural process capture drains both raw streams without a deadline', () => ps(`
  function Write-DeploymentReport {}
  $Report=@{mainProcess=$null};$root=Temp-Root;$out=Join-Path $root 'stdout.log';$err=Join-Path $root 'stderr.log'
  $result=Invoke-CapturedNaturalProcess 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' @('-NoProfile','-NonInteractive','-Command',"[Console]::Out.Write('OUT');[Console]::Error.Write('ERR');exit 0") $root $out $err
  Require ($result.exitCode -eq 0 -and $result.naturalExit -and $result.captureComplete) 'CAPTURE_TERMINATION'
  Require ([IO.File]::ReadAllText($out) -ceq 'OUT') 'STDOUT_BYTES';Require ([IO.File]::ReadAllText($err) -ceq 'ERR') 'STDERR_BYTES'
  Must-Fail {Invoke-CapturedNaturalProcess 'DO_NOT_RUN' @() $root $out $err} 'already exists|已存在'
`));
