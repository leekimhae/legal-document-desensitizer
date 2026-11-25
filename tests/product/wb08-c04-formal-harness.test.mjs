import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { digest, readPinned } from '../../tools/wb08/c04-formal/pinned-files.mjs';
import { assertDescriptor, openCurrentGeneration } from '../../tools/wb08/c04-formal/current-generation.mjs';
import { assertFormalContention, bindingId, PROFILE, OBSERVER } from '../../tools/wb08/c04-formal/formal-g.mjs';
import { verifyFormalG } from '../../tools/wb08/c04-formal/formal-reader.mjs';
import { inspectBudget, auditCandidate09Preflight, verifyPermissionPreflight } from '../../tools/wb08/c04-formal/preflight.mjs';
import { verifyCandidate09, verifyRepairArchive } from '../../tools/wb08/c04-formal/repair-admission.mjs';
import { validateApplicability } from '../../tools/wb08/c04-formal/applicability.mjs';
import { measureBuffer, writeArchive } from '../../tools/portable/zip-write.mjs';

const json = value => Buffer.from(JSON.stringify(value) + '\n');
const pin = raw => ({ bytes: raw.length, sha256: digest(raw) });
const sha = c => c.repeat(64);
const repo = resolve(import.meta.dirname, '../..');
const manifestName = '便携清单.json';
const rootName = 'CaseRedactor-Paddle';
const paddleMode = 'paddleocr-c09';
const paddleRevision = '56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7';

async function temp(t) {
  const root = await mkdtemp(join(tmpdir(), 'c04-formal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('descriptor requires exact current origin, generation root, config SHA and schema', () => {
  const configRaw = json({ generationId: 'c04-fixture' });
  const config = { generationId: 'c04-fixture' };
  const originRoot = repo, originGenerationRoot = join(repo, 'artifacts', 'generation');
  const descriptor = { schemaVersion: 1, generationId: config.generationId, originRoot, originGenerationRoot,
    configRawSha256: digest(configRaw) };
  const binding = { originRoot, originGenerationRoot, config, configRaw };
  assert.doesNotThrow(() => assertDescriptor(json(descriptor), binding));
  assert.throws(() => assertDescriptor(json({ ...descriptor, originRoot: dirname(repo) }), binding), /DESCRIPTOR_ORIGIN_MISMATCH/u);
  assert.throws(() => assertDescriptor(json({ ...descriptor, originGenerationRoot: dirname(originGenerationRoot) }), binding), /DESCRIPTOR_ORIGIN_MISMATCH/u);
  assert.throws(() => assertDescriptor(json({ ...descriptor, generationId: 'generation-01' }), binding), /DESCRIPTOR_GENERATION_MISMATCH/u);
  assert.throws(() => assertDescriptor(json({ ...descriptor, configRawSha256: sha('a') }), binding), /CONFIG_DIGEST_MISMATCH/u);
});

test('current reader rejects absent or unregistered members even with canonical bytes beside the generation', async t => {
  const root = await temp(t);
  const logical = 'artifacts/T04.2/sidecar-host-contention/events.jsonl';
  const generationId = 'c04-fixture', generationRoot = 'artifacts/WB-08/c04-fixture/generation';
  const configRaw = json({ schemaVersion: 1, generationId, generationRoot,
    members: { [logical]: { kind: 'file', role: 'generated-output' } } });
  const configPath = 'contracts/acceptance/c04-formal-fixture.json';
  const descriptor = json({ schemaVersion: 1, generationId, originRoot: root, originGenerationRoot: join(root, generationRoot),
    configRawSha256: digest(configRaw) });
  for (const [name, raw] of [[configPath, configRaw], [generationRoot + '/generation-descriptor.json', descriptor], [logical, 'fallback']]) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), raw);
  }
  const current = await openCurrentGeneration({ originRoot: root, generationId, generationRoot,
    config: { path: configPath, ...pin(configRaw) }, descriptor: pin(descriptor), allowedMembers: [logical] });
  await assert.rejects(current.read(logical), { code: 'ENOENT' });
  await assert.rejects(current.read('artifacts/T04.2/ordinary-concurrency-fixed.log'), /MEMBER_REFUSED/u);
  await mkdir(dirname(join(root, generationRoot, logical)), { recursive: true });
  await writeFile(join(root, generationRoot, logical), 'current');
  assert.equal((await current.read(logical)).toString(), 'current');
  await writeFile(join(root, generationRoot, 'generation-descriptor.json'), descriptor.toString() + ' ');
  await assert.rejects(current.read(logical), /PIN_MISMATCH/u);
});

test('read-only pins refuse directory links, member hardlinks and root traversal', async t => {
  const root = await temp(t);
  const raw = Buffer.from('unchanged');
  const folder = join(root, 'safe'), alias = join(root, 'alias');
  await mkdir(folder);
  await writeFile(join(folder, 'file'), raw);
  await symlink(folder, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(readPinned(join(alias, 'file'), pin(raw)), /LINK_REFUSED/u);
  await assert.rejects(readPinned(folder + '/../safe/file', pin(raw)), /CANONICAL_ABSOLUTE_PATH_REQUIRED/u);
  await link(join(folder, 'file'), join(folder, 'hardlink'));
  await assert.rejects(readPinned(join(folder, 'file'), pin(raw)), /HARD_LINK_REFUSED/u);
});

test('formal reader refuses an input assembled only from a valid structural proof', async () => {
  await assert.rejects(verifyFormalG(contention().seal()), /INDEPENDENT_FORMAL_G_BINDING_REQUIRED/u);
});

test('formal reader refuses a separately supplied binding with a foreign source HEAD before reading a descriptor', async () => {
  const bytes = json({ syntheticFixture: true });
  await assert.rejects(verifyFormalG({
    schemaVersion: 1, kind: 'C04_INDEPENDENT_FORMAL_G_BINDING',
    generation: { originRoot: repo }, sourceHead: '1'.repeat(40), productCommit: '2'.repeat(40),
    terminal: pin(bytes), executable: { ...pin(bytes), path: process.execPath },
    worker: 'tools/wb08/c04-formal/future-worker.mjs',
    package: { ...pin(bytes), path: join(repo, 'synthetic.zip'), manifestSha256: sha('3'), engine: 'mineru' },
  }), /CURRENT_GIT_HEAD_MISMATCH/u);
});

test('formal reader admits only the frozen candidate, package manifest and model revision in PaddleOCR mode', async () => {
  const bytes = json({ syntheticFixture: true });
  const approval = {
    schemaVersion: 1, kind: 'C04_INDEPENDENT_FORMAL_G_BINDING', engineMode: paddleMode, modelRevision: paddleRevision,
    generation: { originRoot: repo }, sourceHead: '1'.repeat(40), productCommit: '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32',
    terminal: pin(bytes), executable: { ...pin(bytes), path: process.execPath }, worker: 'tools/wb08/c04-formal/future-worker.mjs',
    package: { bytes: 553912983, sha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
      path: join(repo, 'synthetic.zip'), manifestSha256: '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03', engine: 'paddleocr' },
  };
  await assert.rejects(verifyFormalG(approval), /CURRENT_GIT_HEAD_MISMATCH/u);
  for (const replacement of [{ productCommit: '2'.repeat(40) }, { modelRevision: sha('1') },
    { package: { ...approval.package, engine: 'mineru' } }, { package: { ...approval.package, manifestSha256: sha('f') } }]) {
    await assert.rejects(verifyFormalG({ ...approval, ...replacement }), /PINNED_PADDLE_C09_PACKAGE_REQUIRED/u);
  }
  await assert.rejects(verifyFormalG({ ...approval, engineMode: undefined }), /PINNED_MINERU_PACKAGE_REQUIRED/u);
});

test('formal G refuses legacy log text and legacy receipt profile', () => {
  assert.throws(() => assertFormalContention({ receipt: {}, eventsRaw: Buffer.from('ordinary cleanup 50000ms'), expected: {} }),
    /FORMAL_G/u);
  const fixture = contention();
  fixture.receipt.coordinationProfile = 'prepared-acl-progress-v1';
  assert.throws(() => assertFormalContention(fixture.seal()), /coordination profile/u);
});

test('strict G accepts structural V4 proof with two exact ACEs and same-job overlap', () => {
  const result = assertFormalContention(contention().seal());
  assert.equal(result.reproduced, true);
  assert.equal(result.waits.filter(row => row.mineruPrepareOverlap && row.aceBeforeCleanup).length, 1);
});

const mutate = [
  ['exactly 30000ms cleanup', { cleaned: 30012 }, /not reproduced/u],
  ['exactly 120000ms exit', { cleaned: 120011 }, /strict deadline/u],
  ['just below 120000ms exit', { cleaned: 120010.999999 }, null],
  ['prepare completes at cleanup start', { prepared: 12 }, /not reproduced/u],
  ['prepare completes after cleaned', { prepared: 50001.01 }, /not reproduced/u],
  ['both delayed segments have to belong to the same job', { cleaned: 30012, secondCleaned: 100000 }, /not reproduced/u],
  ['swapped prepared SID', {}, /prepared SID/u, f => { f.ace('ordinary').packet.expectedSid = f.ace('mineru').packet.expectedSid; }],
  ['reused job SID', { sameSid: true }, /distinct job SIDs/u],
  ['missing observer', {}, /two complete observer/u, f => { f.remove(f.ace('ordinary')); }],
  ['wrong mask', {}, /exact ordinary/u, f => { f.ace('ordinary').packet.matches[0].rightsMask = 1179816; }],
  ['deny flag', {}, /exact mineru/u, f => { f.ace('mineru').packet.matches[0].allow = false; }],
  ['inherited ACE', {}, /exact mineru/u, f => { f.ace('mineru').packet.matches[0].inherited = true; }],
  ['nonzero inheritance flags', {}, /exact ordinary/u, f => { f.ace('ordinary').packet.matches[0].inheritanceFlags = 1; }],
  ['nonzero propagation flags', {}, /exact ordinary/u, f => { f.ace('ordinary').packet.matches[0].propagationFlags = 1; }],
  ['duplicate ACE', {}, /exact ordinary/u, f => { f.ace('ordinary').packet.matches.push(f.ace('ordinary').packet.matches[0]); }],
  ['first ACE follows cleanup', { ordinaryAce: 12.5 }, /ACE precedes/u],
  ['failed outer terminal', {}, /outer producer/u, f => { f.expected.terminal.exitCode = 2; }],
  ['malformed event clock', {}, /monotonic/u, f => { f.ace('ordinary').monotonicNs = 'corrupt'; }],
];
for (const mode of ['mineru-v4', paddleMode]) {
  for (const [label, options, error, change] of mutate) test(`formal G ${mode}: ${label}`, () => {
    const fixture = contention({ ...options, paddle: mode === paddleMode });
    change?.(fixture);
    if (error) assert.throws(() => assertFormalContention(fixture.seal()), error);
    else assert.ok(assertFormalContention(fixture.seal()).reproduced);
  });
}

test('PaddleOCR G accepts the actual legacy wire vocabulary only with the explicit Paddle engine proof', () => {
  const result = assertFormalContention(contention({ paddle: true }).seal());
  assert.equal(result.engineMode, paddleMode);
  assert.equal(result.waits.filter(row => row.paddlePrepareOverlap && row.aceBeforeCleanup).length, 1);
});

const paddleFailures = [
  ['exit at exactly 30000ms', { cleaned: 30011 }, /not reproduced/u],
  ['cleanup at exactly 120000ms', { exited: 12, cleaned: 120012 }, /strict deadline/u],
  ['OCR prepares before the ordinary dispatch', {}, /dispatch triggers/u, f => { f.event('trigger').causeSequence = -1; }],
  ['native delivery waits for a witness', {}, /immediate ordinary/u, f => { f.event('prepared-delivery').witnessSequence = 1; }],
  ['artificial pause marker', {}, /unexpected PaddleOCR event fields/u, f => { f.event('trigger').delayMs = 30000; }],
  ['mixed event engine mode', {}, /PaddleOCR event engine mode/u, f => { f.event('run-start').engineMode = 'mineru-v4'; }],
  ['mixed receipt engine mode', {}, /engine mode/u, f => { f.receipt.engineMode = 'mineru-v4'; }],
  ['unlabelled Paddle receipt', {}, /engine mode/u, f => { delete f.receipt.engineMode; }],
  ['legacy receipt presented as Paddle', {}, /formal receipt/u, f => { f.receipt.kind = 'current-sidecar-mineru-contention'; }],
  ['old engine result alongside Paddle result', {}, /mixed PaddleOCR receipt/u, f => { f.receipt.mineru = f.receipt.paddleocr; }],
  ['different model revision', {}, /real PaddleOCR CPU initialization/u, f => { f.receipt.paddleocr.modelRevision = sha('0'); }],
  ['substituted observer target', {}, /observer target binding/u, f => { f.event('acl-observer').target = 'another-directory'; }],
  ['ACE without a security notification', {}, /observer packet reason/u, f => { f.ace('mineru').packet.reason = 'manual-snapshot'; }],
  ['DACL did not return to its baseline', {}, /observer DACL restoration/u, f => {
    f.event('acl-observer', { role: 'ordinary', name: 'stopped' }).packet.daclSha256 = sha('0');
  }],
  ['source from a different input', {}, /original source/u, f => { f.receipt.formats.pdf.sourceSha256 = sha('a'); }],
  ['missing postcheck', {}, /aggregate cleanup/u, f => { delete f.receipt.cleanup.paddleRuntimeUnchanged; }],
  ['OCR ACE follows ordinary cleanup', { modelAce: 12.5 }, /not reproduced/u],
  ['event from a different generation', {}, /event sequence and binding/u, f => { f.event('trigger').generationId = 'c04-other-run'; }],
  ['child transport does not close naturally', {}, /natural native terminal/u, f => {
    f.event('transport-close', { role: 'mineru', job: true }).code = 2;
  }],
];
for (const [label, options, error, change] of paddleFailures) test(`formal G PaddleOCR refuses ${label}`, () => {
  const fixture = contention({ ...options, paddle: true });
  change?.(fixture);
  assert.throws(() => assertFormalContention(fixture.seal()), error);
});

test('PaddleOCR G rejects legacy text and both directions of independent-evidence engine mixing', () => {
  const paddle = contention({ paddle: true }).seal(), legacy = contention().seal();
  const weakLog = Buffer.from('ordinary cleanup 50000ms');
  const repinnedReceipt = { ...paddle.receipt, log: { ...paddle.receipt.log, ...pin(weakLog) } };
  assert.throws(() => assertFormalContention({ ...paddle, receipt: repinnedReceipt, eventsRaw: weakLog }), /unreadable V4 event log/u);
  assert.throws(() => assertFormalContention({ ...paddle, expected: legacy.expected }), /engine mode/u);
  assert.throws(() => assertFormalContention({ ...legacy, expected: paddle.expected }), /engine mode/u);
});

function contention({ cleaned = 50001, prepared = 50000, secondCleaned = 65020, ordinaryAce = 5, modelAce = 7,
  sameSid = false, paddle = false, exited = 11 } = {}) {
  const runId = randomUUID(), generationId = 'c04-fixture';
  const sources = { 'tools/worker.mjs': sha('1') }, binaries = { 'out/native/SidecarHost.exe': sha('2') };
  const raw = { [OBSERVER]: sha('d') }, inputs = { txt: sha('a'), docx: sha('b'), html: sha('c'), pdf: sha('e') };
  const binding = { runId, generationId, sources, binaries, raw, inputs };
  if (paddle) Object.assign(binding, { engineMode: paddleMode, modelRevision: paddleRevision,
    observerTargets: { ordinary: join(repo, '.runtime', 'markitdown-0.1.7'), mineru: join(repo, '.runtime', 'paddleocr-cpu') } });
  const terminal = { exitCode: 0, signal: null, timedOut: false };
  const expected = { ...binding, terminal: { ...terminal }, coordinationProfile: PROFILE, cleanupTimeoutMs: 120000 };
  const id = bindingId(binding), rows = [], refs = [];
  const utc = ms => new Date(Date.UTC(2026, 10, 24) + ms).toISOString();
  function add(ms, row) {
    const event = { ...row, runId, generationId, bindingId: id, monotonicNs: String(Math.round(ms * 1e6)), utc: utc(ms) };
    rows.push({ ms, event });
    return event;
  }
  function cause(target, source) { refs.push([target, source]); }
  add(0, { kind: 'run-start', ...(paddle ? { engineMode: paddleMode } : {}) });
  for (const [i, role] of ['ordinary', 'mineru'].entries()) {
    const common = { role, transportId: randomUUID() };
    add(i * 0.3 + 0.1, { ...common, kind: 'command', command: 'host.recover' });
    add(i * 0.3 + 0.2, { ...common, kind: 'host', event: 'recovered', jobs: 0 });
    add(i * 0.3 + 0.3, { ...common, kind: 'transport-close', code: 0 });
  }
  const mineru = { engine: 'mineru', state: 'ready', device: 'cpu', productionReady: false,
    ...(paddle ? { modelRevision: paddleRevision } : {}) };
  const formats = {};
  function job(role, times, result, sid) {
    const [prepareMs, preparedMs, startMs, exitMs, cleanupMs, cleanedMs] = times;
    const common = { role, jobId: randomUUID(), transportId: randomUUID() };
    const request = { requestId: randomUUID(), caseId: randomUUID() };
    const prepare = add(prepareMs, { ...common, kind: 'command', command: 'host.prepare' });
    const preparedEvent = add(preparedMs, { ...common, kind: 'host', event: 'prepared', sid });
    add(startMs - 0.1, { ...common, kind: 'command', command: 'host.run' });
    add(startMs, { ...common, kind: 'host', event: 'started', pid: 6000 + rows.length });
    add(startMs + 0.01, { ...common, ...request, kind: 'command', command: role === 'mineru' ? 'request.mineru.initialize' : 'request.document.convert' });
    add(exitMs - 0.1, { ...common, ...request, kind: 'worker-terminal', terminal: 'result', result });
    add(exitMs, { ...common, kind: 'host', event: 'exited', exitCode: 0, treeReaped: true });
    add(cleanupMs, { ...common, kind: 'command', command: 'host.cleanup' });
    add(cleanedMs, { ...common, kind: 'host', event: 'cleaned', runtimeAclRemoved: true, profileDeleted: true });
    add(cleanedMs + 0.01, { ...common, kind: 'transport-close', code: 0 });
    return { common, prepare, preparedEvent, sid };
  }
  const checks = { metadataOnly: true, sourceHashVerified: true, outputHashVerified: true,
    privateContentVerified: true, caseJournalAbsent: true, nativeJournalAbsent: true };
  const starts = [1, 65000, 101000, 102000];
  let first;
  for (const [i, format] of Object.keys(inputs).entries()) {
    const start = starts[i];
    const times = i === 0 ? [1, 2, 3, exited, 12, cleaned]
      : [start, start + 1, start + 2, start + 11, start + 12, i === 1 ? secondCleaned : start + 20];
    const result = { output: 'document.md', bytes: 3, sha256: sha('f'), sourceSha256: inputs[format] };
    const item = job('ordinary', times, result, 'S-1-15-2-' + (10 + i) + '-2-3-4-5-6-7');
    first ??= item;
    formats[format] = { ...result, jobId: item.common.jobId, checks, progress: ['starting', 'checking', 'converting'] };
  }
  const model = job('mineru', [1.6, prepared, 51000, 52000, 52001, 52002], mineru,
    sameSid ? first.sid : 'S-1-15-2-42-2-3-4-5-6-7');
  const dispatch = add(1.1, { ...first.common, kind: 'prepare-dispatched' });
  cause(dispatch, first.prepare);
  cause(add(1.2, { ...first.common, kind: 'trigger' }), dispatch);
  cause(add(2.01, { ...first.common, kind: 'prepared-delivery', reason: 'native-prepared', witnessSequence: null }), first.preparedEvent);
  const observe = (item, pid, [start, ready, ace, stop]) => {
    const common = { ...item.common, pid, kind: 'acl-observer' };
    add(start, { ...common, event: 'spawn', scriptSha256: raw[OBSERVER],
      ...(paddle ? { target: binding.observerTargets[item.common.role] } : {}) });
    for (const [event, ms] of [['ready', ready], ['first-ace', ace], ['stopped', stop]]) {
      const present = event === 'first-ace';
      const reason = { ready: 'armed-baseline', 'first-ace': 'security-notification-reread', stopped: 'after-cleaned-stop' }[event];
      add(ms, { ...common, event, packet: { kind: event, jobId: item.common.jobId, expectedSid: item.sid,
        utc: utc(ms), observerTicks: Math.round(ms * 1e4), frequency: 1e7, daclSha256: sha(paddle && present ? 'a' : 'f'), present,
        ...(paddle ? { reason } : {}),
        matches: present ? [{ rightsMask: 1179817, allow: true, inherited: false, inheritanceFlags: 0, propagationFlags: 0 }] : [] } });
    }
    add(stop + 0.01, { ...common, event: 'close', code: 0, signal: null });
  };
  observe(first, 4400, [0.7, 0.8, ordinaryAce, cleaned + 0.03]);
  observe(model, 4401, [1.3, 1.4, modelAce, 52002.03]);
  const receipt = { schemaVersion: 1, kind: 'current-sidecar-mineru-contention', runId, generationId, bindingBefore: binding,
    bindingAfter: structuredClone(binding), bindingId: id, coordinationProfile: PROFILE, status: 'passed',
    nativeBuild: { verified: true, binaryMatches: binaries }, terminal, formats, mineru,
    log: { logical: 'artifacts/T04.2/sidecar-host-contention/events.jsonl' },
    cleanup: { ordinaryJournalsAbsent: true, mineruJournalAbsent: true, caseJournalsAbsent: true, servicesClosed: true, ownedTemporaryRemoved: true } };
  if (paddle) {
    receipt.engineMode = paddleMode;
    receipt.kind = 'current-sidecar-paddleocr-contention';
    receipt.paddleocr = mineru;
    delete receipt.mineru;
    delete receipt.cleanup.mineruJournalAbsent;
    Object.assign(receipt.cleanup, { paddleJournalAbsent: true, paddleRuntimeUnchanged: true, observerDaclsRestored: true });
  }
  return { receipt, expected,
    event: (kind, { role, job = false, name } = {}) => rows.find(({ event }) => event.kind === kind
      && (role === undefined || event.role === role) && (!job || event.jobId) && (name === undefined || event.event === name)).event,
    ace: role => rows.find(x => x.event.role === role && x.event.event === 'first-ace').event,
    remove: event => rows.splice(rows.findIndex(x => x.event === event), 1),
    seal() {
      rows.sort((a, b) => a.ms - b.ms).forEach(({ event }, i) => { event.sequence = i + 1; });
      for (const [target, source] of refs) target.causeSequence ??= source.sequence;
      const eventsRaw = Buffer.from(rows.map(({ event }) => JSON.stringify(event)).join('\n') + '\n');
      Object.assign(receipt.log, pin(eventsRaw));
      return { receipt, expected, eventsRaw };
    } };
}

test('one-time budget inspection stays closed for absence, consumed markers and caller-supplied pass', async t => {
  const root = await temp(t);
  const scope = { runId: 'c04-fixture', once: 'artifacts/WB-08/c04-fixture/g.once.json',
    generationRoot: 'artifacts/WB-08/c04-fixture/generation', output: 'artifacts/WB-08/c04-fixture/execution' };
  const fresh = await inspectBudget(root, scope);
  assert.equal(fresh.fresh, true);
  assert.deepEqual([fresh.gAllowed, fresh.fullAllowed], [false, false]);
  await mkdir(dirname(join(root, scope.once)), { recursive: true });
  await writeFile(join(root, scope.once), 'preserved bytes');
  const status = await inspectBudget(root, { ...scope, approval: true, gAllowed: true, fullAllowed: true });
  assert.deepEqual([status.fresh, status.gAllowed, status.fullAllowed], [false, false, false]);
  assert.equal(await readFile(join(root, scope.once), 'utf8'), 'preserved bytes');
  await assert.rejects(inspectBudget(root, { ...scope, job: 'full' }), /FIXED_C04_BUDGET_PATHS_REQUIRED/u);
  const full = await inspectBudget(root, { ...scope, job: 'full', once: scope.once.replace('/g.once.json', '/full.once.json') });
  assert.equal(full.fullAllowed, false);
});

test('dual preflight requires both ordinary-token read-only witnesses with a canonical target and independent script pin', () => {
  const context = { runId: 'c04-test', originRoot: repo, tokenSid: 'S-1-5-21-1-2-3-1001', scriptSha256: sha('d'),
    jobSids: { ordinary: 'S-1-15-2-1-2-3-4-5-6-7', mineru: 'S-1-15-2-8-2-3-4-5-6-7' },
    roots: { ordinary: join(repo, 'ordinary'), mineru: join(repo, 'mineru') } };
  const witness = { schemaVersion: 1, kind: 'c04-acl-readonly-preflight', ...context, elevated: false, accessCheck: 'READ_CONTROL_AND_WATCH_PARENT',
    roles: Object.fromEntries(Object.entries(context.roots).map(([role, target]) => [role,
      { target, expectedSid: context.jobSids[role], daclSha256: sha('f'), parentWatchOpened: true, readControl: true, jobSidAbsent: true }])) };
  assert.ok(verifyPermissionPreflight(witness, context));
  assert.throws(() => verifyPermissionPreflight({ ...witness, roles: { ordinary: witness.roles.ordinary } }, context), /DUAL_PERMISSION/u);
  assert.throws(() => verifyPermissionPreflight({ ...witness, elevated: true }, context), /ORDINARY_TOKEN/u);
  assert.throws(() => verifyPermissionPreflight({ ...witness, scriptSha256: sha('a') }, context), /PREFLIGHT_BINDING/u);
  assert.throws(() => verifyPermissionPreflight(witness, { ...context,
    roots: { ...context.roots, mineru: context.roots.ordinary } }), /DUAL_PERMISSION/u);
});

test('C04 actual preflight checks the four original hashes and the safe wheel and ZIP inputs, with both gates closed', async () => {
  const result = await auditCandidate09Preflight({
    originRoot: repo,
    safeMirror: String.raw`E:\Codex-CaseRedactor-Verification\origin11\2026案件脱敏软件`,
    archiveRoot: resolve(process.env.WB08_PADDLE_ARCHIVE_ROOT ?? join(repo, '../orca-wb08-smoke')),
  });
  assert.equal(result.samples.length, 4);
  assert.ok(result.samples.filter(row => row.format !== 'pdf').every(row => row.status === 'READY'));
  const pdf = result.samples.find(row => row.format === 'pdf');
  assert.equal(pdf.status, 'REPRODUCIBLE_NOT_STAGED');
  assert.equal(pdf.generator.function, 'pdf');
  assert.equal(pdf.generator.bytes, 593);
  assert.ok(pdf.observations.every(row => row.status === 'MISSING'));
  assert.equal(result.safeMirrorOwner.status, 'READY');
  assert.equal(result.wheels.filter(row => row.status === 'READY').length, 36);
  assert.deepEqual([result.fixedZip.status, result.candidateZip.status], ['READY', 'READY']);
  assert.deepEqual([result.dualPermission.status, result.gAllowed, result.fullAllowed], ['UNVERIFIED', false, false]);
  assert.equal(result.dualPermission.localSynthetic.status, 'PASSED');
  assert.equal(result.admission.engine.status, 'APPROVED');
  assert.deepEqual(result.starts, { init: 0, g: 0, full: 0 });
  assert.deepEqual(result.gBlockers, ['NO_FORMAL_G_AUTHORIZATION', 'OWNING_GENERATION_NOT_BOUND',
    'PADDLE_C09_PRODUCER_AND_RESOURCES_NOT_BOUND', 'C01_C02_DEPENDENCIES_NOT_CLEARED',
    'ORIGINAL_PDF_NOT_STAGED', 'DUAL_PERMISSION_UNVERIFIED']);
  assert.deepEqual(result.fullBlockers, ['SAME_VERSION_FORMAL_G_NOT_PASSED', 'NO_FORMAL_FULL_AUTHORIZATION']);
});

test('repair admission verifies candidate 09 from the original ZIP using its frozen receipt', async () => {
  const checked = await verifyCandidate09(repo, resolve(process.env.WB08_PADDLE_ARCHIVE_ROOT ?? join(repo, '../orca-wb08-smoke')));
  assert.deepEqual([checked.members, checked.verifiedMembers, checked.unpackedBytes], [20741, 20740, 1393752351]);
  assert.equal(checked.largest.bytes, 245289472);
  assert.equal(checked.archiveSha256, '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30');
});

test('repair archive verifies exact streamed closure and rejects repinned wrong digests, extras and metadata overrun', async t => {
  const root = await temp(t);
  const payload = Buffer.from('C04 synthetic package payload');
  const path = 'out/main/index.js', row = { path, ...pin(payload) };
  const content = [{ path: rootName + '/' + path, data: payload }];
  async function archive(name, declared, { extra = false, manifestExtra = {} } = {}) {
    const raw = json({ schemaVersion: 1, task: 'T09.3', profile: 'full', archiveRoot: rootName,
      selfDigestExcluded: manifestName, entries: declared, ...manifestExtra });
    const target = join(root, name + '.zip');
    const members = [{ path: rootName + '/' + manifestName, data: raw }, ...content,
      ...(extra ? [{ path: rootName + '/unexpected', data: Buffer.from('extra') }] : [])];
    await writeArchive(target, members.map(({ path, data }) => ({ name: path, ...measureBuffer(data, 'deflate') })));
    return { target, policy: { ...pin(await readFile(target)), archiveRoot: rootName,
      manifestSha256: digest(raw), members: declared, maxUnpackedBytes: raw.length + payload.length } };
  }
  const good = await archive('good', [row]);
  assert.equal((await verifyRepairArchive(good.target, good.policy)).verifiedMembers, 1);
  await assert.rejects(verifyRepairArchive(good.target, { ...good.policy, sha256: sha('0') }), /archive SHA-256/u);
  await assert.rejects(verifyRepairArchive(good.target, { ...good.policy, maxUnpackedBytes: payload.length }), /UNPACKED_LIMIT/u);
  const bad = await archive('digest', [{ ...row, sha256: sha('0') }]);
  await assert.rejects(verifyRepairArchive(bad.target, bad.policy), /member SHA-256/u);
  const crcDrift = await readFile(good.target);
  const centralStart = crcDrift.readUInt32LE(crcDrift.length - 6);
  const memberHeader = crcDrift.indexOf(Buffer.from(rootName + '/' + path), centralStart) - 46;
  assert.equal(crcDrift.readUInt32LE(memberHeader), 0x02014b50);
  crcDrift.writeUInt32LE((crcDrift.readUInt32LE(memberHeader + 16) ^ 1) >>> 0, memberHeader + 16);
  const crcPath = join(root, 'crc.zip');
  await writeFile(crcPath, crcDrift);
  await assert.rejects(verifyRepairArchive(crcPath, { ...good.policy, ...pin(crcDrift) }), /CRC-32/u);
  const extra = await archive('extra', [row], { extra: true });
  await assert.rejects(verifyRepairArchive(extra.target, extra.policy), /MEMBER_CLOSURE/u);
  const over = await archive('over', [row], { manifestExtra: { oversized: 'a'.repeat(16 * 1024 * 1024) } });
  await assert.rejects(verifyRepairArchive(over.target, over.policy), /metadata buffer limit/u);
});

test('PaddleOCR applicability preserves the exact 48+1 catalog and rejects a removed or silently reclassified strict-G row', async () => {
  const load = async path => JSON.parse(await readFile(join(repo, path), 'utf8'));
  const matrix = await load('contracts/acceptance/wb08-c04-engine-applicability.json');
  const catalog = await load('tools/wb08/c04-preflight/catalog.json');
  assert.deepEqual(validateApplicability(matrix, catalog), { total: 49, nonG: 48, strictG: 1, approvedPaddle: 14, retainUnchanged: 35 });
  assert.throws(() => validateApplicability({ ...matrix, approvalGranted: false }, catalog), /MATRIX_IDENTITY/u);
  assert.throws(() => validateApplicability({ ...matrix, approval: { ...matrix.approval, approvedOn: '2026-11-24' } }, catalog), /MATRIX_APPROVAL/u);
  const engineRows = matrix.rows.filter(row => row.disposition === 'approved-paddleocr-equivalent');
  assert.deepEqual(engineRows.map(row => row.id), ['C04-08', 'C04-10', 'C04-12', 'C04-13', 'C04-17', 'C04-19', 'C04-21', 'C04-22',
    'C04-34', 'C04-35', 'C04-36', 'C04-37', 'C04-38', 'C04-49']);
  for (const approved of engineRows) {
    const incomplete = structuredClone(matrix);
    delete incomplete.rows.find(row => row.id === approved.id).paddleocr.retained;
    assert.throws(() => validateApplicability(incomplete, catalog), /MATRIX_EQUIVALENCE/u);
  }
  const missing = structuredClone(matrix);
  missing.rows.pop();
  assert.throws(() => validateApplicability(missing, catalog), /MATRIX_CLOSURE/u);
  const reclassified = structuredClone(matrix);
  reclassified.rows.find(row => row.id === 'C04-49').disposition = 'retain-unchanged';
  assert.throws(() => validateApplicability(reclassified, catalog), /MATRIX_DECISION/u);
  const lockRelabeled = structuredClone(matrix);
  lockRelabeled.rows.find(row => row.id === 'C04-47').scope = 'engine-independent';
  assert.throws(() => validateApplicability(lockRelabeled, catalog), /MATRIX_DECISION/u);
});
