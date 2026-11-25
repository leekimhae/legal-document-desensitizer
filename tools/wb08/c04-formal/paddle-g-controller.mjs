import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { appendFileSync, constants } from 'node:fs';
import { copyFile, mkdir, open, readdir, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import spec from '../../../contracts/acceptance/wb08-c04-formal-preflight.json' with { type: 'json' };
import { PADDLE_C09, PADDLE_MODE, PADDLE_OBSERVER_PATHS } from './applicability.mjs';
import { freshId } from './current-generation.mjs';
import { assertFormalContention, assertPaddleEventShape, bindingId, G_MEMBERS, OBSERVER, PROFILE } from './formal-g.mjs';
import { admitPaddleGInputs, paddleWorkerResult, verifyFormalG } from './formal-reader.mjs';
import { absent, digest, keys, metadataLimit, parseJson, plainPath, readPinned, record, under, validPin } from './pinned-files.mjs';
import { PERMISSION_PROBE, verifyPermissionPreflight } from './preflight.mjs';

const runFile = promisify(execFile);
const json = value => Buffer.from(JSON.stringify(value) + '\n');
const pin = raw => ({ bytes: raw.length, sha256: digest(raw) });
const names = { txt: 'txt-utf16-le.txt', docx: 'docx-structure.docx', html: 'html-gb18030-structure.html', pdf: 'source.pdf' };
const scopeNames = ['owningRoot', 'toolCommit', 'rollbackRef', 'runId', 'generationId', 'fourFormatDir',
  'onceGatePath', 'outputDir', 'authorizationReceiptPath', 'candidateZipPath'];
const roles = ['ordinary', 'mineru'];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const commit = value => typeof value === 'string' && /^[a-f0-9]{40}$/u.test(value);
const candidate = Object.freeze({ productCommit: PADDLE_C09.productCommit, archiveSha256: PADDLE_C09.archiveSha256,
  manifestSha256: PADDLE_C09.manifestSha256, engineMode: PADDLE_MODE });
const engine = Object.freeze({ engineMode: PADDLE_MODE, modelRevision: PADDLE_C09.modelRevision });
const natural = Object.freeze({ exitCode: 0, signal: null, timedOut: false });
const controllerPath = 'tools/wb08/c04-formal/paddle-g-controller.mjs';
const ordinaryConvertMs = 30_000, ocrInitializeMs = 300_000, cleanupMs = 120_000;
export const PADDLE_G_LIMITS = Object.freeze({ ordinaryConvertMs, ocrInitializeMs, cleanupMs,
  outerTimeoutMs: 4 * ordinaryConvertMs + ocrInitializeMs + 5 * cleanupMs,
  starts: Object.freeze({ init: 1, g: 1, full: 0 }) });

function scopeDirectory(owningRoot, generationId) {
  assert.ok(isAbsolute(owningRoot) && resolve(owningRoot) === owningRoot && freshId(generationId), 'OWNING_GENERATION_REQUIRED');
  return 'artifacts/WB-08/' + generationId;
}

// The config bytes are deterministic so the reviewer can commit them before
// authorizing a launch. The descriptor is written only into the new generation.
export function describePaddleGGeneration({ owningRoot, generationId }) {
  const generationRoot = scopeDirectory(owningRoot, generationId) + '/generation';
  const configPath = 'contracts/acceptance/' + generationId + '.json';
  const members = Object.fromEntries(Object.values(G_MEMBERS).map(name => [name, { kind: 'file', role: 'generated-output' }]));
  const configRaw = json({ schemaVersion: 1, generationId, generationRoot, members });
  const descriptorRaw = json({ schemaVersion: 1, generationId, originRoot: owningRoot,
    originGenerationRoot: under(owningRoot, generationRoot), configRawSha256: digest(configRaw) });
  return { configRaw, descriptorRaw, generation: { originRoot: owningRoot, generationId, generationRoot,
    config: { path: configPath, ...pin(configRaw) }, descriptor: pin(descriptorRaw) } };
}

function specimenPdf() {
  // Mirrors python-core/tests/test_markitdown_adapter.py::pdf().
  const text = 'BT /F1 12 Tf 72 720 Td (Local PDF evidence) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + text.length + ' >>\nstream\n' + text + '\nendstream',
  ];
  let raw = '%PDF-1.4\n';
  const entries = objects.map((object, index) => {
    const offset = raw.length;
    raw += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return Buffer.from(raw + 'xref\n0 6\n0000000000 65535 f \n' + entries.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + raw.length + '\n%%EOF\n', 'ascii');
}

export async function stageOriginalPdf({ fourFormatDir, owningRoot, generationId }) {
  assert.ok((await plainPath(fourFormatDir)).isDirectory(), 'DESIGNATED_INPUT_DIRECTORY_REQUIRED');
  if (owningRoot === undefined) {
    const parent = await realpath(tmpdir());
    assert.ok(fourFormatDir.startsWith(parent + sep), 'DESIGNATED_TEMP_DIRECTORY_REQUIRED');
  } else {
    const base = scopeDirectory(owningRoot, generationId);
    assert.equal(fourFormatDir, under(owningRoot, base + '/inputs'), 'DESIGNATED_INPUT_DIRECTORY_REQUIRED');
    for (const name of ['generation', 'execution', 'g.once.json']) {
      assert.ok(await absent(under(owningRoot, base + '/' + name)), 'FRESH_C04_SCOPE_REQUIRED');
    }
  }
  const raw = specimenPdf();
  const expected = spec.samples.find(sample => sample.format === 'pdf');
  assert.deepEqual(pin(raw), { bytes: expected.bytes, sha256: expected.sha256 }, 'ORIGINAL_PDF_REQUIRED');
  const path = join(fourFormatDir, names.pdf);
  await writeFile(path, raw, { flag: 'wx' });
  const { bytes, sha256 } = await readPinned(path, expected);
  return { path, bytes, sha256 };
}

async function readReceipt({ path, ...expected }, label) {
  assert.ok(validPin(expected), label + '_PIN_REQUIRED');
  try {
    return parseJson((await readPinned(path, expected, { bufferLimit: 1048576 })).data);
  } catch (error) {
    throw new Error(label + ': ' + error.message, { cause: error });
  }
}

const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

async function readAuthorization(scope, requested) {
  assert.ok(validPin(requested?.authorizationReceiptPin), 'AUTHORIZATION_REQUIRED');
  const receipt = await readReceipt({ ...requested.authorizationReceiptPin, path: scope.authorizationReceiptPath }, 'AUTHORIZATION_RECEIPT');
  assert.ok(receipt?.schemaVersion === 1 && receipt.kind === 'WB08_C04_FORMAL_G_AUTHORIZATION'
    && receipt.gAllowed === true && receipt.fullAllowed === false, 'G_AUTHORIZATION_REQUIRED');
  assert.deepEqual(receipt.scope, scope, 'AUTHORIZATION_SCOPE_MISMATCH');
  assert.deepEqual(receipt.candidate, candidate, 'AUTHORIZATION_CANDIDATE_MISMATCH');
  assert.deepEqual(receipt.limits, PADDLE_G_LIMITS, 'FIXED_G_LIMITS_REQUIRED');
  assertCurrentAuthorization(receipt);
  assert.ok(keys(receipt.dependencies, ['C01', 'C02']), 'C01_C02_VERIFIED_RECEIPTS_REQUIRED');
  for (const [track, reference] of Object.entries(receipt.dependencies)) {
    const dependency = await readReceipt(reference ?? {}, track + '_RECEIPT_REQUIRED');
    assert.ok(dependency?.schemaVersion === 1 && dependency.kind === 'WB08_C04_VERIFIED_DEPENDENCY'
      && dependency.track === track && dependency.status === 'PASS'
      && validTime(dependency.verifiedAt) && Date.parse(dependency.verifiedAt) <= Date.parse(receipt.issuedAt)
      && validPin(dependency.evidence), track + '_VERIFIED_PASS_REQUIRED');
    assert.deepEqual(dependency.candidate, candidate, track + '_CANDIDATE_MISMATCH');
    await readPinned(dependency.evidence.path, dependency.evidence);
  }
  return receipt;
}

function assertCurrentAuthorization(receipt) {
  const now = Date.now();
  assert.ok(validTime(receipt.issuedAt) && validTime(receipt.expiresAt)
    && Date.parse(receipt.issuedAt) <= now && now < Date.parse(receipt.expiresAt), 'AUTHORIZATION_TIME_WINDOW_REQUIRED');
}

function validateScope(scope) {
  const { owningRoot, generationId, toolCommit, rollbackRef, runId, fourFormatDir, onceGatePath, outputDir } = scope;
  const base = scopeDirectory(owningRoot, generationId);
  assert.ok(uuid(runId) && commit(toolCommit) && commit(rollbackRef) && toolCommit !== rollbackRef, 'SCOPED_RUN_AND_GIT_REQUIRED');
  assert.equal(fourFormatDir, under(owningRoot, base + '/inputs'), 'DESIGNATED_INPUT_DIRECTORY_REQUIRED');
  assert.equal(onceGatePath, under(owningRoot, base + '/g.once.json'), 'FIXED_G_ONCE_PATH_REQUIRED');
  assert.equal(outputDir, under(owningRoot, base + '/execution'), 'FIXED_G_OUTPUT_PATH_REQUIRED');
}

async function assertFreshOutput(outputDir) {
  if (!(await absent(outputDir))) {
    assert.ok((await plainPath(outputDir)).isDirectory() && (await readdir(outputDir)).length === 0, 'G_OUTPUT_NOT_EMPTY');
  }
}

async function readInputs(scope) {
  const observed = [];
  for (const sample of spec.samples) {
    const path = join(scope.fourFormatDir, names[sample.format]);
    try {
      const { bytes, sha256 } = await readPinned(path, sample);
      observed.push([sample.format, { path: relative(scope.owningRoot, path).split(sep).join('/'), bytes, sha256 }]);
    } catch (error) {
      throw new Error('ORIGINAL_INPUT_' + sample.format.toUpperCase() + ': ' + error.message, { cause: error });
    }
  }
  return Object.fromEntries(observed);
}

function permissionContext(scope, receipt, scriptSha256) {
  const jobs = receipt.jobs;
  assert.ok(keys(jobs, roles) && roles.every(role => uuid(jobs[role]?.id))
    && jobs.ordinary.id !== jobs.mineru.id, 'TWO_CANDIDATE_JOBS_REQUIRED');
  return { runId: scope.runId, originRoot: scope.owningRoot, scriptSha256, tokenSid: receipt.tokenSid,
    jobSids: Object.fromEntries(roles.map(role => [role, jobs[role].sid])),
    roots: Object.fromEntries(roles.map(role => [role, under(scope.owningRoot, PADDLE_OBSERVER_PATHS[role])])) };
}

export async function invokePermissionPreflight(context, execute = runFile) {
  const { originRoot, runId, roots, jobSids, scriptSha256, tokenSid } = context;
  assert.equal(process.platform, 'win32', 'WINDOWS_ORDINARY_TOKEN_REQUIRED');
  const script = under(originRoot, PERMISSION_PROBE);
  const expected = { sha256: scriptSha256 };
  await readPinned(script, expected);
  const parameters = { RunId: runId, OriginRoot: originRoot, OrdinaryRoot: roots.ordinary, MineruRoot: roots.mineru,
    OrdinaryJobSid: jobSids.ordinary, MineruJobSid: jobSids.mineru, TokenSid: tokenSid };
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const args = Object.entries(parameters).map(([name, value]) => '-' + name + ' ' + quote(value)).join(' ');
  const command = '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n& ' + quote(script) + ' ' + args;
  const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned',
    '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
  { cwd: originRoot, windowsHide: true, timeout: 15000, maxBuffer: 65536, encoding: 'buffer' });
  await readPinned(script, expected);
  return stdout;
}

function buildApproval(scope, receipt, generation, inputs) {
  const { bindings } = receipt;
  assert.ok(keys(bindings, ['sources', 'binaries', 'raw']) && record(bindings.sources) && record(bindings.raw)
    && validPin(bindings.sources[controllerPath]) && validPin(bindings.raw[PERMISSION_PROBE]), 'REVIEWED_PRODUCER_AND_PROBE_REQUIRED');
  const configPin = { bytes: generation.config.bytes, sha256: generation.config.sha256 };
  return { schemaVersion: 1, kind: 'C04_INDEPENDENT_FORMAL_G_BINDING', ...engine,
    runId: scope.runId, sourceHead: scope.toolCommit, productCommit: candidate.productCommit, generation,
    package: { path: scope.candidateZipPath, engine: 'paddleocr', bytes: PADDLE_C09.archiveBytes,
      sha256: candidate.archiveSha256, manifestSha256: candidate.manifestSha256 },
    worker: receipt.worker, executable: receipt.executable, outerTimeoutMs: PADDLE_G_LIMITS.outerTimeoutMs,
    bindings: { ...bindings, sources: { ...bindings.sources, [generation.config.path]: configPin },
      raw: { ...bindings.raw, [generation.config.path]: configPin }, inputs } };
}

function superviseEvidence({ jobs, binding, witness, starts, abort }) {
  const deadlines = new Map();
  const prepares = new Map();
  const dispatched = new Set();
  const bindingHash = bindingId(binding);
  const contention = { aces: new Set() };
  let ordinaryStarts = 0;
  let sequence = 0;
  let lastTick = -1n;
  function arm(key, time, limit) {
    assert.ok(!deadlines.has(key), 'DUPLICATE_NATIVE_PHASE: ' + key);
    const timer = setTimeout(() => abort(Error('G_BUDGET_EXCEEDED: ' + key)), limit);
    deadlines.set(key, { time, wall: performance.now(), limit, timer });
  }
  function finish(key, time) {
    const phase = deadlines.get(key);
    assert.ok(phase, 'UNOBSERVED_NATIVE_PHASE: ' + key);
    assert.ok(time - phase.time <= BigInt(phase.limit) * 1_000_000n && performance.now() - phase.wall <= phase.limit,
      'G_BUDGET_EXCEEDED: ' + key);
    clearTimeout(phase.timer);
    deadlines.delete(key);
  }
  function observeContention(row, time) {
    const { kind, role, jobId, command, event } = row;
    if (jobId !== jobs[role]?.id) return;
    if (kind === 'acl-observer') {
      if (event === 'spawn') {
        assert.equal(row.target, binding.observerTargets[role], 'PREFLIGHT_OBSERVER_TARGET_DRIFT');
        assert.equal(row.scriptSha256, binding.raw[OBSERVER], 'PREFLIGHT_OBSERVER_SCRIPT_DRIFT');
      }
      if (event === 'ready' || event === 'first-ace') assert.equal(row.packet?.expectedSid, jobs[role].sid, 'PREFLIGHT_JOB_SID_DRIFT');
      if (event === 'first-ace') contention.aces.add(role);
    }
    if (role === 'mineru' && kind === 'command' && command === 'host.prepare') contention.preparing = true;
    if (role === 'mineru' && kind === 'host' && event === 'prepared') contention.prepared = time;
    if (role !== 'ordinary') return;
    const notReproduced = 'FORMAL_G: same-job strict contention was not reproduced';
    if (kind === 'host' && event === 'exited') contention.exited = time;
    if (kind === 'command' && command === 'host.cleanup') {
      assert.ok(contention.aces.size === 2 && contention.preparing && contention.prepared === undefined, notReproduced);
      contention.cleanup = time;
    }
    if (kind === 'host' && event === 'cleaned') {
      assert.ok(contention.prepared > contention.cleanup && time - contention.cleanup > 30_000_000_000n
        && time - contention.exited > 30_000_000_000n, notReproduced);
    }
  }
  function beforeDispatch(row, time) {
    const { role, jobId, transportId, command } = row;
    assert.ok(roles.includes(role) && uuid(transportId), 'NATIVE_COMMAND_ID_REQUIRED');
    const key = (jobId ?? role) + ':' + command;
    assert.ok(!dispatched.has(key), 'NATIVE_COMMAND_REPLAY: ' + command);
    dispatched.add(key);
    if (command === 'host.recover') return;
    assert.ok(uuid(jobId), 'NATIVE_COMMAND_ID_REQUIRED');
    if (command === 'host.prepare') {
      assert.ok(!prepares.has(jobId), 'NATIVE_JOB_REUSE');
      if (role === 'mineru') {
        assert.ok(starts.init < PADDLE_G_LIMITS.starts.init && jobId === jobs.mineru.id, 'INIT_START_REFUSED');
        starts.init++;
        arm('init', time, ocrInitializeMs);
      } else {
        assert.ok(ordinaryStarts < Object.keys(names).length, 'EXTRA_ORDINARY_START_REFUSED');
        if (ordinaryStarts++ === 0) assert.equal(jobId, jobs.ordinary.id, 'ORDINARY_JOB_DRIFT');
      }
      prepares.set(jobId, { role, transportId });
      return;
    }
    assert.deepEqual(prepares.get(jobId), { role, transportId }, 'NATIVE_COMMAND_JOB_DRIFT');
    if (command === 'request.mineru.initialize') assert.ok(role === 'mineru' && deadlines.has('init'), 'INIT_REQUEST_REFUSED');
    if (command === 'request.document.convert') {
      assert.equal(role, 'ordinary', 'CONVERSION_ROLE_DRIFT');
      arm('convert:' + jobId, time, ordinaryConvertMs);
    }
  }
  return {
    event(event) {
      assertPaddleEventShape(event);
      const { kind, role, jobId, event: name, monotonicNs } = event;
      assert.ok(event.sequence === ++sequence && event.runId === binding.runId && event.generationId === binding.generationId
        && event.bindingId === bindingHash, 'CROSS_GENERATION_EVENT');
      assert.ok(typeof monotonicNs === 'string' && /^\d{1,22}$/u.test(monotonicNs), 'EVENT_CLOCK_REQUIRED');
      const time = BigInt(monotonicNs);
      assert.ok(time >= lastTick, 'EVENT_CLOCK_REVERSED');
      lastTick = time;
      if (kind === 'command') beforeDispatch(event, time);
      if (kind === 'worker-terminal') {
        assert.equal(event.terminal, 'result', 'NATIVE_WORKER_FAILED');
        finish(role === 'mineru' ? 'init' : 'convert:' + jobId, time);
      }
      if (kind === 'host' && name === 'prepared' && jobId === jobs[role]?.id) {
        assert.equal(event.sid, jobs[role].sid, 'PREFLIGHT_JOB_SID_DRIFT');
      }
      if (kind === 'acl-observer' && name === 'ready') {
        assert.equal(event.packet?.daclSha256, witness.roles[role]?.daclSha256, 'PREFLIGHT_DACL_DRIFT');
      }
      if (kind === 'host' && name === 'exited') {
        assert.ok(event.exitCode === 0 && event.treeReaped === true, 'NATIVE_EXIT_FAILED');
        arm('cleanup:' + jobId, time, cleanupMs);
      }
      if (kind === 'host' && name === 'cleaned') {
        assert.ok(event.runtimeAclRemoved === true && event.profileDeleted === true, 'NATIVE_CLEANUP_FAILED');
        finish('cleanup:' + jobId, time);
      }
      if (kind === 'transport-close' || (kind === 'acl-observer' && name === 'close')) {
        assert.equal(event.code, 0, 'NATIVE_TRANSPORT_FAILED');
      }
      if (jobId !== undefined) observeContention(event, time);
    },
    complete() { assert.equal(deadlines.size, 0, 'UNCLOSED_NATIVE_PHASES'); },
    close() { for (const { timer } of deadlines.values()) clearTimeout(timer); },
  };
}

const rawNames = { events: 'events.jsonl', stdout: 'producer.stdout.jsonl', stderr: 'producer.stderr.log' };

// The reviewed runtime supplies native observations. It records commands
// before dispatch and stops dispatching on abort. Its stop handler owns only
// this run's processes. The watchdog never adds a pause to their schedule.
async function runProducer({ run, scope, approval, binding, witness, jobs, starts, paths }) {
  const aborter = new AbortController();
  const abort = error => aborter.abort(error);
  const signal = aborter.signal;
  const evidence = superviseEvidence({ jobs, binding, witness, starts, abort });
  const sizes = { events: 0, stdout: 0, stderr: 0 };
  const handles = {};
  let outerTimer, deadline;
  try {
    for (const channel of Object.keys(paths)) handles[channel] = await open(paths[channel], 'wx');
    const stopped = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    function capture(channel, raw) {
      signal.throwIfAborted();
      try {
        assert.ok(Object.hasOwn(handles, channel) && Buffer.isBuffer(raw)
          && sizes[channel] + raw.length <= metadataLimit, 'RAW_EVIDENCE_LIMIT_OR_CHANNEL');
        appendFileSync(handles[channel].fd, raw);
        sizes[channel] += raw.length;
        assert.ok(performance.now() <= deadline, 'G_OUTER_TIMEOUT');
        if (channel === 'events') {
          assert.equal(raw.at(-1), 10, 'ONE_RAW_EVENT_LINE_REQUIRED');
          evidence.event(parseJson(raw));
        }
      } catch (error) {
        abort(error);
        throw error;
      }
    }
    const argv = Object.freeze([under(scope.owningRoot, approval.worker)]);
    deadline = performance.now() + approval.outerTimeoutMs;
    outerTimer = setTimeout(() => abort(Error('G_OUTER_TIMEOUT')), approval.outerTimeoutMs);
    starts.g++;
    const result = await Promise.race([stopped, Promise.resolve().then(() => run({
      scope, binding: structuredClone(binding), jobs: structuredClone(jobs), limits: PADDLE_G_LIMITS,
      witness: structuredClone(witness), executable: approval.executable.path, argv, signal, capture,
    }))]);
    await writeFile(join(scope.outputDir, 'process-result.json'), json(result), { flag: 'wx' });
    signal.throwIfAborted();
    assert.ok(performance.now() <= deadline, 'G_OUTER_TIMEOUT');
    evidence.complete();
    return { result, argv };
  } catch (error) {
    abort(error);
    throw error;
  } finally {
    clearTimeout(outerTimer);
    evidence.close();
    for (const handle of Object.values(handles)) await handle.close();
  }
}

async function publish({ scope, approval, descriptorRaw, binding, processResult, argv, paths }) {
  const { close, observed } = processResult;
  const terminal = { exitCode: close.exitCode, signal: close.signal, timedOut: close.timedOut };
  assert.deepEqual(terminal, natural, 'NATURAL_OUTER_CLOSE_REQUIRED');
  assert.equal(close.executable, approval.executable.path, 'G_EXECUTABLE_DRIFT');
  assert.equal(close.cwd, scope.owningRoot, 'G_WORKING_DIRECTORY_DRIFT');
  assert.deepEqual(close.argv, argv, 'FIXED_ARGV_REQUIRED');
  assert.ok(close.launcherExitCode === 0 && Number.isSafeInteger(close.childPid) && close.childPid > 0
    && Number.isSafeInteger(close.parentPid) && close.parentPid > 0 && close.childPid !== close.parentPid,
  'NATURAL_OUTER_CLOSE_REQUIRED');
  const started = Date.parse(close.startedAt), ended = Date.parse(close.endedAt);
  assert.ok(validTime(close.startedAt) && validTime(close.endedAt) && ended >= started
    && ended - started <= approval.outerTimeoutMs, 'G_OUTER_BUDGET_EXCEEDED');
  const bundleRoot = under(scope.owningRoot, approval.generation.generationRoot);
  const eventsRaw = (await readPinned(paths.events, undefined, { bufferLimit: metadataLimit })).data;
  const stdoutRaw = (await readPinned(paths.stdout, undefined, { bufferLimit: metadataLimit })).data;
  paddleWorkerResult(stdoutRaw, processResult.workerResult, scope);
  const receipt = { schemaVersion: 1, kind: 'current-sidecar-paddleocr-contention', engineMode: PADDLE_MODE,
    status: 'passed', runId: scope.runId, generationId: scope.generationId, coordinationProfile: PROFILE,
    bindingBefore: binding, bindingAfter: binding, bindingId: bindingId(binding), terminal,
    nativeBuild: observed.nativeBuild, formats: observed.formats, paddleocr: observed.paddleocr, cleanup: observed.cleanup,
    log: { logical: G_MEMBERS.events, ...pin(eventsRaw) } };
  const { minUtc, maxUtc } = assertFormalContention({ receipt, eventsRaw,
    expected: { ...binding, coordinationProfile: PROFILE, terminal, cleanupTimeoutMs: cleanupMs } });
  assert.ok(minUtc >= started && maxUtc <= ended, 'EVENT_OUTSIDE_OUTER_WINDOW');
  const after = await admitPaddleGInputs(approval, scope.rollbackRef);
  assert.equal(bindingId(after), bindingId({ sources: binding.sources, binaries: binding.binaries, raw: binding.raw, inputs: binding.inputs }),
    'CURRENT_BINDING_CHANGED');
  assert.ok(await absent(bundleRoot), 'GENERATION_ALREADY_EXISTS');
  await mkdir(bundleRoot);
  await writeFile(join(bundleRoot, 'generation-descriptor.json'), descriptorRaw, { flag: 'wx' });
  await mkdir(dirname(under(bundleRoot, G_MEMBERS.receipt)), { recursive: true });
  const receiptRaw = json(receipt);
  await writeFile(under(bundleRoot, G_MEMBERS.receipt), receiptRaw, { flag: 'wx' });
  const members = { receipt: pin(receiptRaw) };
  for (const [channel, path] of Object.entries(paths)) {
    const target = under(bundleRoot, G_MEMBERS[channel]);
    await copyFile(path, target, constants.COPYFILE_EXCL);
    const { bytes, sha256 } = await readPinned(target);
    members[channel] = { bytes, sha256 };
  }
  const { sources, binaries, raw, observerTargets } = binding;
  const outerBinding = { sources, binaries, raw, ...engine, observerTargets };
  const outer = json({ ...terminal, launcherExitCode: close.launcherExitCode, childPid: close.childPid, parentPid: close.parentPid,
    startedAt: close.startedAt, endedAt: close.endedAt, schemaVersion: 1, kind: 'actual-sidecar-contention-child-close', status: 'passed',
    ...engine, coordinationProfile: PROFILE, runId: scope.runId, generationId: scope.generationId,
    configRawSha256: approval.generation.config.sha256, sourceRoot: scope.owningRoot, cwd: scope.owningRoot,
    executable: approval.executable.path, argv, sourceHeadBefore: scope.toolCommit, sourceHeadAfter: scope.toolCommit,
    workerResult: processResult.workerResult, bindingBefore: outerBinding, bindingAfter: outerBinding, members });
  await writeFile(under(bundleRoot, G_MEMBERS.terminal), outer, { flag: 'wx' });
  const finalApproval = { ...approval, terminal: pin(outer) };
  return { approval: finalApproval, verified: await verifyFormalG(finalApproval) };
}

export async function runPaddleG(requested = {}, { run, permissionPreflight = invokePermissionPreflight } = {}) {
  const starts = { init: 0, g: 0, full: 0 };
  const state = { gAllowed: false, fullAllowed: false, starts };
  const scope = Object.freeze(Object.fromEntries(scopeNames.map(name => [name, requested?.[name]])));
  let permissionRaw, claimedOutput = false;
  try {
    const receipt = await readAuthorization(scope, requested);
    validateScope(scope);
    assert.equal(typeof run, 'function', 'REVIEWED_RUNTIME_REQUIRED');
    const { generation, descriptorRaw } = describePaddleGGeneration(scope);
    const generationPath = under(scope.owningRoot, generation.generationRoot);
    assert.ok(await absent(scope.onceGatePath) && await absent(generationPath), 'ONCE_OR_GENERATION_ALREADY_EXISTS');
    await assertFreshOutput(scope.outputDir);
    const inputs = await readInputs(scope);
    const approval = buildApproval(scope, receipt, generation, inputs);
    await readPinned(fileURLToPath(import.meta.url), approval.bindings.sources[controllerPath]);
    const observed = await admitPaddleGInputs(approval, scope.rollbackRef);
    const context = permissionContext(scope, receipt, approval.bindings.raw[PERMISSION_PROBE].sha256);
    for (const root of Object.values(context.roots)) assert.ok((await plainPath(root)).isDirectory(), 'RUNTIME_ROOT_REQUIRED');
    permissionRaw = await permissionPreflight(structuredClone(context));
    const witness = parseJson(permissionRaw);
    verifyPermissionPreflight(witness, context);
    const binding = { ...observed, ...engine, observerTargets: context.roots, runId: scope.runId, generationId: scope.generationId };
    assertCurrentAuthorization(receipt);
    await assertFreshOutput(scope.outputDir);
    assert.ok(await absent(generationPath), 'GENERATION_ALREADY_EXISTS');
    await writeFile(scope.onceGatePath, json({ schemaVersion: 1, kind: 'WB08_C04_FORMAL_G_ONCE', scope,
      authorizationSha256: requested.authorizationReceiptPin.sha256 }), { flag: 'wx' });
    await assertFreshOutput(scope.outputDir);
    await mkdir(scope.outputDir, { recursive: true });
    claimedOutput = true;
    await writeFile(join(scope.outputDir, 'permission-preflight.json'), permissionRaw, { flag: 'wx' });
    const paths = Object.fromEntries(Object.entries(rawNames).map(([name, file]) => [name, join(scope.outputDir, file)]));
    const { result, argv } = await runProducer({ run, scope, approval, binding, witness, jobs: receipt.jobs, starts, paths });
    assert.deepEqual(starts, PADDLE_G_LIMITS.starts, 'G_START_ACCOUNTING_MISMATCH');
    const published = await publish({ scope, approval, descriptorRaw, binding, processResult: result, argv, paths });
    return { ...state, status: 'PASSED', ...published };
  } catch (error) {
    const result = { ...state, status: starts.g ? 'FAILED' : 'REFUSED', reason: error.message };
    if (claimedOutput) {
      try {
        await writeFile(join(scope.outputDir, 'failure.json'), json(result), { flag: 'wx' });
      } catch (writeError) {
        result.failureRecordError = writeError.message;
      }
    }
    return { ...result, permissionRaw: permissionRaw ?? error.stdout, permissionStderr: error.stderr };
  }
}
