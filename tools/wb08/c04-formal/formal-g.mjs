import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { PADDLE_C09, PADDLE_MODE } from './applicability.mjs';
import { digest, keys, metadataLimit, record, sha256 } from './pinned-files.mjs';

export const PROFILE = 'ordinary-prepare-dispatch-immediate-v4';
export const OBSERVER = 'tools/wb08/c04-formal/sidecar-contention-acl-observer.ps1';
export const G_MEMBERS = Object.freeze(Object.fromEntries(Object.entries({
  receipt: 'receipt.json', events: 'events.jsonl', terminal: 'producer-terminal.json',
  stdout: 'producer.stdout.jsonl', stderr: 'producer.stderr.log',
}).map(([key, name]) => [key, 'artifacts/T04.2/sidecar-host-contention/' + name])));
const formats = ['txt', 'docx', 'html', 'pdf'];
const natural = { exitCode: 0, signal: null, timedOut: false };
const minimum = 30_000_000_000n, deadline = 120_000_000_000n;
const positive = value => Number.isSafeInteger(value) && value > 0;
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const sid = value => typeof value === 'string' && /^S-1-15-2-(?:[0-9]+-){6}[0-9]+$/u.test(value);
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : record(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
export const bindingId = binding => digest(JSON.stringify(canonical(binding)));
const require = (value, reason) => assert.ok(value, 'FORMAL_G: ' + reason);
const allTrue = (row, required) => record(row) && required.every(key => row[key] === true)
  && Object.values(row).every(value => value === true);
const one = (events, predicate, reason) => {
  const rows = events.filter(predicate);
  require(rows.length === 1, reason);
  return rows[0];
};
const is = (kind, name) => row => row.kind === kind && (name === undefined || (row.command ?? row.event) === name);
const ns = event => BigInt(event.monotonicNs);
const sequence = (...rows) => rows.every((row, i) => i === 0 || row.sequence > rows[i - 1].sequence);

const eventFields = ['kind', 'sequence', 'runId', 'generationId', 'bindingId', 'monotonicNs', 'utc'];
const transportFields = ['role', 'transportId'];
const jobFields = [...transportFields, 'jobId'];
const jobCommandFields = {
  'host.prepare': [], 'host.run': [], 'host.cleanup': [],
  'request.document.convert': ['requestId', 'caseId'], 'request.mineru.initialize': ['requestId', 'caseId'],
};
const hostFields = {
  prepared: ['sid'], started: ['pid'], exited: ['exitCode', 'treeReaped'], cleaned: ['runtimeAclRemoved', 'profileDeleted'],
};
const observerReasons = { ready: 'armed-baseline', 'first-ace': 'security-notification-reread', stopped: 'after-cleaned-stop' };
const kinds = new Set(['run-start', 'command', 'host', 'worker-terminal', 'transport-close', 'prepare-dispatched', 'trigger',
  'prepared-delivery', 'acl-observer']);
const commands = new Set(['host.recover', 'host.prepare', 'host.run', 'host.cleanup', 'request.document.convert', 'request.mineru.initialize']);
const hostEvents = new Set(['recovered', 'prepared', 'started', 'exited', 'cleaned']);

function paddleEventFields(row) {
  switch (row.kind) {
    case 'run-start': return ['engineMode'];
    case 'command': return row.command === 'host.recover' ? [...transportFields, 'command']
      : [...jobFields, 'command', ...jobCommandFields[row.command]];
    case 'host': return row.event === 'recovered' ? [...transportFields, 'event', 'jobs'] : [...jobFields, 'event', ...hostFields[row.event]];
    case 'transport-close': return [...(Object.hasOwn(row, 'jobId') ? jobFields : transportFields), 'code'];
    case 'worker-terminal': return [...jobFields, 'requestId', 'caseId', 'terminal', 'result'];
    case 'prepare-dispatched':
    case 'trigger': return [...jobFields, 'causeSequence'];
    case 'prepared-delivery': return [...jobFields, 'reason', 'witnessSequence', 'causeSequence'];
    case 'acl-observer': {
      const common = [...jobFields, 'event', 'pid'];
      if (row.event === 'spawn') return [...common, 'scriptSha256', 'target'];
      if (row.event === 'close') return [...common, 'code', 'signal'];
      return [...common, 'packet'];
    }
    default: return [];
  }
}

function requireEventType(row, paddle) {
  require(kinds.has(row.kind) && (row.kind !== 'command' || commands.has(row.command))
    && (row.kind !== 'host' || hostEvents.has(row.event)), 'unknown event or native failure');
  if (paddle) require(keys(row, [...eventFields, ...paddleEventFields(row)]), 'unexpected PaddleOCR event fields');
}

export function assertPaddleEventShape(row) {
  require(record(row), 'event record required');
  requireEventType(row, true);
}

function readEvents(raw, receipt, paddle) {
  require(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= metadataLimit, 'event log size');
  let events;
  try {
    events = new TextDecoder('utf-8', { fatal: true }).decode(raw).trimEnd().split('\n').map(line => JSON.parse(line));
  } catch {
    throw Error('FORMAL_G: unreadable V4 event log');
  }
  let prior = -1n;
  for (const [i, row] of events.entries()) {
    require(record(row) && row.sequence === i + 1 && row.runId === receipt.runId && row.generationId === receipt.generationId
      && row.bindingId === receipt.bindingId, 'event sequence and binding');
    require(typeof row.monotonicNs === 'string' && /^\d{1,22}$/u.test(row.monotonicNs)
      && ns(row) >= prior && typeof row.utc === 'string' && Number.isFinite(Date.parse(row.utc)), 'monotonic and UTC event clocks');
    requireEventType(row, paddle);
    prior = ns(row);
  }
  require(events[0]?.kind === 'run-start' && events.filter(is('run-start')).length === 1, 'one run start');
  if (paddle) require(events[0].engineMode === PADDLE_MODE, 'PaddleOCR event engine mode');
  return events;
}

function readJob(events, command) {
  const rows = events.filter(row => row.transportId === command.transportId && ['host', 'command', 'worker-terminal', 'transport-close'].includes(row.kind));
  require(rows.length === 10 && rows.every(row => row.role === command.role && row.jobId === command.jobId), 'exact native job/transport/role lifecycle');
  const job = { command };
  for (const name of ['prepared', 'started', 'exited', 'cleaned']) job[name] = one(rows, is('host', name), 'one native ' + name);
  const method = command.role === 'ordinary' ? 'request.document.convert' : 'request.mineru.initialize';
  const request = one(rows, is('command', method), 'one actual request');
  job.run = one(rows, is('command', 'host.run'), 'one native run');
  job.cleanup = one(rows, is('command', 'host.cleanup'), 'one native cleanup');
  job.terminal = one(rows, is('worker-terminal'), 'one worker terminal');
  job.closed = one(rows, is('transport-close'), 'one transport close');
  require(uuid(command.jobId) && uuid(command.transportId) && sid(job.prepared.sid) && positive(job.started.pid), 'native job identity');
  require(uuid(request.requestId) && uuid(request.caseId) && request.requestId === job.terminal.requestId
    && request.caseId === job.terminal.caseId, 'request and terminal correlation');
  require(sequence(command, job.prepared, job.run, job.started, request, job.terminal, job.exited, job.cleanup, job.cleaned, job.closed),
    'ordered native lifecycle');
  require(job.terminal.terminal === 'result' && job.exited.exitCode === 0 && job.exited.treeReaped === true && job.closed.code === 0
    && job.cleaned.runtimeAclRemoved === true && job.cleaned.profileDeleted === true, 'natural native terminal and cleanup');
  return job;
}

function requireRecoveries(events, prepares) {
  const recoveries = events.filter(is('command', 'host.recover'));
  require(same(recoveries.map(row => row.role).sort(), ['mineru', 'ordinary']), 'both recoveries');
  require(new Set([...recoveries, ...prepares].map(row => row.transportId)).size === 7, 'distinct native transports');
  for (const recovery of recoveries) {
    const rows = events.filter(row => row.transportId === recovery.transportId);
    const recovered = one(rows, is('host', 'recovered'), 'one recovery result');
    const close = one(rows, is('transport-close'), 'one recovery close');
    require(uuid(recovery.transportId) && rows.length === 3 && rows.every(row => row.role === recovery.role) && close.code === 0
      && sequence(recovery, recovered, close, prepares[0]), 'recovery before preparation');
  }
  const transports = new Set([...recoveries, ...prepares].map(row => row.transportId));
  require(events.filter(row => ['command', 'host', 'worker-terminal', 'transport-close'].includes(row.kind))
    .every(row => transports.has(row.transportId)), 'unbound native events');
}

function requireFormats(receipt, ordinary, mineru, inputHashes, paddle) {
  require(keys(receipt.formats, formats), 'four original formats');
  for (const format of formats) {
    const row = receipt.formats[format];
    const job = ordinary.find(item => item.command.jobId === row?.jobId);
    const result = job?.terminal.result;
    require(job && sha256(row.sha256) && row.sha256 === result?.sha256 && row.sourceSha256 === inputHashes[format]
      && row.sourceSha256 === result?.sourceSha256, 'format matches native result and original source');
    require(allTrue(row.checks, ['metadataOnly', 'sourceHashVerified', 'outputHashVerified', 'privateContentVerified',
      'caseJournalAbsent', 'nativeJournalAbsent']) && same(row.progress, ['starting', 'checking', 'converting']), 'unchanged format checks');
  }
  require(new Set(Object.values(receipt.formats).map(row => row.jobId)).size === 4, 'four distinct format jobs');
  if (paddle) {
    // Candidate 09 keeps the old native role, RPC and wire engine label.
    // Its locked Paddle model revision is returned by the real CPU worker.
    require(!Object.hasOwn(receipt, 'mineru'), 'mixed PaddleOCR receipt');
    require(same(receipt.paddleocr, { engine: 'mineru', state: 'ready', device: 'cpu', productionReady: false,
      modelRevision: PADDLE_C09.modelRevision }) && same(receipt.paddleocr, mineru.terminal.result), 'real PaddleOCR CPU initialization');
    return;
  }
  require(receipt.mineru?.engine === 'mineru' && receipt.mineru.state === 'ready' && receipt.mineru.device === 'cpu'
    && receipt.mineru.productionReady === false && same(receipt.mineru, mineru.terminal.result), 'real MinerU CPU initialization');
}

function readObserver(events, job, scriptSha256, target) {
  const role = job.command.role;
  const rows = events.filter(row => row.role === role);
  require(rows.length === 5, 'complete ' + role + ' observer');
  const observer = Object.fromEntries(['spawn', 'ready', 'first-ace', 'stopped', 'close'].map(name =>
    [name, one(rows, is('acl-observer', name), 'unique ' + role + ' observer ' + name)]));
  const { spawn, ready, 'first-ace': ace, stopped, close } = observer;
  require(positive(spawn.pid) && spawn.scriptSha256 === scriptSha256
    && rows.every(row => row.jobId === job.command.jobId && row.transportId === job.command.transportId && row.pid === spawn.pid),
  role + ' observer process and script binding');
  if (target !== undefined) require(spawn.target === target, role + ' observer target binding');
  let ticks = -1;
  for (const row of [ready, ace, stopped]) {
    const packet = row.packet;
    require(packet?.kind === row.event && packet.jobId === job.command.jobId && packet.expectedSid === job.prepared.sid,
      role + ' observer matches actual prepared SID');
    if (target !== undefined) require(packet.reason === observerReasons[row.event], role + ' observer packet reason');
    require(typeof packet.utc === 'string' && Number.isFinite(Date.parse(packet.utc)) && Date.parse(packet.utc) <= Date.parse(row.utc)
      && Number.isSafeInteger(packet.observerTicks) && packet.observerTicks >= 0 && packet.observerTicks >= ticks
      && positive(packet.frequency) && packet.frequency === ready.packet.frequency && sha256(packet.daclSha256),
    role + ' observer clocks and DACL digest');
    ticks = packet.observerTicks;
    const present = row === ace;
    const matches = present ? [{ rightsMask: 1179817, allow: true, inherited: false, inheritanceFlags: 0, propagationFlags: 0 }] : [];
    require(packet.present === present && same(packet.matches, matches), 'exact ' + role + ' ACE and baseline/stop absence');
  }
  if (target !== undefined) require(ready.packet.daclSha256 === stopped.packet.daclSha256
    && ready.packet.daclSha256 !== ace.packet.daclSha256, role + ' observer DACL restoration');
  require(sequence(spawn, ready, job.command, ace, stopped, close) && sequence(job.cleaned, stopped)
    && close.code === 0 && close.signal === null, role + ' observer lifecycle order and close');
  return { spawn, ready, ace };
}

function requireCoordination(events, ordinary, mineru, script, targets) {
  const all = events.filter(is('acl-observer'));
  require(all.length === 10, 'two complete observer lifecycles');
  require(ordinary.prepared.sid !== mineru.prepared.sid, 'distinct job SIDs');
  const o = readObserver(all, ordinary, script, targets?.ordinary), m = readObserver(all, mineru, script, targets?.mineru);
  require(o.spawn.pid !== m.spawn.pid, 'distinct observer processes');
  const dispatch = one(events, is('prepare-dispatched'), 'one ordinary prepare dispatch');
  const trigger = one(events, is('trigger'), 'one genuine MinerU trigger');
  const delivery = one(events, is('prepared-delivery'), 'one actual prepared delivery');
  require([dispatch, trigger, delivery].every(row => row.role === 'ordinary' && row.jobId === ordinary.command.jobId
    && row.transportId === ordinary.command.transportId), 'coordination belongs to first ordinary job');
  require(dispatch.causeSequence === ordinary.command.sequence && trigger.causeSequence === dispatch.sequence
    && sequence(o.ready, ordinary.command, dispatch, trigger, m.spawn, m.ready, mineru.command, m.ace, mineru.prepared),
  'actual ordinary dispatch triggers MinerU prepare');
  require(delivery.reason === 'native-prepared' && delivery.witnessSequence === null && delivery.causeSequence === ordinary.prepared.sequence
    && delivery.sequence === ordinary.prepared.sequence + 1 && sequence(delivery, ordinary.run)
    && ns(delivery) - ns(o.spawn) < 60_000_000_000n, 'immediate ordinary native-prepared delivery');
  require(sequence(o.ace, ordinary.cleanup), 'ordinary ACE precedes its cleanup');
  return [o.ace, m.ace];
}

// Structural proof only. Use verifyFormalG for pinned, owning-generation evidence.
export function assertFormalContention({ receipt, eventsRaw, expected }) {
  require(expected?.coordinationProfile === PROFILE && receipt?.coordinationProfile === PROFILE, 'V4 coordination profile required');
  const { engineMode } = expected;
  const paddle = engineMode === PADDLE_MODE;
  require((paddle || engineMode === undefined) && receipt.engineMode === engineMode, 'engine mode');
  require(receipt.schemaVersion === 1 && receipt.kind === (paddle ? 'current-sidecar-paddleocr-contention'
    : 'current-sidecar-mineru-contention') && receipt.status === 'passed',
    'formal receipt and passing status required');
  require(uuid(expected.runId) && typeof expected.generationId === 'string' && expected.generationId.length > 0, 'independent run identity');
  const { runId, generationId, sources, binaries, raw, inputs } = expected;
  const binding = { runId, generationId, sources, binaries, raw, inputs };
  if (paddle) {
    const { modelRevision, observerTargets } = expected;
    require(modelRevision === PADDLE_C09.modelRevision && keys(observerTargets, ['ordinary', 'mineru'])
      && Object.values(observerTargets).every(path => typeof path === 'string' && isAbsolute(path))
      && observerTargets.ordinary !== observerTargets.mineru, 'independent PaddleOCR model and observer bindings');
    Object.assign(binding, { engineMode, modelRevision, observerTargets });
  }
  require([sources, binaries, raw].every(group => record(group) && Object.keys(group).length > 0 && Object.values(group).every(sha256))
    && sha256(raw[OBSERVER]) && keys(inputs, formats) && Object.values(inputs).every(sha256), 'independent source, binary, raw and input bindings');
  require(receipt.runId === runId && receipt.generationId === generationId && same(binding, receipt.bindingBefore)
    && same(binding, receipt.bindingAfter) && receipt.bindingId === bindingId(binding), 'current run and binding before/after');
  require(same(receipt.terminal, natural) && same(expected.terminal, natural), 'actual outer producer natural terminal');
  require(expected.cleanupTimeoutMs === 120000 && receipt.nativeBuild?.verified === true
    && same(receipt.nativeBuild.binaryMatches, binaries), 'original deadline and deterministic Native build');
  require(Buffer.isBuffer(eventsRaw) && receipt.log?.logical === G_MEMBERS.events
    && receipt.log.bytes === eventsRaw.length && receipt.log.sha256 === digest(eventsRaw), 'raw event log binding');
  const engineCleanup = paddle ? ['paddleJournalAbsent', 'paddleRuntimeUnchanged', 'observerDaclsRestored'] : ['mineruJournalAbsent'];
  require(allTrue(receipt.cleanup, ['ordinaryJournalsAbsent', ...engineCleanup, 'caseJournalsAbsent', 'servicesClosed',
    'ownedTemporaryRemoved']), 'complete aggregate cleanup');
  const events = readEvents(eventsRaw, receipt, paddle);
  const prepares = events.filter(is('command', 'host.prepare'));
  require(same(prepares.map(row => row.role).sort(), ['mineru', ...Array(4).fill('ordinary')])
    && new Set(prepares.map(row => row.jobId)).size === 5, 'exact four ordinary jobs and one MinerU job');
  requireRecoveries(events, prepares);
  const jobs = prepares.map(command => readJob(events, command));
  const ordinary = jobs.filter(job => job.command.role === 'ordinary');
  const mineru = jobs.find(job => job.command.role === 'mineru');
  requireFormats(receipt, ordinary, mineru, inputs, paddle);
  const aces = requireCoordination(events, ordinary[0], mineru, raw[OBSERVER], binding.observerTargets);
  const waits = ordinary.map(job => {
    const exit = ns(job.cleaned) - ns(job.exited);
    const cleanup = ns(job.cleaned) - ns(job.cleanup);
    require(exit < deadline && cleanup < deadline, 'ordinary cleanup exceeds strict deadline');
    const prepareOverlap = sequence(mineru.command, job.cleanup, mineru.prepared, job.cleaned)
      && ns(job.cleanup) < ns(mineru.prepared);
    const aceBeforeCleanup = job === ordinary[0] && aces.every(ace => sequence(ace, job.cleanup));
    return { jobId: job.command.jobId, exitToCleanedMs: Number(exit) / 1e6, nativeCleanupMs: Number(cleanup) / 1e6,
      prepareOverlap, aceBeforeCleanup, inStrictWindow: exit > minimum && cleanup > minimum };
  });
  require(waits.some(row => row.inStrictWindow && row.prepareOverlap && row.aceBeforeCleanup), 'same-job strict contention was not reproduced');
  let minUtc = Infinity, maxUtc = -Infinity;
  for (const event of events) {
    minUtc = Math.min(minUtc, Date.parse(event.utc));
    maxUtc = Math.max(maxUtc, Date.parse(event.utc));
  }
  return { reproduced: true, waits: waits.map(({ prepareOverlap, ...row }) => ({ ...row,
    [paddle ? 'paddlePrepareOverlap' : 'mineruPrepareOverlap']: prepareOverlap })), minUtc, maxUtc, ...(paddle ? { engineMode } : {}) };
}
