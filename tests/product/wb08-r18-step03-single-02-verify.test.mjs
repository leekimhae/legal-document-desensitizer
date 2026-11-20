import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import test from 'node:test';

const root='artifacts/WB-08/r18-step03-single-20261120-02';
const read=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
const record=read('execution-verification.json');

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
  for(const file of ['authorization.json','state/main','state/network','state/install/target-before.json',
    'candidate-install-verification.json']) assert.equal(existsSync(join(root,file)),false);
});
