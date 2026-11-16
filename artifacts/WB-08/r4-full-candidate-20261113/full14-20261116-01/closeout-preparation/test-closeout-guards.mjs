import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url)),evidence=path.dirname(root);
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const read=n=>JSON.parse(fs.readFileSync(path.join(n),'utf8').replace(/^\uFEFF/u,''));
const b=read(path.join(root,'closeout-binding.json')),s=read(path.join(evidence,'step01-materials.json')),p=read(path.join(evidence,'preflight-binding.json'));
function ps(body){
 const start=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(path.join(root,'closeout-common.ps1'))},[Text.Encoding]::UTF8))) -ExpectedBindingSha256 ('0'*64);`;
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='psexecutionpolicypreference'));
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(start+body,'utf16le').toString('base64')],{encoding:'utf8',env,windowsHide:true,timeout:20000});
 assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,'').trim());
}
const load=`$f=[pscustomobject]@{b=([IO.File]::ReadAllText(${quote(path.join(root,'closeout-binding.json'))},[Text.Encoding]::UTF8)|ConvertFrom-Json);s=([IO.File]::ReadAllText(${quote(path.join(evidence,'step01-materials.json'))},[Text.Encoding]::UTF8)|ConvertFrom-Json);p=([IO.File]::ReadAllText(${quote(path.join(evidence,'preflight-binding.json'))},[Text.Encoding]::UTF8)|ConvertFrom-Json)};`;
const bound=load+`$bound=Assert-R14BoundFacts $f.b $f.s $f.p;`;
const processFacts=`$facts=[pscustomobject]@{pid=$bound.mainPid;path=$bound.exe;session=1;startedUtc=$bound.startedUtc;windowHandle=123};`;
test('current SHA-bound step01/preflight supplies current case and dynamic64 roots',()=>{
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(evidence,'step01-materials.json'))).digest('hex'),b.step01Sha256);
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(evidence,'preflight-binding.json'))).digest('hex'),b.preflightSha256);
 const r=ps(bound+`@{pid=$bound.mainPid;caseRoot=$bound.caseRoot;publishRoot=$bound.publishRoot;count=$bound.preflight.frozenDirectoryCount}|ConvertTo-Json`);
 assert.equal(r.pid,s.product.mainPid);assert.equal(r.caseRoot,s.workspace.caseRoot);assert.equal(r.publishRoot,s.workspace.publishRoot);assert.equal(r.count,p.frozenDirectoryCount);
});
for(const [name,change,error] of [
 ['old run',"$f.b.run='full13-20261115-01'",'ONLY_CURRENT_R14_RUN_ALLOWED'],
 ['wrong frozen count','$f.b.expectedFrozenDirectoryCount--','ALL_PREFLIGHT_FROZEN_PATHS_REQUIRED'],
 ['dropped old coverage','$f.p.frozenDirectories=@($f.p.frozenDirectories|Select-Object -Skip 1)','ALL_PREFLIGHT_FROZEN_PATHS_REQUIRED'],
 ['wrong case root',"$f.s.workspace.caseRoot='C:\\old-case'",'ONLY_THIS_NEW_R14_CASE_ALLOWED'],
 ['old publish root',"$f.s.workspace.publishRoot=$f.s.workspace.publishRoot.Replace('第14次','第13次')",'ONLY_THIS_NEW_R14_CASE_ALLOWED'],
 ['wrong executable',"$f.s.product.exe='C:\\other.exe'",'BOUND_R14_PRODUCT_REQUIRED'],
 ['invalid PID','$f.s.product.mainPid=0','BOUND_R14_PRODUCT_REQUIRED'],
 ['failed step01',"$f.s.status='FAIL'",'CURRENT_STEP01_BINDING_REQUIRED'],
 ['missing old pin','$f.b.oldPinnedFiles=@($f.b.oldPinnedFiles|Select-Object -Skip 1)','FOUR_OLD_PINNED_FILES_REQUIRED'],
])test('bound facts refuse '+name,()=>{const r=ps(load+change+`; $r=try{$null=Assert-R14BoundFacts $f.b $f.s $f.p;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,new RegExp(error));});
for(const [name,change,error] of [
 ['another PID','$facts.pid++','ONLY_BOUND_R14_MAIN_PROCESS_ALLOWED'],
 ['another executable',"$facts.path='C:\\another.exe'",'ONLY_BOUND_R14_MAIN_PROCESS_ALLOWED'],
 ['session0','$facts.session=0','ONLY_BOUND_R14_MAIN_PROCESS_ALLOWED'],
 ['reused PID start time',"$facts.startedUtc=([DateTime]::Parse($facts.startedUtc).AddSeconds(1)).ToString('o')",'BOUND_R14_PROCESS_START_TIME_DIFFERS'],
 ['no main window','$facts.windowHandle=0','BOUND_R14_MAIN_WINDOW_REQUIRED'],
])test('normal close guard refuses '+name,()=>{const r=ps(bound+processFacts+change+`; $r=try{Assert-R14MainProcess $bound $facts;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,new RegExp(error));});
const closeFacts=processFacts+`$close=[pscustomobject]@{run=$f.b.run;round=14;workspaceId=$f.s.workspace.workspaceId;forceUsed=$false;normalCloseRequested=$true;status='UNKNOWN';before=$facts};$remaining=@();`;
test('a delayed natural close is accepted only after all candidate processes are absent',()=>{const r=ps(bound+closeFacts+`Assert-R14NaturalClose -Bound $bound -Close $close -Remaining $remaining;@{accepted=$true}|ConvertTo-Json`);assert.equal(r.accepted,true);});
for(const [name,change,error] of [
 ['remaining child','$remaining=@(@{ProcessId=9})','NATURAL_CLOSE_REQUIRED_BEFORE_SNAPSHOT'],
 ['forced close','$close.forceUsed=$true','NORMAL_CLOSE_REQUEST_PROOF_REQUIRED'],
 ['missing normal request','$close.normalCloseRequested=$false','NORMAL_CLOSE_REQUEST_PROOF_REQUIRED'],
 ['unrelated case',"$close.workspaceId='11111111-1111-1111-1111-111111111111'",'NORMAL_CLOSE_REQUEST_PROOF_REQUIRED'],
])test('snapshot guard refuses '+name,()=>{const r=ps(bound+closeFacts+change+`; $r=try{Assert-R14NaturalClose -Bound $bound -Close $close -Remaining $remaining;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,new RegExp(error));});
test('mapping basename is excluded case-insensitively at any depth',()=>{assert.deepEqual(ps(`@('recovered-mapping.json','a/b/Recovered-Mapping.JSON','a\\recovered-mapping.json','recovered-mapping-metadata.json')|ForEach-Object{Test-R14RecoveryPath $_}|ConvertTo-Json`),[true,true,true,false]);});
test('synthetic recovered values never appear in fields/counts metadata',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r14-mapping-metadata-')),file=path.join(dir,'recovered-mapping.json'),marker='SYNTHETIC_VALUE_SHOULD_NEVER_LEAVE_METADATA_READER';
 try{fs.writeFileSync(file,JSON.stringify({records:[{token:'企业1',categoryId:'organization',values:[marker,'second-synthetic-value']}]}));const r=ps(`Get-R14RecoveryMetadata ${quote(file)} '04_审计与恢复/recovered-mapping.json'|ConvertTo-Json -Depth 8`);assert.equal(r.recordCount,1);assert.equal(r.valueCount,2);assert.ok(r.fields.includes('records'));assert.ok(r.recordFields.includes('values'));assert.ok(!JSON.stringify(r).includes(marker));assert.ok(!JSON.stringify(r).includes('second-synthetic-value'));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('invalid synthetic mapping JSON never leaks parse fragments',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r14-mapping-invalid-')),file=path.join(dir,'recovered-mapping.json'),marker='SYNTHETIC_PARSE_FRAGMENT_DO_NOT_LOG';
 try{fs.writeFileSync(file,'{"'+marker+'":');const r=ps(`Get-R14RecoveryMetadata ${quote(file)} 'recovered-mapping.json'|ConvertTo-Json -Depth 8`);assert.equal(r.metadataParseStatus,'UNAVAILABLE');assert.ok(!JSON.stringify(r).includes(marker));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('mapping exclusion metadata rejects an injected raw-value property',()=>{
 const r=ps(`$m=[pscustomobject]@{relativePath='recovered-mapping.json';bytes=2;sha256=('0'*64);reason='RECOVERED_MAPPING_METADATA_ONLY';fields=@('records');recordFields=@('values');recordCount=1;valueCount=1;metadataParseStatus='FIELDS_AND_COUNTS_ONLY';rawValue='SYNTHETIC_FORBIDDEN_VALUE'};$r=try{$null=Get-R14SafeRecoveryMetadata $m;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,/UNSAFE_RECOVERY_METADATA_PROPERTY/u);assert.ok(!JSON.stringify(r).includes('SYNTHETIC_FORBIDDEN_VALUE'));
});
test('mapping metadata refuses unknown counts rather than inventing them',()=>{
 const r=ps(`$m=[pscustomobject]@{relativePath='recovered-mapping.json';bytes=2;sha256=('0'*64);reason='RECOVERED_MAPPING_METADATA_ONLY';fields=@();recordFields=@();recordCount=$null;valueCount=$null;metadataParseStatus='UNAVAILABLE'};$r=try{$null=Get-R14SafeRecoveryMetadata $m;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,/RECOVERY_METADATA_COUNTS_UNAVAILABLE/u);
});
test('CreateNew closeout evidence rejects replay and retains original bytes',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r14-closeout-create-')),file=path.join(dir,'evidence.json');
 try{const r=ps(`Write-R14CloseoutJsonNew ${quote(file)} @{first=$true};$r=try{Write-R14CloseoutJsonNew ${quote(file)} @{second=$true};@{rejected=$false}}catch{@{rejected=$true}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{first:true});}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('prepared actions contain no force-close command and exclude mapping before copying',()=>{
 for(const file of ['close-after-first-error.ps1','freeze-after-stop.ps1','package-evidence.ps1'])assert.doesNotMatch(fs.readFileSync(path.join(root,file),'utf8'),/Stop-Process|taskkill|\.Kill\s*\(/iu);
 const freeze=fs.readFileSync(path.join(root,'freeze-after-stop.ps1'),'utf8');assert.ok(freeze.indexOf('Test-R14RecoveryPath')<freeze.indexOf('.CopyTo('));
 const pack=fs.readFileSync(path.join(root,'package-evidence.ps1'),'utf8');assert.ok(pack.indexOf('Test-R14RecoveryPath')<pack.indexOf('CreateEntryFromFile'));
});
