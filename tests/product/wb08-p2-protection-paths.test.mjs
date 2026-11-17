import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-fourth/protection-paths.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const seed=String.raw`
$rows=[Collections.Generic.List[object]]::new();$index=0
foreach($pair in @(@('directory',197,'Directory'),@('file',651,'File'),@('installPin',5,'File'),@('additionalRoot',12,'Directory'))){for($i=1;$i-le$pair[1];$i++){$index++;$rows.Add([pscustomobject]@{index=$index;group=$pair[0];groupIndex=$i;path=('C:\fixture\'+$pair[0]+'-'+$i);expectedType=$pair[2]})}}
$rows=$rows.ToArray();$script:calls=0;$script:privateReads=0
function Fixture-Item([bool]$Directory,[bool]$Reparse=$false){
 $item=if($Directory){[IO.DirectoryInfo]::new('C:\fixture')}else{[IO.FileInfo]::new('C:\fixture\synthetic-empty.bin')}
 $flags=if($Directory){[IO.FileAttributes]::Directory}else{[IO.FileAttributes]::Normal};if($Reparse){$flags=$flags-bor[IO.FileAttributes]::ReparsePoint}
 $item|Add-Member NoteProperty Attributes ([IO.FileAttributes]$flags) -Force
 foreach($key in @('Length','LastWriteTime','CreationTime','Content','CommandLine','Value')){$item|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_PROPERTY_MUST_NOT_BE_READ'} -Force}
 return ,$item
}
`;
function ps(body){
 assert.ok(fs.existsSync(source),'P2_PROTECTION_PATH_MEASUREMENT_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true))));${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const safe=value=>assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|CommandLine|LastWriteTime|CreationTime|"Length"|"Content"|"Value"/iu);
test('complete ordered 865-row metadata projection retains only safe scalar evidence',()=>{
 const r=ps(`$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$script:calls++;Fixture-Item ($Row.expectedType-ceq'Directory')};@{measurement=$measurement;calls=$script:calls;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assert.equal(r.calls,865);assert.equal(r.privateReads,0);assert.equal(r.measurement.complete,true);assert.equal(r.measurement.attempted,865);assert.equal(r.measurement.expectedRows,865);assert.equal(r.measurement.present,865);assert.equal(r.measurement.unknown,0);assert.equal(r.measurement.missing,0);assert.equal(r.measurement.typeMismatches,0);
 assert.deepEqual(r.measurement.rows.map(x=>x.index),Array.from({length:865},(_,i)=>i+1));assert.equal(r.measurement.rows[853].group,'additionalRoot');assert.equal(r.measurement.rows[864].groupIndex,12);safe(r);
});
test('invalid counts, sequence, type, path, or schema reject before any ReadItem callback',()=>{
 const changes=['$rows=$rows[0..863]',"$rows[0].group='file'","$rows[0].index='1'",'$rows[197].groupIndex=2',"$rows[853].expectedType='File'","$rows[0].path='relative\\path'","$rows[0].PSObject.Properties.Remove('path')","$rows[0].path=@('C:\\one','C:\\two')"];
 for(const change of changes){const r=ps(`${change};$rejected=$false;try{$null=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$script:calls++;Fixture-Item $true}}catch{$rejected=$true};@{rejected=$rejected;calls=$script:calls}|ConvertTo-Json`);assert.equal(r.rejected,true,change);assert.equal(r.calls,0,change);}
});
test('duplicates and original row identity survive callback and original-input mutations',()=>{
 const r=ps(String.raw`$rows[0].path='C:\fixture\duplicate';$rows[1].path='C:\fixture\duplicate';$script:observed=[Collections.Generic.List[string]]::new();$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$script:observed.Add($Row.path);$rows[1].path='C:\PRIVATE_RETARGET';$Row.path='C:\PRIVATE_LOCAL';Fixture-Item ($Row.expectedType-ceq'Directory')};@{measurement=$measurement;observed=$script:observed.ToArray()}|ConvertTo-Json -Depth 12`);
 assert.equal(r.measurement.rows[0].path,String.raw`C:\fixture\duplicate`);assert.equal(r.measurement.rows[1].path,String.raw`C:\fixture\duplicate`);assert.equal(r.observed[1],String.raw`C:\fixture\duplicate`);assert.equal(r.measurement.rows.length,865);safe(r);
});
test('only known not-found failures prove missing; denied, drive and other failures remain unknown and all rows continue',()=>{
 const r=ps(`$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$script:calls++;switch($Row.index%6){0{throw [IO.FileNotFoundException]::new('PRIVATE_MISSING')}1{throw [IO.DirectoryNotFoundException]::new('PRIVATE_DIRECTORY')}2{throw [Management.Automation.ItemNotFoundException]::new('PRIVATE_ITEM')}3{throw [UnauthorizedAccessException]::new('PRIVATE_DENIED')}4{throw [Management.Automation.DriveNotFoundException]::new('PRIVATE_DRIVE')}5{throw [ComponentModel.Win32Exception]::new(5,'PRIVATE_NATIVE')}}};@{measurement=$measurement;calls=$script:calls}|ConvertTo-Json -Depth 12`);
 assert.equal(r.calls,865);assert.equal(r.measurement.complete,true);assert.equal(r.measurement.rows.filter(x=>x.exists===false&&x.actualType==='MISSING').length,r.measurement.missing);assert.equal(r.measurement.missing,433);assert.equal(r.measurement.unknown,432);assert.equal(r.measurement.rows[2].exists,null);assert.equal(r.measurement.rows[3].exists,null);assert.equal(r.measurement.rows[4].error.nativeErrorCode,5);safe(r);
});
test('an attribute getter failure is unknown even when its exception is FileNotFoundException',()=>{
 const r=ps(`$item=Fixture-Item $false;$item|Add-Member ScriptProperty Attributes {throw [IO.FileNotFoundException]::new('PRIVATE_GETTER')} -Force;$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$script:calls++;$item};@{measurement=$measurement;calls=$script:calls}|ConvertTo-Json -Depth 12`);
 assert.equal(r.calls,865);assert.equal(r.measurement.missing,0);assert.equal(r.measurement.unknown,865);assert.equal(r.measurement.rows[0].exists,null);assert.equal(r.measurement.rows[0].actualType,'UNKNOWN');assert.equal(r.measurement.rows[0].actualClrType,'System.IO.FileInfo');assert.equal(r.measurement.rows[0].error.stage,'ATTRIBUTES');safe(r);
});
test('actual CLR type and reparse attribute are reported without treating expected type as observed type',()=>{
 const r=ps(`$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)switch($Row.index%4){1{Fixture-Item $true $true}2{Fixture-Item $false $true}3{Fixture-Item $false}0{Fixture-Item $true}}};$measurement|ConvertTo-Json -Depth 12`);
 assert.deepEqual(r.rows.slice(0,4).map(x=>x.actualType),['ReparseDirectory','ReparseFile','File','Directory']);assert.ok(r.rows.every(x=>x.exists===true));assert.ok(r.typeMismatches>0);assert.equal(r.rows[2].expectedType,'Directory');safe(r);
});
test('default Get-Item reads literal own file, existing temp directory and known missing path using metadata only',t=>{
 const ownFile=path.join(os.tmpdir(),'wb08-protection-['+randomUUID()+'].tmp');fs.writeFileSync(ownFile,Buffer.alloc(0),{flag:'wx'});t.after(()=>fs.unlinkSync(ownFile));const missing=path.join(os.tmpdir(),'wb08-protection-'+randomUUID()+'.missing');
 const r=ps(`$paths=@(${q(os.tmpdir())},${q(ownFile)},${q(missing)});for($i=0;$i-lt$rows.Length;$i++){$rows[$i].path=$paths[$i%3]};Invoke-P2ProtectionPathMeasurement $rows|ConvertTo-Json -Depth 12`);
 assert.equal(r.complete,true);assert.deepEqual(r.rows.slice(0,3).map(x=>[x.exists,x.actualType]),[[true,'Directory'],[true,'File'],[false,'MISSING']],JSON.stringify(r.rows[2]));assert.equal(r.missing,288);assert.equal(r.unknown,0);safe(r);
});
test('arbitrary provider objects remain unproven and private getters or ToString are never evaluated',()=>{
 const r=ps(`$item=[pscustomobject]@{};foreach($key in @('Value','Content','Attributes','Length')){$item|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_RAW_GETTER'}};$item|Add-Member ScriptMethod ToString {$script:privateReads++;throw 'PRIVATE_STRING'} -Force;$measurement=Invoke-P2ProtectionPathMeasurement $rows {param($Row)$item};@{measurement=$measurement;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assert.equal(r.privateReads,0);assert.equal(r.measurement.unknown,865);assert.equal(r.measurement.rows[0].exists,null);assert.equal(r.measurement.rows[0].actualType,'Other');assert.equal(r.measurement.rows[0].actualClrType,'System.Management.Automation.PSObject');safe(r);
});
test('denied outer provenance cannot be downgraded to missing by an inner FileNotFoundException',()=>{
 const r=ps(`Invoke-P2ProtectionPathMeasurement $rows {param($Row)throw [UnauthorizedAccessException]::new('PRIVATE_DENIED_OUTER',[IO.FileNotFoundException]::new('PRIVATE_INNER_MISSING'))}|ConvertTo-Json -Depth 12`);
 assert.equal(r.complete,true);assert.equal(r.missing,0);assert.equal(r.unknown,865);assert.equal(r.rows[0].exists,null);assert.equal(r.rows[0].error.errorType,'System.UnauthorizedAccessException');safe(r);
});
