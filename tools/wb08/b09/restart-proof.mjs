// Metadata projections of actual Main calls: raw secrets/body never belong here.
import path from 'node:path';
import { publishedMaterialPath } from './publication-path.mjs';
import { mappingHeadFacts } from './mapping-head.mjs';
export function verifyRestart(spec, restart, context) {
  const {need,obj,list,indexed,sameSet,text,sha,utc,identity,scoped,sessions,processes,sessionOf,eq} = context;
  obj(spec.storage, 'caseRoot publishRoot inputRoot');
  for (const p of Object.values(spec.storage)) scoped(p);
  need(path.win32.basename(spec.storage.caseRoot).toLowerCase()===spec.workspaceId.toLowerCase(),'CASE_ROOT');
  const materials = indexed(list(spec.materials), m => {
    obj(m, 'materialId sourcePath archivedPath publishedPath bytes sha256 publishedBytes publishedSha256');
    need(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(m.materialId), 'MATERIAL_ID');
    for (const p of [m.sourcePath,m.archivedPath,m.publishedPath]) scoped(p);
    need(m.sourcePath.startsWith(spec.storage.inputRoot+'\\') && m.archivedPath.startsWith(spec.storage.caseRoot+'\\01_原始材料\\'), 'MATERIAL_PATH');
    const archived=path.win32.relative(spec.storage.caseRoot+'\\01_原始材料',m.archivedPath).split('\\');
    need(archived.length===2 && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(archived[0]) &&
      archived[1].startsWith(m.materialId+'.') && /^\.(?:txt|docx|html?|pdf)$/iu.test(archived[1].slice(m.materialId.length)),'MATERIAL_PATH');
    need(m.publishedPath === path.win32.join(spec.storage.publishRoot,publishedMaterialPath(spec.releaseId,m.materialId)), 'MATERIAL_PATH');
    return m.materialId;
  });
  need(materials.size === 6, 'MATERIAL_COVERAGE');
  const expected = new Map();
  const readHead = value => {
    try { return mappingHeadFacts(value, spec.workspaceId, spec.storage.caseRoot); }
    catch { need(false, 'MAPPING_ACTIVATION'); }
  };
  const mapping=readHead(spec.mappingActivation);
  for(const observed of [restart.mappingBefore,restart.mappingAfter]) need(eq(mapping,readHead(observed)),'MAPPING_HEAD_DRIFT');
  const fixed = {
    activation:p=>p === path.win32.join(spec.storage.publishRoot,'current.json') ||
      p.startsWith(spec.storage.publishRoot+'\\activation-v2\\successors\\') && /^next-[a-f0-9]{64}\.json$/u.test(p.slice((spec.storage.publishRoot+'\\activation-v2\\successors\\').length)),
    'release-manifest':p=>p===path.win32.join(spec.storage.publishRoot,'versions',spec.releaseId,'manifest.json'),
    'signature-ledger':p=>p===path.win32.join(spec.storage.caseRoot,'04_审计与恢复','release-signatures.jsonl'),
    ...Object.fromEntries(Object.entries(mapping).map(([name,fact])=>[name,p=>p===fact.path])),
    'recovered-mapping':p=>p===path.win32.join(spec.storage.caseRoot,'04_审计与恢复','recovered-mapping.json'),
    'recovery-audit':p=>p===path.win32.join(spec.storage.caseRoot,'04_审计与恢复','audit-log.jsonl'),
  };
  const pins = rows => indexed(list(rows), p => {
    obj(p, 'name path workspaceId releaseId materialId bytes sha256');
    text(p.name); scoped(p.path); sha(p.sha256);
    need(Number.isSafeInteger(p.bytes) && p.bytes > 0 && p.sha256 !== 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'FILE_BYTES');
    need(p.workspaceId === spec.workspaceId && p.releaseId === spec.releaseId, 'FILE_CONTEXT'); return p.name;
  });
  const frozen = pins(spec.restartFiles);
  for (const [name, matches] of Object.entries(fixed)) {
    const p=frozen.get(name); need(p && p.materialId===null && matches(p.path), 'REQUIRED_RESTART_FILE');expected.set(name,p);
  }
  for(const [name,fact] of Object.entries(mapping)) need(frozen.get(name).bytes===fact.bytes && frozen.get(name).sha256===fact.sha256,'MAPPING_PIN_BINDING');
  for (const m of materials.values()) for (const kind of ['source','archived','published']) {
    const name=kind+':'+m.materialId, p=frozen.get(name), published=kind==='published';
    need(p && p.materialId===m.materialId && p.path===m[kind==='source'?'sourcePath':kind==='archived'?'archivedPath':'publishedPath'] &&
      p.bytes===m[published?'publishedBytes':'bytes'] && p.sha256===m[published?'publishedSha256':'sha256'], 'REQUIRED_RESTART_FILE');
    expected.set(name,p);
  }
  sameSet(expected,frozen,'REQUIRED_RESTART_FILE');
  need(new Set([...frozen.values()].map(p=>scoped(p.path))).size===frozen.size,'FILE_PATH_ALIAS');
  const before=pins(restart.filesBefore), after=pins(restart.filesAfter);
  sameSet(frozen,before,'REOPEN_FILES');sameSet(frozen,after,'REOPEN_FILES');
  for (const [name,p] of frozen) need(eq(p,before.get(name)) && eq(p,after.get(name)),'REOPEN_FILE_DRIFT');
  need(restart.fromSession !== restart.toSession && sessions.has(restart.fromSession) && sessions.has(restart.toSession), 'RESTART_BINDING');
  need(restart.workspaceId===spec.workspaceId && restart.releaseId===spec.releaseId,'REOPEN_IDENTITY');
  const old=sessions.get(restart.fromSession), fresh=sessions.get(restart.toSession), freshBirth=utc(fresh.root.startedUtc);
  need(identity(old.root)!==identity(fresh.root),'RESTART_PROCESS');
  need(utc(old.root.startedUtc)<freshBirth && ![...sessions.values()].some(s=>utc(s.root.startedUtc)>utc(old.root.startedUtc) && utc(s.root.startedUtc)<freshBirth),'RESTART_BINDING');
  const previous=new Set([...sessions.values()].filter(s=>utc(s.root.startedUtc)<freshBirth).map(s=>s.id));
  for (const [id,p] of processes) if(previous.has(sessionOf(id))) need(p.exit<freshBirth,'OLD_CHILD_AT_RESTART');
  for(const j of spec.jobs) if(previous.has(j.sessionId)) {
    const e=context.jobEvidence.get(j.jobId);need(utc(e.exitedUtc)<freshBirth && utc(e.cleanedUtc)<freshBirth,'OLD_JOB_AT_RESTART');
  }
  const ids=new Set();
  const call=(c,session,action,keys)=>{
    obj(c,'sessionId process requestedUtc respondedUtc request response');
    need(c.sessionId===session.id && identity(c.process)===identity(session.root),'REQUEST_PROCESS');
    const a=utc(c.requestedUtc),b=utc(c.respondedUtc);
    need(utc(session.root.startedUtc)<=a && a<=b && b<processes.get(identity(session.root)).exit,'REQUEST_TIME');
    obj(c.request,'requestId action workspaceId releaseId '+keys);
    need(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(c.request.requestId) && !ids.has(c.request.requestId.toLowerCase()),'REQUEST_ID');ids.add(c.request.requestId.toLowerCase());
    need(c.request.action===action && c.request.workspaceId===spec.workspaceId && c.request.releaseId===spec.releaseId,'REQUEST_CONTEXT');
    need(c.response.requestId===c.request.requestId,'RESPONSE_REQUEST_ID');return c;
  };
  const refused=(c,code)=>{obj(c.response,'requestId ok error');obj(c.response.error,'code');need(c.response.ok===false && c.response.error.code===code,'OLD_GRANT_NOT_REFUSED');};
  const access=obj(restart.access,'grant positiveRead refusedRead');
  const grant=call(access.grant,old,'access.grant','ttlMs clientTokenFingerprint');sha(grant.request.clientTokenFingerprint);
  obj(grant.response,'requestId ok grantFingerprint releaseId manifestSha256 ttlMs');sha(grant.response.grantFingerprint);
  need(grant.response.ok===true && grant.response.releaseId===spec.releaseId && grant.response.manifestSha256===frozen.get('release-manifest').sha256,'GRANT_BINDING');
  need(Number.isSafeInteger(grant.request.ttlMs) && grant.request.ttlMs>=1000 && grant.request.ttlMs<=300000 && grant.request.ttlMs===grant.response.ttlMs,'ACCESS_TTL');
  const positive=call(access.positiveRead,old,'access.read','path grantFingerprint');
  const denied=call(access.refusedRead,fresh,'access.read','path grantFingerprint');
  need(positive.request.path===spec.accessPath && denied.request.path===spec.accessPath &&
    positive.request.grantFingerprint===grant.response.grantFingerprint && denied.request.grantFingerprint===grant.response.grantFingerprint,'ACCESS_REQUEST_BINDING');
  const material=[...frozen.values()].find(p=>p.name.startsWith('published:') &&
    publishedMaterialPath(spec.releaseId,p.materialId)===spec.accessPath);
  need(material,'ACCESS_PATH');
  obj(positive.response,'requestId ok releaseId bodyBytes bodySha256');
  need(positive.response.ok===true && positive.response.releaseId===spec.releaseId && positive.response.bodyBytes===material.bytes && positive.response.bodySha256===material.sha256,'POSITIVE_READ_BINDING');
  const expires=utc(grant.requestedUtc)+BigInt(grant.request.ttlMs)*10000n;
  need(utc(grant.respondedUtc)<=utc(positive.requestedUtc) && utc(positive.respondedUtc)<expires && utc(denied.respondedUtc)<expires,'ACCESS_TTL');
  refused(denied,'PATH_REVOKED');
  const recovery=obj(restart.recovery,'confirmation completedRun refusedRun');
  const confirmation=call(recovery.confirmation,old,'recovery.confirm','warningSha256');sha(confirmation.request.warningSha256);
  obj(confirmation.response,'requestId ok grantFingerprint warningSha256');sha(confirmation.response.grantFingerprint);
  need(confirmation.response.ok===true && confirmation.response.warningSha256===confirmation.request.warningSha256,'RECOVERY_CONFIRMATION');
  const completed=call(recovery.completedRun,old,'recovery.run','grantFingerprint clientTokenFingerprint');
  const deniedRun=call(recovery.refusedRun,fresh,'recovery.run','grantFingerprint clientTokenFingerprint');
  for(const c of [completed,deniedRun]) {sha(c.request.clientTokenFingerprint);need(c.request.grantFingerprint===confirmation.response.grantFingerprint,'RECOVERY_REQUEST_BINDING');}
  need(completed.request.clientTokenFingerprint!==deniedRun.request.clientTokenFingerprint,'SAME_TOKEN_REPLAY_NOT_REFUSAL');
  need(utc(confirmation.respondedUtc)<=utc(completed.requestedUtc),'RECOVERY_CONFIRMATION');
  obj(completed.response,'requestId ok containerSha256 recordCount valueCount');
  need(completed.response.ok===true && completed.response.containerSha256===frozen.get('recovered-mapping').sha256 &&
    Number.isSafeInteger(completed.response.recordCount) && completed.response.recordCount>0 && Number.isSafeInteger(completed.response.valueCount) && completed.response.valueCount>0,'RECOVERY_RESULT');
  refused(deniedRun,'SENSITIVE_RECOVERY_GRANT_UNKNOWN');
}
