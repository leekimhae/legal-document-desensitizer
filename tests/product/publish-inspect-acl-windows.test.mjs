import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';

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
    try { const result = JSON.parse(line); if (!result.ok) throw Error(`${result.stage}: ${result.code}: ${result.detail}`); current.resolve(result); }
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

test('zero-capability AppContainer can list only release inspection parents without mutation rights', async () => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const parent = join(root, '发布');
  const publication = join(parent, '02_Agent脱敏材料');
  const versions = join(publication, 'versions');
  const staging = join(parent, '.CaseRedactor.publish-staging-synthetic');
  const candidate = join(versions, 'candidate-synthetic');
  const unrelated = join(parent, 'unrelated.txt');
  const versionChild = join(versions, 'unrelated.txt');
  const paths = [parent, publication, versions, unrelated, versionChild, staging, candidate];
  const broker = new NativePathBroker(); let worker; let sid;
  const grants = [];
  try {
    await mkdir(staging, { recursive: true });
    await mkdir(candidate, { recursive: true });
    for (const path of [unrelated, versionChild, join(staging, 'secret.txt'),
                        join(candidate, 'secret.txt'), join(publication, 'current.json')])
      await writeFile(path, 'synthetic private');
    worker = harness();
    sid = (await worker.request({ op: 'create-inspector' })).sid;
    const probe = async () => (await worker.request({ op: 'inspect-probe', paths })).result;
    const before = await probe();
    assert.equal(before.parentList, false);
    assert.equal(before.versionsList, false);
    for (const [path, access] of [[parent, 'publish-list'], [publication, 'anchor'],
                                  [versions, 'publish-list']]) {
      const identity = (await broker.inspect(path)).identity;
      await broker.acl(path, sid, access, false, { identity });
      grants.push({ path, access, identity });
    }
    await assert.rejects(broker.acl(unrelated, sid, 'publish-list', false,
      { identity: (await broker.inspect(unrelated)).identity }), { code: 'PATH_DENIED' });
    const granted = await probe();
    assert.deepEqual(granted, {
      parentList: true, versionsList: true,
      publicationList: false, stagingList: false, candidateList: false,
      pointerRead: false, unrelatedRead: false, versionChildRead: false,
      parentCreateFile: false, parentCreateDirectory: false,
      parentDeleteChild: false, parentDelete: false, parentWriteAttributes: false,
      versionsCreateFile: false, versionsCreateDirectory: false,
      versionsDeleteChild: false, versionsDelete: false, versionsWriteAttributes: false,
    });
    for (const path of [parent, publication, versions]) {
      const entries = aclEntries(path, sid);
      assert.equal(entries.length, 1, path);
      assert.ok(entries.every(line => !line.includes('(CI)') && !line.includes('(OI)')), path);
    }
    for (const path of [unrelated, versionChild, staging, candidate,
                        join(staging, 'secret.txt'), join(candidate, 'secret.txt')])
      assert.deepEqual(aclEntries(path, sid), [], path);
    for (const { path, access, identity } of [...grants].reverse())
      await broker.acl(path, sid, access, true, { identity });
    grants.length = 0;
    for (const path of [parent, publication, versions, unrelated, versionChild,
                        staging, candidate])
      assert.deepEqual(aclEntries(path, sid), [], `residual AppContainer ACE: ${path}`);
    const revoked = await probe();
    assert.equal(revoked.parentList, false);
    assert.equal(revoked.versionsList, false);
    const close = await worker.request({ op: 'close' });
    assert.equal(close.profileDeleted, true);
    assert.equal(close.runtimeAclRestored, true);
    assert.equal(await readFile(unrelated, 'utf8'), 'synthetic private');
  } finally {
    for (const { path, access, identity } of [...grants].reverse())
      await broker.acl(path, sid, access, true, { identity });
    if (worker) await worker.end();
    await broker.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('inspector lease gives a zero-capability AppContainer status reads and nothing beside them', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const internal = join(root, 'internal'), parent = join(root, '发布');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  const workspace = await store.create(parent, '合成只读检查');
  const publication = join(parent, '02_Agent脱敏材料');
  const versions = join(publication, 'versions');
  const candidate = join(versions, 'candidate-synthetic');
  const staging = join(parent, '.CaseRedactor.publish-staging-synthetic');
  const unrelated = join(parent, 'unrelated.txt');
  const versionChild = join(versions, 'unrelated.txt');
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId, jobId: randomUUID() };
  const names = await publisherPaths(publication, binding.jobId, randomUUID());
  await mkdir(candidate, { recursive: true }); await mkdir(staging);
  for (const path of [unrelated, versionChild, join(candidate, 'secret.txt'),
                      join(staging, 'secret.txt'), names.journal, names.ledger])
    await writeFile(path, 'synthetic private');
  const paths = [parent, publication, versions, unrelated, versionChild, staging,
                 candidate, names.journal, names.ledger];
  const service = new PathGrantService(store); let worker; let grant; let sid;
  try {
    worker = harness(); sid = (await worker.request({ op: 'create-inspector' })).sid;
    const probe = async () => (await worker.request({ op: 'inspect-probe', paths })).result;
    const before = await probe();
    assert.equal(before.parentList, false);
    assert.equal(before.versionsList, false);
    assert.equal(before.journalRead, false);
    assert.equal(before.ledgerRead, false);
    grant = await service.grantInspector(binding);
    assert.equal(grant.role, 'inspector');
    await service.applyAcl(grant.id, binding, sid);
    const granted = await probe();
    assert.deepEqual(granted, {
      parentList: true, versionsList: true,
      publicationList: true, stagingList: false, candidateList: true,
      pointerRead: true, unrelatedRead: false, versionChildRead: true,
      parentCreateFile: false, parentCreateDirectory: false,
      parentDeleteChild: false, parentDelete: false, parentWriteAttributes: false,
      versionsCreateFile: false, versionsCreateDirectory: false,
      versionsDeleteChild: false, versionsDelete: false, versionsWriteAttributes: false,
      journalRead: true, journalWrite: false, journalDelete: false,
      ledgerRead: true, ledgerWrite: false, ledgerDelete: false,
    });
    for (const path of [parent, publication, names.journal, names.ledger]) {
      const entries = aclEntries(path, sid);
      // A directory read has two native ACEs: one for child directories and
      // one inherit-only ACE for child files. Exact file grants have one.
      assert.equal(entries.length, path === publication ? 2 : 1, path);
      if (path === publication) {
        assert.ok(entries.some(line => line.includes('(CI)(RX)')));
        assert.ok(entries.some(line => line.includes('(OI)(IO)(R)')));
      }
    }
    for (const path of [unrelated, staging, join(staging, 'secret.txt')])
      assert.deepEqual(aclEntries(path, sid), [], path);
    await service.revoke(grant.id, binding); grant = undefined;
    for (const path of [parent, publication, versions, candidate, versionChild,
                        names.journal, names.ledger, unrelated, staging])
      assert.deepEqual(aclEntries(path, sid), [], `residual AppContainer ACE: ${path}`);
    const revoked = await probe();
    assert.equal(revoked.parentList, false);
    assert.equal(revoked.versionsList, false);
    assert.equal(revoked.journalRead, false);
    assert.equal(revoked.ledgerRead, false);
    const close = await worker.request({ op: 'close' });
    assert.equal(close.profileDeleted, true);
    assert.equal(close.runtimeAclRestored, true);
    assert.equal(await readFile(unrelated, 'utf8'), 'synthetic private');
  } finally {
    if (grant) await service.revoke(grant.id, binding);
    if (worker) await worker.end();
    await service.close();
    await rm(root, { recursive: true, force: true });
  }
});
