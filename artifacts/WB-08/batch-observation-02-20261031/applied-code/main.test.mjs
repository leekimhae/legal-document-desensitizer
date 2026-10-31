import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLaunchEnv,parseArgs,assessCompletion} from './run.mjs';
import * as launcher from './run.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {assembleUiReceipt,collectPostchecks} from './main.mjs';
import * as driver from './main.mjs';
test('a suspended screenshot cannot block failure sealing and late image is ignored',async()=>{
 let release,pngCalls=0,timer;
 const capture=Promise.resolve().then(()=>driver.captureWindow({webContents:{capturePage(){return new Promise(resolve=>{release=resolve;});}}},10));
 const outcome=await Promise.race([capture.then(value=>({value}),error=>({error})),new Promise(resolve=>{timer=setTimeout(()=>resolve({unbounded:true}),250);})]);clearTimeout(timer);
 assert.equal(outcome.unbounded,undefined);assert.match(outcome.error?.message??'',/UI_CAPTURE_TIMEOUT/);
 release({toPNG(){pngCalls++;return Buffer.from('late');}});await new Promise(resolve=>setTimeout(resolve,20));assert.equal(pngCalls,0);
});
test('an on-time screenshot preserves its PNG bytes',async()=>{
 const bytes=Buffer.from('png');assert.equal(await driver.captureWindow({webContents:{async capturePage(){return {toPNG(){return bytes;}};}}},100),bytes);
});
test('launcher isolates all app/cache/compiler temp roots and rejects CLI guesses',()=>{
 const e=buildLaunchEnv({runRoot:'E:\\new\\observation-run'},{ELECTRON_RUN_AS_NODE:'1',ELECTRON_RENDERER_URL:'http://old',T011_SMOKE:'1',PATH:'retained'},'E:\\config.json','a'.repeat(64));
 assert.equal(e.ELECTRON_RUN_AS_NODE,undefined);assert.equal(e.ELECTRON_RENDERER_URL,undefined);assert.equal(e.T011_SMOKE,undefined);assert.equal(e.PATH,'retained');assert.ok(e.LOCALAPPDATA.endsWith('local'));assert.ok(e.APPDATA.endsWith('roaming'));assert.equal(e.TEMP,e.TMP);assert.ok(e.TEMP.includes('compiler-temp'));
 assert.throws(()=>parseArgs([]));assert.throws(()=>parseArgs(['--config','relative','--config-sha','a'.repeat(64)]));assert.throws(()=>parseArgs(['--profile','G']));
});
test('receipt uses passive raw UI replies and actual route request with import source hashes',()=>{
 const documents=['b','a','d','c'].map(materialId=>({materialId,name:materialId,sha256:'a'.repeat(64)}));
 const receipt=assembleUiReceipt({domMaterialIds:['b','a','d','c'],readyBeforeClick:true,clickCount:1},['b','a','d','c'],[
 {kind:'reply',action:'create',value:{ok:true,workspace:{workspaceId:'w'}}},
 {kind:'reply',action:'import-files',value:{ok:true,imports:{documents}}},
 {kind:'request',value:{action:'route-batch',workspaceId:'w',requestId:'batch',mode:'auto',materialIds:['b','a','d','c'],timeoutMs:840000}},
 {kind:'reply',action:'route-batch-status',value:{ok:true,parsingBatch:{batchId:'batch',workspaceId:'w',state:'completed',items:[]}}}
 ]);
 assert.equal(receipt.batchId,'batch');assert.equal(receipt.requestCount,1);assert.deepEqual(receipt.importedDocuments,documents);assert.deepEqual(receipt.submittedMaterialIds,['b','a','d','c']);assert.equal(receipt.terminalBatch.state,'completed');
});

test('postchecks preserve actual route source hash and detect leftover lease without fabricating cleanup pass',()=>{
 const root=mkdtempSync(join(process.cwd(),'.superpowers/sdd/2026-10-31-wb08-real-batch-observation/task-3-postcheck-')),workspaceId='00000000-0000-4000-8000-000000000001',routeJobId='00000000-0000-4000-8000-000000000002';
 const internal=join(root,'local','CaseRedactor','workspaces'),audit=join(internal,workspaceId,'04_审计与恢复'),routeDir=join(internal,workspaceId,'02_解析中间产物',routeJobId);mkdirSync(audit,{recursive:true});mkdirSync(routeDir,{recursive:true});mkdirSync(join(internal,'.sidecar-runtime'));mkdirSync(join(internal,'.mineru-runtime'));
 const route={workspaceId,routeJobId,sourceSha256:'a'.repeat(64)};writeFileSync(join(routeDir,'route.json'),JSON.stringify(route)+'\n');writeFileSync(join(audit,'.path-lease-remaining.json'),'{}');
 const result=collectPostchecks({runRoot:root},{workspaceId,terminalBatch:{items:[{route:{routeJobId}}]}});assert.equal(result.complete,true);assert.deepEqual(result.leaseNames,['.path-lease-remaining.json']);assert.equal(result.routeRecords[0].record.sourceSha256,'a'.repeat(64));assert.equal(Buffer.from(result.routeRecords[0].rawBase64,'base64').toString(),JSON.stringify(route)+'\n');assert.equal(result.cleanupPassed,undefined);
 assert.throws(()=>collectPostchecks({runRoot:root},{workspaceId:'../escape',terminalBatch:{items:[]}}));
});

function completionFixture({postchecksComplete=true,postchecksClaim=true,missingQuit=false,missingHash=false,corruptQuit=false,wrongHash=false,finalCaptureComplete=true,windowClosed=true,missingClose=false,wrongSource=false,postquit={}}={}){
 const runRoot=mkdtempSync(join(process.cwd(),'.superpowers/sdd/2026-10-31-wb08-real-batch-observation/task-3-completion-'));
 const configSha='a'.repeat(64),sourceCommit='7b59e84c4de3c500e41376752c944cc3a1739638';
 const workspaceId='00000000-0000-4000-8000-000000000001',internal=join(runRoot,'local','CaseRedactor','workspaces'),audit=join(internal,workspaceId,'04_审计与恢复'),ordinary=join(internal,'.sidecar-runtime'),mineru=join(internal,'.mineru-runtime');
 for(const path of [audit,ordinary,mineru])mkdirSync(path,{recursive:true});
 const ui=Buffer.from(JSON.stringify({workspaceId,terminalBatch:{items:[]}}));writeFileSync(join(runRoot,'ui-receipt.json'),ui,{flag:'wx'});
 const post=Buffer.from(JSON.stringify({complete:postchecksComplete,leaseNames:[],sidecarRuntime:{names:[]},mineruRuntime:{names:[]},audit:{names:[]},routeRecords:[]}));
 writeFileSync(join(runRoot,'postchecks.json'),post,{flag:'wx'});
 writeFileSync(join(runRoot,'result.json'),JSON.stringify({schemaVersion:1,scope:'WB08-BATCH-OBS-01',configSha,sourceCommit,finished:true,unsafeClosure:false,captureComplete:true,rawObserverComplete:true,postchecksComplete:postchecksClaim,faults:[],files:[{name:'postchecks.json',bytes:post.length,rawSha256:createHash('sha256').update(post).digest('hex')},{name:'ui-receipt.json',bytes:ui.length,rawSha256:createHash('sha256').update(ui).digest('hex')}]}),{flag:'wx'});
 const events=[{kind:'spawn',transportId:'native-1',role:'ordinary',pid:77}];if(!missingClose)events.push({kind:'host-close',transportId:'native-1',role:'ordinary',pid:77,packet:{exitCode:0,signal:null}});
 const quit=Buffer.from(corruptQuit?'{broken':JSON.stringify({schemaVersion:1,stage:'will-quit',configSha,sourceCommit:wrongSource?'other':sourceCommit,productWindowClosed:windowClosed,unsafeClosure:false,capture:{events,diagnostics:{complete:finalCaptureComplete,faults:{}}},ipc:[],registrations:[]}));
 if(!missingQuit)writeFileSync(join(runRoot,'at-product-quit.json'),quit,{flag:'wx'});
 if(!missingHash)writeFileSync(join(runRoot,'at-product-quit.sha256.json'),JSON.stringify({bytes:quit.length,rawSha256:wrongHash?'f'.repeat(64):createHash('sha256').update(quit).digest('hex')}),{flag:'wx'});
 const after=Buffer.from(JSON.stringify({schemaVersion:1,stage:'electron-closed',configSha:postquit.wrongConfig?'other':configSha,sourceCommit:postquit.wrongSource?'other':sourceCommit,workspaceId:postquit.wrongWorkspace?'00000000-0000-4000-8000-000000000002':workspaceId,runRoot,checks:{complete:!postquit.incomplete,sidecarRuntime:{path:ordinary,names:[]},mineruRuntime:{path:mineru,names:[]},audit:{path:audit,names:[]},leaseNames:[],routeRecords:[]}}));
 if(!postquit.missing)writeFileSync(join(runRoot,'postquit-checks.json'),postquit.corrupt?'{broken':after,{flag:'wx'});
 if(!postquit.missingPin)writeFileSync(join(runRoot,'postquit-checks.sha256.json'),JSON.stringify({bytes:after.length,rawSha256:postquit.wrongHash?'f'.repeat(64):createHash('sha256').update(after).digest('hex')}),{flag:'wx'});
 if(postquit.changedDirectory)writeFileSync(join(ordinary,'leftover.json'),'{}');
 if(postquit.unreadable)renameSync(audit,audit+'-moved');
 return {runRoot,configSha,sourceCommit,exitCode:0,signal:null,launchError:null,postflight:'[]',postflightError:null};
}
test('completion accepts complete bound postchecks and actual closed final capture',()=>{assert.equal(assessCompletion(completionFixture()).complete,true);});
for(const [name,patch] of [
 ['actual postchecks false',{postchecksComplete:false}],['postchecks claim false',{postchecksClaim:false}],
 ['missing final quit artifact',{missingQuit:true}],['missing final quit hash',{missingHash:true}],['corrupt final quit artifact',{corruptQuit:true}],
 ['changed quit raw hash',{wrongHash:true}],['incomplete final capture',{finalCaptureComplete:false}],['window not closed',{windowClosed:false}],
 ['missing native close',{missingClose:true}],['wrong quit source binding',{wrongSource:true}]
])test('completion refuses '+name,()=>{assert.equal(assessCompletion(completionFixture(patch)).complete,false);});
for(const [name,postquit] of [
 ['missing close-time directories snapshot',{missing:true}],['missing close-time pin',{missingPin:true}],['corrupt close-time snapshot',{corrupt:true}],['changed close-time hash',{wrongHash:true}],
 ['wrong close-time source',{wrongSource:true}],['wrong close-time config',{wrongConfig:true}],['wrong close-time workspace',{wrongWorkspace:true}],['incomplete close-time directories',{incomplete:true}],['directory changed after snapshot',{changedDirectory:true}],['current directory not readable',{unreadable:true}]
])test('completion refuses '+name,()=>{assert.equal(assessCompletion(completionFixture({postquit})).complete,false);});
test('postquit sealing retains leases and runtime leftovers without claiming cleanup',()=>{
 const input=completionFixture({postquit:{missing:true,missingPin:true}}),internal=join(input.runRoot,'local','CaseRedactor','workspaces'),audit=join(internal,'00000000-0000-4000-8000-000000000001','04_审计与恢复');
 writeFileSync(join(audit,'.path-lease-leftover.json'),'{}');writeFileSync(join(internal,'.sidecar-runtime','remaining-job.json'),'{}');
 launcher.sealPostquitChecks({runRoot:input.runRoot,sourceCommit:input.sourceCommit},input.configSha);
 const after=JSON.parse(readFileSync(join(input.runRoot,'postquit-checks.json')));assert.equal(after.stage,'electron-closed');assert.deepEqual(after.checks.leaseNames,['.path-lease-leftover.json']);assert.deepEqual(after.checks.sidecarRuntime.names,['remaining-job.json']);assert.equal(after.cleanupPassed,undefined);
 const completion=assessCompletion(input);assert.equal(completion.complete,true);assert.equal(completion.postquitResidualsPresent,true);assert.equal(completion.GPassed,false);assert.equal(completion.cleanupPassed,undefined);
 assert.throws(()=>launcher.sealPostquitChecks({runRoot:input.runRoot,sourceCommit:input.sourceCommit},input.configSha),/EEXIST/);
});
