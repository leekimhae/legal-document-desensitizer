import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const run='p2-readiness-diag-20261117-02';
const evidence=path.resolve('artifacts/WB-08/p2-readiness-20261117');
const base=path.join(evidence,run);
const networkBase=path.join(evidence,'p2-retry-network-precheck-20261117-02');
const account=String.raw`DESKTOP-NTBK127\小李`;
const exe=String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe`;
const read=(name,root=base)=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const offline=[{Name:'Ethernet0',Status:'Disconnected'}];

function assertOrdinary(context){
 assert.equal(context.identity,account);assert.equal(context.session,1);assert.equal(context.elevated,false);
 assert.match(context.psVersion,/^5\.1\./u);assert.equal(context.apartment,'STA');assert.equal(context.effectivePolicy,'Restricted');assert.equal(context.processPolicy,null);
 assert.deepEqual(context.scopes.map(row=>row.scope).sort(),['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy']);
 assert.ok(context.scopes.every(row=>row.policy==='Undefined'));
 for(const flag of ['-NoProfile','-NonInteractive','-STA','-WindowStyle Hidden','-EncodedCommand'])assert.ok(context.commandLine.includes(flag));
 assert.doesNotMatch(context.commandLine,/(?:-ExecutionPolicy|-ep)\s+Bypass/iu);
}

test('the retry readback proves ordinary offline context without a product start or sample',()=>{
 const n=read('readback-02/network-result.json',networkBase);
 assert.equal(n.kind,'WB08_P2_RETRY_NETWORK_PREREQUISITE');assert.equal(n.run,run);assert.equal(n.status,'P2_RETRY_OFFLINE_CONTEXT_PASS');
 assertOrdinary(n.context);assert.deepEqual(n.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.deepEqual(n.candidateProcesses,[]);
 assert.equal(n.productStarts,0);assert.equal(n.uiaSamples,0);assert.equal(n.networkChanged,false);assert.equal(n.error,null);
});

test('the collected originals retain their returned hashes and all three sample-stage files remain absent',()=>{
 const inventory=read('received/return-inventory-43ab0fab-da7f-453c-a398-bd4db945d720.json');
 assert.equal(inventory.kind,'WB08_P2_RETURN_INVENTORY');assert.equal(inventory.run,run);assert.equal(inventory.role,'TRANSPORT_METADATA_ONLY');
 assert.deepEqual(inventory.files.map(row=>row.name),['result.json','before.json','early-anchor.json','anchor.json','sample.json','after.json','start.claim.json','sample.claim.json','start.stdout.txt','start.stderr.txt']);
 for(const row of inventory.files){
  const file=path.join(base,'received',row.name);assert.equal(fs.existsSync(file),row.exists,row.name);
  if(row.exists){const bytes=fs.readFileSync(file);assert.equal(bytes.length,row.bytes,row.name);assert.equal(sha(bytes),row.sha256,row.name);}
 }
 const absent=['anchor.json','sample.json','sample.claim.json'];
 assert.deepEqual(inventory.files.filter(row=>!row.exists).map(row=>row.name),absent);
 const collection=read('collection-9a1281aa-7ddc-4791-a48b-2a356ed32774.json');
 assert.equal(collection.status,'P2_FETCHED_EXISTING_ORIGINALS');assert.equal(collection.run,run);assert.equal(collection.files,7);assert.deepEqual(collection.missing,absent);
 assert.equal(sha(fs.readFileSync(path.join(base,'received/result.json'))),'b64b216aeb4ef67ece44f60e81fa124676290c47deab36a26cf760a8614d9a70');
 for(const name of ['start.stdout.txt','start.stderr.txt'])assert.equal(fs.statSync(path.join(base,'received',name)).size,0);
});

test('the original WINDOW failure stays one start and zero samples with its six unclosed descendants',()=>{
 const r=read('received/result.json'),early=read('received/early-anchor.json');
 assert.equal(r.kind,'WB08_P2_READINESS_DIAGNOSTIC_RESULT');assert.equal(r.run,run);assert.equal(r.status,'FAIL');
 assert.equal(r.maxStarts,1);assert.equal(r.starts,1);assert.equal(r.maxSamples,1);assert.equal(r.samples,0);assert.equal(r.verdict,null);
 assert.deepEqual(r.error,{stage:'WINDOW',code:'P2_OPERATION_UNAVAILABLE',type:'Microsoft.PowerShell.Commands.ProcessCommandException',hresult:-2146233087});
 assert.deepEqual(r.anchor,early);assert.equal(early.mainPid,9924);assert.equal(early.parentPid,10464);assert.equal(early.launcherPid,10464);
 assert.equal(early.startedUtc,'2026-11-17T03:37:50.2046744Z');assert.equal(early.exe,exe);assert.equal(early.account,account);assert.equal(early.session,1);
 assert.equal(early.handle,0);assert.equal(early.appName,'');assert.equal(early.bindingStage,'PROCESS');assert.equal(early.run,run);
 assert.equal(early.entry,String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\start-portable.cmd`);assert.equal(early.parameters,'/d /c start-portable.cmd');
 assert.equal(early.expectedApplicationName,'法律文书脱敏助手');
 const c=r.close;assert.equal(c.status,'ALREADY_EXITED');assert.equal(c.normalCloseRequested,false);assert.equal(c.closeCalls,0);assert.equal(c.forceUsed,false);
 assert.deepEqual(c.anchor,early);assert.equal(c.before,null);assert.equal(c.remainingChecked,true);assert.equal(c.remainingError,null);
 assert.deepEqual(c.remaining.map(row=>[row.ProcessId,row.ParentProcessId,row.Name]),[[10204,9924,'electron.exe'],[10312,10204,'electron.exe'],[3832,10204,'electron.exe'],[11088,10204,'electron.exe'],[8940,10204,'PathBroker.exe'],[7932,10204,'PathBroker.exe']]);
 for(const row of c.remaining)assert.equal(row.ExecutablePath,row.Name==='electron.exe'?exe:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\out\native\PathBroker.exe`);
 assert.deepEqual(c.error,{stage:'CLOSE',code:'P2_NORMAL_CLOSE_INCOMPLETE',type:null,hresult:null});assert.deepEqual(r.laterErrors,[c.error]);
 for(const key of ['forceUsed','caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady'])assert.equal(r[key],false,key);
});

test('independent closeout proves one normal GUI close without rewriting the original failure or sampling',()=>{
 const r=read('received/result.json'),c=read('owned-closeout/owned-closeout.json');
 assert.equal(c.kind,'WB08_P2_OWNED_DESCENDANT_CLOSEOUT');assert.equal(c.run,run);assert.equal(c.status,'OWNED_PROCESS_CLOSED_OLD_PROTECTION_VERIFIED');
 assertOrdinary(c.context);assert.deepEqual(c.network,offline);assert.deepEqual(c.networkAfter,offline);assert.deepEqual(c.originalAnchor,r.anchor);
 assert.deepEqual(c.actualWindowAnchor,{mainPid:10204,startedUtc:'2026-11-17T03:37:50.9851820Z',session:1,exe,account,handle:328550,appName:'卷宗工作台',parentPid:9924});
 assert.notEqual(c.actualWindowAnchor.mainPid,r.anchor.mainPid);assert.ok(Date.parse(c.actualWindowAnchor.startedUtc)>Date.parse(r.anchor.startedUtc));
 assert.ok(Date.parse(c.actualWindowAnchor.startedUtc)<Date.parse(r.utc));
 const originalGui=r.close.remaining.find(row=>row.ProcessId===c.actualWindowAnchor.mainPid);assert.ok(originalGui);
 assert.equal(originalGui.ParentProcessId,r.anchor.mainPid);assert.equal(originalGui.ExecutablePath,c.actualWindowAnchor.exe);
 assert.deepEqual(c.close.anchor,c.actualWindowAnchor);assert.deepEqual(c.close.before,c.actualWindowAnchor);
 assert.equal(c.close.status,'CLOSED');assert.equal(c.close.normalCloseRequested,true);assert.equal(c.close.closeCalls,1);assert.equal(c.close.forceUsed,false);
 assert.equal(c.close.remainingChecked,true);assert.deepEqual(c.close.remaining,[]);assert.equal(c.close.error,null);assert.equal(c.close.remainingError,null);
 assert.deepEqual(c.remaining,[]);assert.equal(c.error,null);assert.deepEqual(c.additionalErrors,[]);assert.equal(c.newProductStarts,0);assert.equal(c.uiaSamples,0);assert.equal(c.forceUsed,false);
 assert.equal(r.status,'FAIL');assert.equal(r.close.status,'ALREADY_EXITED');assert.equal(r.close.remaining.length,6);
});

test('ordinary before, failed-run after and independent closeout preserve exactly the same protected metadata',()=>{
 const before=read('received/before.json'),after=read('received/after.json'),c=read('owned-closeout/owned-closeout.json');
 assert.equal(before.run,run);assert.equal(after.run,run);assertOrdinary(before.context);assertOrdinary(after.context);
 assert.deepEqual(before.network,offline);assert.deepEqual(after.network,offline);assert.equal(after.protectionUnchanged,true);assert.equal(c.protectionVerified,true);
 assert.deepEqual(after.protection,before.protection);assert.deepEqual(c.protection,before.protection);
 assert.equal(before.protection.directories.length,197);assert.equal(before.protection.files.length,651);assert.equal(before.protection.installPins.length,5);
 const config=read('tools/config.json');assert.deepEqual(before.protection.installPins,config.installPins);
 assert.deepEqual(before.protection.additionalRoots.map(row=>row.root),config.protection.additionalRoots);
 assert.deepEqual(before.protection.additionalRoots.map(row=>[row.directories.length,row.files.length]),[[7,103],[3,0],[1,17]]);
 assert.equal(after.output.root,config.outputRoot);assert.equal(after.output.directories.length,1);assert.deepEqual(after.output.files,[]);
 assert.deepEqual(read('received/result.json').protection,{beforeVerified:true,afterVerified:true,oldDirectories:197,oldFiles:651,additionalRoots:3});
});

test('host preservation reports the same digest for 506 directories, 6741 files and three additional files',()=>{
 const before=read('host-before.json'),after=read('host-after.json');
 assert.equal(before.kind,'WB08_P2_OLD_HOST_FINGERPRINTS');assert.equal(after.kind,'WB08_P2_RETRY_HOST_PRESERVATION_AFTER');assert.equal(after.unchanged,true);
 assert.equal(before.directories.length,506);assert.equal(before.files.length,6741);assert.equal(before.extraFiles.length,3);
 assert.equal(after.directories,before.directories.length);assert.equal(after.files,before.files.length);assert.equal(after.extraFiles,before.extraFiles.length);
 assert.equal(after.beforeSha256,sha(Buffer.from(JSON.stringify(before))));assert.equal(after.afterSha256,after.beforeSha256);
 assert.equal(after.beforeSha256,'3700c0ec84b108b6931fd0533dee93dcae62a26123309c408193f286412d79e7');
});

test('all four owned tasks were removed and the exact saved XML bytes match their cleanup hashes',()=>{
 const names=[];
 for(const [relative,expected] of [['','WB08-P2-NETWORK-PRECHECK-20261117-02'],['readback-02','WB08-P2-NETWORK-READBACK-20261117-02']]){
  const root=path.join(networkBase,relative),c=read('cleanup.json',root);names.push(c.task);assert.equal(c.task,expected);assert.equal(c.remaining,false);
  assert.equal(c.forceUsed,false);assert.equal(c.productStarts,0);assert.equal(c.uiaSamples,0);assert.equal(sha(fs.readFileSync(path.join(root,'task.xml'))),c.xmlSha256);
 }
 const cleanup=read('owned-closeout/owned-task-cleanup.json');assert.equal(cleanup.kind,'P2_OWNED_TASK_CLEANUP');
 assert.equal(cleanup.newProductStarts,0);assert.equal(cleanup.uiaSamples,0);assert.equal(cleanup.forceUsed,false);
 assert.deepEqual(cleanup.tasks.map(row=>[row.name,row.xml]),[['WB08-P2-READINESS-DIAG-20261117-02','task-diag.xml'],['WB08-P2-OWNED-CLOSEOUT-20261117-02','task-owned-closeout.xml']]);
 for(const row of cleanup.tasks){names.push(row.name);assert.equal(row.remaining,false);assert.equal(sha(fs.readFileSync(path.join(base,'owned-closeout',row.xml))),row.xmlSha256);}
 assert.equal(names.length,4);assert.equal(new Set(names).size,4);
});

test('the handoff summary keeps original failure, later closeout and the unknown R17 cause separate',()=>{
 const summary=read('result-summary.json'),n=read('readback-02/network-result.json',networkBase),r=read('received/result.json'),c=read('owned-closeout/owned-closeout.json');
 assert.equal(summary.kind,'WB08_P2_RETRY_HANDOFF_RESULT');assert.equal(summary.run,run);assert.equal(summary.status,'WINDOW_BINDING_FAILED_NO_UIA_SAMPLE');assert.equal(summary.diagnosticAcceptance,'NOT_MET');
 assert.equal(summary.networkPrerequisite.status,n.status);assert.deepEqual(summary.networkPrerequisite.context,n.context);assert.deepEqual(summary.networkPrerequisite.network,n.network);
 assert.equal(summary.networkPrerequisite.agentChangedGuestNetworkConfiguration,n.networkChanged);
 assert.deepEqual(summary.budget,{maxProductStarts:r.maxStarts,productStarts:r.starts,maxUiaSamples:r.maxSamples,uiaSamples:r.samples});
 assert.deepEqual(summary.originalDiagnostic,Object.fromEntries(['status','error','anchor','verdict','close','protection'].map(key=>[key,r[key]])));
 for(const key of ['actualWindowAnchor','close','remaining','protectionVerified','networkAfter','forceUsed'])assert.deepEqual(summary.finalCloseout[key],c[key],key);
 assert.equal(summary.finalCloseout.oldDirectories,c.protection.directories.length);assert.equal(summary.finalCloseout.oldFiles,c.protection.files.length);assert.equal(summary.finalCloseout.installPins,c.protection.installPins.length);
 assert.deepEqual(summary.finalCloseout.additionalRoots,c.protection.additionalRoots.map(row=>({root:row.root,directories:row.directories.length,files:row.files.length})));
 assert.deepEqual(summary.finalCloseout.temporaryTasksRemaining,[]);assert.deepEqual(summary.hostPreservation,read('host-after.json'));
 assert.equal(summary.r17BadNodeRootCause,'UNKNOWN_NOT_SAMPLED');assert.equal(summary.treeDiagnostics,null);assert.equal(summary.fieldCandidates,null);
 for(const key of ['fullR4Executed','round18Started','p3Started','nextStageAllowedWithoutApproval'])assert.equal(summary[key],false,key);
});
