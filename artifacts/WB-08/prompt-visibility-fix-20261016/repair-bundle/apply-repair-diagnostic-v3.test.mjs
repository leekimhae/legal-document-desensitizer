import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,existsSync,renameSync,symlinkSync,unlinkSync,lstatSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const helper=dirname(fileURLToPath(import.meta.url));
const script=join(helper,'apply-repair-diagnostic-v3.ps1');
const diagnosticStarted=Date.now(),diagnosticDeadline=diagnosticStarted+90000;
let diagnosticTrialsCompleted=0;
const paths=['out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','out/preload/index.js','out/renderer/assets/styles-BOdASnnD.js','out/renderer/assets/index-CZrCQGmS.js','out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html','便携清单.json'];
const prerequisiteFile=join(helper,'repair-prerequisites.json');
const prerequisitePaths=existsSync(prerequisiteFile)?JSON.parse(readFileSync(prerequisiteFile,'utf8')).map(row=>row.path):[];
const digest=data=>createHash('sha256').update(data).digest('hex');
const fingerprint=data=>({bytes:data.length,sha256:digest(data)});
const quote=value=>`'${value.replaceAll("'","''")}'`;

function fixture(){
 const root=mkdtempSync(join(helper,'mock-apply-'));
 const target=join(root,`owned-target-${randomUUID().replaceAll('-','')}`);
 mkdirSync(target);
 const entries=paths.map((path,index)=>{
  const old=Buffer.from(`old-fixed-${index}`),next=Buffer.from(`candidate-fixed-${index}`);
  const targetFile=join(target,path),payloadFile=join(root,'payload',path);
  mkdirSync(dirname(targetFile),{recursive:true});mkdirSync(dirname(payloadFile),{recursive:true});
  writeFileSync(targetFile,old);writeFileSync(payloadFile,next);
  return {path,old:fingerprint(old),next:fingerprint(next)};
 });
 const prerequisites=prerequisitePaths.map((path,index)=>{
  const raw=Buffer.from(`inherited-quiet-prerequisite-${index}`),file=join(target,path);
  mkdirSync(dirname(file),{recursive:true});writeFileSync(file,raw);
  return {path,...fingerprint(raw)};
 });
 const contract={schemaVersion:1,finalized:false,purpose:'WB08PromptVisibilityRepair',verificationScope:'eleven-existing-app-files-after-mapping-bootstrap-65674e67',baseZipSha256:'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9',productSourceCommit:'a'.repeat(40),entries,prerequisites,functionalAcceptance:false,distributionAllowed:false,productionReady:false};
 writeFileSync(join(root,'repair-contract.json'),JSON.stringify(contract));
 const sentinel=join(root,'sibling-sentinel.txt');writeFileSync(sentinel,'untouched sibling');
 return {root,target,contract,sentinel};
}

function execute(f,{failure=0,processMode='none',accountMismatch=false,targetOverride=null}={}){
 const before=new Set(readdirSync(f.root));
 const returned=processMode==='live'?`[pscustomobject]@{ExecutablePath=${quote(join(f.target,'out/native/SidecarHost.exe'))}}`:processMode==='unknown'?'[pscustomobject]@{ExecutablePath=$null}':'@()';
 const source=`$ErrorActionPreference='Stop'\n$env:WB08_REPAIR_DIR=${quote(f.root)}\n${accountMismatch?`$env:LOCALAPPDATA=${quote(join(f.root,'wrong-account-local'))}`:''}\nfunction Get-CimInstance { param($ClassName,$Filter) return ${returned} }\n& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -TestInstallRoot ${quote(targetOverride??f.target)} -TestFailureAfterWrite ${failure}`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:Math.max(1,Math.min(30000,diagnosticDeadline-Date.now()))});
 assert.equal(result.error,undefined);
 const reports=readdirSync(f.root).filter(name=>!before.has(name)&&/^WB08-prompt-visibility-repair-[a-f0-9]{32}\.json$/.test(name));
 assert.equal(reports.length,1,`exit=${result.status}; no structured repair report; ${result.stderr}`);
 const report=JSON.parse(readFileSync(join(f.root,reports[0]),'utf8'));
 assert.doesNotMatch(JSON.stringify(report),/exception|message|stack|rawstderr|rawstdout/i);
 assert.equal(report.functionalAcceptance,false);assert.equal(report.distributionAllowed,false);assert.equal(report.productionReady,false);
 assert.equal(readFileSync(f.sentinel,'utf8'),'untouched sibling');
 writeFileSync(join(f.root,`test-summary-${report.runId}.json`),JSON.stringify({schemaVersion:1,synthetic:true,exitCode:result.status,code:report.code,stage:report.stage,writtenCount:report.counts.written,rollbackComplete:report.rollbackComplete,realProfileCreated:false,productExecuted:false}));
 return {result,report};
}
function originalState(f){for(const entry of f.contract.entries){assert.equal(digest(readFileSync(join(f.target,entry.path))),entry.old.sha256)}}

test('installer is present before exercising any mutable synthetic target',()=>{
 assert.equal(existsSync(script),true,'new eleven-file parsed-source installer has not been implemented');
});
test('synthetic apply replaces exactly eleven existing files and retains eleven verified backups',()=>{
 const f=fixture(),{result,report}=execute(f);
 assert.equal(result.status,0);assert.equal(report.code,'APPLIED');assert.equal(report.applied,true);assert.equal(report.counts.written,paths.length);assert.equal(report.counts.backedUp,paths.length);assert.equal(report.counts.staged,paths.length);assert.equal(report.counts.prerequisitesVerified,prerequisitePaths.length);
 for(const entry of f.contract.entries){assert.equal(digest(readFileSync(join(f.target,entry.path))),entry.next.sha256);assert.equal(digest(readFileSync(join(f.target,`.wb08-prompt-visibility-backup-${report.runId}`,'old',entry.path))),entry.old.sha256)}
 for(const row of f.contract.prerequisites)assert.equal(digest(readFileSync(join(f.target,row.path))),row.sha256);
});
test('all-eleven candidate state is idempotent without a new backup or write',()=>{
 const f=fixture(),first=execute(f),second=execute(f);
 assert.equal(first.result.status,0);assert.equal(second.result.status,0);assert.equal(second.report.code,'ALREADY_APPLIED');assert.equal(second.report.applied,true);
 assert.equal(second.report.counts.written,0);assert.equal(second.report.counts.backedUp,0);assert.equal(second.report.backupRetained,false);assert.equal(second.report.counts.verified,paths.length);
 assert.equal(readdirSync(f.target).filter(name=>name.startsWith('.wb08-prompt-visibility-backup-')).length,1);
});

test('nine identical application bytes preserve original, interrupted and fully applied state classification',()=>{
 function unchangedFixture(){
  const f=fixture();
  for(const entry of f.contract.entries)if(!['out/main/chunks/window-Bsmbn-rA.js','便携清单.json'].includes(entry.path)){
   entry.next={...entry.old};writeFileSync(join(f.root,'payload',entry.path),readFileSync(join(f.target,entry.path)));
  }
  writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));return f;
 }
 const f=unchangedFixture(),first=execute(f),second=execute(f);
 assert.equal(first.result.status,0);assert.equal(first.report.code,'APPLIED');
 assert.equal(second.result.status,0);assert.equal(second.report.code,'ALREADY_APPLIED');assert.equal(second.report.counts.written,0);
 const partial=unchangedFixture(),chunk='out/main/chunks/window-Bsmbn-rA.js';
 writeFileSync(join(partial.target,chunk),readFileSync(join(partial.root,'payload',chunk)));
 const interrupted=execute(partial);assert.equal(interrupted.result.status,1);assert.equal(interrupted.report.code,'STATE_MIXED');assert.equal(interrupted.report.counts.written,0);
});
test('one candidate mixed with four originals is rejected before backup or writes',()=>{
 const f=fixture();writeFileSync(join(f.target,paths[0]),readFileSync(join(f.root,'payload',paths[0])));
 const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'STATE_MIXED');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);
});
test('wrong original bytes and wrong payload SHA stop before all writes',()=>{
 for(const mode of ['old','next']){
  const f=fixture();if(mode==='old')writeFileSync(join(f.target,paths[0]),'corrupt original');else f.contract.entries[0].next.sha256='0'.repeat(64);
  writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));
  const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'HASH_MISMATCH');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);
 }
});
test('each missing or modified unchanged host prerequisite blocks original and already-applied states',()=>{
 for(let index=0;index<prerequisitePaths.length;index++){
  const f=fixture();if(index%2===0)unlinkSync(join(f.target,prerequisitePaths[index]));else writeFileSync(join(f.target,prerequisitePaths[index]),'wrong old inherited file');
  const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'PREREQUISITE_MISMATCH');assert.equal(report.counts.written,0);originalState(f);
 }
 const f=fixture();assert.equal(execute(f).result.status,0);writeFileSync(join(f.target,prerequisitePaths[2]),'missing correct stdio');
 const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'PREREQUISITE_MISMATCH');assert.equal(report.counts.written,0);
});
test('injected failure after each write restores all originals and keeps backup',()=>{
 try { for(let diagnosticTrial=0;diagnosticTrial<20&&Date.now()<diagnosticDeadline-1000;diagnosticTrial++){
  const failure=paths.length;
  const f=fixture(),{result,report}=execute(f,{failure});assert.equal(result.status,1);assert.equal(report.code,'TEST_FAILURE');assert.equal(report.applied,false);assert.equal(report.counts.backedUp,paths.length);assert.equal(report.counts.staged,paths.length);assert.equal(report.counts.written,failure);assert.equal(report.counts.rolledBack,failure);assert.equal(report.rollbackComplete,true);assert.equal(report.backupRetained,true);originalState(f);
  for(const entry of f.contract.entries)assert.equal(digest(readFileSync(join(f.target,`.wb08-prompt-visibility-backup-${report.runId}`,'old',entry.path))),entry.old.sha256);
  diagnosticTrialsCompleted++;
 } } finally {writeFileSync(join(helper,'diagnostic-v3-run-summary.json'),JSON.stringify({schemaVersion:1,maxTrials:20,maxElapsedMs:90000,completed:diagnosticTrialsCompleted,elapsedMs:Date.now()-diagnosticStarted,script:'apply-repair-diagnostic-v3.ps1',onlyUnexpectedErrorDiagnosticIO:true}),{flag:'wx'});}
});
test('real SID/ProfileList plus LocalAppData account mismatch blocks synthetic writes',()=>{
 const f=fixture(),{result,report}=execute(f,{accountMismatch:true});assert.equal(result.status,1);assert.equal(report.code,'ACCOUNT_SCOPE_MISMATCH');assert.equal(report.accountScopeVerified,false);assert.equal(report.counts.written,0);originalState(f);
});
test('real junction in target ancestor blocks before backup and does not touch sibling data',()=>{
 const f=fixture(),chunks=join(f.target,'out/main/chunks'),original=join(f.root,'chunks-original');renameSync(chunks,original);symlinkSync(original,chunks,'junction');
 try{const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'PATH_REPARSE');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0)}finally{assert.equal(lstatSync(chunks).isSymbolicLink(),true);unlinkSync(chunks);renameSync(original,chunks)}
});
test('live related process and unknown path stop without process termination',()=>{
 for(const processMode of ['live','unknown']){const f=fixture(),{result,report}=execute(f,{processMode});assert.equal(result.status,1);assert.equal(report.code,processMode==='live'?'PROCESS_LIVE':'PROCESS_UNVERIFIED');assert.equal(report.counts.written,0);originalState(f)}
});
test('incomplete, unsafe, null third-old, malformed types and open shapes are refused',()=>{
 for(const mode of ['missing','traversal','duplicate','null-old','schema','bytes','prerequisite-missing','top-extra','entry-extra','next-extra','prerequisite-extra','true-gate']){
  const f=fixture();if(mode==='missing')f.contract.entries.pop();else if(mode==='traversal')f.contract.entries[0].path='../private';else if(mode==='duplicate')f.contract.entries[1].path=f.contract.entries[0].path;else if(mode==='null-old')f.contract.entries[2].old=null;else if(mode==='schema')f.contract.schemaVersion=true;else if(mode==='bytes')f.contract.entries[0].next.bytes=true;else if(mode==='prerequisite-missing')f.contract.prerequisites.pop();else if(mode==='top-extra')f.contract.extra=true;else if(mode==='entry-extra')f.contract.entries[0].extra=true;else if(mode==='next-extra')f.contract.entries[0].next.extra=true;else if(mode==='prerequisite-extra')f.contract.prerequisites[0].extra=true;else f.contract.functionalAcceptance=true;
  writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'CONTRACT_INVALID');assert.equal(report.counts.written,0);
 }
});
test('normal contract pins eleven baseline files and the complete unchanged host prerequisites rather than trusting synthetic fingerprints',()=>{
 const f=fixture();
 const source=`$ErrorActionPreference='Stop'\n. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -DefinitionsOnly\n$contract=Get-Content -LiteralPath ${quote(join(f.root,'repair-contract.json'))} -Raw -Encoding UTF8|ConvertFrom-Json\n$contract.finalized=$true\n$base=Get-RepairBase\n$prerequisites=Get-RepairPrerequisiteBase\nforeach($entry in $contract.entries){$entry.old=[pscustomobject]$base[$entry.path]}\nforeach($entry in $contract.prerequisites){$entry.bytes=$prerequisites[$entry.path].bytes;$entry.sha256=$prerequisites[$entry.path].sha256}\nAssert-RepairContract $contract $false\n$contract.entries[0].old.sha256='${'0'.repeat(64)}'\ntry{Assert-RepairContract $contract $false;throw 'PIN_DID_NOT_REJECT'}catch{if($_.Exception.Message-cne'BASE_IDENTITY'){throw}}\n$contract.entries[0].old=[pscustomobject]$base[$contract.entries[0].path]\n$contract.prerequisites[2].sha256='${'0'.repeat(64)}'\ntry{Assert-RepairContract $contract $false;throw 'PIN_DID_NOT_REJECT'}catch{if($_.Exception.Message-cne'BASE_IDENTITY'){throw}}\nWrite-Output 'NORMAL_BASE_AND_PREREQUISITE_PINS_VERIFIED'`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/NORMAL_BASE_AND_PREREQUISITE_PINS_VERIFIED/);originalState(f);
});
test('script shares old repair mutex and UTF8 wrapper without kill or native operations',()=>{
 const text=readFileSync(script,'utf8'),cmd=readFileSync(join(helper,'apply-repair.cmd'));
 assert.doesNotMatch(text,/Stop-Process|taskkill|TerminateProcess|AppContainerProfile|Set-Acl|SetAccessControl/);
 assert.match(text,/Local\\WB08InheritedQuietRepair-/);assert.doesNotMatch(text,/Global\\CaseRedactor\.SidecarAcl/);assert.match(text,/File\]::Replace/);
 assert.ok([...cmd].every(byte=>byte<128));assert.doesNotMatch(cmd.toString('ascii'),/(?<!\r)\n/);assert.match(cmd.toString('ascii'),/-Raw -Encoding UTF8/);
 assert.match(cmd.toString('ascii'),/\$env:WB08_REPAIR_DIR/);assert.equal((cmd.toString('ascii').match(/powershell\.exe/g)||[]).length,1);
 assert.doesNotMatch(cmd.toString('ascii'),/start-portable|start-trace/);
});


test('each interrupted one-through-ten write prefix is refused before backup and writes',()=>{
 for(let count=1;count<paths.length;count++){
  const f=fixture();for(const entry of f.contract.entries.slice(0,count))writeFileSync(join(f.target,entry.path),readFileSync(join(f.root,'payload',entry.path)));
  const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'STATE_MIXED');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);
 }
});

test('the unchanged host prerequisite set is complete and excludes every replaced path',()=>{
 assert.ok(prerequisitePaths.length>50);assert.equal(new Set(prerequisitePaths).size,prerequisitePaths.length);
 for(const path of prerequisitePaths)assert.equal(paths.includes(path),false,path);
 for(const path of ['python-core/desensitizer_core/stdio_runtime.py','python-core/desensitizer_core/mineru_worker.py','references/runtime/python-3.12.10-embed-amd64.files.json','references/markitdown/runtime-lock.json','references/mineru/runtime-lock.json','python-core/desensitizer_core/publish/agent_index.py'])assert.ok(prerequisitePaths.includes(path),path);
});

test('synthetic scope cannot name a sibling or a non-owned target',()=>{
 const f=fixture(),{result,report}=execute(f,{targetOverride:f.root});
 assert.equal(result.status,1);assert.equal(report.code,'TEST_SCOPE');
 assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);originalState(f);
});

test('a reparse point in the payload is refused before backup and leaves target originals intact',()=>{
 const f=fixture(),directory=dirname(join(f.root,'payload',paths[0])),external=join(f.root,'owned-external-payload');
 renameSync(directory,external);symlinkSync(external,directory,'junction');
 try{const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'PATH_REPARSE');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);originalState(f)}
 finally{assert.equal(lstatSync(directory).isSymbolicLink(),true);unlinkSync(directory);renameSync(external,directory)}
});

test('a non-final candidate contract is unavailable to the normal T apply path',()=>{
 const f=fixture();
 const source=`$ErrorActionPreference='Stop'\n. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -DefinitionsOnly\n$contract=Get-Content -LiteralPath ${quote(join(f.root,'repair-contract.json'))} -Raw -Encoding UTF8|ConvertFrom-Json\ntry{Assert-RepairContract $contract $false;throw 'UNFINALIZED_ACCEPTED'}catch{if($_.Exception.Message-cne'CANDIDATE_NOT_FINAL'){throw}}\nWrite-Output 'UNFINALIZED_REFUSED'`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/UNFINALIZED_REFUSED/);originalState(f);
});
