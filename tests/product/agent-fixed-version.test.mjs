import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { renderAgentInstructions } from '../../desktop/shared/agent-instructions.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = (path, value) => {
  const hash = digest(`${path.toLowerCase()}:${value.dev}:${value.ino}`);
  return `${hash.slice(0, 8)}:${hash.slice(8, 24)}`;
};

class FileBroker {
  async inspect(path) {
    const value = await stat(path);
    return { identity: identity(path, value), directory: value.isDirectory(), readonly: false, bytes: value.size };
  }
  async read(path) { return readFile(path); }
  async hash(path) { return digest(await readFile(path)); }
  async close() {}
}

async function fixture(t, broker = new FileBroker()) {
  const base = await mkdtemp(join(tmpdir(), 'agent-fixed-'));
  const workspaceId = randomUUID(), releaseId = randomUUID(), nextId = randomUUID();
  const internal = join(base, 'internal'), caseRoot = join(internal, workspaceId);
  const publishRoot = join(base, 'publish', '02_Agent脱敏材料');
  const versions = join(publishRoot, 'versions');
  const boundVersion = join(versions, releaseId), nextVersion = join(versions, nextId);
  await mkdir(join(caseRoot, '04_审计与恢复'), { recursive: true });
  const { manifestSha256 } = await seedSyntheticAgentRelease(boundVersion, releaseId,
    { '案件材料索引.md': 'bound version' });
  await mkdir(nextVersion);
  await writeFile(join(nextVersion, '案件材料索引.md'), 'new version');
  await writeFile(join(publishRoot, 'AGENTS.md'), renderAgentInstructions());
  const pointer = join(publishRoot, 'current.json');
  const setPointer = async (id, hash) => writeFile(pointer,
    JSON.stringify({ schemaVersion: 1, releaseId: id, manifestSha256: hash }) + '\n');
  await setPointer(releaseId, manifestSha256);
  const store = { internalRoot: internal,
    async importContext() { return { caseRoot, publishRoot }; },
    async checkpoint() {} };
  const service = new PathGrantService(store, { broker });
  t.after(async () => { await service.close(); await rm(base, { recursive: true, force: true }); });
  const binding = { owner: randomUUID(), workspaceId };
  return { base, broker, service, binding, releaseId, nextId, manifestSha256,
    publishRoot, versions, boundVersion, nextVersion, pointer, setPointer };
}

test('Agent issue rejects an unpublished pointer and a manifest digest mismatch', async t => {
  const f = await fixture(t);
  await f.setPointer(null, null);
  await assert.rejects(f.service.grantAgent(f.binding), { code: 'PATH_DENIED' });
  await f.setPointer(f.releaseId, 'a'.repeat(64));
  await assert.rejects(f.service.grantAgent(f.binding), { code: 'PATH_CHANGED' });
});

test('Agent binds one release and checks that binding for every Main read', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantAgent(f.binding);
  const grant = f.service.grants.get(lease.id);
  assert.equal(grant.agent.releaseId, f.releaseId);
  assert.equal(grant.agent.manifestSha256, f.manifestSha256);
  assert.equal(grant.agent.versions.path, f.versions);
  assert.equal(grant.agent.version.path, f.boundVersion);
  assert.deepEqual(f.service.agentContext(lease.id, f.binding),
    { releaseId: f.releaseId, manifestSha256: f.manifestSha256 });
  assert.equal((await f.service.read(lease.id, f.binding, 'publication', 'AGENTS.md')).toString(),
    renderAgentInstructions());
  assert.equal(JSON.parse(await f.service.read(lease.id, f.binding, 'publication', 'current.json')).releaseId,
    f.releaseId);
  assert.equal((await f.service.read(lease.id, f.binding, 'publication',
    `versions/${f.releaseId}/案件材料索引.md`)).toString(), 'bound version');
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication',
    `versions/${f.nextId}/案件材料索引.md`), { code: 'PATH_DENIED' });
  await f.setPointer(f.nextId, 'b'.repeat(64));
  for (const name of ['current.json', 'AGENTS.md', `versions/${f.releaseId}/案件材料索引.md`])
    await assert.rejects(f.service.read(lease.id, f.binding, 'publication', name),
      { code: 'PATH_CHANGED' });
  await f.setPointer(f.releaseId, 'c'.repeat(64));
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication', 'AGENTS.md'),
    { code: 'PATH_CHANGED' });
});

test('Agent root-file read checks the pointer again after opening the file', async t => {
  let f, flip = false;
  const broker = new FileBroker();
  const original = broker.read.bind(broker);
  broker.read = async path => {
    const bytes = await original(path);
    if (flip && path.endsWith('AGENTS.md')) { flip = false; await f.setPointer(f.nextId, 'b'.repeat(64)); }
    return bytes;
  };
  f = await fixture(t, broker);
  const lease = await f.service.grantAgent(f.binding);
  flip = true;
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication', 'AGENTS.md'),
    { code: 'PATH_CHANGED' });
});

test('Agent rejects a changed manifest while the pointer bytes remain fixed', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantAgent(f.binding);
  await writeFile(join(f.boundVersion, 'manifest.json'), '{"synthetic":"drifted"}\n');
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication',
    `versions/${f.releaseId}/manifest.json`), { code: 'PATH_CHANGED' });
});

test('Agent rejects changed release content while the manifest and pointer remain fixed', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantAgent(f.binding);
  await writeFile(join(f.boundVersion, '案件材料索引.md'), 'drifted index');
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication',
    `versions/${f.releaseId}/案件材料索引.md`), { code: 'PATH_CHANGED' });
});

test('Agent rejects a replaced version directory even when its name and pointer stay fixed', async t => {
  const f = await fixture(t);
  const lease = await f.service.grantAgent(f.binding);
  await rename(f.boundVersion, join(f.versions, randomUUID()));
  await mkdir(f.boundVersion);
  await writeFile(join(f.boundVersion, 'manifest.json'), '{"synthetic":"replacement"}\n');
  await writeFile(join(f.boundVersion, '案件材料索引.md'), 'replacement index');
  await assert.rejects(f.service.read(lease.id, f.binding, 'publication',
    `versions/${f.releaseId}/案件材料索引.md`), { code: 'PATH_CHANGED' });
});
