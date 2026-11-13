import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const source = fileURLToPath(new URL('./recovery-readonly-audit.ps1', import.meta.url));
const ps5 = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
function run(body) {
  const path = source.replaceAll("'", "''");
  const code = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';Set-StrictMode -Version Latest;$tokens=$null;$errors=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile('${path}',[ref]$tokens,[ref]$errors);if($errors.Count){throw ($errors|Out-String)};$functions=$ast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$false);foreach($fn in $functions){. ([scriptblock]::Create($fn.Extent.Text))};${body}`;
  return execFileSync(ps5, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 30000 }).trim();
}

test('PS5 actual file context preserves BOM and fixed Chinese scope', () => {
  assert.equal(readFileSync(source).subarray(0, 3).toString('hex'), 'efbbbf');
  const c = JSON.parse(run('Get-FixedConfig | ConvertTo-Json -Depth 8 -Compress'));
  assert.equal(c.machine, 'DESKTOP-NTBK127');
  assert.equal(c.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(c.install, 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版');
  assert.equal(c.jobId, 'addcde85-b1a8-40f0-8822-2ed8f3401a16');
  assert.equal(c.manifestRelative, '便携清单.json');
  assert.equal(c.trusted.length, 13);
  assert.equal(c.report, 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\native-run02-recovery-readonly-audit.json');
});

test('same SID/account/profile is mandatory; audit accepts recorded elevation', () => {
  assert.equal(run(`$c=Get-FixedConfig;$f=@{machine=$c.machine;account=$c.account;sid=$c.sid;profile=$c.profile};Assert-Identity $c $f;foreach($key in @('machine','account','sid','profile')){$bad=$f.Clone();$bad[$key]='OTHER';$rejected=$false;try{Assert-Identity $c $bad}catch{$rejected=$true};if(!$rejected){throw $key}};'OK'`), 'OK');
});

test('production target closure includes code/runtime descendants and every install ancestor', () => {
  const result = JSON.parse(run(`$r=Join-Path $env:TEMP ('wb08-audit-fixture-'+[guid]::NewGuid().ToString('N'));try{[IO.Directory]::CreateDirectory((Join-Path $r 'python-core\\pkg'))|Out-Null;[IO.Directory]::CreateDirectory((Join-Path $r '.runtime\\mineru-3.4.5-cpu\\bin'))|Out-Null;[IO.Directory]::CreateDirectory((Join-Path $r 'references\\mineru'))|Out-Null;[IO.File]::WriteAllText((Join-Path $r 'python-core\\pkg\\x.py'),'x');[IO.File]::WriteAllText((Join-Path $r '.runtime\\mineru-3.4.5-cpu\\bin\\x.dll'),'x');[IO.File]::WriteAllText((Join-Path $r 'references\\mineru\\ocr-policy.json'),'x');$p=Get-TargetPlan $r @('references/mineru/ocr-policy.json');@($p.paths|ForEach-Object{$_.Substring($r.Length)})|ConvertTo-Json -Compress}finally{if([IO.Directory]::Exists($r)){[IO.Directory]::Delete($r,$true)}}`));
  assert.deepEqual(result, ['', '\\.runtime', '\\.runtime\\mineru-3.4.5-cpu', '\\.runtime\\mineru-3.4.5-cpu\\bin', '\\.runtime\\mineru-3.4.5-cpu\\bin\\x.dll', '\\python-core', '\\python-core\\pkg', '\\python-core\\pkg\\x.py', '\\references', '\\references\\mineru', '\\references\\mineru\\ocr-policy.json']);
});

test('target helpers reject escape and reparse attributes without touching destination', () => {
  assert.equal(run(`$s=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase);$a=$false;try{Add-Target $s 'C:\\R4' 'C:\\FOREIGN\\x'}catch{$a=$true};if(!$a){throw 'escape accepted'};$a=$false;try{Assert-PlainAttributes ([IO.FileAttributes]::ReparsePoint)}catch{$a=$true};if(!$a){throw 'reparse accepted'};'OK'`), 'OK');
});

test('exact target SID matching includes inherited ACE; other SID never counts', () => {
  assert.equal(run(`$wanted='S-1-15-2-1';$d=New-Object Security.AccessControl.DirectorySecurity;$d.SetSecurityDescriptorSddlForm('D:(A;;0x1200a9;;;S-1-15-2-1)(A;;0x1200a9;;;S-1-15-2-2)(A;ID;0x1200a9;;;S-1-15-2-1)');$a=@(Get-SidRules $d $wanted);$b=@(Get-SidRules $d 'S-1-15-2-3');if($a.Count-ne 2-or$b.Count-ne 0){throw 'wrong SID selection'};if(@($a|Where-Object{$_.inherited}).Count-ne 1-or@($a|Where-Object{$_.sid-ne$wanted}).Count-ne 0){throw 'inherited/identity'};'OK'`), 'OK');
});

test('incomplete/profile/ACL/process evidence cannot yield no-observation conclusion', () => {
  assert.equal(run(`if((Get-Conclusion $true 0 $true $true 0)-ne 'NO_PROFILE_OR_ACL_MUTATION_OBSERVED'){throw 'complete absent'};foreach($v in @(@($false,0,$true,$true,0),@($true,1,$true,$true,0),@($true,0,$false,$true,0),@($true,0,$true,$false,0),@($true,0,$true,$true,1))){if((Get-Conclusion $v[0] $v[1] $v[2] $v[3] $v[4])-eq 'NO_PROFILE_OR_ACL_MUTATION_OBSERVED'){throw 'false clean'}};'OK'`), 'OK');
});

test('entry has no parameters and prohibited mutation/launch commands or native exports', () => {
  const s = readFileSync(source, 'utf8');
  assert.match(s, /param\(\)/);
  assert.doesNotMatch(s, /CreateAppContainerProfile|DeleteAppContainerProfile|NtSetSecurityObject|Set-Acl|Remove-Item|Move-Item|Start-Process|host\.recover|host\.prepare|Process\]::Start|File\]::Delete|Directory\]::Delete/i);
  assert.match(s, /DeriveAppContainerSidFromAppContainerName/);
  assert.match(s, /FreeSid/);
  assert.match(s, /FreeCoTaskMem/);
  assert.match(s, /FileMode\]::CreateNew/);
  assert.match(s, /cleanupPerformed\s*=\s*\$false/);
});

test('PS5 memory-only PInvoke producer has exact read-only exports and ref pointer signatures', () => {
  assert.equal(run(`$api=New-ReadOnlyNativeApi;$methods=@($api.GetMethods([Reflection.BindingFlags]'Public,Static,DeclaredOnly'));if($methods.Count-ne 3){throw 'exports'};foreach($name in @('DeriveAppContainerSidFromAppContainerName','GetAppContainerFolderPath')){$m=$api.GetMethod($name);if(!$m.GetParameters()[1].ParameterType.IsByRef-or$m.ReturnType-ne[int]){throw $name}};if($api.GetMethod('FreeSid').ReturnType-ne[IntPtr]){throw 'free'};'OK'`), 'OK');
});

test('profile HRESULT access-denied/not-found/path-not-found stay unknown and allocated SID is freed', () => {
  assert.equal(run(`foreach($folderResult in @(-2147024891,-2147024894,-2147024893)){$state=@{freed=0;folderHr=$folderResult};$sid=New-Object Security.Principal.SecurityIdentifier('S-1-15-2-12345-67890-12345-67890-12345-67890-12345');$buf=New-Object byte[] $sid.BinaryLength;$sid.GetBinaryForm($buf,0);$ptr=[Runtime.InteropServices.Marshal]::AllocHGlobal($buf.Length);[Runtime.InteropServices.Marshal]::Copy($buf,0,$ptr,$buf.Length);$api=[pscustomobject]@{methods=@{}};foreach($name in @('DeriveAppContainerSidFromAppContainerName','GetAppContainerFolderPath','FreeSid')){$method=[pscustomobject]@{kind=$name;ptr=$ptr;state=$state};$method|Add-Member ScriptMethod Invoke {param($unused,$a) if($this.kind-eq'DeriveAppContainerSidFromAppContainerName'){$a[1]=$this.ptr;return 0};if($this.kind-eq'GetAppContainerFolderPath'){return $this.state.folderHr};$this.state.freed++;[Runtime.InteropServices.Marshal]::FreeHGlobal($this.ptr);return [IntPtr]::Zero};$api.methods[$name]=$method};$api|Add-Member ScriptMethod GetMethod {param($name)return $this.methods[$name]};$r=Get-ProfileFacts (Get-FixedConfig) $api;if($r.folderAbsentConfirmed-or$r.osFolderHresult-ne $folderResult-or$state.freed-ne 1){throw 'unknown/free contract'}};'OK'`), 'OK');
});

test('all thirteen trusted paths/digests equal the reviewed new Host dictionary', () => {
  const c = JSON.parse(run('Get-FixedConfig | ConvertTo-Json -Depth 8 -Compress'));
  const pins = JSON.parse(readFileSync(new URL('../new-host-dictionary-audit.json', import.meta.url), 'utf8').replace(/^\uFEFF/, '')).entries;
  assert.deepEqual(c.trusted, pins.map(x => [x.path, x.sha256]));
});

test('report guard permits readback of PENDING and refuses replacement/new existing reservation', () => {
  assert.equal(run(`$p=Join-Path $env:TEMP ('wb08-audit-report-'+[guid]::NewGuid().ToString('N')+'.json');$guard=$null;try{$r=New-Object IO.FileStream($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,([IO.FileShare]::ReadWrite));$guard=New-Object IO.FileStream($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite));$r.Dispose();Write-Report $p @{status='PENDING'};if(([IO.File]::ReadAllText($p)|ConvertFrom-Json).status-ne'PENDING'){throw 'readback'};$refused=$false;try{$bad=New-Object IO.FileStream($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write);$bad.Dispose()}catch{$refused=$true};if(!$refused){throw 'overwrite'};Write-Report $p @{status='READ_ONLY_AUDIT_COMPLETE'};if(([IO.File]::ReadAllText($p)|ConvertFrom-Json).status-ne'READ_ONLY_AUDIT_COMPLETE'){throw 'final readback'};'OK'}finally{if($guard){$guard.Dispose()};if([IO.File]::Exists($p)){[IO.File]::Delete($p)}}`), 'OK');
});

test('actual process consumer preserves zero/one candidate arrays under PS5 StrictMode', () => {
  assert.equal(run(`$assignment=$ast.Find({param($n)$n-is[System.Management.Automation.Language.AssignmentStatementAst]-and$n.Left.Extent.Text-eq'$report.processCandidates'},$true);if(!$assignment){throw 'actual assignment missing'};$report=@{};function Get-ProcessCandidates{return @()};&([scriptblock]::Create($assignment.Extent.Text));if($report.processCandidates.Count-ne 0){throw 'zero count'};function Get-ProcessCandidates{return [ordered]@{id=9508;name='electron'}};&([scriptblock]::Create($assignment.Extent.Text));if($report.processCandidates.Count-ne 1){throw 'one count'};'OK'`), 'OK');
});
