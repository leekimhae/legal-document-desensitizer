// Offline, fail-closed evidence verifier. No product, process or filesystem mutations.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validSddl, validSid, parseSddlSids } from './sddl.mjs';
import { verifyRestart } from './restart-proof.mjs';

export class B09ValidationError extends Error {
  constructor(code) { super(`B09_${code}`); }
}
const fail = code => { throw new B09ValidationError(code); };
const need = (condition, code) => { if (!condition) fail(code); };
const obj = (value, keys) => {
  need(value && typeof value === 'object' && !Array.isArray(value), 'MISSING_OBJECT');
  const expected = keys.split(' ');
  need(Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key)), 'EVIDENCE_SHAPE');
  return value;
};
const list = value => { need(Array.isArray(value), 'MISSING_ARRAY'); return value; };
const nonempty = value => { need(list(value).length > 0, 'EMPTY_COVERAGE'); return value; };
const text = value => { need(typeof value === 'string' && value.length > 0, 'MISSING_TEXT'); return value; };
const sha = value => { need(typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value), 'DIGEST'); return value; };
export const utc = value => {
  need(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?Z$/u.test(value) && Number.isFinite(Date.parse(value)), 'UTC');
  const seconds = value.slice(0, 19) + 'Z';
  need(new Date(Date.parse(seconds)).toISOString().slice(0, 19) === value.slice(0, 19), 'UTC');
  const fraction = value.includes('.') ? value.slice(20, -1).padEnd(7, '0') : '0000000';
  return BigInt(Date.parse(seconds)) * 10000n + BigInt(fraction);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function boundPath(value) {
  text(value);
  // Windows local absolute paths only; prohibit aliases, ADS, dot segments and device paths.
  need(/^[a-z]:\\/iu.test(value) && !/[/"<>|?*]/u.test(value) && [...value].every(c => c.charCodeAt(0) > 31) && !value.slice(2).includes(':'), 'PATH');
  need(value.slice(3).split('\\').every(p => p && p !== '.' && p !== '..' && !/[. ]$/u.test(p)), 'PATH');
  return value.toLowerCase();
}
const indexed = (rows, key) => {
  const result = new Map();
  for (const row of list(rows)) { const id = key(row); need(!result.has(id), 'DUPLICATE'); result.set(id, row); }
  return result;
};
const sameSet = (a, b, code) => need(a.size === b.size && [...a.keys()].every(k => b.has(k)), code);
const identity = value => {
  obj(value, 'pid startedUtc');
  need(Number.isSafeInteger(value.pid) && value.pid > 0 && value.pid <= 0xffffffff, 'PID');
  return `${value.pid}@${utc(value.startedUtc)}`;
};
const candidate = value => {
  obj(value, 'sourceCommit zipSha256');
  need(typeof value.sourceCommit === 'string' && /^[a-f0-9]{40}$/u.test(value.sourceCommit), 'SOURCE_COMMIT');
  sha(value.zipSha256); return value;
};
export const processEventDigest = events => createHash('sha256').update(JSON.stringify(events)).digest('hex');

export function verifyPostcheck(spec, evidence) {
  const segmented = Object.hasOwn(spec ?? {}, 'dynamicAclPaths');
  const mainProjection = Object.hasOwn(spec ?? {}, 'mainRecoveryRoot');
  obj(spec, 'schemaVersion run scenario workspaceId releaseId candidate roots sessions jobs aclPaths excludedProfiles frozenUtc accountSid processInventory processEvidence storage materials restartFiles accessPath mappingActivation' + (segmented ? ' dynamicAclPaths' : '') + (mainProjection ? ' mainRecoveryRoot' : ''));
  need(typeof spec.run === 'string' && /^[a-z0-9][a-z0-9._-]{2,63}$/iu.test(spec.run), 'RUN_ID');
  need(typeof spec.accountSid === 'string' && /^S-1-5-21(?:-\d+){4}$/u.test(spec.accountSid) && validSid(spec.accountSid), 'ACCOUNT_SID');
  for(const id of [spec.workspaceId,spec.releaseId])need(typeof id==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(id),'CONTEXT_ID');
  obj(evidence, 'schemaVersion run scenario workspaceId releaseId candidate coverage sessions processEvents jobs before after remainingProcesses restart receipts scenarioCoverage productDeletion' + (segmented ? ' aclCheckpoints' : '') + (mainProjection ? ' mainRecoveryRoots' : ''));
  need(spec.schemaVersion === 2 && evidence.schemaVersion === 2, 'SCHEMA');
  need(spec.scenario === 'normal-exit' && evidence.scenario === spec.scenario, 'SCENARIO');
  for (const key of ['run', 'workspaceId', 'releaseId']) need(text(spec[key]) === evidence[key], 'RUN_BINDING');
  need(eq(candidate(spec.candidate), candidate(evidence.candidate)), 'CANDIDATE_BINDING');
  const roots = indexed(nonempty(spec.roots), boundPath);
  const scoped = value => {
    const p = boundPath(value);
    need([...roots.keys()].some(root => p === root || p.startsWith(root + '\\')), 'UNBOUND_PATH');
    return p;
  };
  const start = utc(spec.frozenUtc);
  const coverage = obj(evidence.coverage, 'source startedUtc endedUtc droppedEvents errors jobsComplete actualRecoveryRootsObserved rawEventCount rawEventSha256');
  need(coverage.source === 'PROCESS_EVENTS_AND_RETAINED_HANDLES' && coverage.droppedEvents === 0 && list(coverage.errors).length === 0 &&
    coverage.jobsComplete === true && coverage.actualRecoveryRootsObserved === true, 'CONTINUITY_UNPROVEN');
  const from = utc(coverage.startedUtc), until = utc(coverage.endedUtc);
  need(start <= from && from < until, 'CAPTURE_INTERVAL');
  const sessions = indexed(nonempty(spec.sessions), s => {
    obj(s, 'id root');
    need(typeof s.id === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/iu.test(s.id), 'SESSION_ID');
    identity(s.root); return s.id;
  });
  need(sessions.size >= 2, 'RESTART_MISSING');
  const observed = indexed(nonempty(evidence.sessions), s => {
    obj(s, 'id root closeRequestedUtc normalCloseRequested forceUsed'); identity(s.root);
    need(s.normalCloseRequested === true && s.forceUsed === false, 'NOT_NORMAL_EXIT');
    need(utc(s.closeRequestedUtc) >= utc(s.root.startedUtc), 'CLOSE_ORDER');
    return s.id;
  });
  sameSet(sessions, observed, 'SESSION_COVERAGE');
  for (const [id, s] of sessions) need(identity(s.root) === identity(observed.get(id).root), 'SESSION_IDENTITY');
  const rootIds = indexed([...sessions.values()], s => identity(s.root));
  need(list(evidence.remainingProcesses).length === 0, 'RESIDUAL_PROCESS');
  // Every process, including Electron helpers, native hosts, workers and short-lived
  // descendants outside the install, needs a birth and retained-handle exit event.
  const processes = new Map(); let lastUtc = from;
  for (const [index, e] of nonempty(evidence.processEvents).entries()) {
    obj(e, 'seq kind process parent utc source exitCode');
    need(e.seq === index + 1, 'EVENT_SEQUENCE');
    const when = utc(e.utc), id = identity(e.process);
    need(when >= lastUtc && when <= until, 'EVENT_TIME'); lastUtc = when;
    if (e.kind === 'start') {
      need(e.source === 'PROCESS_START_EVENT' && e.exitCode === null && when === utc(e.process.startedUtc) && !processes.has(id), 'PROCESS_BIRTH');
      const parent = e.parent === null ? null : identity(e.parent);
      if (rootIds.has(id)) need(parent === null, 'ROOT_PARENT');
      else need(parent !== null && processes.has(parent) && processes.get(parent).exit === null, 'PARENT_UNPROVEN');
      need(![...processes.values()].some(p => p.process.pid === e.process.pid && p.exit === null), 'PID_REUSE');
      processes.set(id, {process:e.process, parent, exit:null});
    } else {
      need(e.kind === 'exit' && e.source === 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE', 'EXIT_SOURCE');
      need(Number.isInteger(e.exitCode) && e.exitCode >= -0x80000000 && e.exitCode <= 0x7fffffff &&
        (!rootIds.has(id) || e.exitCode === 0), 'EXIT_CODE');
      const process = processes.get(id);
      need(e.parent === null && process && process.exit === null && when >= utc(e.process.startedUtc), 'EXIT_IDENTITY');
      process.exit = when;
    }
  }
  for (const [id, p] of processes) {
    need(p.exit !== null, 'CHILD_EXIT_MISSING');
    if (rootIds.has(id)) {
      const session = [...observed.values()].find(s => identity(s.root) === id);
      need(utc(session.closeRequestedUtc) <= p.exit, 'CLOSE_ORDER');
    }
  }
  for (const id of rootIds.keys()) need(processes.has(id), 'ROOT_MISSING');
  if (mainProjection) {
    const expectedRoot = scoped(spec.mainRecoveryRoot);
    const bindings = indexed(evidence.mainRecoveryRoots, r => {
      obj(r, 'sessionId process utc recoveryRoot source');
      const session = sessions.get(r.sessionId), id = identity(r.process), at = utc(r.utc);
      need(r.source === 'MAIN_EFFECTIVE_RECOVERY_ROOT' && session && identity(session.root) === id && scoped(r.recoveryRoot) === expectedRoot &&
        utc(r.process.startedUtc) <= at && at < processes.get(id).exit, 'MAIN_RECOVERY_ROOT_BINDING');
      return r.sessionId;
    });
    sameSet(sessions, bindings, 'MAIN_RECOVERY_ROOT_COVERAGE');
  }
  // A descendant may outlive its parent, but never the continuous recorder or
  // the next ordinary launch; follow stored identities rather than recycled PIDs.
  const sessionOf = id => {
    let cursor = id;
    while (cursor && !rootIds.has(cursor)) cursor = processes.get(cursor)?.parent;
    need(cursor && rootIds.has(cursor), 'TREE_UNBOUND');
    return [...sessions.values()].find(s => identity(s.root) === cursor).id;
  };
  const jobs = indexed(nonempty(spec.jobs), j => {
    obj(j, 'jobId sessionId engine host worker profileName sid profilePath leasePaths journalPaths aclPaths');
    need(typeof j.jobId === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(j.jobId), 'JOB_ID');
    need(sessions.has(j.sessionId), 'JOB_SESSION');
    need(['markitdown', 'mineru'].includes(j.engine), 'UNKNOWN_JOB_ENGINE');
    const prefix = j.engine === 'mineru' ? 'CaseRedactor.Mineru.Job.' : 'CaseRedactor.Job.';
    need(j.profileName === prefix + j.jobId && /^S-1-15-2(?:-\d+){7}$/u.test(j.sid) && validSid(j.sid), 'PROFILE_BINDING');
    scoped(j.profilePath);
    const worker = identity(j.worker);
    need(processes.has(worker) && sessionOf(worker) === j.sessionId && !rootIds.has(worker), 'WORKER_UNBOUND');
    const host=identity(j.host);
    need(processes.has(host) && sessionOf(host)===j.sessionId && !rootIds.has(host) && host!==worker &&
      processes.get(worker).parent===host && processes.get(host).parent===identity(sessions.get(j.sessionId).root) &&
      utc(j.host.startedUtc)<=utc(j.worker.startedUtc) && processes.get(worker).exit<=processes.get(host).exit,'HOST_LIFECYCLE');
    for (const paths of [j.leasePaths, j.journalPaths, j.aclPaths]) indexed(nonempty(paths), scoped);
    for (const p of j.journalPaths) need(path.win32.basename(p) === j.jobId + '.sidecar.json', 'JOURNAL_BINDING');
    if (mainProjection) {
      need(j.journalPaths.length === 1 && boundPath(path.win32.dirname(j.journalPaths[0])) === boundPath(spec.mainRecoveryRoot), 'JOURNAL_BINDING');
    }
    for (const p of j.leasePaths) need(/^\.path-lease(?:-[a-f0-9-]+)?\.json$/u.test(path.win32.basename(p)), 'LEASE_BINDING');
    return j.jobId;
  });
  const jobEvidence = indexed(nonempty(evidence.jobs), j => {
    obj(j, 'jobId binding liveProfile createdUtc preparedUtc exitedUtc cleanedUtc treeReaped runtimeAclRemoved profileDeleted');
    need(j.treeReaped === true && j.runtimeAclRemoved === true && j.profileDeleted === true, 'NATIVE_CLEANUP_UNPROVEN');
    return j.jobId;
  });
  sameSet(jobs, jobEvidence, 'JOB_COVERAGE');
  const expectedProfiles = indexed([...jobs.values()], j => scoped(j.profilePath));
  need(new Set([...jobs.values()].map(j => j.profileName)).size === jobs.size && new Set([...jobs.values()].map(j => j.sid)).size === jobs.size, 'PROFILE_ALIAS');
  need(new Set([...jobs.values()].map(j => identity(j.worker))).size === jobs.size, 'WORKER_ALIAS');
  const excluded = indexed(list(spec.excludedProfiles), p => {
    obj(p, 'profileName sid path ownership'); text(p.profileName);
    need(typeof p.sid === 'string' && /^S-1-15-2(?:-\d+){7}$/u.test(p.sid) && validSid(p.sid), 'PROFILE_BINDING');
    need(![...jobs.values()].some(j => j.sid === p.sid || j.profileName === p.profileName), 'PROFILE_ALIAS');
    need(['historical', 'external'].includes(p.ownership), 'UNKNOWN_PROFILE_OWNERSHIP');
    const key = scoped(p.path); need(!expectedProfiles.has(key), 'PROFILE_ALIAS'); return key;
  });
  const staticAcls = indexed(nonempty(spec.aclPaths), scoped);
  const dynamicAcls = indexed(segmented ? nonempty(spec.dynamicAclPaths) : [], p => {
    const key = scoped(p);
    need(!staticAcls.has(key) && !roots.has(key), 'ACL_CHECKPOINT_TARGET');
    return key;
  });
  const acls = new Map([...staticAcls, ...dynamicAcls]);
  const jobDynamicPaths = new Map(), referencedDynamic = new Map();
  const leasePaths = new Map(), journalPaths = new Map();
  for (const j of jobs.values()) {
    for (const p of j.leasePaths) leasePaths.set(scoped(p), true);
    for (const p of j.journalPaths) journalPaths.set(scoped(p), true);
    const paths = new Map();
    for (const p of j.aclPaths) {
      const key = scoped(p);
      need(acls.has(key), 'ACL_TARGET_MISSING');
      if (dynamicAcls.has(key)) { paths.set(key, p); referencedDynamic.set(key, p); }
    }
    if (paths.size) jobDynamicPaths.set(j.jobId, paths);
  }
  sameSet(dynamicAcls, referencedDynamic, 'ACL_CHECKPOINT_TARGET');
  const observedAbsence = segmented && Object.hasOwn(evidence.before ?? {}, 'dynamicAclAbsent');
  const before = obj(evidence.before, 'startedUtc endedUtc userSid profiles acl residuals' + (observedAbsence ? ' dynamicAclAbsent' : ''));
  const after = obj(evidence.after, 'startedUtc endedUtc userSid profiles acl residuals');
  need(before.userSid===spec.accountSid && after.userSid===spec.accountSid,'SNAPSHOT_ACCOUNT');
  const beforeStart=utc(before.startedUtc), beforeUtc=utc(before.endedUtc), afterUtc=utc(after.startedUtc), afterEnd=utc(after.endedUtc);
  need(from<=beforeStart && beforeStart<=beforeUtc && beforeUtc<afterUtc && afterUtc<=afterEnd && afterEnd<=until,'SNAPSHOT_INTERVAL');
  for (const p of processes.values()) need(beforeUtc < utc(p.process.startedUtc) && p.exit < afterUtc, 'SNAPSHOT_NOT_BRACKETING_RUN');
  for (const [id, j] of jobs) {
    const e = jobEvidence.get(id), worker = processes.get(identity(j.worker));
    need(eq(e.binding, j), 'LIVE_JOB_BINDING');
    const live = obj(e.liveProfile, 'profileName sid path registered present status utc');
    need(live.status === 'OBSERVED' && live.profileName === j.profileName && live.sid === j.sid &&
      scoped(live.path) === scoped(j.profilePath) && live.registered === true && live.present === true, 'LIVE_PROFILE_BINDING');
    need(utc(e.createdUtc) >= utc(sessions.get(j.sessionId).root.startedUtc) &&
      utc(e.createdUtc) <= utc(live.utc) && utc(live.utc) < utc(e.cleanedUtc), 'LIVE_PROFILE_TIMELINE');
    need(beforeUtc < utc(e.createdUtc) && utc(e.createdUtc) <= utc(e.preparedUtc) && utc(e.preparedUtc) <= utc(j.worker.startedUtc) &&
      worker.exit <= utc(e.exitedUtc) && utc(e.exitedUtc) <= utc(e.cleanedUtc) && utc(e.cleanedUtc) < afterUtc, 'JOB_TIMELINE');
    need(utc(j.host.startedUtc)<=utc(e.createdUtc) && utc(e.cleanedUtc)<=processes.get(identity(j.host)).exit,'HOST_CLEANUP_TIME');
  }
  const profileRows = snapshot => indexed(snapshot.profiles, p => {
    obj(p, 'profileName sid path registered present status');
    need(p.status === 'OBSERVED' && typeof p.registered === 'boolean' && typeof p.present === 'boolean', 'UNKNOWN_PROFILE');
    const key = scoped(p.path), expected = expectedProfiles.get(key) ?? excluded.get(key);
    need(expected && expected.profileName === p.profileName && expected.sid === p.sid, 'UNBOUND_PROFILE');
    return key;
  });
  const bp = profileRows(before), ap = profileRows(after);
  const allProfiles = new Map([...expectedProfiles, ...excluded]);
  sameSet(allProfiles, bp, 'PROFILE_COVERAGE'); sameSet(allProfiles, ap, 'PROFILE_COVERAGE');
  for (const key of expectedProfiles.keys()) need(bp.get(key).registered === false && bp.get(key).present === false &&
    ap.get(key).registered === false && ap.get(key).present === false, 'RESIDUAL_PROFILE');
  for (const key of excluded.keys()) need(eq(bp.get(key), ap.get(key)), 'EXTERNAL_PROFILE_DRIFT');
  const aclRows = snapshot => indexed(snapshot.acl, row => {
    obj(row, 'path identity sddl'); scoped(row.path);
    need(typeof row.identity === 'string' && /^[a-f0-9]{8}:[a-f0-9]{16}$/u.test(row.identity) && validSddl(row.sddl), 'ACL_BASELINE');
    return scoped(row.path);
  });
  const ba = aclRows(before), aa = aclRows(after);
  sameSet(staticAcls, ba, 'ACL_COVERAGE'); sameSet(acls, aa, 'ACL_COVERAGE');
  const compareAcl = (baseline, key) => {
    need(baseline.identity === aa.get(key).identity && baseline.sddl === aa.get(key).sddl, 'ACL_DRIFT');
  };
  for (const [key, row] of ba) compareAcl(row, key);
  if (segmented) {
    if (observedAbsence) {
      const absent = indexed(before.dynamicAclAbsent, scoped);
      need(absent.size > 0 && [...absent.keys()].every(p => dynamicAcls.has(p)), 'ACL_CHECKPOINT_ABSENCE');
    }
    const checkpoints = indexed(evidence.aclCheckpoints, c => {
      obj(c, 'jobId userSid startedUtc endedUtc firstGrantRequestedUtc acl');
      return c.jobId;
    });
    sameSet(jobDynamicPaths, checkpoints, 'ACL_CHECKPOINT_COVERAGE');
    const byTarget = new Map();
    for (const [jobId, c] of checkpoints) {
      const job = jobEvidence.get(jobId), sampledStart = utc(c.startedUtc), sampledEnd = utc(c.endedUtc), grant = utc(c.firstGrantRequestedUtc);
      need(c.userSid === spec.accountSid, 'SNAPSHOT_ACCOUNT');
      need(utc(job.createdUtc)<=sampledStart && sampledStart<=sampledEnd && sampledEnd<grant && grant<=utc(job.preparedUtc), 'ACL_CHECKPOINT_TIME');
      const rows = aclRows(c);
      sameSet(jobDynamicPaths.get(jobId), rows, 'ACL_CHECKPOINT_COVERAGE');
      for (const [key, row] of rows) {
        compareAcl(row, key);
        if (!byTarget.has(key)) byTarget.set(key, []);
        byTarget.get(key).push({ start: sampledStart, cleaned: utc(job.cleanedUtc) });
      }
    }
    for (const spans of byTarget.values()) {
      spans.sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
      for (let i = 1; i < spans.length; i++) need(spans[i - 1].cleaned < spans[i].start, 'ACL_CHECKPOINT_OVERLAP');
    }
  }
  for (const key of acls.keys()) {
    const sids=parseSddlSids(aa.get(key).sddl);
    for (const j of jobs.values()) need(!sids.has(j.sid), 'RESIDUAL_SID_ACE');
  }
  const residuals = snapshot => indexed(snapshot.residuals, row => {
    obj(row, 'path kind present status');
    need(row.status === 'OBSERVED' && row.present === false, 'RESIDUAL_LEASE_JOURNAL');
    need(row.kind === 'lease' || row.kind === 'journal', 'RESIDUAL_KIND');
    const key = scoped(row.path);
    need((row.kind === 'lease' ? leasePaths : journalPaths).has(key), 'UNBOUND_RESIDUAL');
    return `${row.kind}:${key}`;
  });
  const expectedResiduals = new Map([...leasePaths.keys()].map(p => [`lease:${p}`, true]).concat([...journalPaths.keys()].map(p => [`journal:${p}`, true])));
  sameSet(expectedResiduals, residuals(before), 'RESIDUAL_COVERAGE'); sameSet(expectedResiduals, residuals(after), 'RESIDUAL_COVERAGE');
  const restart = obj(evidence.restart, 'fromSession toSession workspaceId releaseId filesBefore filesAfter access recovery mappingBefore mappingAfter');
  verifyRestart(spec,restart,{need,obj,list,indexed,sameSet,text,sha,utc,identity,scoped,sessions,processes,sessionOf,eq,jobEvidence});
  const inventory=indexed(nonempty(spec.processInventory),p=>{
    obj(p,'sessionId process parent role');
    need(sessions.has(p.sessionId) && ['main','native-host','worker','helper'].includes(p.role),'PROCESS_INVENTORY');
    return identity(p.process);
  });
  sameSet(inventory,processes,'PROCESS_INVENTORY');
  for(const [id,p] of inventory) need(sessionOf(id)===p.sessionId && processes.get(id).parent===(p.parent===null?null:identity(p.parent)) &&
    (p.role==='main')===rootIds.has(id),'PROCESS_INVENTORY');
  for(const j of jobs.values()) need(inventory.get(identity(j.host)).role==='native-host' && inventory.get(identity(j.worker)).role==='worker','PROCESS_INVENTORY');
  sameSet(indexed([...jobs.values()],j=>identity(j.host)),new Map([...inventory].filter(([,p])=>p.role==='native-host')),'PROCESS_INVENTORY');
  sameSet(indexed([...jobs.values()],j=>identity(j.worker)),new Map([...inventory].filter(([,p])=>p.role==='worker')),'PROCESS_INVENTORY');
  obj(spec.processEvidence,'eventCount sha256');sha(spec.processEvidence.sha256);sha(coverage.rawEventSha256);
  need(spec.processEvidence.eventCount===evidence.processEvents.length && coverage.rawEventCount===spec.processEvidence.eventCount &&
    spec.processEvidence.sha256===coverage.rawEventSha256 && processEventDigest(evidence.processEvents)===coverage.rawEventSha256,'RAW_EVENT_INTEGRITY');
  obj(evidence.receipts, 'tasksAbsent windowClosed proves');
  need(evidence.receipts.proves === 'SCOPED_ONLY' && typeof evidence.receipts.tasksAbsent === 'boolean' && typeof evidence.receipts.windowClosed === 'boolean', 'RECEIPT_SCOPE');
  need(eq(evidence.scenarioCoverage, {normalExit:true,cancel:'NOT_COVERED',abnormalExit:'NOT_COVERED',powerLoss:'NOT_COVERED'}), 'SCENARIO_OVERCLAIM');
  need(eq(evidence.productDeletion, {status:'NOT_COVERED',source:'docs/项目进度看板.md#WB08-DELETE-HANDOFF'}), 'DELETION_OVERCLAIM');
  return {schemaVersion:2,runSha256:createHash('sha256').update(spec.run,'utf8').digest('hex'),status:'SCOPED_NORMAL_EXIT_VERIFIED',sessions:sessions.size,processes:processes.size,jobs:jobs.size,
    aclPaths:acls.size,excludedProfiles:excluded.size,formalAcceptance:false,productDeletion:'NOT_COVERED',abnormalExit:'NOT_COVERED',powerLoss:'NOT_COVERED'};
}

// Hash-bound, explicit local bundle only. Refuse traversal/reparse aliases and
// never write reports over inputs or historic archives. stdout is metadata only.
export function plainBundlePath(filename, directory = false) {
    need(typeof filename==='string' && path.isAbsolute(filename) && !filename.split(/[\\/]/u).some(p=>p==='.'||p==='..'),'BUNDLE_PATH');
    if(process.platform==='win32')boundPath(filename);
    const absolute=path.normalize(filename), fold=p=>process.platform==='win32'?p.toLowerCase():p;
    need(fold(absolute)===fold(filename),'BUNDLE_PATH');
    let cursor=path.parse(absolute).root;
    for(const component of absolute.slice(cursor.length).split(path.sep)) {
      cursor=path.join(cursor,component);
      const info=lstatSync(cursor);
      need(!info.isSymbolicLink() && fold(realpathSync(cursor))===fold(cursor),'BUNDLE_REPARSE');
      if(cursor===absolute && !directory)need(info.isFile() && info.nlink===1,'BUNDLE_REPARSE');
      else need(info.isDirectory(),'BUNDLE_REPARSE');
    }
    return absolute;
}
export function verifyBundle(bundlePath) {
  bundlePath=plainBundlePath(bundlePath);
  const root = path.dirname(bundlePath);
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8').replace(/^\uFEFF/u, ''));
  obj(bundle, 'spec evidence');
  const load = ref => {
    obj(ref, 'file sha256'); sha(ref.sha256);
    need(/^[a-z0-9][a-z0-9._-]*\.json$/iu.test(ref.file), 'BUNDLE_PATH');
    const target = plainBundlePath(path.join(root, ref.file));
    const bytes = readFileSync(target);
    need(createHash('sha256').update(bytes).digest('hex') === ref.sha256, 'EVIDENCE_HASH');
    return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
  };
  return verifyPostcheck(load(bundle.spec), load(bundle.evidence));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    need(process.argv.length === 4 && process.argv[2] === '--bundle', 'USAGE');
    console.log(JSON.stringify(verifyBundle(process.argv[3])));
  } catch (error) {
    const code = /^B09_[A-Z_]+$/u.test(error.message) ? error.message : 'B09_INPUT_UNREADABLE';
    console.log(JSON.stringify({status:'POSTCHECK_UNVERIFIED',code})); process.exitCode = 1;
  }
}
