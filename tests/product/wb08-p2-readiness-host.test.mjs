import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const moduleFile=path.resolve('tools/wb08/p2-readiness/prepare.mjs');
async function api(){assert.ok(fs.existsSync(moduleFile),'independent P2 host preparation is required');return import(pathToFileURL(moduleFile));}
function fixture(t){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-p2-host-'));t.after(()=>{const actual=fs.realpathSync(temp);assert.equal(path.dirname(actual).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.match(path.basename(actual),/^wb08-p2-host-/u);fs.rmSync(actual,{recursive:true,force:true});});
 const names=['diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs'];
 const sources=names.map(name=>{const source=path.join(temp,name);fs.writeFileSync(source,'// inert fixture '+name);return {name,source};});
 return {root:path.join(temp,'tools'),sources,config:{kind:'WB08_P2_READINESS_DIAGNOSTIC',run:'p2-readiness-diag-20261117-99',guestRoot:String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-99`,outputRoot:String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-99`,budget:{maxStarts:1,maxSamples:1}}};
}
test('P2 preparation pins an independent closed tool set without VM actions',async t=>{
 const {writeDiagnostic,verifyClosure}=await api(),f=fixture(t);writeDiagnostic(f);const report=verifyClosure(f.root);
 assert.equal(report.kind,'WB08_P2_HOST_PREFLIGHT');assert.equal(report.run,f.config.run);assert.equal(report.files,6);assert.equal(report.vmActions,0);
 assert.deepEqual(fs.readdirSync(f.root).sort(),['config.json','diagnose.ps1','driver.mjs','manifest.json','prepare.mjs','readiness.ps1','transport.mjs']);
});
test('missing guest helper is rejected before dispatch',async t=>{
 const {writeDiagnostic,verifyClosure}=await api(),f=fixture(t);writeDiagnostic(f);fs.unlinkSync(path.join(f.root,'readiness.ps1'));
 assert.throws(()=>verifyClosure(f.root),/MISSING_TOOL/u);
});
test('existing run directory is a collision and remains byte-for-byte unchanged',async t=>{
 const {writeDiagnostic}=await api(),f=fixture(t);writeDiagnostic(f);const before=fs.readFileSync(path.join(f.root,'manifest.json'));
 assert.throws(()=>writeDiagnostic(f),/P2_ROOT_COLLISION/u);assert.deepEqual(fs.readFileSync(path.join(f.root,'manifest.json')),before);
});
test('case-insensitive source labels cannot collide with config or manifest',async t=>{
 const {writeDiagnostic}=await api(),f=fixture(t);f.sources.push({...f.sources[0],name:'CONFIG.JSON'});
 assert.throws(()=>writeDiagnostic(f),/P2_LABEL_COLLISION/u);assert.equal(fs.existsSync(f.root),false);
});
test('altered and extra closure files are rejected',async t=>{
 const {writeDiagnostic,verifyClosure}=await api(),f=fixture(t);writeDiagnostic(f);fs.appendFileSync(path.join(f.root,'readiness.ps1'),'tamper');
 assert.throws(()=>verifyClosure(f.root),/TOOL_SHA_DIFFERS/u);fs.copyFileSync(f.sources[1].source,path.join(f.root,'readiness.ps1'));fs.writeFileSync(path.join(f.root,'extra.ps1'),'extra');
 assert.throws(()=>verifyClosure(f.root),/P2_UNLISTED_TOOL/u);
});
test('P2 cannot be rebound to R4 or increase its one-start one-sample budget',async t=>{
 const {writeDiagnostic}=await api();for(const change of [c=>{c.run='full18-20261117-01';},c=>{c.budget.maxStarts=2;},c=>{c.budget.maxSamples=2;}]){const f=fixture(t);change(f.config);assert.throws(()=>writeDiagnostic(f),/P2_SCOPE/u);assert.equal(fs.existsSync(f.root),false);}
});
test('host directory fingerprints detect changed old evidence and added members',async t=>{
 const {snapshotTrees}=await api(),f=fixture(t),old=path.join(path.dirname(f.root),'old');fs.mkdirSync(old);fs.writeFileSync(path.join(old,'original.json'),'original');
 const before=snapshotTrees([old]);fs.writeFileSync(path.join(old,'original.json'),'changed');assert.notDeepEqual(snapshotTrees([old]),before);
 fs.writeFileSync(path.join(old,'original.json'),'original');fs.writeFileSync(path.join(old,'added.json'),'new');assert.notDeepEqual(snapshotTrees([old]),before);
});
test('the sole task runs the pinned bootstrap as ordinary Xiaoli without Bypass',async t=>{
 const {taskCommand}=await api(),f=fixture(t);assert.equal(typeof taskCommand,'function');
 const command=taskCommand(f.config,'a'.repeat(64),'b'.repeat(64));
 assert.ok(Buffer.from(command.script,'utf16le').toString('base64').length<7000,'task registration must fit the broker command budget');
 assert.match(command.script,/P2_TASK_COLLISION/u);assert.match(command.script,/-LogonType Interactive -RunLevel Limited/u);assert.match(command.script,/DESKTOP-NTBK127\\小李/u);
 assert.match(command.bootstrap,/'a{64}'/u);assert.match(command.bootstrap,/'b{64}'/u);assert.match(command.bootstrap,/-Root/u);
 assert.doesNotMatch(command.script+' '+command.bootstrap,/Bypass|ExecutionPolicy|Stop-Process|\.Kill\(/iu);
 assert.equal((command.script.match(/Start-ScheduledTask/gu)??[]).length,1);
});
test('the frozen host entry resolves its entire local closure without connecting to the broker',async t=>{
 const {writeDiagnostic}=await api(),f=fixture(t);
 for(const name of ['driver.mjs','prepare.mjs','transport.mjs'])f.sources.find(row=>row.name===name).source=path.resolve('tools/wb08',name==='transport.mjs'?'r4-host':'p2-readiness',name);
 writeDiagnostic(f);const result=spawnSync(process.execPath,[path.join(f.root,'driver.mjs'),'preflight'],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).vmActions,0);
 assert.equal(fs.existsSync(path.join(path.dirname(f.root),'stage.claim.json')),false);
});
function provenClose(){
 return {error:{stage:'SAMPLE',code:'P2_MEASUREMENT_UNAVAILABLE'},laterErrors:[],close:{status:'CLOSED',forceUsed:false,normalCloseRequested:true,closeCalls:1,anchor:{role:'GUI',bindingStage:'WINDOW'},remainingChecked:true,remaining:[],error:null,remainingError:null,errors:[]}};
}
test('task cleanup requires a proven CLOSED state and a measured empty remainder',async()=>{
 const {assertCloseProof}=await api();assert.equal(typeof assertCloseProof,'function');
 for(const stage of [null,'ADMISSION','PROTECTION_BEFORE','START','WINDOW','SAMPLE']){const result=provenClose();result.error=stage===null?null:{stage,code:'P2_MEASUREMENT_UNAVAILABLE'};const original=structuredClone(result);assert.doesNotThrow(()=>assertCloseProof(result));assert.deepEqual(result,original,'cleanup proof must preserve the earlier diagnostic failure');}
 for(const change of [{status:'UNKNOWN'},{remaining:undefined},{remaining:[{pid:71}]},{forceUsed:true}]){const invalid=provenClose();Object.assign(invalid.close,change);assert.throws(()=>assertCloseProof(invalid),/P2_CLOSE_NOT_PROVEN/u);}
});
for(const stage of ['PROTECTION_AFTER','AFTER_RECEIPT','PIN_RELEASE','UNKNOWN'])test('task cleanup rejects a primary '+stage+' error despite an otherwise proven close',async()=>{
 const {assertCloseProof}=await api();const errors=stage==='UNKNOWN'?[{stage,code:'P2_OPERATION_UNAVAILABLE'},undefined,{}, {stage:null}]:[{stage,code:'P2_OLD_PROTECTION_CHANGED'}];
 for(const error of errors){const result=provenClose();result.error=error;assert.throws(()=>assertCloseProof(result),/P2_CLOSE_NOT_PROVEN/u);}
});
for(const [name,change] of [
 ['an uncompleted remaining-process check',{remainingChecked:false}],
 ['a null remaining array',{remaining:null}],
 ['a close error',{error:{stage:'CLOSE',code:'P2_OPERATION_UNAVAILABLE'}}],
 ['a remaining-read error',{remainingError:{stage:'CLOSE_REMAINING',code:'P2_OPERATION_UNAVAILABLE'}}],
 ['a null close-errors array',{errors:null}],
 ['a nonempty close-errors array',{errors:[{stage:'CLOSE',code:'P2_OPERATION_UNAVAILABLE'}]}],
 ['a refused normal-close request',{normalCloseRequested:false}],
 ['no normal-close call',{closeCalls:0}],
 ['multiple normal-close calls',{closeCalls:2}],
 ['a bootstrap anchor',{anchor:{role:'BOOTSTRAP',bindingStage:'WINDOW'}}],
 ['a process-only anchor',{anchor:{role:'GUI',bindingStage:'PROCESS'}}],
 ['a missing GUI anchor',{anchor:null}],
])test('task cleanup rejects CLOSED with '+name,async()=>{
 const {assertCloseProof}=await api(),result=provenClose();Object.assign(result.close,change);assert.throws(()=>assertCloseProof(result),/P2_CLOSE_NOT_PROVEN/u);
});
for(const [name,laterErrors] of [['null',null],['nonempty',[{stage:'PROTECTION_AFTER',code:'P2_OPERATION_UNAVAILABLE'}]]])test('task cleanup rejects a '+name+' final-errors array',async()=>{
 const {assertCloseProof}=await api(),result=provenClose();result.laterErrors=laterErrors;assert.throws(()=>assertCloseProof(result),/P2_CLOSE_NOT_PROVEN/u);
});
test('a missing sample never prevents collecting the measured after-check evidence',async()=>{
 const {planCollection}=await api();assert.equal(typeof planCollection,'function');
 const names=['result.json','before.json','early-anchor.json','anchor.json','sample.json','after.json','start.claim.json','sample.claim.json','start.stdout.txt','start.stderr.txt'];
 const inventory={kind:'WB08_P2_RETURN_INVENTORY',run:'p2-readiness-diag-20261117-01',files:names.map(name=>({name,exists:name==='after.json',...(name==='after.json'?{bytes:2,sha256:'a'.repeat(64)}:{})}))};
 const plan=planCollection(inventory);assert.deepEqual(plan.available.map(row=>row.name),['after.json']);assert.ok(plan.missing.includes('sample.json'));
});
test('collection verifies same bytes on repeat and rejects a different local receipt',async t=>{
 const {receivePinned}=await api();assert.equal(typeof receivePinned,'function');const f=fixture(t),file=path.join(path.dirname(f.root),'receipt.json'),directory=path.join(path.dirname(f.root),'received');fs.writeFileSync(file,'{}');
 const row={name:'result.json',exists:true,bytes:2,sha256:createHash('sha256').update('{}').digest('hex')};
 assert.equal(receivePinned({directory,file,row}),'COPIED');assert.equal(receivePinned({directory,file,row}),'VERIFIED_EXISTING');
 fs.writeFileSync(path.join(directory,row.name),'changed');assert.throws(()=>receivePinned({directory,file,row}),/P2_RECEIVED_COLLISION/u);assert.equal(fs.readFileSync(path.join(directory,row.name),'utf8'),'changed');
});
test('the cleanup command remains within the broker encoding limit and binds the exact task arguments',async t=>{
 const {taskCommand,cleanupCommand}=await api(),f=fixture(t);assert.equal(typeof cleanupCommand,'function');
 const task=taskCommand(f.config,'a'.repeat(64),'b'.repeat(64)),script=cleanupCommand(f.config,task);
 assert.ok(Buffer.from(script,'utf16le').toString('base64').length<7000);assert.ok(script.includes(createHash('sha256').update(task.argument).digest('hex')));
 assert.match(script,/P2_CLEANUP_BINDING/u);assert.match(script,/Unregister-ScheduledTask/u);assert.doesNotMatch(script,/Stop-Process|Start-Process|\.Kill\(/iu);
});
