import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const run='p2-readiness-diag-20261117-03';
const evidence=path.resolve('artifacts/WB-08/p2-readiness-20261117');
const base=path.join(evidence,run),networkBase=path.join(evidence,'p2-third-network-precheck-20261117-03');
const account=String.raw`DESKTOP-NTBK127\小李`;
const exe=String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe`;
const offline=[{Name:'Ethernet0',Status:'Disconnected'}];
const read=(name,root=base)=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function assertOrdinary(context){
 assert.equal(context.identity,account);assert.equal(context.session,1);assert.equal(context.elevated,false);
 assert.match(context.psVersion,/^5\.1\./u);assert.equal(context.apartment,'STA');assert.equal(context.effectivePolicy,'Restricted');assert.equal(context.processPolicy,null);
 assert.deepEqual(context.scopes.map(row=>row.scope).sort(),['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy']);
 assert.ok(context.scopes.every(row=>row.policy==='Undefined'));
 for(const flag of ['-NoProfile','-NonInteractive','-STA','-WindowStyle Hidden','-EncodedCommand'])assert.ok(context.commandLine.includes(flag));
 assert.doesNotMatch(context.commandLine,/(?:-ExecutionPolicy|-ep)\s+Bypass/iu);
}

test('the third prerequisite records user-confirmed cable isolation and ordinary offline context without changing guest networking',()=>{
 const n=read('network-result.json',networkBase),cable=read('vmware-cable-confirmation.json',networkBase);
 assert.equal(n.kind,'WB08_P2_THIRD_NETWORK_PREREQUISITE');assert.equal(n.run,run);assert.equal(n.status,'P2_THIRD_OFFLINE_CONTEXT_PASS');
 assertOrdinary(n.context);assert.deepEqual(n.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.deepEqual(n.candidateProcesses,[]);
 assert.equal(n.productStarts,0);assert.equal(n.uiaSamples,0);assert.equal(n.networkChanged,false);assert.equal(n.error,null);
 assert.equal(n.diagnosticGuestRootExists,false);assert.equal(n.outputRootExists,false);
 assert.equal(cable.userConfirmedDisconnected,true);assert.equal(cable.hypervisorSwitchEvidence,'USER_CONFIRMED');
 assert.match(cable.automatedMenuReadback,/^UNAVAILABLE/u);assert.deepEqual(cable.guestOrdinaryNetwork,n.network);
 assert.equal(cable.agentNetworkConfigurationChanges,0);assert.equal(cable.productStarts,0);assert.equal(cable.uiaSamples,0);
});

test('the six returned originals match their inventory hashes and all four early-anchor or sample-stage files remain missing',()=>{
 const inventory=read('received/return-inventory-d3cda3b9-c69c-47bc-b280-42b0ba46d089.json');
 assert.equal(inventory.kind,'WB08_P2_RETURN_INVENTORY');assert.equal(inventory.run,run);assert.equal(inventory.role,'TRANSPORT_METADATA_ONLY');
 assert.deepEqual(inventory.files.map(row=>row.name),['result.json','before.json','early-anchor.json','anchor.json','sample.json','after.json','start.claim.json','sample.claim.json','start.stdout.txt','start.stderr.txt']);
 for(const row of inventory.files){
  const file=path.join(base,'received',row.name);assert.equal(fs.existsSync(file),row.exists,row.name);
  if(row.exists){const bytes=fs.readFileSync(file);assert.equal(bytes.length,row.bytes,row.name);assert.equal(sha(bytes),row.sha256,row.name);}
 }
 const missing=['early-anchor.json','anchor.json','sample.json','sample.claim.json'];
 assert.deepEqual(inventory.files.filter(row=>!row.exists).map(row=>row.name),missing);
 const collection=read('collection-de99b7b0-ffff-4559-b6ba-28b5e37a7fb4.json');
 assert.equal(collection.status,'P2_FETCHED_EXISTING_ORIGINALS');assert.equal(collection.run,run);assert.equal(collection.files,6);assert.deepEqual(collection.missing,missing);
 assert.equal(sha(fs.readFileSync(path.join(base,'received/result.json'))),'df9cf2ee8d6880231c92c5e92a5f6c6243c0d636f9202920476521d288d296f3');
 const start=read('received/start.claim.json');assert.equal(start.run,run);assert.equal(start.maxStarts,1);assert.equal(start.maxSamples,1);
 for(const name of ['start.stdout.txt','start.stderr.txt'])assert.equal(fs.statSync(path.join(base,'received',name)).size,0);
});

test('the original parent-unproven WINDOW failure remains one start and zero samples with its original five-process remainder',()=>{
 const r=read('received/result.json');
 assert.equal(r.kind,'WB08_P2_READINESS_DIAGNOSTIC_RESULT');assert.equal(r.run,run);assert.equal(r.status,'FAIL');
 assert.equal(r.maxStarts,1);assert.equal(r.starts,1);assert.equal(r.maxSamples,1);assert.equal(r.samples,0);assert.equal(r.anchor,null);assert.equal(r.verdict,null);
 assert.deepEqual(r.error,{stage:'WINDOW',code:'P2_LINEAGE_PARENT_UNPROVEN',type:'System.Management.Automation.RuntimeException',hresult:-2146233087});
 assert.equal(Array.isArray(r.launchLineage),false,'preserve the original singleton-object JSON shape');
 assert.equal(r.launchLineage.mainPid,4252);assert.equal(r.launchLineage.parentPid,1380);assert.equal(r.launchLineage.startedUtc,'2026-11-17T05:52:09.1783879Z');
 assert.equal(r.launchLineage.role,'CMD');assert.equal(r.launchLineage.argumentKind,'START_PORTABLE');assert.equal(r.launchLineage.account,account);assert.equal(r.launchLineage.session,1);
 assert.equal(r.launchLineage.exe,String.raw`C:\WINDOWS\System32\cmd.exe`);assert.equal(r.launchLineage.pinRetained,true);
 const close=r.close;assert.equal(close.status,'UNKNOWN');assert.equal(close.normalCloseRequested,false);assert.equal(close.closeCalls,0);assert.equal(close.forceUsed,false);
 assert.equal(close.anchor,null);assert.equal(close.before,null);assert.equal(close.remainingChecked,true);assert.equal(close.remainingError,null);
 assert.deepEqual(close.remaining.map(row=>[row.ProcessId,row.ParentProcessId,row.Name]),[[7448,1460,'electron.exe'],[10840,7448,'electron.exe'],[10284,7448,'electron.exe'],[9060,7448,'electron.exe'],[5632,7448,'PathBroker.exe']]);
 for(const row of close.remaining)assert.equal(row.ExecutablePath,row.Name==='electron.exe'?exe:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\out\native\PathBroker.exe`);
 assert.equal(close.error.stage,'CLOSE');assert.equal(close.error.code,'P2_CLOSE_GUI_ANCHOR_REQUIRED');assert.deepEqual(close.errors,[close.error]);assert.deepEqual(r.laterErrors,[close.error]);
 for(const key of ['forceUsed','caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady'])assert.equal(r[key],false,key);
});

test('manual normal-close confirmation refers to the observed GUI without upgrading its unproved parent chain or the automatic close result',()=>{
 const r=read('received/result.json'),identity=read('manual-closeout/identity.json'),confirmation=read('manual-closeout/user-normal-close-confirmation.json');
 assert.equal(identity.kind,'WB08_P2_MANUAL_CLOSE_IDENTITY');assert.equal(identity.run,run);assertOrdinary(identity.context);assert.deepEqual(identity.network,offline);
 assert.deepEqual(identity.identity,{mainPid:7448,startedUtc:'2026-11-17T05:52:09.3130169Z',session:1,exe,account,handle:524308,appName:'卷宗工作台',parentPid:1460});
 assert.equal(identity.parentChainProven,false);assert.equal(identity.automaticCloseCalls,0);assert.equal(identity.newProductStarts,0);assert.equal(identity.uiaSamples,0);assert.equal(identity.forceUsed,false);
 const originalGui=r.close.remaining.find(row=>row.ProcessId===identity.identity.mainPid);assert.ok(originalGui);
 assert.equal(originalGui.ParentProcessId,identity.identity.parentPid);assert.equal(originalGui.ExecutablePath,identity.identity.exe);
 assert.ok(Date.parse(identity.identity.startedUtc)>Date.parse(r.launchLineage.startedUtc));assert.ok(Date.parse(identity.identity.startedUtc)<Date.parse(r.utc));
 assert.notEqual(identity.identity.parentPid,r.launchLineage.mainPid);
 assert.equal(confirmation.kind,'WB08_P2_USER_NORMAL_CLOSE_CONFIRMATION');assert.equal(confirmation.run,run);assert.equal(confirmation.userReply,'已正常关闭');assert.equal(confirmation.manualNormalCloseReported,true);
 assert.deepEqual(confirmation.identity,{mainPid:7448,startedUtc:'2026-11-17T05:52:09.3130169Z'});
 assert.equal(confirmation.automaticCloseCalls,0);assert.equal(confirmation.forceUsed,false);assert.equal(confirmation.newProductStarts,0);assert.equal(confirmation.uiaSamples,0);
 assert.equal(r.status,'FAIL');assert.equal(r.close.status,'UNKNOWN');assert.equal(r.close.closeCalls,0);assert.equal(r.close.remaining.length,5);
});

test('the read-only manual monitor observes exit zero and a measured empty remainder without claiming an automatic GUI close',()=>{
 const identity=read('manual-closeout/identity.json'),c=read('manual-closeout/closeout.json');
 assert.equal(c.kind,'WB08_P2_MANUAL_CLOSEOUT_MONITOR');assert.equal(c.run,run);assert.equal(c.status,'MANUAL_GUI_EXIT_OBSERVED_OLD_PROTECTION_VERIFIED');assert.equal(c.purpose,'NORMAL_CLOSEOUT_ONLY_NO_UIA');
 assert.deepEqual(c.identity,identity.identity);assert.equal(c.parentChainProven,false);assert.equal(c.automaticCloseCalls,0);
 assert.equal(c.manualExitObserved,true);assert.equal(c.exitCode,0);assert.equal(c.remainingChecked,true);assert.deepEqual(c.remaining,[]);
 assert.equal(c.error,null);assert.deepEqual(c.additionalErrors,[]);assert.equal(c.newProductStarts,0);assert.equal(c.uiaSamples,0);assert.equal(c.forceUsed,false);
 assertOrdinary(c.context);assertOrdinary(c.contextAfter);assert.deepEqual(c.network,offline);assert.deepEqual(c.networkAfter,offline);
 assert.equal(Object.hasOwn(c,'close'),false,'manual monitor evidence is not a replacement automatic CLOSED receipt');
});

test('ordinary before and after observations and the manual monitor preserve the same 197 directories, 651 files, five install pins and five roots',()=>{
 const before=read('received/before.json'),after=read('received/after.json'),manual=read('manual-closeout/closeout.json'),config=read('tools/config.json');
 assert.equal(before.run,run);assert.equal(after.run,run);assertOrdinary(before.context);assertOrdinary(after.context);assert.deepEqual(before.network,offline);assert.deepEqual(after.network,offline);
 assert.equal(after.protectionUnchanged,true);assert.equal(manual.protectionVerified,true);assert.deepEqual(after.protection,before.protection);assert.deepEqual(manual.protection,before.protection);
 assert.equal(before.protection.directories.length,197);assert.equal(before.protection.files.length,651);assert.equal(before.protection.installPins.length,5);assert.deepEqual(before.protection.installPins,config.installPins);
 assert.deepEqual(before.protection.additionalRoots.map(row=>row.root),config.protection.additionalRoots);assert.equal(before.protection.additionalRoots.length,5);
 assert.deepEqual(before.protection.additionalRoots.map(row=>[row.directories.length,row.files.length]),[[7,103],[3,0],[1,17],[1,23],[2,10]]);
 assert.deepEqual(read('received/result.json').protection,{beforeVerified:true,afterVerified:true,oldDirectories:197,oldFiles:651,additionalRoots:5});
 assert.equal(after.output.root,config.outputRoot);assert.equal(after.output.directories.length,1);assert.deepEqual(after.output.files,[]);
});

test('the host snapshot preserves its object digest for 514 directories, 6885 files and six additional archive files',()=>{
 const before=read('host-before.json'),after=read('host-after.json');
 assert.equal(before.kind,'WB08_P2_OLD_HOST_FINGERPRINTS');assert.equal(after.kind,'WB08_P2_THIRD_HOST_PRESERVATION_AFTER');assert.equal(after.unchanged,true);
 assert.equal(before.directories.length,514);assert.equal(before.files.length,6885);assert.equal(before.extraFiles.length,6);
 assert.equal(after.directories,before.directories.length);assert.equal(after.files,before.files.length);assert.equal(after.extraFiles,before.extraFiles.length);
 assert.equal(after.beforeSha256,sha(Buffer.from(JSON.stringify(before))));assert.equal(after.afterSha256,after.beforeSha256);
 assert.equal(after.beforeSha256,'e2a900d6218e0c80f75d8a74e1d623f148f455af388ad510e0e8e02ce2b05cb7');
});

test('all three owned tasks were removed and their saved exact XML bytes match the cleanup hashes',()=>{
 const network=read('cleanup.json',networkBase);assert.equal(network.task,'WB08-P2-THIRD-NETWORK-20261117-03');assert.equal(network.remaining,false);
 assert.equal(network.forceUsed,false);assert.equal(network.productStarts,0);assert.equal(network.uiaSamples,0);assert.equal(sha(fs.readFileSync(path.join(networkBase,'task.xml'))),network.xmlSha256);
 const cleanup=read('manual-closeout/task-cleanup.json');assert.equal(cleanup.kind,'WB08_P2_THIRD_TASK_CLEANUP');assert.equal(cleanup.run,run);
 assert.equal(cleanup.newProductStarts,0);assert.equal(cleanup.uiaSamples,0);assert.equal(cleanup.forceUsed,false);
 assert.deepEqual(cleanup.tasks.map(row=>[row.name,row.xml]),[['WB08-P2-READINESS-DIAG-20261117-03','task-diag.xml'],['WB08-P2-MANUAL-CLOSEOUT-20261117-03','task-monitor.xml']]);
 for(const row of cleanup.tasks){assert.equal(row.remaining,false);assert.equal(sha(fs.readFileSync(path.join(base,'manual-closeout',row.xml))),row.xmlSha256);}
 const names=[network.task,...cleanup.tasks.map(row=>row.name)];assert.equal(names.length,3);assert.equal(new Set(names).size,3);
});

test('the handoff keeps accepted lineage facts, missing measurements and hypotheses distinct from manual closeout',()=>{
 const summary=read('result-summary.json'),r=read('received/result.json'),manual=read('manual-closeout/closeout.json'),network=read('network-result.json',networkBase);
 assert.equal(summary.kind,'WB08_P2_THIRD_HANDOFF_RESULT');assert.equal(summary.run,run);assert.equal(summary.status,'LINEAGE_UNPROVEN_NO_UIA_SAMPLE');assert.equal(summary.diagnosticAcceptance,'NOT_MET');
 assert.deepEqual(summary.budget,{maxProductStarts:1,productStarts:1,maxUiaSamples:1,uiaSamples:0});
 assert.equal(summary.originalDiagnostic.status,r.status);assert.deepEqual(summary.originalDiagnostic.error,r.error);assert.deepEqual(summary.originalDiagnostic.close,r.close);assert.deepEqual(summary.originalDiagnostic.laterErrors,r.laterErrors);
 assert.equal(summary.originalDiagnostic.launchLineageOriginalShape,'object');assert.deepEqual(summary.originalDiagnostic.acceptedLaunchLineage,[r.launchLineage]);assert.equal(summary.originalDiagnostic.anchor,null);
 assert.ok(summary.confirmedFacts.some(row=>/Only CMD4252 was accepted/u.test(row)));
 assert.ok(summary.unknowns.some(row=>/Whether bootstrap was ever present in the process snapshot/u.test(row)));
 assert.ok(summary.unknowns.some(row=>/branch.*role\/row/u.test(row)));assert.ok(summary.unknowns.some(row=>/PID1460.*startUtc.*exe/u.test(row)));
 assert.ok(summary.hypotheses.some(row=>/may have missed.*not proven/u.test(row)));
 assert.equal(summary.treeDiagnostics,null);assert.equal(summary.fieldCandidates,null);assert.equal(summary.readinessVisibleState,'NOT_SAMPLED');assert.equal(summary.r17BadNodeRootCause,'UNKNOWN_NOT_SAMPLED');
 assert.equal(summary.finalCloseout.mode,'USER_NORMAL_CLOSE_WITH_READONLY_MONITOR');assert.deepEqual(summary.finalCloseout.identity,manual.identity);
 assert.equal(summary.finalCloseout.parentChainProven,false);assert.equal(summary.finalCloseout.userNormalCloseConfirmed,true);assert.equal(summary.finalCloseout.toolCloseCalls,0);
 assert.equal(summary.finalCloseout.manualExitObserved,true);assert.equal(summary.finalCloseout.exitCode,0);assert.equal(summary.finalCloseout.remainingChecked,true);assert.deepEqual(summary.finalCloseout.remaining,[]);
 assert.equal(summary.finalCloseout.error,null);assert.deepEqual(summary.finalCloseout.additionalErrors,[]);assert.deepEqual(summary.finalCloseout.temporaryTasksRemaining,[]);
 assert.deepEqual(summary.networkPrerequisite.context,network.context);assert.deepEqual(summary.networkPrerequisite.network,network.network);
 assert.equal(summary.networkPrerequisite.userConfirmedVirtualCableDisconnected,true);assert.equal(summary.networkPrerequisite.hypervisorAutomatedSwitchReadback,'UNAVAILABLE');assert.equal(summary.networkPrerequisite.agentChangedGuestNetworkConfiguration,false);
 assert.deepEqual(summary.hostPreservation,read('host-after.json'));assert.equal(summary.p1ReadinessUnchanged,true);assert.equal(summary.canonicalP2ToolsUnchanged,true);
 for(const key of ['fullR4Executed','round18Started','p3Started','nextStageAllowedWithoutApproval'])assert.equal(summary[key],false,key);
});
