import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,existsSync,renameSync,symlinkSync,unlinkSync,lstatSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const helper=dirname(fileURLToPath(import.meta.url));
const script=join(helper,'apply-repair.ps1');
const paths=['python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/stdio_runtime.py','out/native/SidecarHost.exe','out/native/MineruHost.exe','便携清单.json'];
const digest=data=>createHash('sha256').update(data).digest('hex');
const quote=value=>`'${value.replaceAll("'","''")}'`;
function fixture(){
 const root=mkdtempSync(join(helper,'mock-apply-'));
 const target=join(root,`owned-target-${randomUUID().replaceAll('-','')}`);
 mkdirSync(target);
 const entries=paths.map((path,index)=>{
  const old=index===2?null:Buffer.from(`old-fixed-${index}`),next=Buffer.from(`candidate-fixed-${index}`);
  const targetFile=join(target,path),payloadFile=join(root,'payload',path);
  mkdirSync(dirname(targetFile),{recursive:true});mkdirSync(dirname(payloadFile),{recursive:true});
  if(old)writeFileSync(targetFile,old);writeFileSync(payloadFile,next);
  return {path,old:old?{bytes:old.length,sha256:digest(old)}:null,next:{bytes:next.length,sha256:digest(next)}};
 });
 const contract={schemaVersion:1,purpose:'WB08InheritedQuietRepair',baseZipSha256:'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9',productSourceCommit:'a'.repeat(40),entries};
 writeFileSync(join(root,'repair-contract.json'),JSON.stringify(contract));
 return {root,target,contract};
}
function execute(f,{failure=0,processMode='none',accountMismatch=false}={}){
 const returned=processMode==='live'?`[pscustomobject]@{ExecutablePath=${quote(join(f.target,'out/native/SidecarHost.exe'))}}`:processMode==='unknown'?'[pscustomobject]@{ExecutablePath=$null}':'@()';
 const source=`$ErrorActionPreference='Stop'\n$env:WB08_REPAIR_DIR=${quote(f.root)}\n${accountMismatch?`$env:LOCALAPPDATA=${quote(join(f.root,'wrong-account-local'))}`:''}\nfunction Get-CimInstance { param($ClassName,$Filter) return ${returned} }\n& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -TestInstallRoot ${quote(f.target)} -TestFailureAfterWrite ${failure}`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.error,undefined);
 const reports=readdirSync(f.root).filter(name=>/^WB08-repair-[a-f0-9]{32}\.json$/.test(name));
 assert.equal(reports.length,1,`exit=${result.status}; no structured repair report`);
 const report=JSON.parse(readFileSync(join(f.root,reports[0]),'utf8'));
 assert.doesNotMatch(JSON.stringify(report),/exception|message|stack|rawstderr|rawstdout/i);
 assert.equal(report.functionalAcceptance,false);assert.equal(report.distributionAllowed,false);assert.equal(report.productionReady,false);
 writeFileSync(join(f.root,'test-summary.json'),JSON.stringify({schemaVersion:1,synthetic:true,exitCode:result.status,code:report.code,stage:report.stage,writtenCount:report.counts.written,rollbackComplete:report.rollbackComplete,realProfileCreated:false,productExecuted:false}));
 return {result,report};
}
function originalState(f){for(const entry of f.contract.entries){const file=join(f.target,entry.path);if(entry.old){assert.equal(digest(readFileSync(file)),entry.old.sha256)}else{assert.equal(existsSync(file),false)}}}

test('synthetic success updates exactly six files and keeps verified five-file backup',()=>{
 const f=fixture(),{result,report}=execute(f);
 assert.equal(result.status,0);assert.equal(report.code,'APPLIED');assert.equal(report.applied,true);assert.equal(report.counts.written,6);assert.equal(report.counts.backedUp,5);
 for(const entry of f.contract.entries){assert.equal(digest(readFileSync(join(f.target,entry.path))),entry.next.sha256);if(entry.old)assert.equal(digest(readFileSync(join(f.target,`.wb08-repair-backup-${report.runId}`,'old',entry.path))),entry.old.sha256)}
});
test('wrong original SHA and wrong payload SHA both stop before writes',()=>{
 for(const mode of ['old','next']){const f=fixture();f.contract.entries[0][mode].sha256='0'.repeat(64);writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'HASH_MISMATCH');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);assert.equal(readFileSync(join(f.target,paths[0]),'utf8'),'old-fixed-0')}
});
test('pre-existing new module is refused even when bytes equal candidate',()=>{
 const f=fixture();writeFileSync(join(f.target,paths[2]),readFileSync(join(f.root,'payload',paths[2])));const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'NEW_MODULE_EXISTS');assert.equal(report.counts.written,0);
});
test('failure after each of six writes restores originals, removes new module and retains backup',()=>{
 for(let failure=1;failure<=6;failure++){const f=fixture(),{result,report}=execute(f,{failure});assert.equal(result.status,1);assert.equal(report.code,'TEST_FAILURE');assert.equal(report.applied,false);assert.equal(report.counts.written,failure);assert.equal(report.counts.rolledBack,failure);assert.equal(report.rollbackComplete,true);originalState(f);for(const entry of f.contract.entries){if(entry.old)assert.equal(digest(readFileSync(join(f.target,`.wb08-repair-backup-${report.runId}`,'old',entry.path))),entry.old.sha256)}}
});
test('wrong LocalAppData is rejected using the unchanged real SID/ProfileList gate',()=>{
 const f=fixture(),{result,report}=execute(f,{accountMismatch:true});assert.equal(result.status,1);assert.equal(report.code,'ACCOUNT_SCOPE_MISMATCH');assert.equal(report.accountScopeVerified,false);assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0);originalState(f);
});
test('junction in a target ancestor stops before backup or writes',()=>{
 const f=fixture(),native=join(f.target,'out/native'),original=join(f.root,'native-original');renameSync(native,original);symlinkSync(original,native,'junction');
 try{const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'PATH_REPARSE');assert.equal(report.counts.written,0);assert.equal(report.counts.backedUp,0)}finally{assert.equal(lstatSync(native).isSymbolicLink(),true);unlinkSync(native);renameSync(original,native)}
});
test('live related process and unknown executable path block with no kill or writes',()=>{
 for(const processMode of ['live','unknown']){const f=fixture(),{result,report}=execute(f,{processMode});assert.equal(result.status,1);assert.equal(report.code,processMode==='live'?'PROCESS_LIVE':'PROCESS_UNVERIFIED');assert.equal(report.counts.written,0);originalState(f)}
});
test('incomplete set and relative traversal contract are refused',()=>{
 for(const mode of ['missing','traversal']){const f=fixture();if(mode==='missing')f.contract.entries.pop();else f.contract.entries[0].path='../private';writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,'CONTRACT_INVALID');assert.equal(report.counts.written,0)}
});
test('boolean schema or byte counts and a directory in place of a file are refused',()=>{
 for(const mode of ['schema','bytes','directory']){const f=fixture();if(mode==='schema')f.contract.schemaVersion=true;else if(mode==='bytes')f.contract.entries[0].next.bytes=true;else{const file=join(f.target,paths[0]);unlinkSync(file);mkdirSync(file)}writeFileSync(join(f.root,'repair-contract.json'),JSON.stringify(f.contract));const {result,report}=execute(f);assert.equal(result.status,1);assert.equal(report.code,mode==='directory'?'FILE_MISSING':'CONTRACT_INVALID');assert.equal(report.counts.written,0)}
});
test('script contains no process kill, native profile operation or runtime replacement',()=>{
 const text=readFileSync(script,'utf8'),cmd=readFileSync(join(helper,'apply-repair.cmd'));
 assert.doesNotMatch(text,/Stop-Process|taskkill|TerminateProcess|AppContainerProfile|Set-Acl|SetAccessControl/);assert.match(text,/ACCOUNT_SCOPE_MISMATCH/);assert.match(text,/File\]::Replace/);
 assert.ok([...cmd].every(byte=>byte<128));assert.doesNotMatch(cmd.toString('ascii'),/(?<!\r)\n/);assert.match(cmd.toString('ascii'),/-Raw -Encoding UTF8/);
});
