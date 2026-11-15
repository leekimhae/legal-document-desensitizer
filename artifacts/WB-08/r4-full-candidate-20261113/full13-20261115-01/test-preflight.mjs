import assert from 'node:assert/strict';
import {readFileSync, existsSync, mkdtempSync, unlinkSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

const script=fileURLToPath(new URL('preflight-binding.ps1',import.meta.url));
const runner=fileURLToPath(new URL('run-preflight.ps1',import.meta.url));
const readJson=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8').replace(/^\uFEFF/u,''));
const quote=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body,{library=true,host=false}={}) {
 const command="$ErrorActionPreference='Stop'; "+(library?`. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -LibraryOnly; `:'')+body;
 const result=spawnSync(host?'pwsh.exe':'powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',timeout:20000});
 assert.equal(result.error,undefined,String(result.error));
 assert.equal(result.status,0,result.stderr||result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,'').trim());
}
const fixture={
 output:'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第13次',outputExists:false,receiptExists:false,
 previous:{run:'full12-20261115-01',round:12,status:'PREFLIGHT_PASS_NO_PRODUCT_START',frozenDirectories:[{path:'C:\\old-case'}]},
 criticalPins:readJson('archive-critical-pins.json').pins,
 network:[{Name:'Ethernet0',Status:'Disconnected',MediaConnectionState:2}],windows:[],candidateProcesses:[],
 observedPaths:['C:\\old-case','c:\\OLD-case\\','C:\\newly-discovered-case'],
};
function loadFixture() {
 return `$f=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(JSON.stringify(fixture)).toString('base64')}'))|ConvertFrom-Json; `+
  `$paths=@(Select-R13FrozenPaths -Paths $f.observedPaths -Output $f.output); $f|Add-Member expectedPaths $paths; `+
  `$f|Add-Member frozenDirectories @($paths|ForEach-Object {[pscustomobject]@{path=$_;id='File ID is 0x00000000000000010000000000000002';sddl='O:SYG:SYD:(A;;FA;;;SY)'}}); `;
}

test('preflight includes prior and newly discovered directories plus the three mandatory roots, deduplicated without fixed count',()=>{
 const report=ps(loadFixture()+`New-R13PreflightReport $f|ConvertTo-Json -Depth 15`);
 assert.equal(report.run,'full13-20261115-01');assert.equal(report.round,13);
 assert.equal(report.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(report.businessCalls,0);assert.equal(report.productStarted,false);
 assert.equal(report.frozenDirectoryCount,5);assert.equal(report.frozenDirectories.length,5);
 assert.ok(report.frozenDirectories.some(row=>row.path.endsWith('results\\full12-20261115-01')));
 for(const suffix of ['01','02'])assert.ok(report.frozenDirectories.some(row=>row.path.endsWith(`tool-checks\\step03-dependencies-20261115-${suffix}`)));
 assert.equal(report.networkDisconnected,true);assert.equal(report.packageSha256,readJson('archive-critical-pins.json').packageSha256);
});

for(const [name,mutation,error] of [
 ['existing desktop output',`$f.outputExists=$true`,'NEW_OUTPUT_ROOT_REQUIRED'],
 ['existing receipt',`$f.receiptExists=$true`,'PREFLIGHT_ALREADY_CAPTURED'],
 ['changed pin',`$f.criticalPins[0].sha256=('0'*64)`,'DEPLOYED_CANDIDATE_CHANGED'],
 ['changed pin size',`$f.criticalPins[0].bytes=1`,'DEPLOYED_CANDIDATE_CHANGED'],
 ['connected media',`$f.network[0].Status='Up'`,'PHYSICAL_OFFLINE_REQUIRED'],
 ['missing network observation',`$f.network=@()`,'NETWORK_EVIDENCE_REQUIRED'],
 ['running candidate',`$f.candidateProcesses=@(@{ProcessId=123;ExecutablePath='C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\runtime\\electron\\electron.exe'})`,'PADDLE_PROCESS_ALREADY_RUNNING'],
 ['wrong previous run',`$f.previous.run='full11-20261115-01'`,'R12_BASELINE_REQUIRED'],
 ['dropped prior directory',`$f.frozenDirectories=@($f.frozenDirectories|Where-Object path -ne 'C:\\old-case')`,'FROZEN_DIRECTORY_COVERAGE_DIFFERS'],
 ['failed native directory ID',`$f.frozenDirectories[0].id='Access denied'`,'DIRECTORY_ID_REQUIRED'],
])test(`preflight rejects ${name}`,()=>{
 const result=ps(loadFixture()+mutation+`; $result=try {$null=New-R13PreflightReport $f; @{rejected=$false}} catch {@{rejected=$true;error=$_.Exception.Message}}; $result|ConvertTo-Json`);
 assert.equal(result.rejected,true);assert.match(result.error,new RegExp(error));
});

test('path selection refuses a current-round output or a relative path',()=>{
 const result=ps(`$errors=@(); foreach($path in @('relative\\case',(Get-R13PreflightConfig).output)){try{$null=Select-R13FrozenPaths -Paths @($path) -Output (Get-R13PreflightConfig).output}catch{$errors+=$_.Exception.Message}}; ConvertTo-Json -InputObject $errors`);
 assert.equal(result.length,2);assert.match(result[0],/ABSOLUTE_FREEZE_PATH_REQUIRED/);assert.match(result[1],/NEW_OUTPUT_IN_FREEZE_SET/);
});

test('CreateNew evidence write refuses replay and retains the first bytes',()=>{
 const directory=mkdtempSync(join(tmpdir(),'wb08-r13-preflight-')),path=join(directory,'own-evidence.json');
 try {
  const result=ps(`Write-R13JsonNew -Path ${quote(path)} -Data @{first=$true}; $result=try {Write-R13JsonNew -Path ${quote(path)} -Data @{second=$true}; @{rejected=$false}} catch {@{rejected=$true}}; $result|ConvertTo-Json`);
  assert.equal(result.rejected,true);assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),{first:true});
 } finally {if(existsSync(path))unlinkSync(path);rmdirSync(directory);}
});

test('host dry-run uses the READY R12 broker with exclusively R13 transport and evidence destinations',()=>{
 const plan=ps(`& ${quote(runner)} -PlanOnly`,{library:false,host:true});
 assert.equal(plan.run,'full13-20261115-01');assert.equal(plan.round,13);
 assert.match(plan.broker,/guest-connection-r4-12-20261115\\Invoke-GuestConnection\.ps1$/u);
 assert.match(plan.guestScript,/\\r13-preflight-archive-bound\.ps1$/u);
 assert.match(plan.guestEvidence,/\\full13-20261115-01\\preflight-binding\.json$/u);
 assert.match(plan.hostStage,/\\r13-preflight-archive-bound\.ps1$/u);
 assert.ok(plan.encodedLength<7000);assert.equal(plan.businessCalls,0);assert.equal(plan.productStarted,false);
});

if(process.argv.includes('--evidence'))test('actual R13 preflight agrees with archive/approval and dynamic coverage',()=>{
 const guest=readJson('preflight-binding.json'),approval=readJson('user-authorization.json'),archive=readJson('archive-critical-pins.json');
 assert.equal(guest.run,'full13-20261115-01');assert.equal(guest.round,13);assert.equal(guest.round,approval.round);
 assert.equal(guest.install,approval.install);assert.equal(guest.output,approval.output);assert.equal(guest.outputWasAbsent,true);
 assert.equal(guest.packageSha256,archive.packageSha256);assert.equal(guest.packageSha256,approval.packageSha256);
 assert.equal(guest.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(guest.productStarted,false);assert.equal(guest.businessCalls,0);
 assert.equal(guest.networkDisconnected,true);assert.ok(guest.network.length);assert.equal(guest.network.filter(row=>row.Status==='Up').length,0);
 assert.equal(guest.candidateProcesses.length,0);assert.equal(guest.windows.length,0);
 assert.equal(guest.frozenDirectoryCount,guest.frozenDirectories.length);
 assert.equal(new Set(guest.frozenDirectories.map(row=>row.path.toLowerCase().replace(/\\+$/u,''))).size,guest.frozenDirectoryCount);
 for(const row of guest.frozenDirectories){assert.match(row.id,/0x[0-9a-f]{16,}/iu);assert.ok(row.sddl);assert.notEqual(row.path,guest.output);}
 for(const pin of archive.pins)assert.deepEqual(guest.criticalPins.find(row=>row.path===pin.path),pin);
 for(const path of guest.requiredAdditionalDirectories)assert.ok(guest.frozenDirectories.some(row=>row.path.toLowerCase()===path.toLowerCase()));
 const previous=JSON.parse(readFileSync(new URL('../full12-20261115-01/preflight-binding.json',import.meta.url),'utf8').replace(/^\uFEFF/u,''));
 for(const row of previous.frozenDirectories)assert.ok(guest.frozenDirectories.some(actual=>actual.path.toLowerCase()===row.path.toLowerCase()),row.path);
});
