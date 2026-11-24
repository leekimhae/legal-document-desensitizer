import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { boundPath, processEventDigest, verifyBundle, verifyPostcheck } from '../../tools/wb08/b09/verify-postcheck.mjs';
import { validSddl } from '../../tools/wb08/b09/sddl.mjs';

const verifier = fileURLToPath(new URL('../../tools/wb08/b09/verify-postcheck.mjs', import.meta.url));
const library = fileURLToPath(new URL('../../tools/wb08/b09/capture-state.ps1', import.meta.url));
const psFixture = fileURLToPath(new URL('./fixtures/wb08-b09-snapshot.ps1', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
import {fixture,refreshIntegrity,root,sid,time as t} from './fixtures/wb08-b09-evidence.mjs';
const proc=(pid,n)=>({pid,startedUtc:t(n)});
const verify = f => verifyPostcheck(f.spec, f.evidence);
const renumber = f => f.evidence.processEvents.forEach((e,i)=>{e.seq=i+1;});

test('complete synthetic evidence proves only scoped normal exit and preserves historical profile',()=>{
  const result=verify(fixture());
  assert.deepEqual(result,{schemaVersion:2,run:'b09-synthetic-only',status:'SCOPED_NORMAL_EXIT_VERIFIED',sessions:2,processes:5,jobs:1,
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

const reviewNegatives = [
  ['release path context cannot be dot traversal',f=>{f.spec.releaseId='..';f.evidence.releaseId='..';},'CONTEXT_ID'],
  ['case root cannot name unrelated case',f=>{f.spec.storage.caseRoot=root+'\\unrelated';},'CASE_ROOT'],
  ['archive pin must use original-material layout',f=>{f.spec.materials[0].archivedPath=root+'\\unrelated.txt';},'MATERIAL_PATH'],
  ['unboundPins: arbitrary identical pins',f=>{f.evidence.restart.filesBefore=[{name:'unrelated',bytes:0,sha256:'a'.repeat(64)}];f.evidence.restart.filesAfter=structuredClone(f.evidence.restart.filesBefore);},'EVIDENCE_SHAPE'],
  ['unboundPins: replacing frozen required roles',f=>{f.spec.restartFiles=f.spec.restartFiles.map(p=>({...p,name:'unrelated:'+p.name}));},'REQUIRED_RESTART_FILE'],
  ['unboundPins: same zero byte pinned artifacts',f=>{for(const rows of [f.spec.restartFiles,f.evidence.restart.filesBefore,f.evidence.restart.filesAfter])rows[0].bytes=0;},'FILE_BYTES'],
  ['unboundPins: source archive missing',f=>{f.evidence.restart.filesBefore.pop();f.evidence.restart.filesAfter.pop();},'REOPEN_FILES'],
  ['unboundPins: unrelated context',f=>{f.evidence.restart.filesBefore[0].workspaceId='another-case';},'FILE_CONTEXT'],
  ['lateCleanup: cleaned after fresh Main birth',f=>{f.evidence.jobs[0].cleanedUtc=t(16);},'HOST_CLEANUP_TIME'],
  ['omittedHelperPair: even recomputed coverage cannot omit frozen child',f=>{f.evidence.processEvents=f.evidence.processEvents.filter(e=>e.process.pid!==21);renumber(f);f.evidence.coverage.rawEventCount=f.evidence.processEvents.length;f.evidence.coverage.rawEventSha256=processEventDigest(f.evidence.processEvents);},'PROCESS_INVENTORY'],
  ['missing Native host pair',f=>{f.evidence.processEvents=f.evidence.processEvents.filter(e=>e.process.pid!==12);renumber(f);},'PARENT_UNPROVEN'],
  ['unbound Native host identity',f=>{f.spec.jobs[0].host=proc(99,4);},'HOST_LIFECYCLE'],
  ['host exit before worker exit',f=>{f.evidence.processEvents.find(e=>e.kind==='exit'&&e.process.pid===12).utc=t(7);},'EVENT_TIME'],
  ['invalidSddl: identical invalid baselines',f=>{f.evidence.before.acl[0].sddl='O:xG:yD:bogus';f.evidence.after.acl[0].sddl='O:xG:yD:bogus';},'ACL_BASELINE'],
  ['duplicateFileTime: closed zero-duration pair cannot be reborn with alternate text',f=>{
    const start=structuredClone(f.evidence.processEvents.find(e=>e.kind==='start'&&e.process.pid===21));
    const end=f.evidence.processEvents.find(e=>e.kind==='exit'&&e.process.pid===21);end.utc=t(16);
    start.process.startedUtc=t(16).replace('16Z','16.0Z');start.utc=start.process.startedUtc;
    f.evidence.processEvents.splice(f.evidence.processEvents.indexOf(end)+1,0,start,{...structuredClone(end),process:structuredClone(start.process),utc:t(16).replace('16Z','16.00Z')});renumber(f);
  },'PROCESS_BIRTH'],
  ['stdoutRunField: arbitrary secret-bearing run',f=>{f.spec.run='do not echo secret\\n';f.evidence.run=f.spec.run;},'RUN_ID'],
  ['independent Native role cannot omit its job binding',f=>{f.spec.processInventory.find(p=>p.process.pid===21).role='native-host';},'PROCESS_INVENTORY'],
  ['raw event digest mismatch',f=>{f.evidence.coverage.rawEventSha256='0'.repeat(64);},'RAW_EVENT_INTEGRITY'],
  ['raw event count mismatch',f=>{f.evidence.coverage.rawEventCount--;},'RAW_EVENT_INTEGRITY'],
  ['response for unrelated request',f=>{f.evidence.restart.access.refusedRead.response.requestId='44444444-4444-4444-8444-444444444444';},'RESPONSE_REQUEST_ID'],
  ['duplicate requestId across access/recovery',f=>{const p=f.evidence.restart.recovery.refusedRun;p.request.requestId=f.evidence.restart.access.refusedRead.request.requestId;p.response.requestId=p.request.requestId;},'REQUEST_ID'],
  ['UUID requestId text case cannot bypass uniqueness',f=>{const a=f.evidence.restart.access.refusedRead;a.request.requestId='abcdefab-abcd-4abc-8abc-abcdefabcdef';a.response.requestId=a.request.requestId;const r=f.evidence.restart.recovery.refusedRun;r.request.requestId=a.request.requestId.toUpperCase();r.response.requestId=r.request.requestId;},'REQUEST_ID'],
  ['TTL equality at refusal is expired, not restart evidence',f=>{f.evidence.restart.access.grant.request.ttlMs=11000;f.evidence.restart.access.grant.response.ttlMs=11000;},'ACCESS_TTL'],
  ['old refusal attributed to other Main',f=>{f.evidence.restart.access.refusedRead.process=proc(99,15);},'REQUEST_PROCESS'],
  ['recovery refusal attributed to old Main',f=>{f.evidence.restart.recovery.refusedRun.process=proc(10,3);},'REQUEST_PROCESS'],
  ['request belongs to other version',f=>{f.evidence.restart.access.refusedRead.request.releaseId='v2';},'REQUEST_CONTEXT'],
  ['old access grant replaced with unrelated fingerprint',f=>{f.evidence.restart.access.refusedRead.request.grantFingerprint='9'.repeat(64);},'ACCESS_REQUEST_BINDING'],
  ['old path replaced by unrelated path',f=>{f.evidence.restart.access.refusedRead.request.path='unrelated';},'ACCESS_REQUEST_BINDING'],
  ['TTL expiry cannot substitute for restart refusal',f=>{f.evidence.restart.access.grant.request.ttlMs=3000;f.evidence.restart.access.grant.response.ttlMs=3000;},'ACCESS_TTL'],
  ['old recovery grant replaced with unrelated fingerprint',f=>{f.evidence.restart.recovery.refusedRun.request.grantFingerprint='9'.repeat(64);},'RECOVERY_REQUEST_BINDING'],
  ['wrong snapshot account',f=>{f.evidence.after.userSid='S-1-5-21-1-2-3-9999';},'SNAPSHOT_ACCOUNT'],
  ['snapshot end before start',f=>{f.evidence.before.endedUtc=t(1);},'SNAPSHOT_INTERVAL'],
  ['snapshot began before recorder',f=>{f.evidence.before.startedUtc=t(0);},'SNAPSHOT_INTERVAL'],
];
const negatives = [...reviewNegatives,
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
  ['missing child exit',f=>{f.evidence.processEvents.splice(3,1);renumber(f);},'CHILD_EXIT_MISSING'],
  ['missing actual exit code',f=>{f.evidence.processEvents[3].exitCode=null;},'EXIT_CODE'],
  ['abnormal main exit',f=>{f.evidence.processEvents[5].exitCode=1;},'EXIT_CODE'],
  ['nonexistent calendar date',f=>{f.spec.frozenUtc='2026-02-30T12:00:00Z';},'UTC'],
  ['submillisecond exit predates birth',f=>{f.evidence.processEvents[2].utc='2026-11-24T12:00:05.0000001Z';f.evidence.processEvents[1].utc='2026-11-24T12:00:05.0000002Z';f.evidence.processEvents[1].process.startedUtc='2026-11-24T12:00:05.0000002Z';},'EVENT_TIME'],
  ['missing birth',f=>{f.evidence.processEvents.splice(2,1);renumber(f);},'EXIT_IDENTITY'],
  ['unbound parent birth',f=>{f.evidence.processEvents[1].parent=proc(10,1);},'PARENT_UNPROVEN'],
  ['PID reused on exit',f=>{f.evidence.processEvents[3].process=proc(11,6);},'EXIT_IDENTITY'],
  ['window close not exit proof',f=>{f.evidence.processEvents[5].source='WINDOW_CLOSED';},'EXIT_SOURCE'],
  ['poll absence not exit proof',f=>{f.evidence.processEvents[3].source='CIM_ABSENT';},'EXIT_SOURCE'],
  ['event sequence gap',f=>{f.evidence.processEvents[2].seq=99;},'EVENT_SEQUENCE'],
  ['force kill',f=>{f.evidence.sessions[0].forceUsed=true;},'NOT_NORMAL_EXIT'],
  ['capture ended too early',f=>{f.evidence.coverage.endedUtc=t(19);},'EVENT_TIME'],
  ['after snapshot before all exits',f=>{f.evidence.after.startedUtc=t(19);},'SNAPSHOT_NOT_BRACKETING_RUN'],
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
  ['same token replay not one-time refusal',f=>{f.evidence.restart.recovery.refusedRun.request.clientTokenFingerprint='4'.repeat(64);},'SAME_TOKEN_REPLAY_NOT_REFUSAL'],
  ['access old grant accepted',f=>{f.evidence.restart.access.refusedRead.response.ok=true;},'OLD_GRANT_NOT_REFUSED'],
  ['isolation error is not expected refusal',f=>{f.evidence.restart.recovery.refusedRun.response.error.code='ISOLATION_REQUIRED';},'OLD_GRANT_NOT_REFUSED'],
  ['PATH_RECOVERY not expected refusal',f=>{f.evidence.restart.access.refusedRead.response.error.code='PATH_RECOVERY';},'OLD_GRANT_NOT_REFUSED'],
  ['response includes material body',f=>{f.evidence.restart.access.refusedRead.response.body='do-not-log-this';},'EVIDENCE_SHAPE'],
  ['refusal before restart',f=>{f.evidence.restart.access.refusedRead.requestedUtc=t(10);},'REQUEST_TIME'],
  ['other release positive read',f=>{f.evidence.restart.access.positiveRead.response.releaseId='v2';},'POSITIVE_READ_BINDING'],
  ['recovery file drift',f=>{f.evidence.restart.filesAfter[0].sha256='9'.repeat(64);},'REOPEN_FILE_DRIFT'],
  ['task absence overclaimed',f=>{f.evidence.receipts.proves='COMPLETE_CLEANUP';},'RECEIPT_SCOPE'],
  ['power loss overclaimed',f=>{f.evidence.scenarioCoverage.powerLoss=true;},'SCENARIO_OVERCLAIM'],
  ['cancel overclaimed',f=>{f.evidence.scenarioCoverage.cancel=true;},'SCENARIO_OVERCLAIM'],
  ['product deletion overclaimed',f=>{f.evidence.productDeletion.status='PASS';},'DELETION_OVERCLAIM'],
];
for(const [name,mutate,code] of negatives) test(`fail closed: ${name}`,()=>{
  const f=fixture();mutate(f);assert.throws(()=>verify(f),new RegExp(`^Error: B09_${code}$`,'u'));
});

test('equivalent timestamp text still correlates to the same Main tick',()=>{
  const f=fixture();f.evidence.restart.access.refusedRead.process={pid:20,startedUtc:t(15).replace('15Z','15.0Z')};
  assert.equal(verify(f).status,'SCOPED_NORMAL_EXIT_VERIFIED');
});
test('PID reuse is safe only with distinct, closed lifetimes',()=>{
  const f=fixture();
  f.spec.sessions[1].root.pid=10; // shared identity references intentionally update evidence start/exit.
  refreshIntegrity(f);assert.equal(verify(f).status,'SCOPED_NORMAL_EXIT_VERIFIED');
});
test('other earlier Main session cannot survive into the selected fresh Main',()=>{
  const f=fixture(),p={pid:30,startedUtc:'2026-11-24T12:00:02.5000000Z'};
  f.spec.sessions.push({id:'earlier',root:p});f.evidence.sessions.push({id:'earlier',root:p,closeRequestedUtc:t(17),normalCloseRequested:true,forceUsed:false});
  f.evidence.processEvents.push({seq:0,kind:'start',process:p,parent:null,utc:p.startedUtc,source:'PROCESS_START_EVENT',exitCode:null},
    {seq:0,kind:'exit',process:p,parent:null,utc:t(18),source:'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',exitCode:0});
  f.evidence.processEvents.sort((a,b)=>Date.parse(a.utc)-Date.parse(b.utc));renumber(f);refreshIntegrity(f);
  assert.throws(()=>verify(f),/B09_OLD_CHILD_AT_RESTART/u);
});
test('old descendant cannot survive into ordinary restart even when final snapshot is empty',()=>{
  const f=fixture();
  f.evidence.processEvents.find(e=>e.kind==='exit'&&e.process.pid===11).utc=t(18);
  f.evidence.processEvents.find(e=>e.kind==='exit'&&e.process.pid===12).utc=t(19);
  f.evidence.processEvents.sort((a,b)=>Date.parse(a.utc)-Date.parse(b.utc));renumber(f);
  f.evidence.jobs[0].exitedUtc=t(18);f.evidence.jobs[0].cleanedUtc=t(19);
  assert.throws(()=>verify(f),/B09_OLD_CHILD_AT_RESTART/u);
});
for(const value of ['C:\\B09-Synthetic-foreign\\a','C:\\B09-Synthetic\\..\\old','C:\\B09-Synthetic\\a:stream','\\\\server\\share','C:\\B09-Synthetic\\a.']) {
  test(`path aliases fail: ${value}`,()=>{
    if(value.includes('foreign')) {const f=fixture();f.spec.jobs[0].profilePath=value;assert.throws(()=>verify(f),/B09_UNBOUND_PATH/u);}
    else assert.throws(()=>boundPath(value),/B09_PATH/u);
  });
}
for(const value of ['O:SYG:SYD:PAI(A;OICI;FA;;;BA)','O:S-1-5-21-1-2-3-1001G:BUD:AR(A;;0x1200a9;;;AU)',
  'O:SYG:SYD:(OA;CI;FR;11111111-1111-4111-8111-111111111111;;WD)','O:SYG:SYD:']) {
  test('SDDL accepts bounded legal grammar: '+value,()=>assert.equal(validSddl(value),true));
}
for(const value of ['O:xG:yD:bogus','O:ZZG:SYD:','O:SYG:SYD:PPAI','O:SYG:SYD:XYZ','O:SYG:SYD:(X;;FA;;;SY)',
  'O:SYG:SYD:(A;ZZ;FA;;;SY)','O:SYG:SYD:(A;;BLAH;;;SY)','O:SYG:SYD:(A;;0x100000000;;;SY)',
  'O:SYG:SYD:(OA;;FA;not-a-guid;;SY)','O:SYG:SYD:(A;;FA;;;S-1-5-4294967296)','O:SYG:SYD:(A;;FA;;;ZZ)',
  'O:SYG:SYD:(A;;FA;;;SY;extra)','O:SYG:SYD:NO_ACCESS_CONTROL','O:SYG:SYD:(A;;FA;;;SY)trailing']) {
  test('invalid SDDL fails both same before/after: '+value,()=>{
    assert.equal(validSddl(value),false);const f=fixture();f.evidence.before.acl[0].sddl=value;f.evidence.after.acl[0].sddl=value;
    assert.throws(()=>verify(f),/B09_ACL_BASELINE/u);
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
test('stdoutRunField CLI never echoes secret run input',t=>{
  const f=fixture();f.spec.run='do not echo secret\\n';f.evidence.run=f.spec.run;
  const directory=temp(t),{target}=bundle(directory,f);
  const result=spawnSync(process.execPath,[verifier,'--bundle',target],{encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(result.stdout.includes('secret'),false);
  assert.deepEqual(JSON.parse(result.stdout),{status:'POSTCHECK_UNVERIFIED',code:'B09_RUN_ID'});
});
test('bundle manifest itself cannot be a hard-link alias',t=>{
  const directory=temp(t),{target}=bundle(directory);const alias=path.join(directory,'alias.json');linkSync(target,alias);
  assert.throws(()=>verifyBundle(alias),/B09_BUNDLE_REPARSE/u);
});
test('bundle ancestor junction cannot escape to another synthetic directory',{skip:process.platform!=='win32'},t=>{
  const directory=temp(t),other=temp(t),{target}=bundle(other);const alias=path.join(directory,'junction');symlinkSync(other,alias,'junction');
  assert.throws(()=>verifyBundle(path.join(alias,path.basename(target))),/B09_BUNDLE_REPARSE/u);
});
test('bundle path dot aliases fail before opening',t=>{
  const directory=temp(t),{target}=bundle(directory);
  assert.throws(()=>verifyBundle(path.dirname(target)+path.sep+'.'+path.sep+path.basename(target)),/B09_BUNDLE_PATH/u);
});
test('CLI missing evidence never passes',t=>{
  const directory=temp(t),{target}=bundle(directory,{spec:fixture().spec,evidence:{tasksAbsent:true,windowClosed:true}});
  const result=spawnSync(process.execPath,[verifier,'--bundle',target],{encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(JSON.parse(result.stdout).status,'POSTCHECK_UNVERIFIED');
});
for(const [mode,expected] of [['synthetic',0],['unknown',1],['denied',1],['unbound',1],['native',0],['sid-mismatch',1],['spoof-time',1],['native-wrong-sid',1],['native-final-mismatch',1],['native-junction',1],['native-probe-junction',1],['sid-drift',1]]) {
  test(`Windows snapshot ${mode} uses only synthetic paths and never turns unknown into absence`,{skip:process.platform!=='win32'},t=>{
    const directory=temp(t),f=fixture();
    // All filesystem paths point to this test's temporary synthetic directory.
    const json=JSON.stringify(f.spec).split('C:\\\\B09-Synthetic').join(JSON.stringify(directory).slice(1,-1));
    const spec=JSON.parse(json);
    for(const p of spec.aclPaths)mkdirSync(p,{recursive:true});
    if(mode==='native'){
      const file=path.join(directory,'synthetic-code-file.txt');writeFileSync(file,'synthetic bytes only');spec.aclPaths.push(file);
    }
    if(['native-junction','native-probe-junction'].includes(mode)){
      const alias=path.join(directory,'junction');mkdirSync(path.join(directory,'runtime','child'));
      symlinkSync(path.join(directory,'runtime'),alias,'junction');
      if(mode==='native-junction')spec.aclPaths[0]=path.join(alias,'child');
      else spec.jobs[0].profilePath=path.join(alias,'missing');
    }
    if(mode==='unbound')spec.jobs[0].profilePath='C:\\unbound-synthetic\\foreign';
    const specPath=path.join(directory,'snapshot-spec.json');writeFileSync(specPath,JSON.stringify(spec));
    const started=Date.now();
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',psFixture,'-Library',library,'-SpecPath',specPath,'-Mode',mode],{encoding:'utf8'});
    assert.equal(result.status,expected,result.stdout+'\n'+result.stderr);
    const output=JSON.parse(result.stdout);
    if(expected===0){
      assert.equal(output.status,'OBSERVED');assert.equal(output.snapshot.profiles.length,2);assert.equal(output.snapshot.acl.length,mode==='native'?3:2);
      const a=Date.parse(output.snapshot.startedUtc),b=Date.parse(output.snapshot.endedUtc);
      assert.ok(started<=a && a<=b && b<=Date.now());assert.match(output.snapshot.userSid,/^S-1-5-21(?:-\d+){4}$/u);
    } else {
      assert.equal(output.status,'FAILED');if(['unbound','sid-mismatch','native-wrong-sid'].includes(mode))assert.equal(output.queries,0);
      if(mode==='spoof-time'){assert.notEqual(output.code,'SPOOF_TIME_ACCEPTED');assert.match(output.code,/Utc/u);}
      if(mode==='native-final-mismatch')assert.match(output.code,/B09_FINAL_PATH/u);
      if(['native-junction','native-probe-junction'].includes(mode))assert.match(output.code,/B09_REPARSE|B09_FINAL_PATH/u);
      if(['sid-mismatch','sid-drift','native-wrong-sid'].includes(mode))assert.match(output.code,/B09_SNAPSHOT_ACCOUNT/u);
    }
  });
}
