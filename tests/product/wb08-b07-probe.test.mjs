import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { publishedMaterialPath } from '../../desktop/renderer/src/publication-view.ts';
import { releaseErrorMessages } from '../../desktop/shared/release-contract.ts';
import { bindRunWorkspace, denialMessages, documentPath, exact, requireFact,
  ttlMs, g3TtlMs, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';
import { publicationProbeLines } from '../../tools/wb08/b07-probe/pipe.mjs';
import { closedDenial, createRendererProbe } from '../../tools/wb08/b07-probe/renderer.mjs';
import { runInNewContext } from 'node:vm';
import { openSignals } from '../../tools/wb08/b07-probe/signals.mjs';

test('B07 signal mode passes the entry gate without a TTY and reports entry failures by code',
  { skip: process.platform !== 'win32' }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'b07-args-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const signals = join(root, 'signals');
    const fixturePath = join(root, 'fixture.json');
    const archive = join(root, 'missing.zip');
    await mkdir(signals);
    await writeFile(fixturePath, JSON.stringify({ original: 'example@example.com', safeV1: '【邮箱900001】', safeV2: '【邮箱900002】' }));
    const exe = process.env.WB08_B07_TEST_ELECTRON || process.execPath;
    const invoke = (args, code) => {
      const result = spawnSync(exe, [resolve('tools/wb08/b07-probe/run.mjs'), ...args], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', stdio: 'pipe', timeout: 10_000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 1);
      assert.deepEqual(JSON.parse(result.stdout), { status: 'UNVERIFIED', code });
      assert.match(result.stderr, new RegExp(`\\[B07\\] ${code}\\b`));
    };
    const run = ['--run', archive, join(root, 'run'), fixturePath];
    invoke(run, 'SIGNAL_REQUIRED');
    invoke([...run, '--wrong', signals], 'RUN_ARGUMENTS');
    invoke([...run, '--signal-dir', join(root, 'missing')], 'SIGNAL_DIR');
    invoke([run[0], ...run.slice(1, 3), join(root, 'missing.json'), '--signal-dir', signals], 'FIXTURE');
    const valid = await readFile(fixturePath, 'utf8');
    for (const safeV1 of ['synthetic-v1', '【missing-number】', '【bad\n123456】']) {
      await writeFile(fixturePath, JSON.stringify({ ...JSON.parse(valid), safeV1 }));
      invoke([...run, '--signal-dir', signals], 'FIXTURE');
    }
    await writeFile(fixturePath, valid);
    invoke([...run, '--signal-dir', signals], 'CANDIDATE_ZIP');
  });

test('B07 readiness waits for the matching fresh signal and rejects early or malformed signals', async t => {
  const root = await mkdtemp(join(tmpdir(), 'b07-signals-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const signals = await openSignals(root, { timeoutMs: 5_000, pollMs: 10 });
  for (const [step, prompt] of [['v1-ready', '发布 V1'], ['v2-plan-ready', '生成 V2 计划']]) {
    let ready = false;
    const waiting = signals.ready(step, prompt).then(() => { ready = true; });
    for (let i = 0; i < 40; i++) {
      try {
        assert.equal(await readFile(join(root, step + '.prompt'), 'utf8'), prompt);
        break;
      } catch (error) { if (error.code !== 'ENOENT' || i === 39) throw error; }
      await delay(10);
    }
    assert.equal(ready, false);
    await writeFile(join(root, step + '.signal'), '', { flag: 'wx' });
    await waiting;
    assert.equal(ready, true);
  }
  await assert.rejects(openSignals(root), { message: 'SIGNAL_DIR' });
  const early = join(root, 'early');
  await mkdir(early);
  const pending = await openSignals(early);
  await writeFile(join(early, 'v2-plan-ready.signal'), '', { flag: 'wx' });
  await assert.rejects(pending.ready('v2-plan-ready', '生成 V2 计划'), { message: 'SIGNAL_EARLY' });
  const invalid = join(root, 'invalid');
  await mkdir(invalid);
  const next = await openSignals(invalid, { timeoutMs: 30, pollMs: 10 });
  await assert.rejects(next.ready('v1-ready', '发布 V1'), { message: 'OPERATOR_NOT_READY' });
  await writeFile(join(invalid, 'v2-plan-ready.signal'), 'unexpected');
  await assert.rejects(next.ready('v2-plan-ready', '生成 V2 计划'), { message: 'SIGNAL_INVALID' });
});

test('B07 CMD saves the actual probe exit code and unmodified stdout and stderr',
  { skip: process.platform !== 'win32' }, async t => {
    const sys = join(process.env.SystemRoot, 'System32');
    const options = { encoding: 'utf8', stdio: 'pipe', timeout: 20_000 };
    const context = spawnSync(join(sys, 'WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command',
      '$u=[Security.Principal.WindowsIdentity]::GetCurrent();@{account=$u.Name;session=(Get-Process -Id $PID).SessionId;' +
      'elevated=([Security.Principal.WindowsPrincipal]$u).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}|ConvertTo-Json -Compress'], options);
    assert.ifError(context.error);
    assert.equal(context.status, 0, context.stderr);
    const { account, session, elevated } = JSON.parse(context.stdout);
    if (elevated) return t.skip('handoff requires an ordinary Windows session');

    const root = await mkdtemp(join(tmpdir(), 'b07-launcher-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = 'tools/wb08/b07-probe';
    const candidate = 'artifacts/WB-08/paddle-20261122-09/candidate.json';
    await mkdir(join(root, directory), { recursive: true });
    await mkdir(join(root, dirname(candidate)), { recursive: true });
    for (const file of ['run.mjs', 'signals.mjs', 'renderer.mjs', 'evidence.mjs', 'pipe.mjs', 'run-b07-v2.ps1']) {
      await copyFile(join(directory, file), join(root, directory, file));
    }
    const cmd = join(root, 'run-b07-v2.cmd');
    await writeFile(cmd, (await readFile(join(directory, 'run-b07-v2.cmd'), 'utf8')).replace(/\r?\n/gu, '\r\n'));
    const electron = process.env.WB08_B07_TEST_ELECTRON || process.execPath;
    const binding = JSON.parse(await readFile(candidate, 'utf8'));
    if (!process.env.WB08_B07_TEST_ELECTRON) {
      binding.pins.find(row => row.path === 'runtime/electron/electron.exe').sha256 =
        createHash('sha256').update(await readFile(electron)).digest('hex');
    }
    await writeFile(join(root, candidate), JSON.stringify(binding));
    await writeFile(join(root, 'runtime.json'), JSON.stringify({ account, session, machine: process.env.COMPUTERNAME,
      archive: join(root, 'missing.zip'), electron }));
    const result = spawnSync(join(sys, 'cmd.exe'), ['/d', '/c', 'run-b07-v2.cmd', '--smoke'], { ...options, cwd: root });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(JSON.parse(await readFile(join(root, 'smoke/result.json'), 'utf8')),
      { status: 'UNVERIFIED', code: 'CANDIDATE_ZIP' });
    assert.match(await readFile(join(root, 'smoke/stderr.log'), 'utf8'), /\[B07\] CANDIDATE_ZIP 候选 ZIP/u);
    assert.equal(await readFile(join(root, 'smoke/exit-code.txt'), 'utf8'), '1\n');
  });

async function fixture() {
  const sourceId = randomUUID();
  const v1 = { releaseId: randomUUID(), manifestSha256: 'a'.repeat(64) };
  const v2 = { releaseId: randomUUID(), manifestSha256: 'b'.repeat(64) };
  const pathV1 = await documentPath(v1.releaseId, sourceId);
  const pathV2 = await documentPath(v2.releaseId, sourceId);
  const stamp = monoMs => ({ monoMs, utc: new Date(Date.UTC(2026, 10, 24) + monoMs).toISOString() });
  let clock = 0;
  function row(action, fields) {
    const sent = stamp(clock++);
    const received = stamp(clock++);
    return { action, sent, received, requestId: randomUUID(), ok: !Object.hasOwn(fields, 'code'), ...fields };
  }
  const steps = {};
  function grant(key, letter, version) {
    const grantSha256 = letter.repeat(64);
    steps[key] = row('access.grant', { ...version, ttlMs, grantSha256 });
    return grantSha256;
  }
  const read = (grantSha256, path, fields) => row('access.read', { grantSha256, path, ...fields });
  const revoke = grantSha256 => row('access.revoke', { grantSha256 });
  const v1Document = { documentSha256: 'c'.repeat(64), bytes: 512 };
  steps.v1 = row('release.status', v1);
  const g1 = grant('g1', '1', v1);
  steps.p1 = read(g1, pathV1, v1Document);
  steps.revoke = revoke(g1);
  steps.d1 = read(g1, pathV1, { code: 'PATH_REVOKED' });
  const g2 = grant('g2', '2', v1);
  steps.p2 = read(g2, pathV1, v1Document);
  clock = steps.g2.received.monoMs + ttlMs + 2_000;
  steps.d2 = read(g2, pathV1, { code: 'PATH_REVOKED' });
  const g3 = grant('g3', '3', v1);
  steps.p3 = read(g3, pathV1, v1Document);
  steps.before = read(g3, 'current.json', { ...v1, pointerSha256: 'e'.repeat(64) });
  steps.publish = row('release.publish', { ...v2, requestedReleaseId: v2.releaseId, planDigest: '0'.repeat(64),
    previewDigest: '6'.repeat(64) });
  steps.v2 = row('release.status', v2);
  steps.d3 = read(g3, pathV1, { code: 'PUBLICATION_CHANGED' });
  const g4 = grant('g4', '4', v2);
  steps.after = read(g4, 'current.json', { ...v2, pointerSha256: 'f'.repeat(64) });
  steps.p4 = read(g4, pathV2, { documentSha256: 'd'.repeat(64), bytes: 513 });
  steps.cleanup = revoke(g4);
  return { workspaceId: randomUUID(), sourceId, steps };
}

test('B07 understands both natural-expiry codes with independent grants and exact old paths', async () => {
  const evidence = await fixture();
  assert.equal(await verifyEvidence(evidence), true);
  evidence.steps.d2.code = 'PATH_EXPIRED';
  assert.equal(await verifyEvidence(evidence), true);
  assert.equal(evidence.steps.p1.path, await publishedMaterialPath(evidence.steps.v1.releaseId, evidence.sourceId));
  assert.equal(evidence.steps.p4.path, await publishedMaterialPath(evidence.steps.v2.releaseId, evidence.sourceId));
});

function delaySwitch(steps, ms) {
  for (const key of ['publish', 'v2', 'd3', 'g4', 'after', 'p4', 'cleanup']) {
    for (const moment of [steps[key].sent, steps[key].received]) {
      moment.monoMs += ms;
      moment.utc = new Date(Date.parse(moment.utc) + ms).toISOString();
    }
  }
}

test('v7 uses the native 840s TTL only for G3 and accepts a live slow switch', async () => {
  assert.equal(ttlMs, 300_000);
  assert.equal(g3TtlMs, 840_000);
  const evidence = await fixture();
  evidence.steps.g3.ttlMs = g3TtlMs;
  delaySwitch(evidence.steps, 500_000);
  assert.equal(await verifyEvidence(evidence), true);
  for (const key of ['g1', 'g2', 'g4']) {
    const changed = structuredClone(evidence);
    changed.steps[key].ttlMs = g3TtlMs;
    await assert.rejects(verifyEvidence(changed), { message: 'INDEPENDENT_GRANTS' });
  }
  for (const ttl of [300_001, 839_999, 840_001]) {
    const changed = structuredClone(evidence);
    changed.steps.g3.ttlMs = ttl;
    await assert.rejects(verifyEvidence(changed), { message: 'INDEPENDENT_GRANTS' });
  }
  evidence.steps.d3.code = 'PATH_REVOKED';
  await assert.rejects(verifyEvidence(evidence), { message: 'A3_SWITCH_PROOF' });
});

test('renderer live checks use each grant TTL on both clocks with strict boundaries', async () => {
  const source = createRendererProbe.toString();
  const liveSource = source.match(/const live = (.+);/u)?.[1];
  assert.ok(liveSource);
  const live = runInNewContext(`(${liveSource})`, { requireFact,
    elapsed: (start, end) => [end.monoMs - start.monoMs, Date.parse(end.utc) - Date.parse(start.utc)] });
  const sent = { monoMs: 0, utc: '2026-11-26T00:00:00.000Z' };
  for (const ttl of [ttlMs, g3TtlMs]) {
    const grant = { sent, ttlMs: ttl };
    const at = ms => ({ monoMs: ms, utc: new Date(Date.parse(sent.utc) + ms).toISOString() });
    live(grant, at(ttl - 1));
    for (const moment of [at(ttl), at(ttl + 1), { ...at(ttl - 1), monoMs: ttl },
      { ...at(ttl), monoMs: ttl - 1 }, at(-1)]) {
      assert.throws(() => live(grant, moment), { message: 'GRANT_NOT_LIVE' });
    }
  }
  assert.match(source, /grant\('g3', \{ releaseId: steps.v1.releaseId, manifestSha256: steps.v1.manifestSha256 \}, g3TtlMs\)/u);
  for (const key of ['g1', 'g2']) assert.ok(source.includes(`grant('${key}', v1)`));
  assert.ok(source.includes("grant('g4', { releaseId: current.releaseId, manifestSha256: current.manifestSha256 })"));
  const runSource = await readFile(new URL('../../tools/wb08/b07-probe/run.mjs', import.meta.url), 'utf8');
  assert.match(runSource, /JSON.stringify\(\{ denialMessages, expiryMarginMs, ttlMs, g3TtlMs \}\)/u);
  assert.match(runSource, /call\('finish', 1_100_000\)/u);
});

test('v7 rejects G3 at or beyond its own 840s deadline in either clock', async () => {
  for (const drift of [-1, 0, 1]) {
    const evidence = await fixture();
    const { steps } = evidence;
    steps.g3.ttlMs = g3TtlMs;
    delaySwitch(steps, g3TtlMs - (steps.d3.received.monoMs - steps.g3.sent.monoMs) + drift);
    // A 1ms clock skew stays inside clock tolerance, but either strict TTL boundary still denies proof.
    if (drift === -1) steps.d3.received.utc = new Date(Date.parse(steps.d3.received.utc) + 1).toISOString();
    await assert.rejects(verifyEvidence(evidence), { message: 'A3_SWITCH_PROOF' });
  }
});

const failures = [
  ['UI cleared alone', ({ steps }) => { delete steps.d3; }, 'EVIDENCE_SHAPE'],
  ['no initial positive read', ({ steps }) => { delete steps.p2; }, 'EVIDENCE_SHAPE'],
  ['wrong-version positive read', ({ steps }) => { steps.p3.path = steps.p4.path; }, 'MATERIAL_BINDING'],
  ['wrong grant replay', ({ steps }) => { steps.d1.grantSha256 = steps.g2.grantSha256; }, 'MATERIAL_BINDING'],
  ['reused request UUID', ({ steps }) => { steps.d1.requestId = steps.p1.requestId; }, 'RECEIPT_SHAPE'],
  ['reused grant', ({ steps }) => { steps.g3.grantSha256 = steps.g2.grantSha256; }, 'INDEPENDENT_GRANTS'],
  ['early natural-expiry denial', ({ steps }) => { steps.d2.sent = steps.p2.received; }, 'A2_EXPIRY_PROOF'],
  ['clock adjusted', ({ steps }) => { steps.d2.sent.utc = steps.p2.received.utc; }, 'CLOCK_DRIFT'],
  ['V1 expired before switch', ({ steps }) => {
    for (const key of ['publish', 'v2', 'd3', 'g4', 'after', 'p4', 'cleanup']) {
      for (const moment of [steps[key].sent, steps[key].received]) {
        moment.monoMs += ttlMs;
        moment.utc = new Date(Date.parse(moment.utc) + ttlMs).toISOString();
      }
    }
  }, 'A3_SWITCH_PROOF'],
  ['expiry masks the version switch', ({ steps }) => { steps.d3.code = 'PATH_REVOKED'; }, 'A3_SWITCH_PROOF'],
  ['publication did not change the pointer', ({ steps }) => { steps.after.pointerSha256 = steps.before.pointerSha256; }, 'PUBLICATION_BINDING'],
  ['new authorization never read V2', ({ steps }) => { delete steps.p4; }, 'EVIDENCE_SHAPE'],
  ['projected evidence has a secret field', ({ steps }) => { steps.d1.original = 'synthetic-original'; }, 'RECEIPT_SHAPE'],
];
for (const [name, mutate, error] of failures) {
  test(`B07 rejects ${name}`, async () => {
    const evidence = await fixture();
    mutate(evidence);
    await assert.rejects(verifyEvidence(evidence), { message: error });
  });
}

test('raw denial requires the exact public code and message and carries no content', () => {
  const helpers = { exact, requireFact };
  const requestId = randomUUID();
  const reply = { protocolVersion: 1, requestId, ok: false,
    error: { code: 'PATH_REVOKED', message: denialMessages.PATH_REVOKED } };
  const check = box => closedDenial(box, requestId, ['PATH_REVOKED'], denialMessages, helpers);
  assert.equal(check(reply), 'PATH_REVOKED');
  for (const [code, text] of Object.entries(denialMessages)) assert.equal(text, releaseErrorMessages[code]);
  for (const key of ['result', 'text', 'material']) {
    assert.throws(() => check({ ...reply, [key]: null }), { message: 'OPEN_DENIAL_ENVELOPE' });
    assert.throws(() => check({ ...reply, error: { ...reply.error, [key]: 'synthetic-original' } }),
      { message: 'OPEN_DENIAL_ENVELOPE' });
  }
  assert.throws(() => check({ ...reply, ok: true }), { message: 'OPEN_DENIAL_ENVELOPE' });
  assert.throws(() => check({ ...reply, requestId: randomUUID() }), { message: 'OPEN_DENIAL_ENVELOPE' });
  assert.throws(() => check({ ...reply, error: { ...reply.error, message: 'synthetic-original' } }),
    { message: 'UNEXPECTED_DENIAL' });
  for (const code of ['PATH_RECOVERY', 'ISOLATION_REQUIRED']) {
    assert.throws(() => check({ ...reply, error: { code, message: releaseErrorMessages[code] } }), { message: code });
  }
});

test('the UI observation binds both sides of just one pinned bridge call', () => {
  const code = '  const answer = responseView.parse(await window.caseRelease.request(current));\r\n'
    + '  if (answer.requestId !== current.requestId)\r\n';
  assert.deepEqual(publicationProbeLines(code), { before: 0, after: 1 });
  assert.throws(() => publicationProbeLines(code + code), { message: 'PUBLICATION_TAP_SOURCE' });
  assert.throws(() => publicationProbeLines(code.split('\n')[0]), { message: 'PUBLICATION_TAP_SOURCE' });
});

test('B07 binds the active v2 configuration to the fresh case root and manifest hash', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wb08-b07-workspace-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspaceId = randomUUID();
  const config = join(root, 'local', 'CaseRedactor', 'workspaces', workspaceId, '00_任务配置');
  const publishRoot = join(root, 'case', '02_Agent脱敏材料');
  await mkdir(join(config, 'versions'), { recursive: true });
  await mkdir(publishRoot, { recursive: true });
  async function writeFixture(publishRoot, manifestSha256) {
    const manifest = JSON.stringify({ schemaVersion: 2, workspaceId, publishRoot });
    await writeFile(join(config, 'versions', '00000001.json'), manifest);
    await writeFile(join(config, 'current.json'), JSON.stringify({ revision: 1, workspaceId,
      manifestSha256: manifestSha256 ?? createHash('sha256').update(manifest).digest('hex') }));
  }
  await writeFixture(publishRoot);
  assert.equal(await bindRunWorkspace(root, workspaceId), workspaceId);
  await writeFixture(publishRoot, '0'.repeat(64));
  await assert.rejects(bindRunWorkspace(root, workspaceId), { message: 'WORKSPACE_BINDING' });
  await writeFixture(join(root, 'other-case', '02_Agent脱敏材料'));
  await assert.rejects(bindRunWorkspace(root, workspaceId), { message: 'WORKSPACE_BINDING' });
});

test('v6 binds the TXT source independently of import order and rejects wrong scans or extra documents', async () => {
  const workspaceId = randomUUID();
  const text = { materialId: randomUUID(), name: 'single.txt', extension: '.txt' };
  const scan = { materialId: randomUUID(), name: 'synthetic-small-scan.pdf', extension: '.pdf', bytes: 46383,
    sha256: '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828' };
  async function bind(documents, expected) {
    const workspaceCode = { title: workspaceId };
    const probe = runInNewContext(`(${createRendererProbe.toString()})({}, {}, helpers)`, {
      helpers: { exact, requireFact, uuid: value => /^[a-f0-9-]{36}$/u.test(value) },
      crypto: { randomUUID }, performance, location: { hash: '#publish' },
      document: { querySelector: selector => selector.includes('summary code') ? workspaceCode : {} },
      MutationObserver: class { observe() {} disconnect() {} },
      window: { addEventListener() {}, removeEventListener() {},
        caseWorkspace: { request: async request => ({ ok: true, requestId: request.requestId,
          workspace: { workspaceId, storageFormat: 'activation-v2' }, imports: { documents } }) },
        caseRelease: { request: () => { throw new Error('BOUND_TO_STATUS'); } } },
    });
    await assert.rejects(probe.prepare(workspaceId), { message: expected ? 'BOUND_TO_STATUS' : 'SYNTHETIC_CASE_BINDING' });
    assert.equal(probe.snapshot().sourceId, expected ? text.materialId : undefined);
  }
  for (const documents of [[text], [scan, text], [text, scan]]) await bind(documents, true);
  for (const documents of [[], [scan], [text, text], [text, scan, { ...text, materialId: randomUUID() }],
    [text, { ...scan, sha256: '0'.repeat(64) }], [text, { ...scan, bytes: 46384 }],
    [text, { ...scan, name: 'other.pdf' }], [text, { ...scan, materialId: text.materialId }],
    [{ ...text, name: 'other.txt' }, scan], [text, { ...scan, extension: '.png' }]]) await bind(documents, false);
});
