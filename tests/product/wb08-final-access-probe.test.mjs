import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const tool = resolve('tools/wb08/final-access-probe.mjs');
const WORK = '11111111-1111-4111-8111-111111111111';
const MATERIAL = '22222222-2222-4222-8222-222222222222';
const V1 = '33333333-3333-4333-8333-333333333333';
const V2 = '44444444-4444-4444-8444-444444444444';
const SECRET = 'SYNTHETIC-BODY-MUST-NEVER-BE-REPORTED';
async function setup() {
  assert.ok(existsSync(tool), 'the real IPC probe implementation must exist');
  return import(pathToFileURL(tool));
}
function fixture() {
  let time = 100, version = V1, scope = 0, badNegative = false, frozen = false, badMessage = false, extraError = null;
  const calls = [], active = new Map();
  const digest = async value => createHash('sha256').update(value).digest('hex');
  const f = {
    calls, active, digest,
    uuid: randomUUID,
    clock: { utc: () => new Date(1730000000000 + time).toISOString(), mono: () => time },
    scope: () => `#publish/${scope}`,
    sleep: async ms => { calls.push({ action: 'sleep', ms }); if (!frozen) time += ms; },
    workspace: { request: async input => ({ protocolVersion: 1, requestId: input.requestId, ok: true,
      workspace: { workspaceId: WORK }, imports: { documents: [{ materialId: MATERIAL, name: SECRET }] } }) },
    release: { request: async input => {
      calls.push(input);
      const reply = result => ({ protocolVersion: 1, requestId: input.requestId, ok: true, result });
      const messages = { PATH_REVOKED: '该授权已被撤权或会话已关闭。', PATH_EXPIRED: '该授权已到期，请重新授权。',
        PUBLICATION_CHANGED: '发布版本已变化，本次授权已失效，请重新申请授权。' };
      const deny = code => ({ protocolVersion: 1, requestId: input.requestId, ok: false,
        error: { code, message: badMessage ? SECRET : messages[code], ...extraError },
        ...(badNegative ? { result: { text: SECRET } } : {}) });
      if (input.action === 'release.status') return reply({ current: { releaseId: version,
        manifestSha256: (version === V1 ? 'a' : 'b').repeat(64) } });
      if (input.action === 'access.grant') {
        const grantId = randomUUID();
        active.set(grantId, { version, expires: time + input.ttlMs });
        return reply({ grantId, releaseId: version, manifestSha256: (version === V1 ? 'a' : 'b').repeat(64), ttlMs: input.ttlMs });
      }
      if (input.action === 'access.revoke') { active.delete(input.grantId); return reply({ revoked: true }); }
      if (input.action === 'access.read') {
        const grant = active.get(input.grantId);
        if (!grant) return deny('PATH_REVOKED');
        if (grant.version !== version) return deny('PUBLICATION_CHANGED');
        if (time >= grant.expires) return deny('PATH_EXPIRED');
        return reply({ material: { paragraphs: [SECRET], heading: SECRET, digest: 'c'.repeat(64) }, headingOrigin: 'markdown' });
      }
      throw Error('Unexpected action');
    } },
    change: () => { version = V2; }, navigate: () => { scope++; },
    poisonNegative: () => { badNegative = true; }, freezeClock: () => { frozen = true; },
    poisonMessage: () => { badMessage = true; }, poisonError: value => { extraError = value; },
  };
  return f;
}

test('A1 uses a real positive material read then revokes and reads the same grant, reporting only metadata', async () => {
  const { createAccessProbe } = await setup(), f = fixture(), p = createAccessProbe(f);
  const result = await p.revoke();
  assert.equal(result.verdict, 'PASS');
  const actions = f.calls.map(row => row.action);
  assert.deepEqual(actions, ['release.status', 'access.grant', 'access.read', 'access.revoke', 'access.read']);
  const reads = f.calls.filter(row => row.action === 'access.read');
  assert.match(reads[0].path, /^versions\/33333333-3333-4333-8333-333333333333\/documents\/[0-9a-f-]{36}\.md$/u);
  assert.equal(reads[0].path, `versions/${V1}/documents/2cedbf38-f4b3-49b8-91ef-90a358823ef8.md`);
  assert.equal(reads[0].grantId, reads[1].grantId);
  assert.equal(reads[0].path, reads[1].path);
  const report = JSON.stringify(p.report());
  assert.ok(!report.includes(SECRET));
  assert.ok(!report.includes(reads[0].grantId));
  assert.ok(report.includes('PATH_REVOKED'));
  assert.equal(new Set(f.calls.filter(row => row.requestId).map(row => row.requestId)).size, 5);
});

test('a refusal carrying a body never passes even when its error code looks correct', async () => {
  const { createAccessProbe } = await setup(), f = fixture(), p = createAccessProbe(f);
  f.poisonNegative();
  assert.equal((await p.revoke()).verdict, 'FAIL');
  assert.ok(!JSON.stringify(p.report()).includes(SECRET));
});

test('A2 requests the legal 1ms API TTL and waits real elapsed time without editing clocks or pretending a read succeeded', async () => {
  const { createAccessProbe } = await setup(), f = fixture(), p = createAccessProbe(f);
  assert.equal((await p.expire()).verdict, 'PASS');
  assert.equal(f.calls.find(row => row.action === 'access.grant').ttlMs, 1);
  assert.ok(f.calls.find(row => row.action === 'sleep').ms >= 1);
  assert.equal(f.calls.filter(row => row.action === 'access.read').length, 1);
  const frozen = fixture(); frozen.freezeClock();
  const invalid = createAccessProbe(frozen);
  assert.equal((await invalid.expire()).verdict, 'FAIL');
  assert.equal(frozen.calls.filter(row => row.action === 'access.read').length, 0);
});

test('A3 waits until the actual publication changes and refuses navigation-contaminated evidence', async () => {
  const { createAccessProbe } = await setup(), f = fixture(), p = createAccessProbe(f);
  assert.equal((await p.prepareSwitch()).verdict, 'READY');
  const before = f.calls.filter(row => row.action === 'access.read').length;
  assert.equal((await p.finishSwitch()).verdict, 'WAIT');
  assert.equal(f.calls.filter(row => row.action === 'access.read').length, before);
  f.change();
  assert.equal((await p.finishSwitch()).verdict, 'PASS');
  const other = fixture(), contaminated = createAccessProbe(other);
  await contaminated.prepareSwitch(); other.change(); other.navigate();
  assert.equal((await contaminated.finishSwitch()).verdict, 'BLOCKED');
  assert.equal(other.calls.filter(row => row.action === 'access.read').length, 1);
});

test('grant failure blocks the chain and exceptions never leak their messages into reports', async () => {
  const { createAccessProbe } = await setup(), f = fixture();
  f.release.request = async input => {
    if (input.action === 'release.status') return { protocolVersion: 1, requestId: input.requestId,
      ok: true, result: { current: { releaseId: V1, manifestSha256: 'a'.repeat(64) } } };
    throw Error(SECRET);
  };
  const p = createAccessProbe(f);
  assert.equal((await p.revoke()).verdict, 'FAIL');
  assert.ok(!JSON.stringify(p.report()).includes(SECRET));
});

test('the CLI builds a pinned five-file kit even when the checkout path is a Windows junction', () => {
  assert.ok(existsSync(tool));
  const out = resolve('artifacts/WB-08/final-closeout-20261112/access-probe/cli-validation');
  const output = execFileSync(process.execPath, [tool, '--software-root',
    resolve('releases/终测软件/法律文书脱敏助手-便携版'), '--out', out], { encoding: 'utf8' });
  assert.ok(output.trim().length > 0, 'CLI must execute rather than silently return without building');
  const files = JSON.parse(output);
  assert.equal(Object.keys(files).length, 5);
  for (const name of Object.keys(files)) assert.ok(existsSync(resolve(out, name)));
});

test('a failed A3 positive read revokes its own capability instead of leaving a fourteen-minute lease', async () => {
  const { createAccessProbe } = await setup(), f = fixture();
  const original = f.release.request;
  f.release.request = input => input.action === 'access.read'
    ? { protocolVersion: 1, requestId: input.requestId, ok: false, error: { code: 'PATH_DENIED', message: SECRET } }
    : original(input);
  const p = createAccessProbe(f);
  assert.equal((await p.prepareSwitch()).verdict, 'FAIL');
  assert.equal(f.active.size, 0);
  assert.ok(!JSON.stringify(p.report()).includes(SECRET));
});

test('old-grant denials reject a private message or optional error payload even if the code is expected', async () => {
  const { createAccessProbe } = await setup();
  for (const poison of [f => f.poisonMessage(), f => f.poisonError({ blockers: [SECRET] }),
    f => f.poisonError({ operationId: randomUUID() })]) {
    const f = fixture(); poison(f); const p = createAccessProbe(f);
    assert.equal((await p.revoke()).verdict, 'FAIL');
    assert.ok(!JSON.stringify(p.report()).includes(SECRET));
  }
});

test('blocked A3 retires the prepared grant and clears pending state so a new valid preparation can start', async () => {
  const { createAccessProbe } = await setup(), f = fixture(), p = createAccessProbe(f);
  await p.prepareSwitch(); f.change(); f.navigate();
  assert.equal((await p.finishSwitch()).verdict, 'BLOCKED');
  assert.equal(f.active.size, 0);
  assert.equal((await p.prepareSwitch()).verdict, 'READY');
});
