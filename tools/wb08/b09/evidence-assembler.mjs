// In-process projection. Callers hand actual observations to this module before
// serializing anything. It does not make IPC calls or read protected material.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boundPath, plainBundlePath, verifyPostcheck } from './verify-postcheck.mjs';

const need = (ok, code) => { if (!ok) throw new Error(`B09_${code}`); };
const fields = (value, names) => Object.fromEntries(names.split(' ').map(key => [key, value[key]]));
const rows = (array, project) => array.map(project);
const process = value => fields(value, 'pid startedUtc');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const timestampKey = value => value.replace(/(?:\.(\d+))?Z$/u, (_, fraction = '') => `.${fraction.padEnd(7, '0')}Z`);
const keyOf = p => `${p.pid}@${timestampKey(p.startedUtc)}`;
const acl = value => fields(value, 'path identity sddl');
const jobBinding = job => ({ ...fields(job, 'jobId sessionId engine'), host: process(job.host), worker: process(job.worker),
  ...fields(job, 'profileName sid profilePath leasePaths journalPaths aclPaths') });

function snapshot(value, includeAbsence = false) {
  return { ...fields(value, 'startedUtc endedUtc userSid'),
    profiles: rows(value.profiles, p => fields(p, 'profileName sid path registered present status')),
    acl: rows(value.acl, acl), residuals: rows(value.residuals, r => fields(r, 'path kind present status')),
    ...(includeAbsence ? { dynamicAclAbsent: value.dynamicAclAbsent } : {}) };
}

function nativeFacts(report, exits) {
  need(report.complete === true && Array.isArray(report.errors) && report.errors.length === 0, 'NATIVE_INVENTORY');
  return rows(report.jobs, job => {
    const { jobId, worker, sid } = job.binding;
    const request = job.prepareRequest;
    need(request.payload.protocolVersion === 1 && request.payload.type === 'host.prepare' && request.payload.jobId === jobId &&
      job.binding.journalPaths.some(p => boundPath(path.win32.dirname(p)) === boundPath(request.payload.recoveryRoot)), 'NATIVE_PREPARE_REQUEST');
    const stages = ['prepared', 'started', 'exited', 'cleaned'];
    need(Array.isArray(job.frames) && job.frames.length === stages.length, 'NATIVE_LIFECYCLE');
    for (const [i, frame] of job.frames.entries()) {
      const event = frame.payload;
      need(event.protocolVersion === 1 && event.type === 'host' && event.jobId === jobId && event.event === stages[i] &&
        (i === 0 || timestampKey(job.frames[i - 1].utc) <= timestampKey(frame.utc)), 'NATIVE_LIFECYCLE');
    }
    const [prepared, started, exited, cleaned] = job.frames;
    need(timestampKey(job.createdUtc) <= timestampKey(request.utc) && timestampKey(request.utc) <= timestampKey(prepared.utc), 'NATIVE_PREPARE_REQUEST');
    need(prepared.payload.sid === sid && started.payload.pid === worker.pid && timestampKey(started.utc) >= timestampKey(worker.startedUtc) &&
      exits.has(keyOf(worker)) && exits.get(keyOf(worker)) === exited.payload.exitCode, 'NATIVE_PROCESS_BINDING');
    return { jobId, binding: jobBinding(job.binding), createdUtc: job.createdUtc,
      liveProfile: fields(job.liveProfile, 'profileName sid path registered present status utc'),
      preparedUtc: prepared.utc, exitedUtc: exited.utc, cleanedUtc: cleaned.utc,
      treeReaped: exited.payload.treeReaped, ...fields(cleaned.payload, 'runtimeAclRemoved profileDeleted') };
  });
}

function firstGrantUtc(spec, job) {
  const observed = job.firstAuthorization;
  const main = spec.sessions.find(s => s.id === job.binding.sessionId);
  const paths = new Set(observed.aclPaths.map(boundPath));
  need(observed.source === 'MAIN_NATIVE_FIRST_ACL_REQUEST' && observed.jobId === job.binding.jobId && main && keyOf(observed.process) === keyOf(main.root) &&
    paths.size === observed.aclPaths.length && paths.size === job.binding.aclPaths.length && job.binding.aclPaths.every(p => paths.has(boundPath(p))) &&
    timestampKey(observed.utc) <= timestampKey(job.prepareRequest.utc), 'ACL_GRANT_BINDING');
  return observed.utc;
}

function mainRestart(value, salt) {
  const fingerprint = (domain, secret) => {
    need(typeof secret === 'string' && secret.length > 0, 'MAIN_CAPABILITY');
    return createHmac('sha256', salt).update(domain).update('\0').update(secret, 'utf8').digest('hex');
  };
  const call = (observation, action, refused = false) => {
    const { request, response, releaseId } = observation;
    need(request.protocolVersion === 1 && response.protocolVersion === 1 && request.action === action &&
      request.requestId === response.requestId && response.ok === !refused, 'MAIN_RESPONSE');
    const req = { ...fields(request, 'requestId action workspaceId'), releaseId };
    const res = fields(response, 'requestId ok');
    if (action === 'access.grant') req.ttlMs = request.ttlMs;
    if (action === 'access.read') req.path = request.path;
    if (action === 'recovery.confirm') req.warningSha256 = request.warningSha256;
    const domain = action.split('.')[0];
    if (action === 'access.grant' || action === 'recovery.run') req.clientTokenFingerprint = fingerprint(`${domain}.token`, request.clientToken);
    if (action === 'access.read' || action === 'recovery.run') req.grantFingerprint = fingerprint(`${domain}.grant`, request.grantId);
    if (refused) {
      need(Object.keys(response).sort().join('|') === 'error|ok|protocolVersion|requestId', 'MAIN_RESPONSE');
      res.error = fields(response.error, 'code');
    } else {
      need(Object.keys(response).sort().join('|') === 'ok|protocolVersion|requestId|result', 'MAIN_RESPONSE');
      const result = response.result;
      if (action === 'access.grant' || action === 'recovery.confirm') res.grantFingerprint = fingerprint(`${domain}.grant`, result.grantId);
      if (action === 'access.grant') Object.assign(res, fields(result, 'releaseId manifestSha256 ttlMs'));
      if (action === 'access.read') {
        const material = result.material;
        need(req.path === `versions/${releaseId}/${material.path}`, 'MAIN_MATERIAL');
        Object.assign(res, { releaseId, bodyBytes: material.byteSize, bodySha256: material.digest });
      }
      if (action === 'recovery.confirm') res.warningSha256 = result.warningSha256;
      if (action === 'recovery.run') Object.assign(res, fields(result, 'containerSha256 recordCount valueCount'));
    }
    return { ...fields(observation, 'sessionId requestedUtc respondedUtc'), process: process(observation.process), request: req, response: res };
  };
  const pins = items => rows(items, p => fields(p, 'name path workspaceId releaseId materialId bytes sha256'));
  const { access, recovery } = value;
  return { ...fields(value, 'fromSession toSession workspaceId releaseId mappingBefore mappingAfter'),
    filesBefore: pins(value.filesBefore), filesAfter: pins(value.filesAfter),
    access: { grant: call(access.grant, 'access.grant'), positiveRead: call(access.positiveRead, 'access.read'), refusedRead: call(access.refusedRead, 'access.read', true) },
    recovery: { confirmation: call(recovery.confirmation, 'recovery.confirm'), completedRun: call(recovery.completedRun, 'recovery.run'), refusedRun: call(recovery.refusedRun, 'recovery.run', true) } };
}

export function assembleB09Evidence(input) {
  const salt = randomBytes(32);
  try {
    const { spec, recorder, native, main } = input;
    const segmented = Object.hasOwn(spec, 'dynamicAclPaths');
    need(Object.hasOwn(spec, 'mainRecoveryRoot'), 'MAIN_RECOVERY_ROOT_BINDING');
    const coverage = fields(recorder.coverage, 'source startedUtc endedUtc droppedEvents errors rawEventCount rawEventSha256');
    need(coverage.droppedEvents === 0 && Array.isArray(coverage.errors) && coverage.errors.length === 0, 'CONTINUITY_UNPROVEN');
    // Keep the event order and digest supplied by the recorder. The verifier
    // cross-checks both against the independently supplied spec inventory/pin.
    const processEvents = rows(recorder.processEvents, e => ({ kind: e.kind, process: process(e.process),
      parent: e.parent === null ? null : process(e.parent), ...fields(e, 'utc source exitCode seq') }));
    const exits = new Map(processEvents.filter(e => e.kind === 'exit').map(e => [keyOf(e.process), e.exitCode]));
    const jobs = nativeFacts(native, exits);
    const mainRecoveryRoots = rows(main.recoveryRoots, r => ({ ...fields(r, 'sessionId utc recoveryRoot source'), process: process(r.process) }));
    const evidence = { ...fields(spec, 'schemaVersion run scenario workspaceId releaseId candidate'),
      coverage: { ...coverage, jobsComplete: native.complete, actualRecoveryRootsObserved: mainRecoveryRoots.length > 0 },
      sessions: rows(input.sessions, s => ({ ...fields(s, 'id closeRequestedUtc normalCloseRequested forceUsed'), root: process(s.root) })),
      processEvents, jobs, mainRecoveryRoots, before: snapshot(input.before, segmented && Object.hasOwn(input.before, 'dynamicAclAbsent')), after: snapshot(input.after),
      remainingProcesses: rows(recorder.remainingProcesses, process), restart: mainRestart(main.restart, salt),
      receipts: { ...fields(input.receipts, 'tasksAbsent windowClosed'), proves: 'SCOPED_ONLY' },
      scenarioCoverage: { normalExit: true, cancel: 'NOT_COVERED', abnormalExit: 'NOT_COVERED', powerLoss: 'NOT_COVERED' },
      productDeletion: { status: 'NOT_COVERED', source: 'docs/项目进度看板.md#WB08-DELETE-HANDOFF' } };
    if (segmented) {
      const dynamic = new Set(spec.dynamicAclPaths.map(boundPath));
      const grants = new Map(native.jobs.filter(j => j.binding.aclPaths.some(p => dynamic.has(boundPath(p)))).map(j => [j.binding.jobId, firstGrantUtc(spec, j)]));
      evidence.aclCheckpoints = rows(input.aclCheckpoints, c => ({ ...fields(c, 'jobId userSid startedUtc endedUtc'),
        firstGrantRequestedUtc: grants.get(c.jobId), acl: rows(c.acl, acl) }));
    } else need(input.aclCheckpoints === undefined, 'ACL_CHECKPOINT_TARGET');
    verifyPostcheck(spec, evidence);
    return { spec: structuredClone(spec), evidence };
  } catch (error) {
    throw new Error(/^B09_[A-Z_]+$/u.test(error.message) ? error.message : 'B09_PROJECTION_INPUT');
  } finally { salt.fill(0); }
}

export function writeB09Bundle(directory, input) {
  const { spec, evidence } = assembleB09Evidence(input);
  try {
    const root = plainBundlePath(directory, true);
    need(readdirSync(root).length === 0, 'BUNDLE_OUTPUT');
    const write = (file, value) => {
      const bytes = Buffer.from(JSON.stringify(value), 'utf8');
      writeFileSync(path.join(root, file), bytes, { flag: 'wx' });
      return { file, sha256: sha256(bytes) };
    };
    write('bundle.json', { spec: write('spec.json', spec), evidence: write('evidence.json', evidence) });
    return path.join(root, 'bundle.json');
  } catch { throw new Error('B09_BUNDLE_OUTPUT'); }
}
