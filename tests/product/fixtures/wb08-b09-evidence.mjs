import { createHash } from 'node:crypto';
import path from 'node:path';
import { formatBytes, CASE_RESOURCE_KEYS, ACTIVATION_PROTOCOL } from '../../../desktop/shared/activation-contract.ts';
import { publishedMaterialPath } from '../../../tools/wb08/b09/publication-path.mjs';
import { mappingHeadFacts } from '../../../tools/wb08/b09/mapping-head.mjs';
import { processEventDigest } from '../../../tools/wb08/b09/verify-postcheck.mjs';
export const time = n => `2026-11-24T12:00:${String(n).padStart(2,'0')}Z`;
export const root = 'C:\\B09-Synthetic';
export const sid = 'S-1-15-2-1-2-3-4-5-6-7';
const proc=(pid,n)=>({pid,startedUtc:time(n)});
export function refreshIntegrity(f) {
  const key=p=>p.pid+'@'+Date.parse(p.startedUtc);
  const sessions=f.spec.sessions, jobs=f.spec.jobs;
  const starts=f.evidence.processEvents.filter(e=>e.kind==='start');
  const sessionOf=p=>{
    const s=sessions.find(s=>key(s.root)===key(p));if(s)return s.id;
    return sessionOf(starts.find(e=>key(e.process)===key(p)).parent);
  };
  f.spec.processInventory=starts.map(e=>({sessionId:sessionOf(e.process),process:structuredClone(e.process),parent:structuredClone(e.parent),
    role:sessions.some(s=>key(s.root)===key(e.process))?'main':jobs.some(j=>key(j.host)===key(e.process))?'native-host':jobs.some(j=>key(j.worker)===key(e.process))?'worker':'helper'}));
  f.spec.processEvidence={eventCount:f.evidence.processEvents.length,sha256:processEventDigest(f.evidence.processEvents)};
  f.evidence.coverage.rawEventCount=f.spec.processEvidence.eventCount;
  f.evidence.coverage.rawEventSha256=f.spec.processEvidence.sha256;
}
export function fixture() {
  const first=proc(10,3),host=proc(12,4),worker=proc(11,5),fresh=proc(20,15),helper=proc(21,16);
  const jobId='11111111-1111-4111-8111-111111111111';
  const spec={schemaVersion:2,run:'b09-synthetic-only',scenario:'normal-exit',workspaceId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',releaseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    candidate:{sourceCommit:'a'.repeat(40),zipSha256:'b'.repeat(64)},roots:[root],frozenUtc:time(0),accountSid:'S-1-5-21-1-2-3-1001',
    sessions:[{id:'original',root:first},{id:'reopened',root:fresh}],
    jobs:[{jobId,sessionId:'original',engine:'markitdown',host,worker,profileName:'CaseRedactor.Job.'+jobId,sid,profilePath:root+'\\profiles\\new',
      leasePaths:[root+'\\case\\.path-lease.json'],journalPaths:[root+'\\runtime\\'+jobId+'.sidecar.json'],aclPaths:[root+'\\runtime',root+'\\case']}],
    aclPaths:[root+'\\runtime',root+'\\case'],excludedProfiles:[{profileName:'historical-only',sid:'S-1-15-2-2-2-3-4-5-6-7',path:root+'\\profiles\\history',ownership:'historical'}],
    storage:{caseRoot:root+'\\case\\aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',publishRoot:root+'\\publish',inputRoot:root+'\\input'},materials:[],restartFiles:[],accessPath:'',processInventory:[],processEvidence:{}};
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const format={schemaVersion:2,protocol:ACTIVATION_PROTOCOL,workspaceId:spec.workspaceId,epochId:'66666666-6666-4666-8666-666666666666',rootRole:'case',resourceKeys:[...CASE_RESOURCE_KEYS]};
  spec.mappingActivation={format,records:[{schemaVersion:2,protocol:ACTIVATION_PROTOCOL,workspaceId:spec.workspaceId,epochId:format.epochId,resourceKey:'mapping',sequence:1,
    predecessorDigest:sha(`WB05-GENESIS\n${sha(formatBytes(format))}\nmapping`),operationId:'77777777-7777-4777-8777-777777777777',tokenDigest:'9'.repeat(64),requestDigest:'a'.repeat(64),
    object:{kind:'container',generationId:'88888888-8888-4888-8888-888888888888',bytes:40,sha256:'8'.repeat(64),containerAction:'vault.seal'}}]};
  const pin=(name,path,materialId=null,bytes=10,sha256='c'.repeat(64))=>({name,path,workspaceId:spec.workspaceId,releaseId:spec.releaseId,materialId,bytes,sha256});
  spec.restartFiles=[pin('activation',spec.storage.publishRoot+'\\current.json'),pin('release-manifest',spec.storage.publishRoot+'\\versions\\'+spec.releaseId+'\\manifest.json'),
    pin('signature-ledger',spec.storage.caseRoot+'\\04_审计与恢复\\release-signatures.jsonl'),
    ...Object.entries(mappingHeadFacts(spec.mappingActivation,spec.workspaceId,spec.storage.caseRoot)).map(([name,f])=>pin(name,f.path,null,f.bytes,f.sha256)),
    pin('recovered-mapping',spec.storage.caseRoot+'\\04_审计与恢复\\recovered-mapping.json'),pin('recovery-audit',spec.storage.caseRoot+'\\04_审计与恢复\\audit-log.jsonl')];
  for(let i=1;i<=6;i++) {
    const id='22222222-2222-4222-8222-22222222222'+i;
    const m={materialId:id,sourcePath:spec.storage.inputRoot+'\\'+id+'.txt',archivedPath:spec.storage.caseRoot+'\\01_原始材料\\55555555-5555-4555-8555-555555555555\\'+id+'.txt',
      publishedPath:path.win32.join(spec.storage.publishRoot,publishedMaterialPath(spec.releaseId,id)),bytes:20,sha256:'d'.repeat(64),publishedBytes:30,publishedSha256:'e'.repeat(64)};
    spec.materials.push(m);spec.restartFiles.push(pin('source:'+id,m.sourcePath,id,m.bytes,m.sha256),pin('archived:'+id,m.archivedPath,id,m.bytes,m.sha256),pin('published:'+id,m.publishedPath,id,m.publishedBytes,m.publishedSha256));
  }
  spec.accessPath=publishedMaterialPath(spec.releaseId,spec.materials[0].materialId);
  const profile=spec.jobs[0];
  const snapshot=n=>({startedUtc:time(n),endedUtc:time(n),userSid:spec.accountSid,
    profiles:[{profileName:profile.profileName,sid,path:profile.profilePath,registered:false,present:false,status:'OBSERVED'},
      {profileName:'historical-only',sid:spec.excludedProfiles[0].sid,path:spec.excludedProfiles[0].path,registered:true,present:true,status:'OBSERVED'}],
    acl:spec.aclPaths.map((p,i)=>({path:p,identity:`12345678:000000000000000${i}`,sddl:'O:SYG:SYD:PAI(A;;FA;;;SY)'})),
    residuals:[{path:profile.leasePaths[0],kind:'lease',present:false,status:'OBSERVED'},{path:profile.journalPaths[0],kind:'journal',present:false,status:'OBSERVED'}]});
  const start=(process,parent)=>({kind:'start',process,parent,utc:process.startedUtc,source:'PROCESS_START_EVENT',exitCode:null});
  const exit=(process,n)=>({kind:'exit',process,parent:null,utc:time(n),source:'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',exitCode:0});
  const requestId=n=>'33333333-3333-4333-8333-33333333333'+n;
  const call=(n,sessionId,action,at,request,response)=>({sessionId,process:sessionId==='original'?first:fresh,requestedUtc:time(at),respondedUtc:time(at),
    request:{requestId:requestId(n),action,workspaceId:spec.workspaceId,releaseId:spec.releaseId,...request},response:{requestId:requestId(n),...response}});
  const evidence={schemaVersion:2,run:spec.run,scenario:spec.scenario,workspaceId:spec.workspaceId,releaseId:spec.releaseId,candidate:structuredClone(spec.candidate),
    coverage:{source:'PROCESS_EVENTS_AND_RETAINED_HANDLES',startedUtc:time(1),endedUtc:time(23),droppedEvents:0,errors:[],jobsComplete:true,actualRecoveryRootsObserved:true,rawEventCount:0,rawEventSha256:''},
    sessions:[{id:'original',root:first,closeRequestedUtc:time(11),normalCloseRequested:true,forceUsed:false},{id:'reopened',root:fresh,closeRequestedUtc:time(20),normalCloseRequested:true,forceUsed:false}],
    processEvents:[start(first,null),start(host,first),start(worker,host),exit(worker,8),exit(host,10),exit(first,12),start(fresh,null),start(helper,fresh),exit(helper,18),exit(fresh,21)].map((e,i)=>({...e,seq:i+1})),
    jobs:[{jobId,binding:structuredClone(profile),liveProfile:{profileName:profile.profileName,sid,path:profile.profilePath,registered:true,present:true,status:'OBSERVED',utc:time(4)},
      createdUtc:time(4),preparedUtc:time(4),exitedUtc:time(9),cleanedUtc:time(10),treeReaped:true,runtimeAclRemoved:true,profileDeleted:true}],
    before:snapshot(2),after:snapshot(22),remainingProcesses:[],
    restart:{fromSession:'original',toSession:'reopened',workspaceId:spec.workspaceId,releaseId:spec.releaseId,filesBefore:structuredClone(spec.restartFiles),filesAfter:structuredClone(spec.restartFiles),mappingBefore:structuredClone(spec.mappingActivation),mappingAfter:structuredClone(spec.mappingActivation),
      access:{grant:call(1,'original','access.grant',6,{ttlMs:300000,clientTokenFingerprint:'6'.repeat(64)},{ok:true,grantFingerprint:'1'.repeat(64),releaseId:spec.releaseId,manifestSha256:'c'.repeat(64),ttlMs:300000}),
        positiveRead:call(2,'original','access.read',7,{path:spec.accessPath,grantFingerprint:'1'.repeat(64)},{ok:true,releaseId:spec.releaseId,bodyBytes:30,bodySha256:'e'.repeat(64)}),
        refusedRead:call(3,'reopened','access.read',17,{path:spec.accessPath,grantFingerprint:'1'.repeat(64)},{ok:false,error:{code:'PATH_REVOKED'}})},
      recovery:{confirmation:call(4,'original','recovery.confirm',6,{warningSha256:'7'.repeat(64)},{ok:true,grantFingerprint:'3'.repeat(64),warningSha256:'7'.repeat(64)}),
        completedRun:call(5,'original','recovery.run',7,{grantFingerprint:'3'.repeat(64),clientTokenFingerprint:'4'.repeat(64)},{ok:true,containerSha256:'c'.repeat(64),recordCount:8,valueCount:8}),
        refusedRun:call(6,'reopened','recovery.run',17,{grantFingerprint:'3'.repeat(64),clientTokenFingerprint:'5'.repeat(64)},{ok:false,error:{code:'SENSITIVE_RECOVERY_GRANT_UNKNOWN'}})}},
    receipts:{tasksAbsent:true,windowClosed:true,proves:'SCOPED_ONLY'},scenarioCoverage:{normalExit:true,cancel:'NOT_COVERED',abnormalExit:'NOT_COVERED',powerLoss:'NOT_COVERED'},
    productDeletion:{status:'NOT_COVERED',source:'docs/项目进度看板.md#WB08-DELETE-HANDOFF'}};
  const result={spec,evidence};refreshIntegrity(result);return result;
}
