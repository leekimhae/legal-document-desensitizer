import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { readEntry, withPinnedZip } from '../../tools/portable/zip-read.mjs';
import { PADDLE_C09, PADDLE_MODE, PADDLE_OBSERVER_PATHS } from '../../tools/wb08/c04-formal/applicability.mjs';
import { assertFormalContention, bindingId, G_MEMBERS, OBSERVER, PROFILE } from '../../tools/wb08/c04-formal/formal-g.mjs';
import { verifyFormalG } from '../../tools/wb08/c04-formal/formal-reader.mjs';
import {
  describePaddleGGeneration, invokePermissionPreflight, PADDLE_G_LIMITS, runPaddleG, stageOriginalPdf,
} from '../../tools/wb08/c04-formal/paddle-g-controller.mjs';
import { absent, digest, metadataLimit, readPinned, under } from '../../tools/wb08/c04-formal/pinned-files.mjs';
import { PERMISSION_PROBE } from '../../tools/wb08/c04-formal/preflight.mjs';
import { readCandidate09 } from '../../tools/wb08/c04-formal/repair-admission.mjs';
import spec from '../../contracts/acceptance/wb08-c04-formal-preflight.json' with { type: 'json' };

const zero = { init: 0, g: 0, full: 0 };
const pdfSha = '0d5448d358d5f66d132cb357beea56d22387ac3e43a4886eba57c62dcebb81a2';
const repo = resolve(import.meta.dirname, '../..');
const runFile = promisify(execFile);
const json = value => Buffer.from(JSON.stringify(value) + '\n');
const pin = data => ({ bytes: data.length, sha256: digest(data) });
const hash = digit => digit.repeat(64);
const tool = 'tools/wb08/c04-formal/paddle-g-controller.mjs';
const worker = 'tools/wb08/c04-formal/synthetic-worker.mjs';
const recoveryFormats = ['txt', 'docx', 'html', 'pdf'];
const sourceFiles = ['desktop/electron/sidecar/service.ts', 'desktop/electron/sidecar/mineru-service.ts',
  'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs'];
const shippedSources = ['paddle_adapter', 'paddle_ocr', 'mineru_worker', 'sidecar_worker', 'stdio_runtime', 'ocr_quality']
  .map(name => 'python-core/desensitizer_core/' + name + '.py')
  .concat(['model-lock', 'runtime-lock', 'ocr-policy'].map(name => 'references/paddle/' + name + '.json'),
    ['references/runtime/python-3.12.10-embed-amd64.files.json', 'references/markitdown/runtime-lock.json']);
const binaries = ['SidecarHost.exe', 'MineruHost.exe', 'PathBroker.exe', 'SidecarIntegrity.cs', 'MineruIntegrity.cs']
  .map(name => 'out/native/' + name);
const candidate = { productCommit: PADDLE_C09.productCommit, archiveSha256: PADDLE_C09.archiveSha256,
  manifestSha256: PADDLE_C09.manifestSha256, engineMode: PADDLE_MODE };
const tokenSid = 'S-1-5-21-1-2-3-1001';
const jobSid = index => 'S-1-15-2-' + index + '-2-3-4-5-6-7';
const preflightWitness = context => ({ schemaVersion: 1, kind: 'c04-acl-readonly-preflight', runId: context.runId,
  originRoot: context.originRoot, tokenSid, scriptSha256: context.scriptSha256, elevated: false,
  accessCheck: 'READ_CONTROL_AND_WATCH_PARENT',
  roles: Object.fromEntries(Object.entries(context.roots).map(([role, target]) => [role, {
    target, expectedSid: context.jobSids[role], daclSha256: hash('f'), parentWatchOpened: true, readControl: true, jobSidAbsent: true,
  }])) });

async function temp(t) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, 'wb08-c04-p5-'));
  t.after(async () => {
    assert.equal(await realpath(root), root);
    assert.equal(root.startsWith(join(parent, 'wb08-c04-p5-')), true);
    await rm(root, { recursive: true });
  });
  return root;
}

test('the default gate refuses even an available producer without an independently pinned authorization', async () => {
  const result = await runPaddleG({}, { run: () => assert.fail('producer was called') });
  assert.equal(result.status, 'REFUSED');
  assert.match(result.reason, /AUTHORIZATION_REQUIRED/u);
  assert.deepEqual(result.starts, zero);
  assert.equal(result.gAllowed, false);
  assert.equal(result.fullAllowed, false);
});

test('stages and reads back the exact historical PDF in an explicit temporary directory', async t => {
  const fourFormatDir = await temp(t);
  const path = join(fourFormatDir, 'source.pdf');
  assert.deepEqual(await stageOriginalPdf({ fourFormatDir }), { path, bytes: 593, sha256: pdfSha });
  const raw = await readFile(path);
  assert.equal(raw.length, 593);
  assert.equal(digest(raw), pdfSha);
  await assert.rejects(stageOriginalPdf({ fourFormatDir }), { code: 'EEXIST' });
  assert.deepEqual(await readFile(path), raw);
});

async function put(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  return { path, ...pin(bytes) };
}

test('permission probe invocation uses the reviewed script, ordinary token and both designated targets', async t => {
  const originRoot = await temp(t);
  const script = under(originRoot, PERMISSION_PROBE);
  const raw = await readFile(under(repo, PERMISSION_PROBE));
  await put(script, raw);
  const context = { originRoot, runId: randomUUID(), tokenSid, scriptSha256: digest(raw),
    roots: Object.fromEntries(Object.entries(PADDLE_OBSERVER_PATHS).map(([role, path]) => [role, under(originRoot, path)])),
    jobSids: { ordinary: jobSid(10), mineru: jobSid(42) } };
  const expected = json(preflightWitness(context));
  const output = await invokePermissionPreflight(context, (program, argv, options) => {
    assert.equal(program, 'powershell.exe');
    assert.deepEqual(argv.slice(0, -1), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-EncodedCommand']);
    assert.equal(options.cwd, originRoot);
    const command = Buffer.from(argv.at(-1), 'base64').toString('utf16le');
    for (const value of [script, originRoot, tokenSid, context.runId, ...Object.values(context.roots), ...Object.values(context.jobSids)]) {
      assert.ok(command.includes("'" + value + "'"));
    }
    return { stdout: expected };
  });
  assert.deepEqual(output, expected);
});

async function makeOwningRoot(t, variants) {
  const scratch = await temp(t);
  const owningRoot = join(scratch, '本机临时验收');
  const git = async (...args) => (await runFile('git', ['-C', owningRoot, ...args], { encoding: 'utf8' })).stdout.trim();
  await runFile('git', ['clone', '--shared', '--no-checkout', '-q', repo, owningRoot]);
  await git('config', 'core.autocrlf', 'true');
  await git('checkout', candidate.productCommit, '--', '.gitattributes', 'desktop', 'python-core');
  const portable = await readCandidate09(repo);
  const candidateZipPath = under(resolve(process.env.WB08_PADDLE_ARCHIVE_ROOT ?? join(repo, '../orca-wb08-smoke')), portable.archive);
  const portableRoot = 'CaseRedactor-Paddle/';
  const archiveRaw = await withPinnedZip(candidateZipPath, portable, async zip => {
    const manifest = await zip.read(portableRoot + '便携清单.json', { sha256: candidate.manifestSha256, bufferLimit: metadataLimit });
    const names = new Set([...shippedSources, ...binaries.filter(name => name.endsWith('.exe')),
      '.runtime/python/python.exe', '.runtime/paddleocr-cpu/python/python.exe']);
    const runtime = [];
    for (const row of JSON.parse(manifest.data).entries) {
      if (!names.has(row.path) && !row.path.startsWith('.runtime/paddleocr-cpu/models/')) continue;
      const entry = portableRoot + row.path;
      const payload = row.bytes <= metadataLimit ? await zip.read(entry, { ...row, bufferLimit: metadataLimit })
        : readEntry(candidateZipPath, entry);
      assert.deepEqual(pin(payload.data), { bytes: row.bytes, sha256: row.sha256 });
      await put(under(owningRoot, row.path), payload.data);
      if (row.path.startsWith('.runtime/')) runtime.push(row.path);
    }
    return runtime;
  });
  for (const name of [OBSERVER, PERMISSION_PROBE, tool, 'pnpm-lock.yaml', 'tests/fixtures/T03.3/cases.json']) {
    await put(under(owningRoot, name), await readFile(under(repo, name)));
  }
  for (const name of [worker, ...binaries.filter(path => path.endsWith('.cs'))]) {
    await put(under(owningRoot, name), Buffer.from('synthetic fixture ' + name + '\n'));
  }
  await mkdir(under(owningRoot, PADDLE_OBSERVER_PATHS.ordinary), { recursive: true });
  const scopes = {};
  for (const variant of variants) {
    const generationId = 'c04-p5-' + variant;
    const base = join(owningRoot, 'artifacts', 'WB-08', generationId);
    const fourFormatDir = join(base, 'inputs');
    const { generation, configRaw } = describePaddleGGeneration({ owningRoot, generationId });
    await put(under(owningRoot, generation.config.path), configRaw);
    await mkdir(fourFormatDir, { recursive: true });
    for (const sample of spec.samples.filter(row => row.format !== 'pdf')) {
      await copyFile(under(repo, sample.path), join(fourFormatDir, sample.path.split('/').at(-1)));
    }
    await stageOriginalPdf({ owningRoot, generationId, fourFormatDir });
    scopes[variant] = { owningRoot, rollbackRef: candidate.productCommit, runId: randomUUID(), generationId, fourFormatDir,
      onceGatePath: join(base, 'g.once.json'), outputDir: join(base, 'execution'), candidateZipPath,
      authorizationReceiptPath: join(scratch, variant + '-authorization.json') };
  }
  // Use the actual candidate product tree as the test commit's parent.
  // Everything else is built inside the ephemeral clone, including its index.
  await git('add', '--', 'contracts', 'tools', 'tests', 'references', 'pnpm-lock.yaml');
  const tree = await git('write-tree');
  const toolCommit = await git('-c', 'user.name=WB08 Test', '-c', 'user.email=wb08-test@example.invalid',
    'commit-tree', tree, '-p', candidate.productCommit, '-m', 'Synthetic owning-generation fixture');
  await git('update-ref', 'HEAD', toolCommit);
  assert.equal(await git('--no-optional-locks', 'diff', '--name-status', toolCommit, '--', 'desktop', 'python-core', 'contracts',
    'tools', 'tests', 'pnpm-lock.yaml', 'references'), '', 'fixture must match its own index');
  async function filePins(files) {
    return Object.fromEntries(await Promise.all(files.map(async name => {
      const { bytes, sha256 } = await readPinned(under(owningRoot, name));
      return [name, { bytes, sha256 }];
    })));
  }
  const bindings = {
    sources: await filePins([...sourceFiles, ...shippedSources, OBSERVER, tool, worker]),
    binaries: await filePins(binaries),
    raw: await filePins([OBSERVER, PERMISSION_PROBE, 'pnpm-lock.yaml', 'tests/fixtures/T03.3/cases.json', ...shippedSources, ...archiveRaw]),
  };
  const nodePath = await realpath(process.execPath);
  const nodePin = await readPinned(nodePath);
  const executable = { path: nodePath, bytes: nodePin.bytes, sha256: nodePin.sha256 };
  return { scratch, scopes, toolCommit, bindings, executable };
}

async function authorize(fixture, variant, alter) {
  const { toolCommit, scratch, bindings, executable } = fixture;
  const scope = { ...fixture.scopes[variant], toolCommit };
  const now = Date.now();
  const at = offset => new Date(now + offset).toISOString();
  const receipt = { schemaVersion: 1, kind: 'WB08_C04_FORMAL_G_AUTHORIZATION', gAllowed: true, fullAllowed: false,
    issuedAt: at(-1000), expiresAt: at(600_000), scope, candidate, limits: PADDLE_G_LIMITS, tokenSid, worker, executable, bindings,
    jobs: { ordinary: { id: randomUUID(), sid: jobSid(10) }, mineru: { id: randomUUID(), sid: jobSid(42) } },
    dependencies: {} };
  for (const track of ['C01', 'C02']) {
    const evidence = await put(join(scratch, variant + '-' + track + '.txt'), Buffer.from('synthetic evidence: ' + track));
    const dependency = { schemaVersion: 1, kind: 'WB08_C04_VERIFIED_DEPENDENCY', track, status: 'PASS',
      verifiedAt: at(-2000), candidate, evidence };
    if (variant === 'stale-' + track.toLowerCase()) dependency.candidate = { ...candidate, archiveSha256: hash('9') };
    if (variant === 'missing-' + track.toLowerCase()) continue;
    receipt.dependencies[track] = await put(join(scratch, variant + '-' + track + '.json'), json(dependency));
  }
  alter?.(receipt);
  const authorizationReceiptPin = await put(scope.authorizationReceiptPath, json(receipt));
  return { ...scope, authorizationReceiptPin };
}

function syntheticRun(context, variant) {
  const { binding, jobs, limits, capture, signal } = context;
  const { runId, generationId, engineMode, modelRevision } = binding;
  assert.deepEqual(limits, { ordinaryConvertMs: 30_000, ocrInitializeMs: 300_000, cleanupMs: 120_000,
    outerTimeoutMs: 1_020_000, starts: { init: 1, g: 1, full: 0 } });
  assert.equal(context.scope.runId, runId);
  assert.deepEqual(context.argv, [under(context.scope.owningRoot, worker)]);
  assert.equal(signal.aborted, false);
  const utc = ms => new Date(Date.UTC(2026, 10, 25) + ms).toISOString();
  const id = bindingId(binding), rows = [], causes = new Map();
  function add(ms, row) {
    const event = { ...row, runId, generationId, bindingId: id, monotonicNs: String(Math.round(ms * 1e6)), utc: utc(ms) };
    rows.push({ ms, event });
    return event;
  }
  add(0, { kind: 'run-start', engineMode });
  for (const [index, role] of ['ordinary', 'mineru'].entries()) {
    const common = { role, transportId: randomUUID() }, offset = index * 0.3;
    add(offset + 0.1, { ...common, kind: 'command', command: 'host.recover' });
    add(offset + 0.2, { ...common, kind: 'host', event: 'recovered', jobs: 0 });
    add(offset + 0.3, { ...common, kind: 'transport-close', code: 0 });
  }
  function job(role, jobId, sid, result, [prepareMs, preparedMs, startMs, exitMs, cleanupMs, cleanedMs]) {
    const common = { role, jobId, transportId: randomUUID() }, request = { requestId: randomUUID(), caseId: randomUUID() };
    const command = (ms, name, fields) => add(ms, { ...common, ...fields, kind: 'command', command: name });
    const host = (ms, name, fields) => add(ms, { ...common, ...fields, kind: 'host', event: name });
    const prepare = command(prepareMs, 'host.prepare');
    const prepared = host(preparedMs, 'prepared', { sid });
    command(startMs - 0.1, 'host.run');
    host(startMs, 'started', { pid: 6300 + rows.length });
    command(startMs + 0.01, role === 'ordinary' ? 'request.document.convert' : 'request.mineru.initialize', request);
    add(exitMs - 0.1, { ...common, ...request, kind: 'worker-terminal', terminal: 'result', result });
    host(exitMs, 'exited', { exitCode: 0, treeReaped: true });
    command(cleanupMs, 'host.cleanup');
    host(cleanedMs, 'cleaned', { runtimeAclRemoved: true, profileDeleted: true });
    add(cleanedMs + 0.01, { ...common, kind: 'transport-close', code: 0 });
    return { common, prepare, prepared, sid };
  }
  const formats = {};
  const checks = { metadataOnly: true, sourceHashVerified: true, outputHashVerified: true,
    privateContentVerified: true, caseJournalAbsent: true, nativeJournalAbsent: true };
  const firstCleaned = variant === 'not-reproduced' ? 25_001 : 50_001;
  let first;
  for (const [index, format] of recoveryFormats.entries()) {
    const jobId = index === 0 ? jobs.ordinary.id : randomUUID();
    const result = { output: 'document.md', bytes: 3, sha256: hash('e'), sourceSha256: binding.inputs[format] };
    const start = 60_000 + index * 25;
    const item = job('ordinary', jobId, jobSid(10 + index), result, index === 0 ? [1, 2, 3, 11, 12, firstCleaned]
      : [start, start + 1, start + 2, start + 11, start + 12, start + 20]);
    first ??= item;
    formats[format] = { ...result, jobId, checks, progress: ['starting', 'checking', 'converting'] };
  }
  const paddleocr = { engine: 'mineru', state: 'ready', device: 'cpu', productionReady: false, modelRevision };
  const model = job('mineru', jobs.mineru.id, jobs.mineru.sid, paddleocr, [1.6, 50_000, 51_000, 52_000, 52_001, 52_002]);
  const dispatch = add(1.1, { ...first.common, kind: 'prepare-dispatched' });
  const trigger = add(1.2, { ...first.common, kind: 'trigger' });
  const delivery = add(2.01, { ...first.common, kind: 'prepared-delivery', reason: 'native-prepared', witnessSequence: null });
  causes.set(dispatch, first.prepare).set(trigger, dispatch).set(delivery, first.prepared);
  function observe(item, pid, [spawn, ready, ace, stop]) {
    const common = { ...item.common, pid, kind: 'acl-observer' };
    const target = binding.observerTargets[item.common.role];
    add(spawn, { ...common, event: 'spawn', scriptSha256: binding.raw[OBSERVER], target });
    for (const [event, ms, reason] of [['ready', ready, 'armed-baseline'], ['first-ace', ace, 'security-notification-reread'],
      ['stopped', stop, 'after-cleaned-stop']]) {
      const present = event === 'first-ace';
      add(ms, { ...common, event, packet: { kind: event, jobId: item.common.jobId, expectedSid: item.sid,
        reason, utc: utc(ms), observerTicks: Math.round(ms * 1e4), frequency: 1e7, daclSha256: hash(present ? 'a' : 'f'), present,
        matches: present ? [{ rightsMask: 1179817, allow: true, inherited: false, inheritanceFlags: 0, propagationFlags: 0 }] : [] } });
    }
    add(stop + 0.01, { ...common, event: 'close', code: 0, signal: null });
  }
  observe(first, 4400, [0.7, 0.8, 5, firstCleaned + 0.03]);
  observe(model, 4401, [1.3, 1.4, 7, 52_002.03]);
  if (variant === 'duplicate-init') {
    const request = rows.find(({ event }) => event.command === 'request.mineru.initialize').event;
    add(51_000.02, request);
  }
  rows.sort((a, b) => a.ms - b.ms).forEach(({ event }, index) => { event.sequence = index + 1; });
  const workerResult = { type: 'capture-result', coordinationProfile: PROFILE, runId, generationId, exitCode: 0, status: 'passed',
    engineMode, modelRevision };
  capture('stdout', json({ message: 'synthetic raw stdout' }));
  capture('stderr', Buffer.from('synthetic raw stderr\r\n'));
  for (const { event } of rows) {
    if (causes.has(event)) event.causeSequence = causes.get(event).sequence;
    if (variant === 'drift' && event.kind === 'trigger') event.generationId = 'c04-other-generation';
    if (variant === 'native-error' && event.kind === 'host' && event.event === 'started') event.event = 'native-error';
    if (variant === 'convert-budget' && event.kind === 'worker-terminal' && event.jobId === jobs.ordinary.id) {
      event.monotonicNs = '30004010000';
    }
    if (variant === 'init-budget' && event.kind === 'worker-terminal' && event.role === 'mineru') {
      event.monotonicNs = '300001600001';
    }
    if (variant === 'cleanup-budget' && event.event === 'cleaned' && event.jobId === jobs.ordinary.id) {
      event.monotonicNs = '120011000001';
    }
    capture('events', json(event));
  }
  capture('stdout', json(workerResult));
  return { close: { exitCode: 0, signal: null, timedOut: variant === 'process-timeout', launcherExitCode: 0, childPid: 7001,
    parentPid: 7000, startedAt: utc(0), endedAt: utc(variant === 'outer-budget' ? 1_020_001 : 61_000),
    executable: context.executable, argv: context.argv,
    cwd: context.scope.owningRoot },
  workerResult, observed: { nativeBuild: { verified: true, binaryMatches: binding.binaries }, formats, paddleocr,
    cleanup: { ordinaryJournalsAbsent: true, paddleJournalAbsent: true, paddleRuntimeUnchanged: true, observerDaclsRestored: true,
      caseJournalsAbsent: true, servicesClosed: true, ownedTemporaryRemoved: true } } };
}

test('isolated Candidate 09 owning generation, receipt and refusal paths', { timeout: 180_000 }, async t => {
  const refusals = [
    ['closed', /G_AUTHORIZATION_REQUIRED/u], ['re-pinned-by-file', /AUTHORIZATION_RECEIPT:.*PIN_MISMATCH/u],
    ['expired', /AUTHORIZATION_TIME_WINDOW/u], ['missing-c01', /C01_C02_VERIFIED_RECEIPTS_REQUIRED/u],
    ['missing-c02', /C01_C02_VERIFIED_RECEIPTS_REQUIRED/u], ['stale-c01', /C01_CANDIDATE_MISMATCH/u],
    ['stale-c02', /C02_CANDIDATE_MISMATCH/u], ['missing-evidence', /ENOENT/u], ['once', /ONCE_OR_GENERATION_ALREADY_EXISTS/u],
    ['output', /G_OUTPUT_NOT_EMPTY/u], ['pdf', /ORIGINAL_INPUT_PDF:.*PIN_MISMATCH/u],
    ['no-ordinary', /DUAL_PERMISSION_REQUIRED: ordinary/u], ['no-paddle', /DUAL_PERMISSION_REQUIRED: mineru/u],
  ];
  const failures = [
    ['drift', /CROSS_GENERATION_EVENT/u, 'c04-other-generation'],
    ['native-error', /unknown event or native failure/u, 'native-error'],
    ['convert-budget', /G_BUDGET_EXCEEDED: convert/u, '30004010000'],
    ['init-budget', /G_BUDGET_EXCEEDED: init/u, '300001600001'],
    ['duplicate-init', /NATIVE_COMMAND_REPLAY: request.mineru.initialize/u, '51000020000'],
    ['cleanup-budget', /G_BUDGET_EXCEEDED: cleanup/u, '120011000001'],
    ['not-reproduced', /same-job strict contention was not reproduced/u, 'worker-terminal'],
    ['process-timeout', /NATURAL_OUTER_CLOSE_REQUIRED/u, 'worker-terminal'],
    ['outer-budget', /G_OUTER_BUDGET_EXCEEDED/u, 'worker-terminal'],
  ];
  const fixture = await makeOwningRoot(t, ['passed', ...[...refusals, ...failures].map(([name]) => name)]);
  for (const [variant, reason] of refusals) {
    await t.test('refuses ' + variant + ' before starts', async () => {
      const scope = await authorize(fixture, variant, receipt => {
        if (variant === 'closed') receipt.gAllowed = false;
        if (variant === 'expired') receipt.expiresAt = receipt.issuedAt;
      });
      if (variant === 're-pinned-by-file') await writeFile(scope.authorizationReceiptPath, '{}');
      if (variant === 'missing-evidence') await rm(join(fixture.scratch, variant + '-C02.txt'));
      if (variant === 'once') await put(scope.onceGatePath, Buffer.from('previous attempt'));
      if (variant === 'output') await put(join(scope.outputDir, 'existing.raw'), Buffer.from('previous evidence'));
      if (variant === 'pdf') await writeFile(join(scope.fourFormatDir, 'source.pdf'), Buffer.alloc(593, 1));
      let calls = 0;
      const result = await runPaddleG(scope, {
        run: () => { calls++; },
        permissionPreflight(context) {
          const witness = preflightWitness(context);
          const role = variant === 'no-ordinary' ? 'ordinary' : 'mineru';
          witness.roles[role].parentWatchOpened = false;
          return json(witness);
        },
      });
      assert.equal(result.status, 'REFUSED');
      assert.match(result.reason, reason);
      assert.deepEqual(result.starts, zero);
      assert.equal(calls, 0);
      assert.equal(result.gAllowed, false);
      assert.equal(result.fullAllowed, false);
      if (variant === 'once') assert.equal(await readFile(scope.onceGatePath, 'utf8'), 'previous attempt');
      else assert.equal(await absent(scope.onceGatePath), true);
      if (variant === 'output') assert.equal(await readFile(join(scope.outputDir, 'existing.raw'), 'utf8'), 'previous evidence');
      else assert.equal(await absent(scope.outputDir), true);
      if (variant.startsWith('no-')) assert.ok(Buffer.isBuffer(result.permissionRaw));
    });
  }
  for (const [variant, reason, rawEvent] of failures) {
    await t.test('preserves original evidence and stops on ' + variant, async () => {
      const scope = await authorize(fixture, variant);
      let attempts = 0, observedAbort = false;
      const result = await runPaddleG(scope, {
        run(context) {
          attempts++;
          context.signal.addEventListener('abort', () => { observedAbort = true; }, { once: true });
          return syntheticRun(context, variant);
        },
        permissionPreflight: context => json(preflightWitness(context)),
      });
      assert.equal(result.status, 'FAILED', result.reason);
      assert.match(result.reason, reason);
      assert.deepEqual(result.starts, { init: variant === 'drift' ? 0 : 1, g: 1, full: 0 });
      assert.equal(attempts, 1);
      assert.equal(result.approval, undefined);
      assert.equal(await readFile(join(scope.outputDir, 'producer.stderr.log'), 'utf8'), 'synthetic raw stderr\r\n');
      const stdout = await readFile(join(scope.outputDir, 'producer.stdout.jsonl'), 'utf8');
      assert.equal(stdout.split('\n')[0], '{"message":"synthetic raw stdout"}');
      if (!['process-timeout', 'outer-budget'].includes(variant)) {
        assert.equal(observedAbort, true);
        assert.equal(stdout.includes('capture-result'), false);
      }
      assert.ok((await readFile(join(scope.outputDir, 'events.jsonl'), 'utf8')).includes(rawEvent));
      assert.equal(JSON.parse(await readFile(join(scope.outputDir, 'failure.json'), 'utf8')).reason, result.reason);
      assert.equal(await absent(join(dirname(scope.outputDir), 'generation')), true);
      assert.equal(await absent(scope.onceGatePath), false);
    });
  }
  await t.test('both strict validators independently accept the synthetic owning-generation bundle', async () => {
    const scope = await authorize(fixture, 'passed');
    await mkdir(scope.outputDir);
    const result = await runPaddleG(scope, {
      run: syntheticRun,
      permissionPreflight: context => json(preflightWitness(context)),
    });
    assert.equal(result.status, 'PASSED', result.reason);
    assert.deepEqual(result.starts, { init: 1, g: 1, full: 0 });
    const { approval, verified } = result;
    assert.deepEqual(await verifyFormalG(approval), verified);
    assert.equal(verified.engineMode, PADDLE_MODE);
    const root = under(scope.owningRoot, approval.generation.generationRoot);
    const receipt = JSON.parse(await readFile(under(root, G_MEMBERS.receipt), 'utf8'));
    const eventsRaw = await readFile(under(root, G_MEMBERS.events));
    const strict = assertFormalContention({ receipt, eventsRaw,
      expected: { ...receipt.bindingBefore, terminal: { exitCode: 0, signal: null, timedOut: false },
        coordinationProfile: PROFILE, cleanupTimeoutMs: 120_000 } });
    assert.equal(strict.reproduced, true);
    assert.equal(strict.waits.filter(row => row.inStrictWindow && row.paddlePrepareOverlap && row.aceBeforeCleanup).length, 1);
    const replay = await runPaddleG(scope, { run: () => assert.fail('producer was called again') });
    assert.equal(replay.status, 'REFUSED');
    assert.deepEqual(replay.starts, zero);
  });
});
