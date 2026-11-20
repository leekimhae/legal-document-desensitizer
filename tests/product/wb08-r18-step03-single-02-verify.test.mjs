import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import test from 'node:test';

const root='artifacts/WB-08/r18-step03-single-20261120-02';
const read=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
const record=read('execution-verification.json');
const manual=read('execution-verification-manual-install.json');
const hash=name=>createHash('sha256').update(readFileSync(join(root,name))).digest('hex');

test('the failed candidate precheck binds the approved host ZIP and original bridge fault',()=>{
  const candidate=read('candidate.json');
  const manifest=read('manifest.json');
  assert.equal(record.manifestSha256,createHash('sha256').update(readFileSync(join(root,'manifest.json'))).digest('hex'));
  assert.deepEqual([record.run,record.task,record.networkTask],[manifest.run,manifest.task,manifest.networkTask]);
  assert.equal(record.candidate.archiveSha256,candidate.sha256);
  assert.equal(record.candidate.install,candidate.install);
  assert.equal(record.candidate.hostArchiveVerified,true);
  const [ping,fault]=['transport-01.json','transport-02.json'].map(name=>read('state/install/'+name));
  assert.deepEqual([record.guestBridgeState,ping.action,ping.ok],['READY','ping',true]);
  assert.deepEqual([fault.action,fault.requestId,fault.ok,fault.error,fault.exitCode],
    ['run-guest',record.firstFault.requestId,false,'VMWARE_COMMAND_FAILED',1]);
  assert.deepEqual([record.firstFault.stage,record.firstFault.action,record.firstFault.error,record.firstFault.exitCode],
    ['install-precheck',fault.action,fault.error,fault.exitCode]);
  assert.equal(record.guestCommandsSubmitted,1);
});

test('first fault stops before transfer, authorization and either task dispatch',()=>{
  assert.deepEqual(record.candidate,{
    id:'paddle-20261120-06',install:'C:\\PaddleCandidate-06\\CaseRedactor-Paddle',
    archiveSha256:read('candidate.json').sha256,hostArchiveVerified:true,installStatus:'FAILED_PRECHECK',
    targetAbsenceVerified:false,archiveTransferred:false,extractionStarted:false,portableManifestVerifiedOnGuest:false,
    boundFilesVerifiedOnGuest:0,
  });
  assert.deepEqual([record.authorizationWritten,record.networkDispatched,record.mainDispatched,
    record.networkRemaining,record.mainRemaining,record.closeStatus,record.forceUsed],
  [false,false,false,null,null,null,false]);
  assert.equal(record.verdict,'NOT_RUN');
  assert.deepEqual(Object.keys(record.stages),['startup','preCreate','create','import','parse','categories02','detect',
    'review03','group','resolve','snapshot']);
  assert(Object.values(record.stages).every(status=>status==='NOT_RUN'));
  assert.deepEqual([record.guestProtectionCompared,record.hostProtectionCompared],[false,false]);
  const archived=execFileSync('git',['ls-tree','-r','--name-only','c16f6da608594ade0be97603d03e756dfdfaa0ed','--',
    ...['authorization.json','state/main','state/network','state/install/target-before.json','candidate-install-verification.json']
      .map(file=>root+'/'+file)],{encoding:'utf8'});
  assert.equal(archived,'');
});

test('manual installation verifies every approved product file before single-run authorization',()=>{
  const candidate=read('candidate.json');
  const install=read('candidate-install-verification.json');
  assert.equal(manual.manifestSha256,hash('manifest.json'));
  assert.deepEqual([install.status,install.install,install.portableManifest.sha256,install.productStarts,install.uiaSamples],
    ['CANDIDATE_06_INSTALL_VERIFIED',candidate.install,candidate.payloadManifestSha256,0,0]);
  assert.deepEqual(install.boundFiles,candidate.pins);
  assert.deepEqual(manual.install,{
    status:install.status,path:candidate.install,portableManifestSha256:candidate.payloadManifestSha256,
    verifiedFiles:15,productStarts:0,uiaSamples:0,
  });
  assert.deepEqual(read('authorization.json'),{run:manual.run,manifestSha256:manual.manifestSha256,
    approvedSingleSpecial:true,fullR4Allowed:false,ocrAllowed:false,maxStarts:1,
    vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  for(const [name,sha256] of Object.entries(manual.bindings)) assert.equal(hash(name),sha256,name);
});

test('only one offline dispatch and one main dispatch are bound, with no product start or force used',()=>{
  const common={run:manual.run,manifestSha256:manual.manifestSha256};
  assert.deepEqual(read('state/network/dispatch.claim.json'),{...common,task:manual.networkTask});
  assert.deepEqual(read('state/main/run-dispatch.claim.json'),{...common,task:manual.task});
  const network=read('state/network/network-result.json');
  assert.deepEqual([network.status,network.productStarts,network.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(read('state/network/cleanup.json'),{task:manual.networkTask,remaining:false,forceUsed:false,
    xmlSha256:hash('state/network/task.xml')});
  assert.deepEqual(manual.network,{status:network.status,dispatches:1,remaining:false,forceUsed:false});
  const main=read('state/main/received/result.json');
  const close=read('state/main/received/close-proof.json');
  assert.deepEqual(main.close,close);
  assert.deepEqual([main.status,main.starts,main.chainFinished,close.status,close.forceUsed,close.closeCalls],
    ['FAIL',0,false,'NOT_STARTED',false,0]);
  assert.deepEqual(main.fault,{code:'R18_PRIOR_ABSENCE_CHANGED',stage:'PROTECTION_BEFORE'});
  assert.deepEqual(read('state/main/task-readback.json'),{task:manual.task,remaining:true,state:'Ready',
    lastTaskResult:0,ready:false,before:false,after:false,result:true,close:true,startClaim:false,preCreate:false,readyRequests:0});
  assert.deepEqual([manual.main.verdict,manual.main.dispatches,manual.main.requests,manual.main.closeStatus,manual.main.remaining],
    ['FAIL',1,0,'NOT_STARTED',true]);
  assert.deepEqual(Object.keys(manual.main.stages),Object.keys(record.stages));
  assert(Object.values(manual.main.stages).every(stage=>stage==='NOT_RUN'));
});

test('guest baseline failure preserves the readback of old path existence and absent startup timings',()=>{
  const guard=read('state/main/received/protection-and-recovery-readback.json');
  const runner=read('payload/runner/runner-config.json');
  const host=read('state/main/host-protection-comparison.json');
  assert.deepEqual(guard.protectedAbsence,runner.protectedAbsentRoots.map((path,index)=>({path,exists:index===1})));
  assert(guard.protectedAbsence[1].path.endsWith('WB08-R18-Step03Single-20261120-01'));
  assert.deepEqual(manual.protection,{hostUnchanged:true,offlineUnchanged:true,guest:'BASELINE_REJECTED',
    beforePresent:false,afterPresent:false,protectedAbsence:guard.protectedAbsence});
  assert.equal(host.before,host.after);
  assert.equal(host.beforeIdentity,host.afterIdentity);
  assert.equal(host.offlineBefore,host.offlineAfter);
  assert.deepEqual(manual.workspaceRecovery,{status:'ABSENT',locations:guard.workspaceRecovery});
  assert.deepEqual(guard.workspaceRecovery,['productName','packageName'].map(location=>({location,status:'ABSENT',records:[]})));
});

test('administrative closeout verifies the original task and removes it without starting or closing the product',()=>{
  const cleanup=read('state/main/received/completed-task-cleanup.json');
  const verification=read('administrative-closeout-verification.json');
  assert.deepEqual(cleanup,{
    status:'COMPLETED_TASK_REMOVED',run:manual.run,task:manual.task,remaining:false,forceUsed:false,
    xmlSha256:hash('state/main/received/task.xml'),
    taskArgumentSha256:read('manifest.json').taskArguments.main,
    originalResultSha256:hash('state/main/received/result.json'),
    originalCloseSha256:hash('state/main/received/close-proof.json'),
    originalCloseStatus:'NOT_STARTED',productStartsAdded:0,uiaSamplesAdded:0,closeCallsAdded:0,
  });
  assert.deepEqual(verification,{...cleanup,cleanupSha256:hash('state/main/received/completed-task-cleanup.json'),vmActions:4});
  const xml=readFileSync(join(root,'state/main/received/task.xml'),'utf8');
  assert(xml.includes('<URI>\\'+manual.task+'</URI>'));
  assert(xml.includes('<Command>C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe</Command>'));
  const taskArguments=xml.match(/<Arguments>([^<]+)<\/Arguments>/u)?.[1];
  assert.equal(createHash('sha256').update(taskArguments).digest('hex'),cleanup.taskArgumentSha256);
  assert.deepEqual([manual.main.verdict,manual.main.starts,manual.main.closeStatus],
    ['FAIL',0,'NOT_STARTED']);
});
