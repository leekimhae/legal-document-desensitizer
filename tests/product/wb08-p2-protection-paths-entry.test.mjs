import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const entry=path.resolve('tools/wb08/p2-fourth/protection-paths-entry.ps1');
const collector=path.resolve('tools/wb08/p2-fourth/protection-paths.ps1');
const config=path.resolve('artifacts/WB-08/p2-fourth-20261117/p2-readiness-diag-20261117-04/tools/config.json');
const q=s=>"'"+s.replaceAll("'","''")+"'";
function run(body){
 assert.ok(fs.existsSync(entry),'P2_PATH_METADATA_ENTRY_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);foreach($file in @(${q(collector)},${q(entry)})){$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'FIXTURE_PARSE'};foreach($f in $a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($f.Extent.Text))}};${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const seed=`
$cfg=[IO.File]::ReadAllText(${q(config)})|ConvertFrom-Json;$items=[Collections.Generic.List[object]]::new();$index=0
foreach($s in @(@('directory',@($cfg.protection.directories),'Directory'),@('file',@($cfg.protection.files),'File'),@('installPin',@($cfg.installPins),'File'),@('additionalRoot',@($cfg.protection.additionalRoots),'Directory'))){$groupIndex=0;foreach($v in $s[1]){$index++;$groupIndex++;$p=if($v-is[string]){$v}else{$v.path};$items.Add([pscustomobject]@{index=$index;group=$s[0];groupIndex=$groupIndex;path=$p;expectedType=$s[2]})}}
$fixtureInput=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_FIXED_PROTECTION_PATHS';measurement='p2-protection-paths-20261117-01';sourceRun='p2-readiness-diag-20261117-04';sourceConfigSha256='fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2';counts=[pscustomobject]@{directory=197;file=651;installPin=5;additionalRoot=12};items=@($items.ToArray())}
$ctx=[pscustomobject]@{identity='DESKTOP-NTBK127\\小李';session=[int]1;elevated=$false;psVersion='5.1.26100.9818';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@(foreach($s in @('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine')){[pscustomobject]@{scope=$s;policy='Undefined'}})}
$counter=@{reads=0};$item=[IO.DirectoryInfo]::new((Get-Location).Path);$read={param($row)$counter.reads++;$item}.GetNewClosure();$context={ $ctx }.GetNewClosure()
`;
test('ordinary pinned input reaches all865 metadata reads without claiming a new P2 run',()=>{
 const r=run(`$r=Invoke-P2ProtectionPathEntry $fixtureInput $context $read;@{status=$r.status;measurements=$r.measurements;data=$r.data;reads=$counter.reads;starts=$r.productStarts;samples=$r.uiaSamples;next=$r.nextP2Allowed}|ConvertTo-Json -Depth 12`);
 assert.equal(r.status,'COMPLETED');assert.equal(r.measurements,1);assert.equal(r.reads,865);assert.equal(r.data.attempted,865);assert.equal(r.starts,0);assert.equal(r.samples,0);assert.equal(r.next,false);
});
for(const change of ["$ctx.elevated=$true","$ctx.session='1'","$ctx.identity='other'","$ctx.scopes[0].policy='Bypass'"])test('invalid ordinary context blocks before any target read: '+change,()=>{
 const r=run(`${change};$r=Invoke-P2ProtectionPathEntry $fixtureInput $context $read;@{status=$r.status;reads=$counter.reads;measurements=$r.measurements;error=$r.error}|ConvertTo-Json -Depth 6`);assert.equal(r.status,'BLOCKED');assert.equal(r.reads,0);assert.equal(r.measurements,0);assert.ok(r.error);
});
test('one retargeted path is rejected before any865 reads even when counts match',()=>{
 const r=run(`$fixtureInput.items[0].path='C:\\unapproved';$r=Invoke-P2ProtectionPathEntry $fixtureInput $context $read;@{status=$r.status;reads=$counter.reads;error=$r.error}|ConvertTo-Json -Depth 6`);assert.equal(r.status,'BLOCKED');assert.equal(r.reads,0);
});
test('nested context secrets and raw exception text never enter the report',()=>{
 const r=run(`$ctx|Add-Member ScriptProperty CommandLine {throw 'PRIVATE_COMMANDLINE'};$ctx|Add-Member NoteProperty Value 'PRIVATE_VALUE';$r=Invoke-P2ProtectionPathEntry $fixtureInput $context {throw [UnauthorizedAccessException]::new('PRIVATE_EXCEPTION')};$r|ConvertTo-Json -Depth 14`);
 assert.equal(r.status,'COMPLETED');assert.equal(r.data.unknown,865);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|commandLine|"Value"/iu);
});
test('the actual top-level member gate recognizes three distinct pinned source filenames',()=>{
 const r=run(`$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(entry)}),[ref]$tokens,[ref]$errors);$assignment=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.AssignmentStatementAst]-and$n.Left.Extent.Text-ceq'$allowed'},$true));if($assignment.Count-ne1){throw 'FIXTURE_MEMBER_GATE'};$Prefix='p2-protection-paths-20261117-01';. ([scriptblock]::Create($assignment[0].Extent.Text));@{count=$allowed.Count;names=$allowed}|ConvertTo-Json -Depth 4`);
 assert.equal(r.count,3);assert.deepEqual(r.names,['p2-protection-paths-20261117-01-paths.json','p2-protection-paths-20261117-01-collector.ps1','p2-protection-paths-20261117-01-probe.ps1']);
});
