import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import test from 'node:test';
const script=fileURLToPath(new URL('preflight-binding.ps1',import.meta.url));
const runner=fileURLToPath(new URL('run-preflight.ps1',import.meta.url));
const readJson=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8').replace(/^\uFEFF/u,''));
const quote=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body,{library=true,host=false}={}){
 const command="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Text.UTF8Encoding]::new($false); "+(library?`. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -LibraryOnly; `:'')+body;
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='psexecutionpolicypreference'));
 const result=spawnSync(host?'pwsh.exe':'powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',timeout:20000,env,windowsHide:true});
 assert.equal(result.error,undefined,String(result.error));assert.equal(result.status,0,result.stderr||result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,'').trim());
}
const directoryIdentity={id:'File ID is 0x00000000000000010000000000000002',sddl:'O:SYG:SYD:(A;;FA;;;SY)'};
const fixture={
 output:'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第15次',outputExists:false,receiptExists:false,
 previous:{run:'full14-20261116-01',round:14,status:'PREFLIGHT_PASS_NO_PRODUCT_START',frozenDirectories:[{path:'C:\\old-case',...directoryIdentity}]},
 previousSha256:createHash('sha256').update(readFileSync(new URL('../full14-20261116-01/preflight-binding.json',import.meta.url))).digest('hex'),
 criticalPins:readJson('archive-critical-pins.json').pins,
 network:[{Name:'Ethernet0',Status:'Disconnected',MediaConnectionState:2}],windows:[],candidateProcesses:[],
 observedPaths:['C:\\old-case','c:\\OLD-case\\','C:\\newly-discovered-case'],
};
function loadFixture(){return `$f=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(JSON.stringify(fixture)).toString('base64')}'))|ConvertFrom-Json; `+
 `$paths=@(Select-R15FrozenPaths -Paths $f.observedPaths -Output $f.output); $f|Add-Member expectedPaths $paths; `+
 `$f|Add-Member frozenDirectories @($paths|ForEach-Object {[pscustomobject]@{path=$_;id='${directoryIdentity.id}';sddl='${directoryIdentity.sddl}'}}); `;}

test('explicit config binds current15 to previous14 and includes old13 plus tool-check roots',()=>{
 const c=ps('Get-R15PreflightConfig|ConvertTo-Json -Depth 10');
 assert.equal(c.run,'full15-20261116-01');assert.equal(c.round,15);assert.equal(c.previousRun,'full14-20261116-01');assert.equal(c.previousRound,14);
 assert.equal(c.previousSha256,fixture.previousSha256);
 assert.match(c.previous,/\\full14-20261116-01\\preflight-binding\.json$/u);assert.match(c.output,/第15次$/u);
 assert.ok(c.requiredAdditionalDirectories.some(p=>p.endsWith('results\\full14-20261116-01')));
 assert.ok(c.requiredAdditionalDirectories.some(p=>p.endsWith('第14次')));
 assert.ok(c.requiredAdditionalDirectories.some(p=>p.endsWith('tool-checks\\step03-execution-20261116')));
 for(const suffix of ['01','02'])assert.ok(c.requiredAdditionalDirectories.some(p=>p.endsWith(`step03-dependencies-20261115-${suffix}`)));
});
test('prior and dynamic roots are preserved and deduplicated without a frozen-count constant',()=>{
 const report=ps(loadFixture()+'New-R15PreflightReport $f|ConvertTo-Json -Depth 15');
 assert.equal(report.run,'full15-20261116-01');assert.equal(report.round,15);assert.equal(report.freezeBaseline.run,'full14-20261116-01');
 assert.equal(report.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(report.productStarted,false);assert.equal(report.businessCalls,0);
 assert.equal(report.frozenDirectoryCount,14);assert.equal(report.frozenDirectories.length,14);assert.equal(report.priorDirectoryIdentityPreserved,true);
 assert.ok(report.frozenDirectories.some(p=>p.path==='C:\\newly-discovered-case'));
 assert.equal(report.packageSha256,readJson('archive-critical-pins.json').packageSha256);
});
for(const [name,mutation,error] of [
 ['existing output','$f.outputExists=$true','NEW_OUTPUT_ROOT_REQUIRED'],
 ['existing receipt','$f.receiptExists=$true','PREFLIGHT_ALREADY_CAPTURED'],
 ['wrong output',"$f.output='C:\\wrong-output'",'R15_OUTPUT_BINDING_REQUIRED'],
 ['changed pin',"$f.criticalPins[0].sha256=('0'*64)",'DEPLOYED_CANDIDATE_CHANGED'],
 ['changed pin size','$f.criticalPins[0].bytes=1','DEPLOYED_CANDIDATE_CHANGED'],
 ['missing pin','$f.criticalPins=@($f.criticalPins|Select-Object -Skip 1)','DEPLOYED_CANDIDATE_CHANGED'],
 ['connected NIC',"$f.network[0].Status='Up'",'PHYSICAL_OFFLINE_REQUIRED'],
 ['unknown NIC',"$f.network[0].Status='Unknown'",'PHYSICAL_OFFLINE_REQUIRED'],
 ['missing NIC','$f.network=@()','NETWORK_EVIDENCE_REQUIRED'],
 ['running candidate',"$f.candidateProcesses=@(@{ProcessId=123})",'PADDLE_PROCESS_ALREADY_RUNNING'],
 ['running window',"$f.windows=@(@{Id=123;MainWindowTitle='卷宗工作台'})",'PRODUCT_WINDOW_ALREADY_RUNNING'],
 ['previous12',"$f.previous.run='full12-20261115-01';$f.previous.round=12",'R14_BASELINE_REQUIRED'],
 ['wrong prior round','$f.previous.round=12','R14_BASELINE_REQUIRED'],
 ['changed prior bytes',"$f.previousSha256=('0'*64)",'R14_BASELINE_SHA256_DIFFERS'],
 ['missing prior directories','$f.previous.frozenDirectories=@()','R14_BASELINE_REQUIRED'],
 ['dropped old coverage',"$f.frozenDirectories=@($f.frozenDirectories|Where-Object path -ne 'C:\\old-case')",'FROZEN_DIRECTORY_COVERAGE_DIFFERS'],
 ['duplicate directory','$f.frozenDirectories+=@($f.frozenDirectories[0])','FROZEN_DIRECTORY_COVERAGE_DIFFERS'],
 ['failed directory ID',"$f.frozenDirectories[0].id='Access denied'",'DIRECTORY_ID_REQUIRED'],
 ['missing SDDL',"$f.frozenDirectories[0].sddl=''",'DIRECTORY_SDDL_REQUIRED'],
 ['changed prior ID',"$f.previous.frozenDirectories[0].id='File ID is 0x00000000000000010000000000000003'",'PRIOR_DIRECTORY_ID_CHANGED'],
 ['changed prior ACL',"$f.previous.frozenDirectories[0].sddl='O:BA'",'PRIOR_DIRECTORY_SDDL_CHANGED'],
])test('refuses '+name,()=>{
 const r=ps(loadFixture()+mutation+`; $r=try{$null=New-R15PreflightReport $f;@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);
 assert.equal(r.rejected,true);assert.match(r.error,new RegExp(error));
});
test('new output, its descendants and relative paths cannot enter freeze set',()=>{
 const r=ps(`$errors=@();foreach($p in @('relative\\case',(Get-R15PreflightConfig).output,((Get-R15PreflightConfig).output+'\\正例'))){try{$null=Select-R15FrozenPaths -Paths @($p) -Output (Get-R15PreflightConfig).output}catch{$errors+=$_.Exception.Message}};ConvertTo-Json -InputObject $errors`);
 assert.equal(r.length,3);assert.match(r[0],/ABSOLUTE_FREEZE_PATH_REQUIRED/u);for(const e of r.slice(1))assert.match(e,/NEW_OUTPUT_IN_FREEZE_SET/u);
});
test('a missing required directory is rejected before ID or ACL reads',()=>{
 const directory=mkdtempSync(join(tmpdir(),'wb08-r15-missing-'));
 try{const r=ps(`$r=try{$null=Read-R15FrozenDirectory ${quote(join(directory,'absent'))};@{rejected=$false}}catch{@{rejected=$true;error=$_.Exception.Message}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.match(r.error,/FROZEN_DIRECTORY_MISSING/u);}finally{rmdirSync(directory);}
});
test('CreateNew replay leaves the first evidence bytes intact',()=>{
 const directory=mkdtempSync(join(tmpdir(),'wb08-r15-create-')),file=join(directory,'evidence.json');
 try{const r=ps(`Write-R15JsonNew -Path ${quote(file)} -Data @{first=$true};$r=try{Write-R15JsonNew -Path ${quote(file)} -Data @{second=$true};@{rejected=$false}}catch{@{rejected=$true}};$r|ConvertTo-Json`);assert.equal(r.rejected,true);assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{first:true});}finally{if(existsSync(file))unlinkSync(file);rmdirSync(directory);}
});
test("PS7 host dry plan uses today's broker and root-contained15 metadata destinations",()=>{
 const plan=ps(`& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(runner)},[Text.Encoding]::UTF8))) -EvidenceRoot ${quote(dirname(runner))} -PlanOnly`,{library:false,host:true});
 assert.equal(plan.run,'full15-20261116-01');assert.equal(plan.round,15);assert.equal(plan.previousRun,'full14-20261116-01');assert.equal(plan.previousRound,14);
 assert.match(plan.broker,/guest-connection-session-20261113\\Invoke-GuestConnection\.ps1$/u);assert.match(plan.guestScript,/\\r15-preflight-archive-bound\.ps1$/u);assert.match(plan.guestEvidence,/\\full15-20261116-01\\preflight-binding\.json$/u);
 for(const p of [plan.guestScript,plan.guestEvidence])assert.ok(p.startsWith(plan.allowedGuestRoot+'\\'));
 assert.ok(plan.encodedLength<7000);assert.equal(plan.businessCalls,0);assert.equal(plan.productStarted,false);assert.equal(plan.outputCreated,false);
});
if(process.argv.includes('--evidence'))test('actual freeze preserves all14 IDs/ACLs and mandatory roots with fixed archive pins',()=>{
 const r=readJson('preflight-binding.json'),previous=JSON.parse(readFileSync(new URL('../full14-20261116-01/preflight-binding.json',import.meta.url),'utf8').replace(/^\uFEFF/u,'')),archive=readJson('archive-critical-pins.json');
 assert.equal(r.run,'full15-20261116-01');assert.equal(r.round,15);assert.equal(r.freezeBaseline.run,'full14-20261116-01');assert.equal(r.outputWasAbsent,true);assert.match(r.output,/第15次$/u);assert.equal(r.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(r.priorDirectoryIdentityPreserved,true);
 assert.equal(r.productStarted,false);assert.equal(r.businessCalls,0);assert.equal(r.networkDisconnected,true);assert.ok(r.network.length>0);assert.ok(r.network.every(n=>n.Status==='Disconnected'));assert.equal(r.candidateProcesses.length,0);assert.equal(r.windows.length,0);
 assert.equal(r.frozenDirectoryCount,r.frozenDirectories.length);assert.equal(new Set(r.frozenDirectories.map(d=>d.path.toLowerCase())).size,r.frozenDirectoryCount);
 for(const p of previous.frozenDirectories){const d=r.frozenDirectories.find(d=>d.path.toLowerCase()===p.path.toLowerCase());assert.ok(d,p.path);assert.equal(d.id,p.id);assert.equal(d.sddl,p.sddl);}
 for(const p of r.requiredAdditionalDirectories)assert.ok(r.frozenDirectories.some(d=>d.path.toLowerCase()===p.toLowerCase()),p);
 for(const d of r.frozenDirectories){assert.match(d.id,/0x[0-9a-f]{16,}/iu);assert.ok(d.sddl);assert.ok(!d.path.toLowerCase().startsWith(r.output.toLowerCase()));}
 for(const p of archive.pins)assert.deepEqual(r.criticalPins.find(d=>d.path===p.path),p);assert.equal(r.packageSha256,archive.packageSha256);
 // Freeze uses the existing admin broker; the separate ordinary probe proves the UI token/session.
 assert.equal(r.guestContext.identity,'DESKTOP-NTBK127\\小李');assert.equal(r.guestContext.session,0);assert.equal(r.guestContext.desktop,'C:\\Users\\小李\\Desktop');
 const ordinary=readJson('preflight-connection/ordinary-context.json');assert.equal(ordinary.context.identity,r.guestContext.identity);assert.equal(ordinary.context.elevated,false);assert.equal(ordinary.context.session,1);assert.equal(ordinary.desktop.path,r.guestContext.desktop);
});
