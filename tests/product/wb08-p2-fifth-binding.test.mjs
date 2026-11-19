import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const directory=path.resolve('tools/wb08/p2-fifth');
const archivedTools=path.resolve('artifacts/WB-08/p2-fifth-20261117/p2-readiness-diag-20261117-05/tools');
const frozen=path.resolve('artifacts/WB-08/p2-readiness-20261117/p2-readiness-diag-20261117-03/tools');
const run='p2-readiness-diag-20261117-05';
const guestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-05`;
const outputRoot=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-05`;
const required=['config.json','diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs','recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'];
const flatNames=['paths.json','collector.ps1','probe.ps1','manifest.json','stage-meta.json','measurement.claim.json','result.json','result-meta.json','task.xml','cleanup.json'];
const expectedFlatPaths=flatNames.map(name=>String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-`+name);
async function api(){assert.ok(fs.existsSync(path.join(directory,'prepare.mjs')),'P2_FIFTH_PREPARE_NOT_IMPLEMENTED');return import(pathToFileURL(path.join(directory,'prepare.mjs')));}
test('fifth preserves current864 occurrences then freezes04 tool root and05 network prerequisite',async()=>{
 const fifth=await api(),fourth=await import(pathToFileURL(path.resolve('tools/wb08/p2-fourth/prepare.mjs')));
 assert.equal(fourth.protectedRoots.length,11);assert.equal(fifth.protectedRoots.length,13);
 assert.deepEqual(fifth.protectedRoots.slice(0,-2),fourth.protectedRoots);
 assert.equal(fifth.protectedRoots.at(-2),String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04`);
 assert.equal(fifth.protectedRoots.at(-1),String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifth-network-precheck-20261117-05`);
 assert.equal(fifth.protectedRoots.includes(String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-04`),false);
 assert.equal(fifth.required.length,14);assert.deepEqual(fifth.recorderDefaults,fourth.recorderDefaults);
});
function fixture(t){
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-p2-fifth-binding-'));
 t.after(()=>{const target=path.resolve(temporary);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('wb08-p2-fifth-binding-'));fs.rmSync(target,{recursive:true,force:true});});
 const dummy=path.join(temporary,'diagnose.ps1');fs.writeFileSync(dummy,"param([string]$Root)\nfunction Assert-Fixture {}\n");
 const config=JSON.parse(fs.readFileSync(path.join(frozen,'config.json'),'utf8'));Object.assign(config,{run,guestRoot,outputRoot,recorder:{pollMs:20,maxGapMs:100,maxCallMs:100,maxCaptureMs:1500,maxFrames:50,maxPins:32,maxRecords:200}});
 config.protection.additionalRoots.push(
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-03`,
  String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-03`,
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-third-network-precheck-20261117-03`,
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\source-availability-20261117-01`,
  String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-02`,
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourth-network-precheck-20261117-04`,
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04`,
  String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifth-network-precheck-20261117-05`,
 );
 config.protection.flatEvidenceFiles=expectedFlatPaths.map(path=>({path,bytes:1,sha256:'a'.repeat(64)}));
 const sources=required.filter(name=>name!=='config.json').map(name=>({name,source:name==='diagnose.ps1'?dummy:path.join(archivedTools,name)}));
 return {root:path.join(temporary,'tools'),config,sources,temporary};
}
test('ten flat evidence pins stay independent of the original866 ordered protection occurrences',async t=>{
 const m=await api(),f=fixture(t);assert.deepEqual(m.flatEvidencePaths,expectedFlatPaths);assert.doesNotThrow(()=>m.assertFlatEvidencePins(f.config.protection.flatEvidenceFiles));
 assert.equal(f.config.protection.directories.length+f.config.protection.files.length+f.config.installPins.length+f.config.protection.additionalRoots.length,866);
 assert.equal(f.config.protection.flatEvidenceFiles.length,10);assert.equal(f.config.protection.files.length,651);
});
for(const mutation of ['missing','count','order','path','bytes','sha','extra'])test('fifth flat evidence '+mutation+' rejects before closure creation',async t=>{
 const m=await api(),f=fixture(t),pins=f.config.protection.flatEvidenceFiles;
 if(mutation==='missing'){delete f.config.protection.flatEvidenceFiles;}else if(mutation==='count'){pins.pop();}else if(mutation==='order'){[pins[0],pins[1]]=[pins[1],pins[0]];}else if(mutation==='path'){pins[0].path=guestRoot;}else if(mutation==='bytes'){pins[0].bytes='1';}else if(mutation==='sha'){pins[0].sha256='A'.repeat(64);}else{pins[0].raw={secret:'PRIVATE'};}
 assert.throws(()=>m.writeDiagnostic(f),/P2_FLAT_EVIDENCE/u);assert.equal(fs.existsSync(f.root),false);
});

test('the fresh fifth closure pins all fourteen files and preserves frozen P1 and old protection pins',async t=>{
 const m=await api(),f=fixture(t),before=JSON.parse(fs.readFileSync(path.join(frozen,'config.json'),'utf8'));
 const report=m.writeDiagnostic(f),manifest=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));
 assert.equal(report.run,run);assert.equal(report.files,14);assert.equal(report.vmActions,0);assert.deepEqual(manifest.files.map(row=>row.name).sort(),[...required].sort());
 for(const row of manifest.files){const bytes=fs.readFileSync(path.join(f.root,row.name));assert.equal(row.bytes,bytes.length);assert.equal(row.sha256,m.digest(bytes));}
 const archivedManifest=JSON.parse(fs.readFileSync(path.join(archivedTools,'manifest.json'),'utf8'));
 for(const name of ['provider.ps1','query-pin.cs'])assert.equal(manifest.files.find(row=>row.name===name).sha256,archivedManifest.files.find(row=>row.name===name).sha256,name);
 assert.deepEqual(fs.readFileSync(path.join(f.root,'readiness.ps1')),fs.readFileSync(path.join(frozen,'readiness.ps1')));
 assert.deepEqual(f.config.installPins,before.installPins);assert.deepEqual(f.config.protection.directories,before.protection.directories);assert.deepEqual(f.config.protection.files,before.protection.files);assert.equal(f.config.protection.directories.length,197);assert.equal(f.config.protection.files.length,651);assert.equal(f.config.installPins.length,5);
});

for(const name of ['recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'])test('missing '+name+' prevents creation of a partial fifth closure',async t=>{
 const m=await api(),f=fixture(t);f.sources=f.sources.filter(row=>row.name!==name);assert.throws(()=>m.writeDiagnostic(f),/P2_CLOSURE_INCOMPLETE/u);assert.equal(fs.existsSync(f.root),false);
});

for(const mutation of ['run','guestRoot','outputRoot','budget'])test('fifth binding rejects '+mutation+' drift before any write',async t=>{
 const m=await api(),f=fixture(t);if(mutation==='budget'){f.config.budget.maxStarts=2;}else{f.config[mutation]=f.config[mutation].replace(/05$/u,'03');}assert.throws(()=>m.writeDiagnostic(f),/P2_SCOPE/u);assert.equal(fs.existsSync(f.root),false);
});

test('case-insensitive labels and existing roots cannot overwrite previous evidence',async t=>{
 const m=await api(),f=fixture(t);f.sources.push({...f.sources.find(row=>row.name==='runner.ps1'),name:'RUNNER.ps1'});assert.throws(()=>m.writeDiagnostic(f),/P2_LABEL_COLLISION/u);f.sources.pop();fs.mkdirSync(f.root);const marker=path.join(f.root,'keep.txt');fs.writeFileSync(marker,'prior evidence');assert.throws(()=>m.writeDiagnostic(f),/P2_ROOT_COLLISION/u);assert.equal(fs.readFileSync(marker,'utf8'),'prior evidence');
});

for(const mutation of ['recorder','recorderPoll','directories','files','installPins'])test('fifth scope rejects '+mutation+' weakening before creating output',async t=>{
 const m=await api(),f=fixture(t);if(mutation==='recorder'){delete f.config.recorder;}else if(mutation==='recorderPoll'){f.config.recorder.pollMs=100;}else if(mutation==='installPins'){f.config.installPins.pop();}else{f.config.protection[mutation].pop();}assert.throws(()=>m.writeDiagnostic(f),/P2_SCOPE/u);assert.equal(fs.existsSync(f.root),false);
});

test('a changed recorder pin and an unlisted file invalidate preflight',async t=>{
 const m=await api(),f=fixture(t);m.writeDiagnostic(f);const file=path.join(f.root,'provider.ps1'),before=fs.readFileSync(file);fs.appendFileSync(file,'\n# altered\n');assert.throws(()=>m.verifyClosure(f.root),/TOOL_SHA_DIFFERS/u);fs.writeFileSync(file,before);fs.writeFileSync(path.join(f.root,'unlisted.txt'),'x');assert.throws(()=>m.verifyClosure(f.root),/P2_UNLISTED_TOOL/u);
});

test('dispatch and cleanup bind the exact fifth identity without changing policy or privileges',async t=>{
 const m=await api(),f=fixture(t),task=m.taskCommand(f.config,'a'.repeat(64),'b'.repeat(64));assert.equal(task.taskName,'WB08-'+run.toUpperCase());assert.ok(task.bootstrap.includes(guestRoot));assert.equal(Buffer.from(task.argument.split(' -EncodedCommand ')[1],'base64').toString('utf16le'),task.bootstrap);assert.match(task.script,/-UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited/u);assert.ok(m.cleanupCommand(f.config,task).includes('task.xml'));assert.doesNotMatch(task.script+' '+task.bootstrap,/Bypass|Stop-Process|\.Kill\(/iu);
});

test('transport return inventory includes the recorder and actual-close receipts',async t=>{
 const m=await api(),f=fixture(t);assert.ok(m.returnNames.includes('recorder-report.json'));assert.ok(m.returnNames.includes('close-proof.json'));const rows=m.returnNames.map(name=>({name,exists:false}));assert.deepEqual(m.planCollection({kind:'WB08_P2_RETURN_INVENTORY',run,files:rows}).missing,m.returnNames);assert.throws(()=>m.planCollection({kind:'WB08_P2_RETURN_INVENTORY',run:run.replace(/05$/u,'03'),files:rows}),/P2_RETURN_INVENTORY/u);assert.equal(f.config.run,run);
});

test('new host modules parse without evaluating their driver entry points',async()=>{
 await api();for(const name of ['prepare.mjs','driver.mjs','transport.mjs']){const r=spawnSync(process.execPath,['--check',path.join(directory,name)],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,0,r.stderr+r.stdout);}
});

test('PS5.1 parses the generated bootstrap registration and normal task cleanup without executing them',async t=>{
 const m=await api(),f=fixture(t),task=m.taskCommand(f.config,'a'.repeat(64),'b'.repeat(64));
 const rows=[{name:'bootstrap',text:task.bootstrap},{name:'registration',text:task.script},{name:'cleanup',text:m.cleanupCommand(f.config,task)}];
 const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=([Text.UTF8Encoding]::new($false,$true)).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))|ConvertFrom-Json;$out=@(foreach($row in $rows){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors);[ordered]@{name=$row.name;errors=@($errors).Count}});[ordered]@{version=$PSVersionTable.PSVersion.ToString();rows=$out}|ConvertTo-Json -Depth 5`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{input:Buffer.from(JSON.stringify(rows),'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const report=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));assert.match(report.version,/^5\.1\./u);assert.deepEqual(report.rows,rows.map(({name})=>({name,errors:0})));
});

function closedResult(){
 const anchor={mainPid:72,startedUtc:'2026-11-17T00:00:00.0200000Z',role:'GUI',bindingStage:'WINDOW'};
 return {run,status:'DIAGNOSTIC_COMPLETED',starts:1,samples:1,error:null,laterErrors:[],recorder:{cleanup:{verified:true}},callerCleanup:{verified:true},close:{status:'CLOSED',forceUsed:false,normalCloseRequested:true,closeCalls:1,anchor,before:{mainPid:72,startedUtc:anchor.startedUtc},remainingChecked:true,remaining:[],error:null,remainingError:null,errors:[],exitProof:{checked:true,exited:true,exitUtc:'2026-11-17T00:00:01.0000000Z',pid:72,startedUtc:anchor.startedUtc,source:'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}}};
}

test('actual retained GUI exit and independent recorder/caller cleanup permit normal task removal',async()=>{
 const m=await api();assert.doesNotThrow(()=>m.assertCloseProof(closedResult()));
});

for(const field of ['recorder','callerCleanup','proof','pid','birth','source','exited','time'])test('task cleanup rejects unproven '+field+' even with an empty process snapshot',async()=>{
 const m=await api(),r=closedResult();
 if(field==='recorder'){r.recorder.cleanup.verified=false;}else if(field==='callerCleanup'){r.callerCleanup.verified=false;}else if(field==='proof'){r.close.exitProof=null;}else if(field==='pid'){r.close.exitProof.pid=73;}else if(field==='birth'){r.close.exitProof.startedUtc='2026-11-17T00:00:00.0100000Z';}else if(field==='source'){r.close.exitProof.source='SNAPSHOT_DISAPPEARED';}else if(field==='exited'){r.close.exitProof.exited=false;}else{r.close.exitProof.exitUtc='2026-11-16T00:00:00.0000000Z';}
 assert.throws(()=>m.assertCloseProof(r),/P2_CLOSE_NOT_PROVEN/u);
});

test('a zero-start explicit readiness refusal permits task cleanup without becoming a diagnostic success',async()=>{
 const m=await api(),r=closedResult();Object.assign(r,{status:'FAIL',starts:0,samples:0,error:{stage:'RECORDER_READY',code:'P2_RECORDER_NOT_READY'}});Object.assign(r.close,{status:'NOT_STARTED',normalCloseRequested:false,closeCalls:0,anchor:null,before:null,remainingChecked:false,remaining:null,exitProof:null});assert.doesNotThrow(()=>m.assertCloseProof(r));
 for(const [field,value] of [['starts',1],['samples',1],['status','DIAGNOSTIC_COMPLETED'],['error',null]]){const bad=structuredClone(r);bad[field]=value;assert.throws(()=>m.assertCloseProof(bad),/P2_CLOSE_NOT_PROVEN/u);}
});

test('task cleanup requires separately returned recorder and close receipts to match the embedded proofs',async()=>{
 const m=await api(),r=closedResult();assert.doesNotThrow(()=>m.assertCloseProof(r,{recorder:structuredClone(r.recorder),close:structuredClone(r.close)}));const recorder=structuredClone(r.recorder);recorder.cleanup.verified=false;assert.throws(()=>m.assertCloseProof(r,{recorder,close:r.close}),/P2_CLOSE_NOT_PROVEN/u);const close=structuredClone(r.close);close.exitProof.pid=99;assert.throws(()=>m.assertCloseProof(r,{recorder:r.recorder,close}),/P2_CLOSE_NOT_PROVEN/u);
});
