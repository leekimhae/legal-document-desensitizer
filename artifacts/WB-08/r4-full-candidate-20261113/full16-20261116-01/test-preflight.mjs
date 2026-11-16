import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import test from 'node:test';
const base=path.dirname(fileURLToPath(import.meta.url));
const previous=path.join(base,'../full15-20261116-01');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,''));
const quote=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body,{library=true,host=false}={}){
 const command="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Text.UTF8Encoding]::new($false);"+(library?`. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(path.join(base,'preflight-binding.ps1'))},[Text.Encoding]::UTF8))) -LibraryOnly;`:'')+body;
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='psexecutionpolicypreference'));
 const result=spawnSync(host?'pwsh.exe':'powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',timeout:30000,env,windowsHide:true});
 assert.equal(result.error?.code,undefined,String(result.error));assert.equal(result.status,0,result.stderr||result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,'').trim());
}
const prior=readJson(path.join(previous,'preflight-binding.json'));
const annex=readJson(path.join(previous,'preflight-connection/frozen-directories-annex.json'));
const closure=readJson(path.join(previous,'protection-before-case.json'));
const fixture={output:'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第16次',outputExists:false,receiptExists:false,
 previous:prior,previousSha256:sha(fs.readFileSync(path.join(previous,'preflight-binding.json'))),
 previousAnnex:annex,previousAnnexSha256:sha(fs.readFileSync(path.join(previous,'preflight-connection/frozen-directories-annex.json'))),
 criticalPins:readJson(path.join(base,'archive-critical-pins.json')).pins,
 network:[{Name:'Ethernet0',Status:'Disconnected'}],windows:[],candidateProcesses:[],
 observedPaths:['C:\\synthetic-newly-discovered-case','c:\\SYNTHETIC-newly-discovered-case\\'],
};
const fixtureFile=path.join(os.tmpdir(),'wb08-r16-preflight-fixture-'+process.pid+'-'+Date.now()+'.json');
fs.writeFileSync(fixtureFile,JSON.stringify(fixture),{flag:'wx'});
process.on('exit',()=>{if(fs.existsSync(fixtureFile))fs.unlinkSync(fixtureFile);});
function loadFixture(){
 return `$f=[IO.File]::ReadAllText(${quote(fixtureFile)},[Text.Encoding]::UTF8)|ConvertFrom-Json;`+
 `$config=Get-R16PreflightConfig;$priorBound=@($f.previous.frozenDirectories)+@($f.previousAnnex.frozenDirectories)+@($config.previousOutputIdentity);`+
 `$paths=@(Select-R16FrozenPaths -Paths (@($priorBound.path)+@($f.observedPaths)) -Output $f.output);$f|Add-Member expectedPaths $paths;`+
 `$f|Add-Member frozenDirectories @($paths|ForEach-Object{$path=$_;$old=@($priorBound|Where-Object path -IEQ $path);if($old.Count){[pscustomobject]@{path=$path;id=$old[0].id;sddl=$old[0].sddl}}else{[pscustomobject]@{path=$path;id='synthetic File ID is 0x00000000000000010000000000000002';sddl='O:SYG:SYD:(A;;FA;;;SY)'}}});`;
}
test('R16 config binds immutable R15 preflight, annex and the three existing output identities',()=>{
 const c=ps('Get-R16PreflightConfig|ConvertTo-Json -Depth 12');
 assert.equal(c.run,'full16-20261116-01');assert.equal(c.round,16);assert.equal(c.previousRun,'full15-20261116-01');assert.equal(c.previousRound,15);
 assert.equal(c.previousSha256,fixture.previousSha256);assert.equal(c.previousAnnexSha256,fixture.previousAnnexSha256);
 assert.deepEqual(c.previousOutputIdentity,closure.outputIdentity);assert.match(c.output,/第16次$/u);assert.match(c.install,/PaddleCandidate-05/u);
 assert.ok(c.requiredAdditionalDirectories.includes('C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\r15-preflight-context-20261116'));
});
test('pure report preserves all original81 and prior15 output identities without a constant discovery count',()=>{
 const r=ps(loadFixture()+'New-R16PreflightReport $f|ConvertTo-Json -Depth 18');
 assert.equal(r.run,'full16-20261116-01');assert.equal(r.round,16);assert.equal(r.freezeBaseline.priorCount,76);assert.equal(r.freezeBaseline.annexCount,5);assert.equal(r.freezeBaseline.previousOutputCount,3);
 assert.equal(r.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(r.businessCalls,0);assert.equal(r.productStarted,false);
 for(const row of [...prior.frozenDirectories,...annex.frozenDirectories,...closure.outputIdentity]){
  const current=r.frozenDirectories.find(item=>item.path.toLowerCase()===row.path.toLowerCase());assert.ok(current,row.path);assert.equal(current.id,row.id);assert.equal(current.sddl,row.sddl);
 }
 assert.equal(r.frozenDirectoryCount,r.frozenDirectories.length);assert.equal(new Set(r.frozenDirectories.map(row=>row.path.toLowerCase())).size,r.frozenDirectoryCount);
 assert.equal(r.frozenDirectories.filter(row=>row.path.toLowerCase()==='c:\\synthetic-newly-discovered-case').length,1);
});
for(const [name,mutation,error] of [
 ['existing output','$f.outputExists=$true','NEW_OUTPUT_ROOT_REQUIRED'],
 ['existing receipt','$f.receiptExists=$true','PREFLIGHT_ALREADY_CAPTURED'],
 ['wrong output',"$f.output='C:\\wrong'",'R16_OUTPUT_BINDING_REQUIRED'],
 ['changed pin',"$f.criticalPins[0].sha256=('0'*64)",'DEPLOYED_CANDIDATE_CHANGED'],
 ['changed pin bytes','$f.criticalPins[0].bytes=1','DEPLOYED_CANDIDATE_CHANGED'],
 ['missing pin','$f.criticalPins=@($f.criticalPins|Select-Object -Skip 1)','DEPLOYED_CANDIDATE_CHANGED'],
 ['connected NIC',"$f.network[0].Status='Up'",'PHYSICAL_OFFLINE_REQUIRED'],
 ['unknown NIC',"$f.network[0].Status='Unknown'",'PHYSICAL_OFFLINE_REQUIRED'],
 ['missing NIC','$f.network=@()','NETWORK_EVIDENCE_REQUIRED'],
 ['running candidate',"$f.candidateProcesses=@(@{ProcessId=123})",'PADDLE_PROCESS_ALREADY_RUNNING'],
 ['running window',"$f.windows=@(@{Id=123})",'PRODUCT_WINDOW_ALREADY_RUNNING'],
 ['wrong previous run',"$f.previous.run='full14-20261116-01'",'R15_BASELINE_REQUIRED'],
 ['wrong previous round','$f.previous.round=14','R15_BASELINE_REQUIRED'],
 ['changed previous bytes',"$f.previousSha256=('0'*64)",'R15_BASELINE_SHA256_DIFFERS'],
 ['changed annex bytes',"$f.previousAnnexSha256=('0'*64)",'R15_ANNEX_BINDING_REQUIRED'],
 ['wrong annex run',"$f.previousAnnex.run='full14-20261116-01'",'R15_ANNEX_BINDING_REQUIRED'],
 ['missing annex row','$f.previousAnnex.frozenDirectories=@($f.previousAnnex.frozenDirectories|Select-Object -Skip 1)','R15_ANNEX_BINDING_REQUIRED'],
 ['dropped directory','$f.frozenDirectories=@($f.frozenDirectories|Select-Object -Skip 1)','FROZEN_DIRECTORY_COVERAGE_DIFFERS'],
 ['duplicate directory','$f.frozenDirectories+=@($f.frozenDirectories[0])','FROZEN_DIRECTORY_COVERAGE_DIFFERS'],
 ['missing directory ID',"$f.frozenDirectories[0].id='Access denied'",'DIRECTORY_ID_REQUIRED'],
 ['missing ACL',"$f.frozenDirectories[0].sddl=''",'DIRECTORY_SDDL_REQUIRED'],
 ['changed old ID',"$f.frozenDirectories[0].id='File ID is 0x00000000000000010000000000000003'",'PRIOR_DIRECTORY_ID_CHANGED'],
 ['changed old ACL',"$f.frozenDirectories[0].sddl='O:BA'",'PRIOR_DIRECTORY_SDDL_CHANGED'],
 ['changed old15 empty output ID',"$target=$config.previousOutputIdentity[0].path;($f.frozenDirectories|Where-Object path -IEQ $target).id='File ID is 0x00000000000000010000000000000003'",'PRIOR_DIRECTORY_ID_CHANGED'],
])test('refuses '+name,()=>{
 const r=ps(loadFixture()+mutation+`; $r=try{$null=New-R16PreflightReport $f;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);
 assert.equal(r.rejected,true);assert.match(r.error,new RegExp(error));
});
test('relative paths, new output and descendants cannot enter the frozen set',()=>{
 const r=ps(`$errors=@();foreach($p in @('relative\\case',(Get-R16PreflightConfig).output,((Get-R16PreflightConfig).output+'\\正例'))){try{$null=Select-R16FrozenPaths -Paths @($p) -Output (Get-R16PreflightConfig).output}catch{$errors+=$_.Exception.Message}};ConvertTo-Json -InputObject $errors`);
 assert.equal(r.length,3);assert.match(r[0],/ABSOLUTE_FREEZE_PATH_REQUIRED/u);for(const e of r.slice(1))assert.match(e,/NEW_OUTPUT_IN_FREEZE_SET/u);
});
test('CreateNew replay keeps the first evidence bytes',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r16-exclusive-')),file=path.join(dir,'evidence.json');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const r=ps(`Write-R16JsonNew -Path ${quote(file)} -Data @{first=$true};$r=try{Write-R16JsonNew -Path ${quote(file)} -Data @{second=$true};@{rejected=$false}}catch{@{rejected=$true}};$r|ConvertTo-Json`);
 assert.equal(r.rejected,true);assert.deepEqual(readJson(file),{first:true});
});
test('PS5.1 parses the guest library and ordinary prestart without running either',()=>{
 const paths=['preflight-binding.ps1','prestart-offline.ps1'].map(name=>quote(path.join(base,name))).join(',');
 const r=ps(`$result=@(foreach($file in @(${paths})){$tokens=$null;$errors=$null;$text=[IO.File]::ReadAllText($file,[Text.Encoding]::UTF8);$null=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);@{file=$file;errors=@($errors|ForEach-Object Message)}});ConvertTo-Json -InputObject $result -Depth 5`,{library:false});
 for(const item of r)assert.equal(item.errors.length,0,item.file+JSON.stringify(item.errors));
});
test('host runner puts complete table proof before session-state reads, transport claim and every broker action',()=>{
 const body=fs.readFileSync(path.join(base,'run-preflight.ps1'),'utf8');
 const guard=body.indexOf('$rawTable=& node $bridge --root $bridgeRoot --preflight');assert.ok(guard>=0);
 for(const marker of ["$status=[IO.File]::ReadAllText",'Save-R16TransportNew -Path $claim',"$null=Invoke-R16Broker -Action 'stage-file'"])assert.ok(body.indexOf(marker)>guard,marker);
 assert.match(body,/executionScope-cne'ROUND_BOUND'/u);assert.match(body,/sourceManifestSha256-cne\$sourceSha/u);
});
test('host freeze retains the exact original913 membership as well as the immutable old15 report and repair archive',()=>{
 const baseline=readJson(path.join(base,'protected-host-evidence-before.json'));
 assert.equal(baseline.run,'full16-20261116-01');
 assert.equal(Object.values(baseline.protectedRootMembership).flat().length,913);
 for(const file of ['docs/verification/WB08-R4-第15次完整复测-20261116.md','artifacts/WB-08/host-tool-preflight-20261116/final/host-tools.zip'])assert.ok(baseline.files.some(row=>row.path===file),file);
 const body=fs.readFileSync(path.join(base,'freeze-host-evidence.mjs'),'utf8');
 assert.match(body,/PROTECTED_MEMBERSHIP_CHANGED/u);assert.match(body,/PROTECTED_REPARSE_POINT/u);
});
test('ordinary prestart pins the original PS5.1 STA policy and absent16 output without policy mutation',()=>{
 const text=fs.readFileSync(path.join(base,'prestart-offline.ps1'),'utf8');
 for(const marker of ['PS51_STA_REQUIRED','ORDINARY_CONTEXT_REQUIRED','POLICY_CONTEXT_CHANGED','PHYSICAL_OFFLINE_REQUIRED','第16次','DESKTOP-NTBK127'])assert.ok(text.includes(marker),marker);
 assert.doesNotMatch(text,/Set-ExecutionPolicy|ExecutionPolicy\s+Bypass|Start-Process/u);
});
if(process.argv.includes('--evidence'))test('actual R16 admission preserves previous81 plus old15 empty outputs and ordinary token proof',()=>{
 const r=readJson(path.join(base,'preflight-binding.json'));
 assert.equal(r.run,'full16-20261116-01');assert.equal(r.round,16);assert.equal(r.freezeBaseline.run,'full15-20261116-01');assert.equal(r.freezeBaseline.sha256,fixture.previousSha256);assert.equal(r.freezeBaseline.annexSha256,fixture.previousAnnexSha256);
 assert.equal(r.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(r.outputWasAbsent,true);assert.equal(r.businessCalls,0);assert.equal(r.productStarted,false);assert.equal(r.networkDisconnected,true);
 for(const row of [...prior.frozenDirectories,...annex.frozenDirectories,...closure.outputIdentity]){const actual=r.frozenDirectories.find(item=>item.path.toLowerCase()===row.path.toLowerCase());assert.ok(actual,row.path);assert.equal(actual.id,row.id);assert.equal(actual.sddl,row.sddl);}
 const ordinary=readJson(path.join(base,'preflight-connection/ordinary-context.json'));
 assert.equal(ordinary.context.identity,'DESKTOP-NTBK127\\小李');assert.equal(ordinary.context.elevated,false);assert.equal(ordinary.context.session,1);
});
