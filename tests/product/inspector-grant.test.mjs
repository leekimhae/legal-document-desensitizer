import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, stat, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { recoverPathLease } from '../../desktop/electron/paths/path-recovery.ts';
import { publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';

function identity(path) {
  const digest = createHash('sha256').update(path.toLowerCase()).digest('hex');
  return `${digest.slice(0, 8)}:${digest.slice(8, 24)}`;
}

class RecordingBroker {
  grants = [];
  revokes = [];
  recovered = [];
  locks = [];
  async inspect(path) {
    const value = await stat(path);
    return { identity: identity(path), directory: value.isDirectory(), readonly: false, bytes: value.size };
  }
  async lock(path, scope, release = false) { this.locks.push({ path, scope, release }); }
  async read(path, check) {
    assert.equal(check.anchor, join(path, '..', '..'));
    assert.equal(check.anchorIdentity, identity(check.anchor));
    assert.equal(check.maxBytes, 1024 * 1024);
    const bytes = await readFile(path);
    assert.ok(bytes.length <= check.maxBytes);
    return bytes;
  }
  async checkAclAbsent() {}
  async acl(path, sid, access, revoke, check) {
    (revoke ? this.revokes : this.grants).push({ path, sid, access, check });
  }
  async recoverAcl(path, sid, check) { this.recovered.push({ path, sid, check }); }
  async remove(path) { await rm(path, { force: true }); }
  async close() {}
}

async function fixture(t, withLogs = true, publishName = '02_Agent脱敏材料') {
  const base = await mkdtemp(join(tmpdir(), 'inspector-grant-'));
  const workspaceId = randomUUID();
  const internal = join(base, 'internal');
  const caseRoot = join(internal, workspaceId);
  const parent = join(base, 'publish');
  const publishRoot = join(parent, publishName);
  await mkdir(join(caseRoot, '04_审计与恢复'), { recursive: true });
  await mkdir(join(publishRoot, 'versions'), { recursive: true });
  const binding = { owner: randomUUID(), workspaceId, jobId: randomUUID() };
  const names = await publisherPaths(publishRoot, binding.jobId, randomUUID());
  const unrelated = join(parent, 'private.txt');
  await writeFile(unrelated, 'private');
  if (withLogs) {
    await writeFile(names.journal, '{}');
    await writeFile(names.ledger, '{}');
  }
  const broker = new RecordingBroker();
  const store = {
    internalRoot: internal,
    async importContext() { return { caseRoot, publishRoot }; },
    async checkpoint() {},
  };
  const service = new PathGrantService(store, { broker });
  t.after(async () => { await service.close(); await rm(base, { recursive: true, force: true }); });
  return { base, binding, broker, service, names, parent, publishRoot, unrelated, caseRoot };
}

test('inspector grant captures only fixed read-only release status resources', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantInspector(f.binding);
  assert.equal(lease.role, 'inspector');
  assert.deepEqual(lease.inputIds, []);
  const grant = f.service.grants.get(lease.id);
  assert.equal(grant.inspector.parent.path, f.parent);
  assert.equal(grant.inspector.root.path, f.publishRoot);
  assert.deepEqual(grant.inspector.existing.map(resource => resource.path),
    [f.names.journal, f.names.ledger]);
  assert.equal(grant.output, undefined);
  assert.equal(grant.caseAnchor, undefined);
  assert.deepEqual(grant.extraReads, []);
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication', 'current.json'),
    { code: 'PATH_DENIED' });
  await assert.rejects(f.service.write(lease.id, f.binding, 'unexpected.txt', Buffer.from('x')),
    { code: 'PATH_DENIED' });
  assert.equal((await readFile(f.unrelated, 'utf8')), 'private');
  await f.service.revoke(lease.id, f.binding);
  assert.deepEqual(f.broker.recovered, []);
  assert.equal(await stat(join(f.caseRoot, '04_审计与恢复')).then(() => true), true);
  await assert.rejects(f.service.applyAcl(lease.id, f.binding,
    'S-1-15-2-111-211-311-411-511-611-711'), { code: 'PATH_REVOKED' });
});

test('inspector grant does not invent absent journal or ledger ACL targets', async t => {
  const f = await fixture(t, false, '2026-11-29');
  await assert.rejects(f.service.grantInspector({ ...f.binding, jobId: undefined }),
    { code: 'PATH_INVALID' });
  const lease = await f.service.grantInspector(f.binding);
  const grant = f.service.grants.get(lease.id);
  assert.deepEqual(grant.inspector.existing, []);
  await f.service.revoke(lease.id, f.binding);
  assert.deepEqual(f.broker.recovered, []);
});

test('oversized inspector plan refuses a journal and ACEs and releases its mutex', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantInspector(f.binding);
  const grant = f.service.grants.get(lease.id);
  // A bounded resource-count fixture with long multibyte Windows paths tests
  // the writer independently of Native filesystem path-length availability.
  const anchor = 'C:\\' + '案'.repeat(450);
  grant.inspector.versions = Array.from({ length: 512 }, () => {
    const path = join(anchor, 'versions', randomUUID());
    return { path, anchor, identity: identity(path), anchorIdentity: identity(anchor) };
  });
  await assert.rejects(f.service.applyAcl(lease.id, f.binding,
    'S-1-15-2-121-221-321-421-521-621-721'), { code: 'PATH_LIMIT' });
  assert.deepEqual(f.broker.grants, []);
  await assert.rejects(readFile(join(f.caseRoot, '04_审计与恢复/.path-lease.json')), { code: 'ENOENT' });
  assert.deepEqual(f.broker.locks.slice(-2), [
    { path: f.caseRoot, scope: 'acl', release: false },
    { path: f.caseRoot, scope: 'acl', release: true },
  ]);
});

async function writeLease(path, payload) {
  const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  await writeFile(path, JSON.stringify({ payload, sha256 }) + '\n');
}

test('inspector crash journal recovers only its fixed path plan', async t => {
  const f = await fixture(t);
  const sid = 'S-1-15-2-103-203-303-403-503-603-703';
  const resource = (path, anchor) => ({ path, identity: identity(path),
    anchor, anchorIdentity: identity(anchor) });
  const targets = [
    { resource: resource(f.parent, f.parent), access: 'publish-list' },
    { resource: resource(f.names.journal, f.parent), access: 'read' },
    { resource: resource(f.names.ledger, f.parent), access: 'read' },
    { resource: resource(f.publishRoot, f.publishRoot), access: 'read' },
  ];
  const payload = { schemaVersion: 4, role: 'inspector', grantId: randomUUID(),
    binding: f.binding, sid, rootKey: f.names.rootKey, targets };
  const journal = join(f.caseRoot, '04_审计与恢复', '.path-lease.json');
  await writeLease(journal, payload);
  assert.equal(await recoverPathLease(f.broker, f.caseRoot, f.binding.workspaceId,
    async () => ({ publishRoot: f.publishRoot })), 1);
  assert.deepEqual(f.broker.recovered.map(({ path }) => path).sort(),
    [f.parent, f.publishRoot, f.names.journal, f.names.ledger].sort());
  await assert.rejects(readFile(journal), { code: 'ENOENT' });
});

test('inspector crash journal rejects a forged sibling target before ACL mutation', async t => {
  const f = await fixture(t);
  const resource = (path, anchor) => ({ path, identity: identity(path),
    anchor, anchorIdentity: identity(anchor) });
  const payload = { schemaVersion: 4, role: 'inspector', grantId: randomUUID(),
    binding: f.binding, sid: 'S-1-15-2-104-204-304-404-504-604-704',
    rootKey: f.names.rootKey, targets: [
      { resource: resource(f.parent, f.parent), access: 'publish-list' },
      { resource: resource(f.unrelated, f.parent), access: 'read' },
      { resource: resource(f.names.ledger, f.parent), access: 'read' },
      { resource: resource(f.publishRoot, f.publishRoot), access: 'read' },
    ] };
  const journal = join(f.caseRoot, '04_审计与恢复', '.path-lease.json');
  await writeLease(journal, payload);
  const before = await readFile(journal);
  await assert.rejects(recoverPathLease(f.broker, f.caseRoot, f.binding.workspaceId,
    async () => ({ publishRoot: f.publishRoot })), { code: 'WORKSPACE_RECOVERY' });
  assert.deepEqual(await readFile(journal), before);
  assert.deepEqual(f.broker.recovered, []);
});
