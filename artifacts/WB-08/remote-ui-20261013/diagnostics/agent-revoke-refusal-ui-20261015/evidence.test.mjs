import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createReleaseAccessController } from '../../../../../desktop/electron/release/release-access-controller.ts';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');
const request = (action, fields = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: receipt.workspaceId, action, ...fields });

function fixture() {
  let now = 1000;
  let physicalReads = 0;
  const controller = createReleaseAccessController({
    now: () => now,
    issue: async () => ({ releaseId: receipt.releaseId, manifestSha256: 'a'.repeat(64) }),
    read: async () => { physicalReads++; throw new Error('unexpected material read'); },
    readBoundary: async () => { physicalReads++; return Buffer.from('# synthetic guide\n'); },
  });
  const signal = new AbortController().signal;
  return {
    controller, advance: ms => { now += ms; }, physicalReads: () => physicalReads,
    grant: async () => {
      const result = await controller.grant(request('access.grant', {
        ttlMs: 300_000, clientToken: randomUUID() }), signal);
      assert.equal(result.ok, true);
      return result.result.grantId;
    },
    read: id => controller.read(request('access.read', { grantId: id, path: 'AGENTS.md' }), signal),
    revoke: id => controller.revoke(request('access.revoke', { grantId: id, clientToken: randomUUID() })),
  };
}

test('received refusal screenshot retains its bytes, dimensions and displayed release binding', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.equal(raw.length, 327827);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, '57a5657bc546bc0f044fac54b6d52fbc1e25bc40b6599c63c7a13b562a0b12e1');
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  assert.equal(receipt.releaseId, manifest.releaseId);
  assert.equal(receipt.workspaceId, manifest.workspaceId);
});

test('refusal and retained old UI do not promote revoke success, a fresh read or expiry cause', () => {
  assert.equal(receipt.ui.errorCode, 'PATH_REVOKED');
  assert.equal(receipt.ui.authorizationVersionAndControlsRetained, true);
  assert.equal(receipt.ui.priorBodyRetained, true);
  assert.equal(receipt.ui.successfulRevocationObserved, false);
  assert.equal(receipt.ui.newBodyReadObserved, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});

test('local controller returns the same missing-lease revoke code after different lifecycle causes', async () => {
  const f = fixture();
  try {
    const expired = await f.grant();
    f.advance(300_000);
    assert.equal((await f.read(expired)).error.code, 'PATH_EXPIRED');
    assert.equal((await f.revoke(expired)).error.code, 'PATH_REVOKED');
    const revoked = await f.grant();
    assert.deepEqual((await f.revoke(revoked)).result, { revoked: true });
    assert.equal((await f.revoke(revoked)).error.code, 'PATH_REVOKED');
    const invalidated = await f.grant();
    f.controller.invalidateAll();
    assert.equal((await f.revoke(invalidated)).error.code, 'PATH_REVOKED');
    assert.equal(f.physicalReads(), 0);
  } finally {
    assert.equal(await f.controller.reclaim(), true);
  }
});

test('local fresh grant can be revoked immediately and its later read is denied before physical access', async () => {
  const f = fixture();
  try {
    const id = await f.grant();
    const result = await f.revoke(id);
    assert.equal(result.ok, true);
    assert.deepEqual(result.result, { revoked: true });
    assert.equal((await f.read(id)).error.code, 'PATH_REVOKED');
    assert.equal(f.physicalReads(), 0);
  } finally {
    assert.equal(await f.controller.reclaim(), true);
  }
});
