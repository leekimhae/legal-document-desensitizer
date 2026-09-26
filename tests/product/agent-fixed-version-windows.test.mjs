import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { NativePathBroker, PathError } from '../../desktop/electron/paths/native-broker.ts';
import { recoverPathLease } from '../../desktop/electron/paths/path-recovery.ts';
import { renderAgentInstructions } from '../../desktop/shared/agent-instructions.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function harness() {
  const executable = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const child = spawn(executable, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    join(repo, 'tools/windows/path-acl-harness.ps1')], { windowsHide: true, stdio: 'pipe' });
  let buffer = '', pending, exited = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    const end = buffer.indexOf('\n');
    if (end < 0 || !pending) return;
    const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
    const current = pending; pending = undefined; clearTimeout(current.timer);
    try { const result = JSON.parse(line); if (!result.ok) throw Error(`${result.stage}: ${result.detail}`); current.resolve(result); }
    catch (error) { current.reject(error); }
  });
  child.stderr.on('data', chunk => { if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(Error(String(chunk))); } });
  child.on('error', error => { if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(error); } });
  child.on('exit', () => { exited = true; if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(Error('Harness exited')); } });
  return {
    request(data) { assert.ok(!pending && !exited); return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Harness timeout')), 35000);
      pending = { resolve, reject, timer }; child.stdin.write(JSON.stringify(data) + '\n');
    }); },
    async end() { child.stdin.end(); if (!exited) await new Promise(resolve => child.once('exit', resolve)); },
  };
}

function aclEntries(path, sid) {
  const result = spawnSync('icacls.exe', [path], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split(/\r?\n/).filter(line => line.includes(sid));
}

async function writeLease(path, payload) {
  const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  await writeFile(path, JSON.stringify({ payload, sha256 }) + '\n');
}

test('old Agent SID cannot open new release bytes even when revoke reports PATH_RECOVERY', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const internal = join(root, 'internal'), parent = join(root, 'publish');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  const workspace = await store.create(parent, '合成 Agent 固定版本');
  const publication = join(parent, '02_Agent脱敏材料');
  const versions = join(publication, 'versions');
  const oldId = randomUUID(), nextId = randomUUID();
  const oldVersion = join(versions, oldId), nextVersion = join(versions, nextId);
  await mkdir(nextVersion, { recursive: true });
  const oldFile = join(oldVersion, '案件材料索引.md');
  const nextFile = join(nextVersion, '案件材料索引.md');
  const { manifestSha256: oldDigest } = await seedSyntheticAgentRelease(oldVersion, oldId,
    { '案件材料索引.md': 'old safe bytes' });
  await writeFile(nextFile, 'new safe bytes');
  const pointer = join(publication, 'current.json');
  const instructions = join(publication, 'AGENTS.md');
  await writeFile(instructions, renderAgentInstructions());
  await writeFile(pointer, JSON.stringify({ schemaVersion: 1, releaseId: oldId,
    manifestSha256: oldDigest }) + '\n');
  const sibling = join(parent, 'unrelated.txt');
  await writeFile(sibling, 'unrelated private');
  const paths = [publication, versions, oldVersion, nextVersion, pointer,
                 instructions, oldFile, nextFile, sibling];
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId };
  const broker = new NativePathBroker();
  const acl = broker.acl.bind(broker);
  let denyOldCleanup = false;
  broker.acl = async (path, sid, access, revoke, check) => {
    if (denyOldCleanup && revoke && [publication, versions, oldVersion].includes(path))
      throw new PathError('PATH_IO');
    return acl(path, sid, access, revoke, check);
  };
  const service = new PathGrantService(store, { broker });
  let worker, grant, sid;
  try {
    worker = harness(); sid = (await worker.request({ op: 'create-agent' })).sid;
    const probe = async () => (await worker.request({ op: 'agent-probe', paths })).result;
    const before = await probe();
    assert.equal(before.boundRead, false);
    assert.equal(before.nextRead, false);
    grant = await service.grantAgent(binding);
    await service.applyAcl(grant.id, binding, sid);
    assert.deepEqual(await probe(), {
      publicationList: false, versionsList: false,
      boundList: true, nextList: false,
      pointerRead: false, instructionsRead: false,
      boundRead: true, nextRead: false, siblingRead: false,
      boundWrite: false, boundDelete: false,
      versionCreate: false, versionDelete: false,
    });
    for (const path of [publication, versions, oldVersion]) {
      const entries = aclEntries(path, sid);
      // Native directory `read` emits a child-directory ACE plus an
      // inherit-only child-file ACE; the two ancestor anchors emit one each.
      assert.equal(entries.length, path === oldVersion ? 2 : 1, path);
      if (path !== oldVersion)
        assert.ok(entries.every(line => !line.includes('(CI)') && !line.includes('(OI)')), path);
      else {
        assert.ok(entries.some(line => line.includes('(CI)(RX)')));
        assert.ok(entries.some(line => line.includes('(OI)(IO)(R)')));
      }
    }
    for (const path of [pointer, instructions, nextVersion, nextFile, sibling])
      assert.deepEqual(aclEntries(path, sid), [], path);
    await writeFile(pointer, JSON.stringify({ schemaVersion: 1, releaseId: nextId,
      manifestSha256: 'b'.repeat(64) }) + '\n');
    for (const name of ['current.json', 'AGENTS.md', `versions/${oldId}/案件材料索引.md`])
      await assert.rejects(service.read(grant.id, binding, 'publication', name),
        { code: 'PATH_CHANGED' });
    assert.equal((await probe()).nextRead, false);
    denyOldCleanup = true;
    await assert.rejects(service.revoke(grant.id, binding), { code: 'PATH_RECOVERY' });
    for (const path of [publication, versions, oldVersion])
      assert.equal(aclEntries(path, sid).length, path === oldVersion ? 2 : 1,
        `failed revoke lost old reach: ${path}`);
    assert.equal((await probe()).nextRead, false);
    denyOldCleanup = false;
    await service.revoke(grant.id, binding); grant = undefined;
    for (const path of [publication, versions, oldVersion, oldFile,
                        nextVersion, nextFile, pointer, instructions, sibling])
      assert.deepEqual(aclEntries(path, sid), [], `residual AppContainer ACE: ${path}`);
    const revoked = await probe();
    assert.equal(revoked.boundRead, false);
    assert.equal(revoked.nextRead, false);
    const closed = await worker.request({ op: 'close' });
    assert.equal(closed.profileDeleted, true);
    assert.equal(closed.runtimeAclRestored, true);
    assert.equal(await readFile(nextFile, 'utf8'), 'new safe bytes');
  } finally {
    denyOldCleanup = false;
    try {
      if (grant) await service.revoke(grant.id, binding);
    } finally {
      try { await service.close(); }
      finally {
        try { if (worker) await worker.end(); }
        finally { await rm(root, { recursive: true, force: true }); }
      }
    }
  }
});

test('crash recovery accepts only the bound Agent version path and purges inherited ACEs', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const workspaceId = randomUUID(), caseRoot = join(root, 'internal', workspaceId);
  const publication = join(root, 'publish', '02_Agent脱敏材料');
  const versions = join(publication, 'versions');
  const releaseId = randomUUID(), boundVersion = join(versions, releaseId);
  const otherVersion = join(versions, randomUUID());
  const caseJournal = join(caseRoot, '04_审计与恢复', '.path-lease.json');
  await mkdir(join(caseRoot, '04_审计与恢复'), { recursive: true });
  await mkdir(boundVersion, { recursive: true }); await mkdir(otherVersion);
  const boundFile = join(boundVersion, '案件材料索引.md');
  await writeFile(boundFile, 'bound safe bytes');
  const sid = 'S-1-15-2-173-273-373-473-573-673-773';
  const binding = { owner: randomUUID(), workspaceId };
  let broker = new NativePathBroker();
  try {
    const rootInfo = await broker.inspect(publication);
    const versionsInfo = await broker.inspect(versions);
    const versionInfo = await broker.inspect(boundVersion);
    const resource = (path, identity, anchor, anchorIdentity) =>
      ({ path, identity, anchor, anchorIdentity });
    const targets = [
      { resource: resource(publication, rootInfo.identity, publication, rootInfo.identity), access: 'anchor' },
      { resource: resource(versions, versionsInfo.identity, versions, versionsInfo.identity), access: 'anchor' },
      { resource: resource(boundVersion, versionInfo.identity, versions, versionsInfo.identity), access: 'read' },
    ];
    for (const target of targets)
      await broker.acl(target.resource.path, sid, target.access, false,
        { identity: target.resource.identity, anchor: target.resource.anchor,
          anchorIdentity: target.resource.anchorIdentity });
    await broker.close();
    broker = new NativePathBroker();
    const payload = { schemaVersion: 5, role: 'agent', grantId: randomUUID(),
      binding, sid, releaseId, manifestSha256: 'a'.repeat(64), targets };
    await writeLease(caseJournal, { ...payload, targets: [targets[0], targets[1],
      { ...targets[2], resource: { ...targets[2].resource, path: otherVersion } }] });
    const forged = await readFile(caseJournal);
    await assert.rejects(recoverPathLease(broker, caseRoot, workspaceId,
      async () => ({ publishRoot: publication })), { code: 'WORKSPACE_RECOVERY' });
    assert.deepEqual(await readFile(caseJournal), forged);
    assert.equal(aclEntries(boundVersion, sid).length, 2);
    await writeLease(caseJournal, payload);
    const movedVersion = join(versions, randomUUID());
    await rename(boundVersion, movedVersion);
    const intact = await readFile(caseJournal);
    await assert.rejects(recoverPathLease(broker, caseRoot, workspaceId,
      async () => ({ publishRoot: publication })), { code: 'WORKSPACE_RECOVERY' });
    assert.deepEqual(await readFile(caseJournal), intact);
    assert.equal(aclEntries(movedVersion, sid).length, 2);
    await rename(movedVersion, boundVersion);
    assert.equal(await recoverPathLease(broker, caseRoot, workspaceId,
      async () => ({ publishRoot: publication })), 1);
    for (const path of [publication, versions, boundVersion, boundFile, otherVersion])
      assert.deepEqual(aclEntries(path, sid), [], `residual Agent ACE: ${path}`);
    await assert.rejects(readFile(caseJournal), { code: 'ENOENT' });
  } finally {
    await broker.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('renamed Agent version retains its SID ACE and revoke must keep recovery evidence', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const internal = join(root, 'internal'), parent = join(root, 'publish');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  const workspace = await store.create(parent, '合成 Agent 改名恢复');
  const publication = join(parent, '02_Agent脱敏材料');
  const versions = join(publication, 'versions');
  const releaseId = randomUUID(), movedId = randomUUID();
  const version = join(versions, releaseId), moved = join(versions, movedId);
  const { manifestSha256 } = await seedSyntheticAgentRelease(version, releaseId);
  await writeFile(join(publication, 'current.json'), JSON.stringify({ schemaVersion: 1,
    releaseId, manifestSha256 }) + '\n');
  const journal = join(internal, workspace.workspaceId, '04_审计与恢复', '.path-lease.json');
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId };
  const sid = 'S-1-15-2-174-274-374-474-574-674-774';
  const service = new PathGrantService(store);
  let grant, movedNow = false;
  try {
    grant = await service.grantAgent(binding);
    await service.applyAcl(grant.id, binding, sid);
    await rename(version, moved); movedNow = true;
    assert.equal(aclEntries(moved, sid).length, 2);
    await assert.rejects(service.revoke(grant.id, binding), { code: 'PATH_RECOVERY' });
    assert.equal(JSON.parse(await readFile(journal)).payload.schemaVersion, 5);
    assert.equal(aclEntries(moved, sid).length, 2);
    await rename(moved, version); movedNow = false;
    await service.revoke(grant.id, binding); grant = undefined;
    assert.deepEqual(aclEntries(version, sid), []);
  } finally {
    if (movedNow) await rename(moved, version);
    try { if (grant) await service.revoke(grant.id, binding); }
    finally { await service.close(); await rm(root, { recursive: true, force: true }); }
  }
});
