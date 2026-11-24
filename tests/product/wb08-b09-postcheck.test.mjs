import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { boundPath, verifyBundle, verifyPostcheck } from '../../tools/wb08/b09/verify-postcheck.mjs';

const verifier = fileURLToPath(new URL('../../tools/wb08/b09/verify-postcheck.mjs', import.meta.url));
const library = fileURLToPath(new URL('../../tools/wb08/b09/capture-state.ps1', import.meta.url));
const psFixture = fileURLToPath(new URL('./fixtures/wb08-b09-snapshot.ps1', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const t = n => `2026-11-24T12:00:${String(n).padStart(2, '0')}Z`;
const proc = (pid, n) => ({pid,startedUtc:t(n)});
const root = 'C:\\B09-Synthetic';
const sid = 'S-1-15-2-1-2-3-4-5-6-7';
const jobId = '11111111-1111-4111-8111-111111111111';
function fixture() {
  const first = proc(10, 3), worker = proc(11, 5), fresh = proc(20, 15), helper = proc(21, 16);
  const spec = {schemaVersion:1,run:'b09-synthetic-only',scenario:'normal-exit',workspaceId:'synthetic-workspace',releaseId:'synthetic-v1',
    candidate:{sourceCommit:'a'.repeat(40),zipSha256:'b'.repeat(64)},roots:[root],frozenUtc:t(0),
    sessions:[{id:'original',root:first},{id:'reopened',root:fresh}],
    jobs:[{jobId,sessionId:'original',engine:'markitdown',worker,profileName:'CaseRedactor.Job.'+jobId,sid,profilePath:root+'\\profiles\\new',
      leasePaths:[root+'\\case\\.path-lease.json'],journalPaths:[root+'\\runtime\\'+jobId+'.sidecar.json'],aclPaths:[root+'\\runtime',root+'\\case']}],
    aclPaths:[root+'\\runtime',root+'\\case'],excludedProfiles:[{profileName:'historical-only',sid:'S-1-15-2-2-2-3-4-5-6-7',path:root+'\\profiles\\history',ownership:'historical'}]};
  const profile = spec.jobs[0];
  const snapshot = n => ({utc:t(n),profiles:[{profileName:profile.profileName,sid,path:profile.profilePath,registered:false,present:false,status:'OBSERVED'},
    {profileName:'historical-only',sid:spec.excludedProfiles[0].sid,path:spec.excludedProfiles[0].path,registered:true,present:true,status:'OBSERVED'}],
    acl:spec.aclPaths.map((p,i)=>({path:p,identity:`12345678:000000000000000${i}`,sddl:'O:SYG:SYD:PAI(A;;FA;;;SY)'})),
    residuals:[{path:profile.leasePaths[0],kind:'lease',present:false,status:'OBSERVED'},
      {path:profile.journalPaths[0],kind:'journal',present:false,status:'OBSERVED'}]});
  const start = (p, parent) => ({kind:'start',process:p,parent,utc:p.startedUtc,source:'PROCESS_START_EVENT',exitCode:null});
  const exit = (p,n) => ({kind:'exit',process:p,parent:null,utc:t(n),source:'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',exitCode:0});
  const pins = [{name:'signature-ledger',bytes:10,sha256:'c'.repeat(64)},{name:'recovery-audit',bytes:20,sha256:'d'.repeat(64)}];
  const evidence = {schemaVersion:1,run:spec.run,scenario:'normal-exit',workspaceId:spec.workspaceId,releaseId:spec.releaseId,candidate:structuredClone(spec.candidate),
    coverage:{source:'PROCESS_EVENTS_AND_RETAINED_HANDLES',startedUtc:t(1),endedUtc:t(23),droppedEvents:0,errors:[],jobsComplete:true,actualRecoveryRootsObserved:true},
    sessions:[{id:'original',root:first,closeRequestedUtc:t(11),normalCloseRequested:true,forceUsed:false},
      {id:'reopened',root:fresh,closeRequestedUtc:t(20),normalCloseRequested:true,forceUsed:false}],
    processEvents:[start(first,null),start(worker,first),exit(worker,8),exit(first,12),start(fresh,null),start(helper,fresh),exit(helper,18),exit(fresh,21)].map((e,i)=>({...e,seq:i+1})),
    jobs:[{jobId,binding:structuredClone(spec.jobs[0]),
      liveProfile:{profileName:profile.profileName,sid,path:profile.profilePath,registered:true,present:true,status:'OBSERVED',utc:t(4)},
      createdUtc:t(3),preparedUtc:t(4),exitedUtc:t(9),cleanedUtc:t(10),treeReaped:true,runtimeAclRemoved:true,profileDeleted:true}],
    before:snapshot(2),after:snapshot(22),remainingProcesses:[],
    restart:{fromSession:'original',toSession:'reopened',workspaceId:spec.workspaceId,releaseId:spec.releaseId,filesBefore:pins,filesAfter:structuredClone(pins),
      access:{grantFingerprint:'1'.repeat(64),issuedUtc:t(6),positiveReadUtc:t(7),positiveReleaseId:spec.releaseId,positiveBodySha256:'2'.repeat(64),refusedUtc:t(17),response:{ok:false,error:{code:'PATH_REVOKED'}}},
      recovery:{grantFingerprint:'3'.repeat(64),oldClientTokenFingerprint:'4'.repeat(64),newClientTokenFingerprint:'5'.repeat(64),confirmedUtc:t(7),refusedUtc:t(17),response:{ok:false,error:{code:'SENSITIVE_RECOVERY_GRANT_UNKNOWN'}}}},
    receipts:{tasksAbsent:true,windowClosed:true,proves:'SCOPED_ONLY'},
    scenarioCoverage:{normalExit:true,cancel:'NOT_COVERED',abnormalExit:'NOT_COVERED',powerLoss:'NOT_COVERED'},
    productDeletion:{status:'NOT_COVERED',source:'docs/项目进度看板.md#WB08-DELETE-HANDOFF'}};
  return {spec,evidence};
}
const verify = f => verifyPostcheck(f.spec, f.evidence);
const renumber = f => f.evidence.processEvents.forEach((e,i)=>{e.seq=i+1;});

test('complete synthetic evidence proves only scoped normal exit and preserves historical profile',()=>{
  const result=verify(fixture());
  assert.deepEqual(result,{schemaVersion:1,run:'b09-synthetic-only',status:'SCOPED_NORMAL_EXIT_VERIFIED',sessions:2,processes:4,jobs:1,
    aclPaths:2,excludedProfiles:1,formalAcceptance:false,productDeletion:'NOT_COVERED',abnormalExit:'NOT_COVERED',powerLoss:'NOT_COVERED'});
});

test('C02 report links real evidence and retains UNKNOWN and independent deletion boundaries',()=>{
  const url=new URL('../../docs/verification/WB08-C02-B09-本机契约与采证设计-20261124.md',import.meta.url);
  const report=readFileSync(url,'utf8');
  for(const match of report.matchAll(/\]\((\.\.?\/[^)]+)\)/gu)) assert.ok(existsSync(new URL(match[1],url)),match[1]);
  for(const phrase of ['POSTCHECK_UNVERIFIED','23,347','146','143','73 unknown','WB08-DELETE-HANDOFF','尚未接入/验证真实全程事件生产适配器','SACL','同 clientToken']) assert.ok(report.includes(phrase),phrase);
  const board=readFileSync(new URL('../../docs/项目进度看板.md',import.meta.url),'utf8');
  assert.match(board,/WB08-DELETE-HANDOFF[^\n]+待补证/u);
});

const negatives = [
  ['missing before baseline',f=>{delete f.evidence.before;},'EVIDENCE_SHAPE'],
  ['wrong run',f=>{f.evidence.run='another-run';},'RUN_BINDING'],
  ['wrong candidate',f=>{f.evidence.candidate.zipSha256='0'.repeat(64);},'CANDIDATE_BINDING'],
  ['normal exit cannot cover cancel',f=>{f.evidence.scenario='cancel';},'SCENARIO'],
  ['point snapshot is not continuity',f=>{f.evidence.coverage.source='PROCESS_SNAPSHOT';},'CONTINUITY_UNPROVEN'],
  ['dropped process events',f=>{f.evidence.coverage.droppedEvents=1;},'CONTINUITY_UNPROVEN'],
  ['recorder errors',f=>{f.evidence.coverage.errors=['lost-handle'];},'CONTINUITY_UNPROVEN'],
  ['transient jobs incomplete',f=>{f.evidence.coverage.jobsComplete=false;},'CONTINUITY_UNPROVEN'],
  ['source-derived recovery path',f=>{f.evidence.coverage.actualRecoveryRootsObserved=false;},'CONTINUITY_UNPROVEN'],
  ['surviving child',f=>{f.evidence.remainingProcesses=[proc(11,5)];},'RESIDUAL_PROCESS'],
  ['missing child exit',f=>{f.evidence.processEvents.splice(2,1);renumber(f);},'CHILD_EXIT_MISSING'],
  ['missing actual exit code',f=>{f.evidence.processEvents[2].exitCode=null;},'EXIT_CODE'],
  ['abnormal main exit',f=>{f.evidence.processEvents[3].exitCode=1;},'EXIT_CODE'],
  ['nonexistent calendar date',f=>{f.spec.frozenUtc='2026-02-30T12:00:00Z';},'UTC'],
  ['submillisecond exit predates birth',f=>{f.evidence.processEvents[2].utc='2026-11-24T12:00:05.0000001Z';f.evidence.processEvents[1].utc='2026-11-24T12:00:05.0000002Z';f.evidence.processEvents[1].process.startedUtc='2026-11-24T12:00:05.0000002Z';},'EVENT_TIME'],
  ['missing birth',f=>{f.evidence.processEvents.splice(1,1);renumber(f);},'EXIT_IDENTITY'],
  ['unbound parent birth',f=>{f.evidence.processEvents[1].parent=proc(10,1);},'PARENT_UNPROVEN'],
  ['PID reused on exit',f=>{f.evidence.processEvents[2].process=proc(11,6);},'EXIT_IDENTITY'],
  ['window close not exit proof',f=>{f.evidence.processEvents[3].source='WINDOW_CLOSED';},'EXIT_SOURCE'],
  ['poll absence not exit proof',f=>{f.evidence.processEvents[2].source='CIM_ABSENT';},'EXIT_SOURCE'],
  ['event sequence gap',f=>{f.evidence.processEvents[2].seq=99;},'EVENT_SEQUENCE'],
  ['force kill',f=>{f.evidence.sessions[0].forceUsed=true;},'NOT_NORMAL_EXIT'],
  ['capture ended too early',f=>{f.evidence.coverage.endedUtc=t(19);},'EVENT_TIME'],
  ['after snapshot before all exits',f=>{f.evidence.after.utc=t(19);},'SNAPSHOT_NOT_BRACKETING_RUN'],
  ['unknown profile',f=>{f.evidence.after.profiles[0].status='UNKNOWN';},'UNKNOWN_PROFILE'],
  ['spec path not present in live job binding',f=>{f.spec.jobs[0].profilePath=root+'\\profiles\\unbound';},'LIVE_JOB_BINDING'],
  ['profile never actually observed created',f=>{f.evidence.jobs[0].liveProfile.present=false;},'LIVE_PROFILE_BINDING'],
  ['job creation outside bound session',f=>{f.evidence.jobs[0].createdUtc=t(2);},'LIVE_PROFILE_TIMELINE'],
  ['null folder presence is not absence',f=>{f.evidence.after.profiles[0].present=null;},'UNKNOWN_PROFILE'],
  ['unbound profile candidate',f=>{f.evidence.after.profiles[0].path=root+'\\profiles\\guessed';},'UNBOUND_PROFILE'],
  ['unbound outside path',f=>{f.spec.jobs[0].profilePath='C:\\unrelated\\profile';},'UNBOUND_PATH'],
  ['profile still registered',f=>{f.evidence.after.profiles[0].registered=true;},'RESIDUAL_PROFILE'],
  ['profile still present',f=>{f.evidence.after.profiles[0].present=true;},'RESIDUAL_PROFILE'],
  ['historical profile may not be deleted',f=>{f.evidence.after.profiles[1].present=false;},'EXTERNAL_PROFILE_DRIFT'],
  ['unknown ownership cannot be excluded',f=>{f.spec.excludedProfiles[0].ownership='unknown';},'UNKNOWN_PROFILE_OWNERSHIP'],
  ['inferred engine profile prefixes',f=>{f.spec.jobs[0].engine='unknown';},'UNKNOWN_JOB_ENGINE'],
  ['extra profile',f=>{f.evidence.after.profiles.push({...f.evidence.after.profiles[0],path:root+'\\profiles\\foreign'});},'UNBOUND_PROFILE'],
  ['missing profile observation',f=>{f.evidence.after.profiles.pop();},'PROFILE_COVERAGE'],
  ['no ACL baseline',f=>{f.evidence.before.acl=[];},'ACL_COVERAGE'],
  ['ACL drift without known SID',f=>{f.evidence.after.acl[0].sddl+='(A;;FR;;;BU)';},'ACL_DRIFT'],
  ['file replacement under same ACL',f=>{f.evidence.after.acl[0].identity='87654321:0000000000000000';},'ACL_DRIFT'],
  ['job ACL target omitted',f=>{f.spec.aclPaths.pop();},'ACL_TARGET_MISSING'],
  ['SID ACE remains even when baseline matches',f=>{f.evidence.before.acl[0].sddl+='(A;;FR;;;'+sid+')';f.evidence.after.acl[0].sddl=f.evidence.before.acl[0].sddl;},'RESIDUAL_SID_ACE'],
  ['journal does not name this job',f=>{f.spec.jobs[0].journalPaths=[root+'\\runtime\\unbound.sidecar.json'];},'JOURNAL_BINDING'],
  ['lease name is not a lease',f=>{f.spec.jobs[0].leasePaths=[root+'\\case\\other.json'];},'LEASE_BINDING'],
  ['lease residual',f=>{f.evidence.after.residuals[0].present=true;},'RESIDUAL_LEASE_JOURNAL'],
  ['journal residual',f=>{f.evidence.after.residuals[1].present=true;},'RESIDUAL_LEASE_JOURNAL'],
  ['missing residual observation',f=>{f.evidence.after.residuals.pop();},'RESIDUAL_COVERAGE'],
  ['unbound journal',f=>{f.evidence.after.residuals[1].path=root+'\\runtime\\foreign';},'UNBOUND_RESIDUAL'],
  ['missing transient job cleanup',f=>{f.evidence.jobs=[];},'EMPTY_COVERAGE'],
  ['native cleaned receipt false',f=>{f.evidence.jobs[0].profileDeleted=false;},'NATIVE_CLEANUP_UNPROVEN'],
  ['cleanup before worker exit',f=>{f.evidence.jobs[0].exitedUtc=t(6);},'JOB_TIMELINE'],
  ['same token replay not one-time refusal',f=>{f.evidence.restart.recovery.newClientTokenFingerprint='4'.repeat(64);},'SAME_TOKEN_REPLAY_NOT_REFUSAL'],
  ['access old grant accepted',f=>{f.evidence.restart.access.response.ok=true;},'OLD_GRANT_NOT_REFUSED'],
  ['isolation error is not expected refusal',f=>{f.evidence.restart.recovery.response.error.code='ISOLATION_REQUIRED';},'OLD_GRANT_NOT_REFUSED'],
  ['PATH_RECOVERY not expected refusal',f=>{f.evidence.restart.access.response.error.code='PATH_RECOVERY';},'OLD_GRANT_NOT_REFUSED'],
  ['response includes material body',f=>{f.evidence.restart.access.response.body='do-not-log-this';},'EVIDENCE_SHAPE'],
  ['refusal before restart',f=>{f.evidence.restart.access.refusedUtc=t(10);},'ACCESS_RESTART_ORDER'],
  ['other release positive read',f=>{f.evidence.restart.access.positiveReleaseId='v2';},'ACCESS_RESTART_ORDER'],
  ['recovery file drift',f=>{f.evidence.restart.filesAfter[0].sha256='9'.repeat(64);},'REOPEN_FILE_DRIFT'],
  ['task absence overclaimed',f=>{f.evidence.receipts.proves='COMPLETE_CLEANUP';},'RECEIPT_SCOPE'],
  ['power loss overclaimed',f=>{f.evidence.scenarioCoverage.powerLoss=true;},'SCENARIO_OVERCLAIM'],
  ['cancel overclaimed',f=>{f.evidence.scenarioCoverage.cancel=true;},'SCENARIO_OVERCLAIM'],
  ['product deletion overclaimed',f=>{f.evidence.productDeletion.status='PASS';},'DELETION_OVERCLAIM'],
];
for(const [name,mutate,code] of negatives) test(`fail closed: ${name}`,()=>{
  const f=fixture();mutate(f);assert.throws(()=>verify(f),new RegExp(`^Error: B09_${code}$`,'u'));
});

test('PID reuse is safe only with distinct, closed lifetimes',()=>{
  const f=fixture();
  f.spec.sessions[1].root.pid=10; // shared identity references intentionally update evidence start/exit.
  assert.equal(verify(f).status,'SCOPED_NORMAL_EXIT_VERIFIED');
});
test('old descendant cannot survive into ordinary restart even when final snapshot is empty',()=>{
  const f=fixture();
  const exit=f.evidence.processEvents.splice(2,1)[0];exit.utc=t(18);
  f.evidence.processEvents.splice(5,0,exit);renumber(f);
  f.evidence.jobs[0].exitedUtc=t(18);f.evidence.jobs[0].cleanedUtc=t(19);
  assert.throws(()=>verify(f),/B09_OLD_CHILD_AT_RESTART/u);
});
for(const value of ['C:\\B09-Synthetic-foreign\\a','C:\\B09-Synthetic\\..\\old','C:\\B09-Synthetic\\a:stream','\\\\server\\share','C:\\B09-Synthetic\\a.']) {
  test(`path aliases fail: ${value}`,()=>{
    if(value.includes('foreign')) {const f=fixture();f.spec.jobs[0].profilePath=value;assert.throws(()=>verify(f),/B09_UNBOUND_PATH/u);}
    else assert.throws(()=>boundPath(value),/B09_PATH/u);
  });
}
function temp(t) {
  const directory=mkdtempSync(path.join(tmpdir(),'b09-synthetic-'));
  t.after(()=>{assert.ok(path.isAbsolute(directory)&&path.basename(directory).startsWith('b09-synthetic-'));rmSync(directory,{recursive:true,force:true});});
  return directory;
}
function bundle(directory,f=fixture()) {
  const result={};
  for(const key of ['spec','evidence']) {const bytes=Buffer.from(JSON.stringify(f[key]));const file=key+'.json';writeFileSync(path.join(directory,file),bytes);result[key]={file,sha256:digest(bytes)};}
  const target=path.join(directory,'bundle.json');writeFileSync(target,JSON.stringify(result));return {target,refs:result};
}
test('read-only CLI hash-binds evidence and fails with exit 1 after tampering, without echoing payload',t=>{
  const directory=temp(t),{target}=bundle(directory);
  const call=()=>spawnSync(process.execPath,[verifier,'--bundle',target],{encoding:'utf8'});
  const good=call();assert.equal(good.status,0,good.stderr);assert.equal(JSON.parse(good.stdout).status,'SCOPED_NORMAL_EXIT_VERIFIED');
  const before=readFileSync(target);
  writeFileSync(path.join(directory,'evidence.json'),'do-not-log-this');
  const bad=call();assert.equal(bad.status,1);assert.deepEqual(JSON.parse(bad.stdout),{status:'POSTCHECK_UNVERIFIED',code:'B09_EVIDENCE_HASH'});
  assert.equal(bad.stdout.includes('do-not-log-this'),false);assert.deepEqual(readFileSync(target),before);
});
test('bundle loader refuses traversal references',t=>{
  const directory=temp(t),{target,refs}=bundle(directory);
  refs.spec.file='../spec.json';writeFileSync(target,JSON.stringify(refs));assert.throws(()=>verifyBundle(target),/B09_BUNDLE_PATH/u);
});
test('CLI missing evidence never passes',t=>{
  const directory=temp(t),{target}=bundle(directory,{spec:fixture().spec,evidence:{tasksAbsent:true,windowClosed:true}});
  const result=spawnSync(process.execPath,[verifier,'--bundle',target],{encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(JSON.parse(result.stdout).status,'POSTCHECK_UNVERIFIED');
});
for(const [mode,expected] of [['synthetic',0],['unknown',1],['denied',1],['unbound',1],['native',0]]) {
  test(`Windows snapshot ${mode} uses only synthetic paths and never turns unknown into absence`,{skip:process.platform!=='win32'},t=>{
    const directory=temp(t),f=fixture();
    // All filesystem paths point to this test's temporary synthetic directory.
    const json=JSON.stringify(f.spec).split('C:\\\\B09-Synthetic').join(JSON.stringify(directory).slice(1,-1));
    const spec=JSON.parse(json);
    for(const p of spec.aclPaths)mkdirSync(p,{recursive:true});
    if(mode==='native'){
      const file=path.join(directory,'synthetic-code-file.txt');writeFileSync(file,'synthetic bytes only');spec.aclPaths.push(file);
    }
    if(mode==='unbound')spec.jobs[0].profilePath='C:\\unbound-synthetic\\foreign';
    const specPath=path.join(directory,'snapshot-spec.json');writeFileSync(specPath,JSON.stringify(spec));
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',psFixture,'-Library',library,'-SpecPath',specPath,'-Mode',mode],{encoding:'utf8'});
    assert.equal(result.status,expected,result.stdout+'\n'+result.stderr);
    const output=JSON.parse(result.stdout);
    if(expected===0){assert.equal(output.status,'OBSERVED');assert.equal(output.snapshot.profiles.length,2);assert.equal(output.snapshot.acl.length,mode==='native'?3:2);}
    else {assert.equal(output.status,'FAILED');if(mode==='unbound')assert.equal(output.queries,0);}
  });
}
