import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { createReleaseAccessController } from '../../desktop/electron/release/release-access-controller.ts';

const RELEASE = randomUUID();
const OTHER = randomUUID();
const SHA = 'a'.repeat(64);
const WORKSPACE = randomUUID();
const PATH = `versions/${RELEASE}/documents/${randomUUID()}.md`;
const MATERIAL_ID = PATH.split('/').at(-1).slice(0, -3);
const MATERIAL = { documentId: MATERIAL_ID, path: `documents/${MATERIAL_ID}.md`,
  digest: SHA, byteSize: 4, heading: '标题', paragraphs: ['正文'] };
const DISPLAY = { material: MATERIAL, headingOrigin: 'markdown' };

function fixture(onRead = () => {}) {
  const events = [];
  let clock = 1000;
  let bound = { releaseId: RELEASE, manifestSha256: SHA };
  const controller = createReleaseAccessController({
    now: () => clock,
    issue: async (workspaceId) => {
      events.push(['issue', workspaceId]);
      return bound;
    },
    read: async (input) => {
      events.push(['read', input]);
      onRead();
      if (bound.releaseId !== input.releaseId) {
        const error = new Error('PATH_CHANGED'); error.code = 'PATH_CHANGED';
        throw error;
      }
      return DISPLAY;
    },
    readBoundary: async (input) => {
      events.push(['boundary', input]);
      onRead();
      if (bound.releaseId !== input.releaseId) {
        const error = new Error('PATH_CHANGED'); error.code = 'PATH_CHANGED';
        throw error;
      }
      return Buffer.from(input.path === 'AGENTS.md' ? '# Agent 指令\n'
        : JSON.stringify({ releaseId: bound.releaseId,
          manifestSha256: bound.manifestSha256 }) + '\n');
    },
  });
  return { controller, events, advance: (ms) => { clock += ms; },
    change: () => { bound = { releaseId: OTHER, manifestSha256: SHA }; } };
}

const request = (action, fields) => ({ protocolVersion: 1, requestId: randomUUID(),
  action, workspaceId: WORKSPACE, ...fields });

test('grant binds the issued version; material read uses that exact binding', async () => {
  const f = fixture();
  const granted = await f.controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
  assert.equal(granted.ok, true);
  assert.equal(granted.result.releaseId, RELEASE);
  const read = await f.controller.read(request('access.read', {
    grantId: granted.result.grantId, path: PATH }), new AbortController().signal);
  assert.equal(read.ok, true);
  assert.deepEqual(read.result, DISPLAY);
  assert.deepEqual(f.events.map(([kind]) => kind), ['issue', 'read']);
  assert.deepEqual(f.events[1][1], { workspaceId: WORKSPACE, releaseId: RELEASE,
    manifestSha256: SHA, path: PATH });
});

test('a lease expiring during a physical read returns no material or marker', async () => {
  let advance;
  const f = fixture(() => advance(2000));
  advance = f.advance;
  for (const path of [PATH, 'current.json']) {
    const granted = await f.controller.grant(request('access.grant', {
      ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
    const result = await f.controller.read(request('access.read', {
      grantId: granted.result.grantId, path }), new AbortController().signal);
    assert.equal(result.error.code, 'PATH_EXPIRED');
  }
});

test('revoke during an in-flight read prevents its answer from escaping', async () => {
  let finish;
  let physicalSignal;
  const f = fixture();
  const controller = createReleaseAccessController({
    issue: async () => ({ releaseId: RELEASE, manifestSha256: SHA }),
    read: async (_input, signal) => {
      physicalSignal = signal;
      return await new Promise((resolve) => { finish = resolve; });
    },
    readBoundary: async () => Buffer.from('# Agent\n'),
  });
  const granted = await controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
  const grantId = granted.result.grantId;
  const pending = controller.read(request('access.read', { grantId, path: PATH }),
    new AbortController().signal);
  await new Promise((resolve) => setImmediate(resolve));
  const revocation = controller.revoke(request('access.revoke', {
    grantId, clientToken: randomUUID() }));
  assert.equal(physicalSignal.aborted, true, 'revocation reaches the physical read');
  let settled = false;
  void revocation.then(() => { settled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false, 'revoke waits for the physical read to settle');
  finish(DISPLAY);
  assert.equal((await revocation).ok, true);
  assert.equal((await pending).error.code, 'PATH_REVOKED');
  assert.deepEqual(f.events, []);
});

test('revoke reports recovery failure when an in-flight physical cleanup fails', async () => {
  let rejectRead;
  const controller = createReleaseAccessController({
    issue: async () => ({ releaseId: RELEASE, manifestSha256: SHA }),
    read: async () => await new Promise((_resolve, reject) => { rejectRead = reject; }),
    readBoundary: async () => Buffer.from('x'),
  });
  const granted = await controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
  const grantId = granted.result.grantId;
  const pending = controller.read(request('access.read', { grantId, path: PATH }),
    new AbortController().signal);
  await new Promise((resolve) => setImmediate(resolve));
  const revocation = controller.revoke(request('access.revoke', {
    grantId, clientToken: randomUUID() }));
  const error = new Error('ISOLATION_REQUIRED'); error.code = 'ISOLATION_REQUIRED';
  rejectRead(error);
  assert.equal((await revocation).error.code, 'PATH_RECOVERY');
  await pending;
});

test('version switch, expiry, revoke and case invalidation reject before a material returns', async () => {
  const f = fixture();
  const grant = async () => (await f.controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal)).result.grantId;
  let id = await grant();
  f.change();
  let result = await f.controller.read(request('access.read', { grantId: id, path: PATH }),
    new AbortController().signal);
  assert.equal(result.error.code, 'PATH_CHANGED');
  id = await grant();
  f.advance(2000);
  result = await f.controller.read(request('access.read', { grantId: id,
    path: `versions/${OTHER}/documents/${MATERIAL_ID}.md` }), new AbortController().signal);
  assert.equal(result.error.code, 'PATH_EXPIRED');
  id = await grant();
  const revoked = await f.controller.revoke(request('access.revoke', {
    grantId: id, clientToken: randomUUID() }));
  assert.deepEqual(revoked.result, { revoked: true });
  result = await f.controller.read(request('access.read', { grantId: id, path: PATH }),
    new AbortController().signal);
  assert.equal(result.error.code, 'PATH_REVOKED');
  id = await grant();
  f.controller.invalidateAll();
  result = await f.controller.read(request('access.read', { grantId: id, path: PATH }),
    new AbortController().signal);
  assert.equal(result.error.code, 'PATH_REVOKED');
});

test('root markers are Main-mediated and still bind the original version', async () => {
  const f = fixture();
  const granted = await f.controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
  for (const path of ['AGENTS.md', 'current.json']) {
    const result = await f.controller.read(request('access.read', {
      grantId: granted.result.grantId, path }), new AbortController().signal);
    assert.equal(result.ok, true);
    assert.equal(result.result.path, path);
    assert.equal(result.result.sha256,
      createHash('sha256').update(result.result.text).digest('hex'));
  }
  f.change();
  const stale = await f.controller.read(request('access.read', {
    grantId: granted.result.grantId, path: 'current.json' }),
    new AbortController().signal);
  assert.equal(stale.error.code, 'PATH_CHANGED');
  assert.deepEqual(f.events.map(([kind]) => kind),
    ['issue', 'boundary', 'boundary', 'boundary']);
});

test('isolated B07 lifecycle returns closed denial envelopes and a fresh V2 material read', async () => {
  const f = fixture();
  const access = (action, fields) => request(action, fields);
  const signal = new AbortController().signal;
  const grant = async () => {
    const response = await f.controller.grant(access('access.grant', {
      ttlMs: 2000, clientToken: randomUUID(),
    }), signal);
    assert.equal(response.ok, true);
    return response.result;
  };
  for (const [code, invalidate] of [
    ['PATH_REVOKED', async granted => {
      const response = await f.controller.revoke(access('access.revoke', {
        grantId: granted.grantId, clientToken: randomUUID(),
      }));
      assert.equal(response.ok, true);
    }],
    ['PATH_EXPIRED', () => f.advance(2000)],
    ['PUBLICATION_CHANGED', () => { f.change(); f.controller.publicationChanged(); }],
  ]) {
    const granted = await grant();
    assert.equal(granted.releaseId, RELEASE);
    assert.equal((await f.controller.read(access('access.read', { grantId: granted.grantId, path: PATH }), signal)).ok, true);
    await invalidate(granted);
    const request = access('access.read', { grantId: granted.grantId, path: PATH });
    const readsBefore = f.events.filter(([kind]) => kind === 'read').length;
    const response = await f.controller.read(request, signal);
    assert.deepEqual(Object.keys(response).sort(), ['error', 'ok', 'protocolVersion', 'requestId']);
    assert.deepEqual(Object.keys(response.error).sort(), ['code', 'message']);
    assert.equal(response.ok, false);
    assert.equal(response.requestId, request.requestId);
    assert.equal(response.error.code, code);
    assert.equal(f.events.filter(([kind]) => kind === 'read').length, readsBefore);
  }
  const fresh = await grant();
  assert.equal(fresh.releaseId, OTHER);
  const response = await f.controller.read(access('access.read', {
    grantId: fresh.grantId, path: PATH.replace(RELEASE, OTHER),
  }), signal);
  assert.equal(response.ok, true);
  assert.deepEqual(response.result, DISPLAY);
  f.controller.invalidateAll();
  assert.equal(await f.controller.reclaim(), true);
});

test('a different version never reaches a material read job', async () => {
  const f = fixture();
  const granted = await f.controller.grant(request('access.grant', {
    ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
  for (const path of [`versions/${OTHER}/documents/${MATERIAL_ID}.md`]) {
    const result = await f.controller.read(request('access.read', {
      grantId: granted.result.grantId, path }), new AbortController().signal);
    assert.equal(result.ok, false);
  }
  assert.deepEqual(f.events.map(([kind]) => kind), ['issue']);
});

test('material display provenance cannot excuse malformed or cross-document results', async () => {
  for (const raw of [MATERIAL, { ...DISPLAY, headingOrigin: 'none' },
    { ...DISPLAY, headingOrigin: 'first-paragraph' },
    { ...DISPLAY, filePath: 'C:\\private' },
    { ...DISPLAY, material: { ...MATERIAL, digest: 'bad' } },
    { ...DISPLAY, material: { ...MATERIAL, documentId: OTHER, path: `documents/${OTHER}.md` } }]) {
    const controller = createReleaseAccessController({
      issue: async () => ({ releaseId: RELEASE, manifestSha256: SHA }),
      read: async () => raw,
      readBoundary: async () => Buffer.from('# Agent\n'),
    });
    const granted = await controller.grant(request('access.grant', {
      ttlMs: 2000, clientToken: randomUUID() }), new AbortController().signal);
    const answer = await controller.read(request('access.read', {
      grantId: granted.result.grantId, path: PATH }), new AbortController().signal);
    assert.equal(answer.ok, false, JSON.stringify(raw));
    assert.equal(answer.error.code, 'INVALID_RESPONSE');
    assert.equal('result' in answer, false, 'invalid material never escapes the lease boundary');
  }
});
