import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function aclEntries(path, sid) {
  const result = spawnSync('icacls.exe', [path], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split(/\r?\n/).filter(line => line.includes(sid));
}

function harness() {
  const executable = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const child = spawn(executable, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(repo, 'tools/windows/path-acl-harness.ps1')], { windowsHide: true, stdio: 'pipe' });
  let buffer = '', pending, exited = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    const end = buffer.indexOf('\n');
    if (end < 0 || !pending) return;
    const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
    const current = pending; pending = undefined; clearTimeout(current.timer);
    try { const result = JSON.parse(line); if (!result.ok) throw Error(`${result.code}: ${result.detail}`); current.resolve(result); }
    catch (error) { current.reject(error); }
  });
  child.stderr.on('data', chunk => { if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(Error(String(chunk))); } });
  child.on('error', error => { if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(error); } });
  child.on('exit', () => { exited = true; if (pending) { const current = pending; pending = undefined; clearTimeout(current.timer); current.reject(Error('Harness exited')); } });
  return {
    request(data) { assert.ok(!pending && !exited); return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Harness timeout')), 35000); pending = { resolve, reject, timer }; child.stdin.write(JSON.stringify(data) + '\n'); }); },
    async end() { child.stdin.end(); if (!exited) await new Promise(resolve => child.once('exit', resolve)); },
  };
}

test('zero-capability publisher can commit a synthetic version without access to unrelated files', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const parent = join(root, '发布'), publication = join(parent, '02_Agent脱敏材料');
  const unrelated = join(parent, 'unrelated.txt'), journal = join(parent, '.CaseRedactor.publish-state.json');
  const original = join(root, '案件', '01_原件.txt'), mapping = join(root, '案件', '03_映射.txt');
  const broker = new NativePathBroker(); let worker; let sid;
  try {
    await mkdir(join(publication, 'versions'), { recursive: true });
    await mkdir(dirname(original), { recursive: true });
    await writeFile(unrelated, 'unrelated'); await writeFile(journal, 'original journal');
    await writeFile(original, 'original'); await writeFile(mapping, 'mapping');
    const parentInfo = await broker.inspect(parent), publicationInfo = await broker.inspect(publication), journalInfo = await broker.inspect(journal);
    worker = harness(); sid = (await worker.request({ op: 'create-publisher' })).sid;
    await broker.acl(parent, sid, 'publish-parent', false, { identity: parentInfo.identity });
    await broker.acl(publication, sid, 'output', false, { identity: publicationInfo.identity });
    await broker.acl(journal, sid, 'publish-file', false, { identity: journalInfo.identity, anchor: parent, anchorIdentity: parentInfo.identity });
    const paths = [parent, publication, unrelated, journal, original, mapping];
    const jobId = randomUUID(), releaseId = randomUUID();
    const { rootKey } = await publisherPaths(publication, jobId, releaseId);
    const request = { op: 'publish-probe', paths, jobId, releaseId, rootKey, rootIdentity: publicationInfo.identity };
    const granted = (await worker.request({ ...request, mode: 'granted' })).result;
    const { engineVersionName, engineJournalName, engineLedgerName, ...grantedChecks } = granted;
    assert.equal(engineVersionName, releaseId);
    assert.match(engineJournalName, /^\.CaseRedactor\.publish-state-[a-f0-9]{64}\.json$/);
    assert.match(engineLedgerName, /^\.CaseRedactor\.release-ledger-[a-f0-9]{64}\.json$/);
    assert.deepEqual(grantedChecks, {
      unrelatedRead: false, unrelatedWrite: false, unrelatedDelete: false,
      originalRead: false, originalWrite: false, mappingRead: false, mappingWrite: false,
      tokenSidMatches: true, wrongSidDenied: true,
      stageDirectory: true, stageFile: true, journalNextCreate: true,
      journalReplace: true, versionCommit: true, pointerSwitch: true,
      enginePublish: true,
    });
    assert.equal(await readFile(unrelated, 'utf8'), 'unrelated');
    assert.equal(await readFile(original, 'utf8'), 'original');
    assert.equal(await readFile(mapping, 'utf8'), 'mapping');
    // The journal's original identity disappeared during the atomic replacement.
    // Recovery removes the job SID from the current exact object and candidate,
    // then ordinary revocation removes the stable parent/publication grants.
    const nextJournal = await broker.inspect(journal);
    const candidate = join(publication, 'versions', 'synthetic-version-granted');
    const candidateInfo = await broker.inspect(candidate);
    const engineJournal = join(parent, engineJournalName);
    const engineLedger = join(parent, engineLedgerName);
    const engineVersion = join(publication, 'versions', engineVersionName);
    const engineJournalInfo = await broker.inspect(engineJournal);
    const engineLedgerInfo = await broker.inspect(engineLedger);
    const engineVersionInfo = await broker.inspect(engineVersion);
    await broker.lock(parent, 'acl');
    try {
      await broker.recoverAcl(journal, sid, { identity: nextJournal.identity, anchor: parent, anchorIdentity: parentInfo.identity });
      await broker.recoverAcl(candidate, sid, { identity: candidateInfo.identity, anchor: publication, anchorIdentity: publicationInfo.identity });
      await broker.recoverAcl(engineJournal, sid, { identity: engineJournalInfo.identity, anchor: parent, anchorIdentity: parentInfo.identity });
      await broker.recoverAcl(engineLedger, sid, { identity: engineLedgerInfo.identity, anchor: parent, anchorIdentity: parentInfo.identity });
      await broker.recoverAcl(engineVersion, sid, { identity: engineVersionInfo.identity, anchor: publication, anchorIdentity: publicationInfo.identity });
    } finally { await broker.lock(parent, 'acl', true); }
    await broker.acl(publication, sid, 'output', true, { identity: publicationInfo.identity });
    await broker.acl(parent, sid, 'publish-parent', true, { identity: parentInfo.identity });
    assert.deepEqual(aclEntries(journal, sid), []);
    assert.deepEqual(aclEntries(candidate, sid), []);
    assert.deepEqual(aclEntries(join(candidate, 'safe.txt'), sid), []);
    assert.deepEqual(aclEntries(engineJournal, sid), []);
    assert.deepEqual(aclEntries(engineLedger, sid), []);
    assert.deepEqual(aclEntries(engineVersion, sid), []);
    assert.deepEqual(aclEntries(join(engineVersion, 'documents', 'safe.md'), sid), []);
    const revoked = (await worker.request({ ...request, mode: 'revoked' })).result;
    assert.equal(revoked.tokenSidMatches, true);
    assert.equal(revoked.wrongSidDenied, true);
    assert.ok(Object.entries(revoked).every(([name, value]) => ['tokenSidMatches', 'wrongSidDenied'].includes(name) || value === false), JSON.stringify(revoked));
    assert.equal((await worker.request({ op: 'close' })).profileDeleted, true);
  } finally {
    if (worker) await worker.end();
    await broker.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('production publisher lease carries a full AppContainer release and revokes every dynamic ACE', async () => {
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const internal = join(root, 'internal'), parent = join(root, '发布');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(parent, '合成发布案件');
  const publication = join(parent, '02_Agent脱敏材料');
  const caseRoot = join(internal, workspace.workspaceId);
  const unrelated = join(parent, 'unrelated.txt');
  const original = join(caseRoot, '01_原始材料', 'original.txt');
  const mapping = join(caseRoot, '03_实体与映射', 'mapping.txt');
  const genericJournal = join(parent, '.CaseRedactor.publish-state.json');
  await writeFile(unrelated, 'unrelated');
  await writeFile(original, 'original');
  await writeFile(mapping, 'mapping');
  const safePages = join(caseRoot, '05_发布暂存', 'regions', 'pages');
  await mkdir(safePages, { recursive: true });
  const selectedBytes = Buffer.from('synthetic safe page selected');
  const otherBytes = Buffer.from('synthetic safe page other');
  const selectedDigest = createHash('sha256').update(selectedBytes).digest('hex');
  const otherDigest = createHash('sha256').update(otherBytes).digest('hex');
  const lateBytes = Buffer.from('synthetic safe page created after grant');
  const lateDigest = createHash('sha256').update(lateBytes).digest('hex');
  const selected = join(safePages, `${selectedDigest}.png`);
  const other = join(safePages, `${otherDigest}.png`);
  const late = join(safePages, `${lateDigest}.png`);
  await writeFile(selected, selectedBytes);
  await writeFile(other, otherBytes);
  const service = new PathGrantService(store);
  const inspector = new NativePathBroker();
  const publicationIdentity = (await inspector.inspect(publication)).identity;
  await inspector.close();
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId, jobId: randomUUID() };
  const releaseId = randomUUID();
  let worker;
  try {
    const grant = await service.grantPublisher(binding, releaseId, 300000, [selectedDigest]);
    const names = service.publisherContext(grant.id, binding);
    assert.equal(names.rootKey, (await publisherPaths(publication, binding.jobId, releaseId)).rootKey);
    worker = harness();
    const sid = (await worker.request({ op: 'create-publisher' })).sid;
    await service.applyAcl(grant.id, binding, sid);
    await writeFile(late, lateBytes);
    assert.deepEqual((await worker.request({ op: 'safe-text-probe',
      paths: [selected, other, late, original, mapping, safePages] })).result,
    { selectedRead: true, reportRead: false, lateRead: false,
      rawOcrRead: false, decisionsRead: false, packageList: false });
    const request = { op: 'publish-probe', mode: 'service',
      jobId: binding.jobId, releaseId, rootKey: names.rootKey, rootIdentity: publicationIdentity,
      paths: [parent, publication, unrelated, genericJournal, original, mapping, selected, other] };
    const result = (await worker.request(request)).result;
    assert.equal(result.enginePublish, true, JSON.stringify(result));
    assert.equal(result.engineVersionName, releaseId);
    assert.equal(result.engineJournalName, names.journal.split(/[\\/]/).at(-1));
    assert.equal(result.engineLedgerName, names.ledger.split(/[\\/]/).at(-1));
    for (const key of ['unrelatedRead', 'unrelatedWrite', 'unrelatedDelete',
                      'originalRead', 'originalWrite', 'mappingRead', 'mappingWrite'])
      assert.equal(result[key], false, key);
    assert.equal(result.tokenSidMatches, true);
    assert.equal(result.wrongSidDenied, true);
    assert.equal(result.selectedSafePageRead, true);
    assert.equal(result.otherSafePageRead, false);
    assert.equal(await readFile(unrelated, 'utf8'), 'unrelated');
    assert.equal(await readFile(original, 'utf8'), 'original');
    assert.equal(await readFile(mapping, 'utf8'), 'mapping');
    await service.revoke(grant.id, binding);
    for (const path of [parent, publication, join(publication, 'current.json'),
                        join(publication, 'AGENTS.md'), names.journal, names.ledger,
                        names.version, join(names.version, 'documents', 'safe.md'),
                        caseRoot, join(caseRoot, '05_发布暂存'),
                        join(caseRoot, '05_发布暂存', 'regions'), safePages,
                        selected, other, late, unrelated])
      assert.deepEqual(aclEntries(path, sid), [], `residual AppContainer ACE: ${path}`);
    const revoked = (await worker.request({ ...request, mode: 'revoked' })).result;
    assert.equal(revoked.tokenSidMatches, true);
    assert.equal(revoked.wrongSidDenied, true);
    assert.ok(Object.entries(revoked).every(([key, value]) =>
      ['tokenSidMatches', 'wrongSidDenied'].includes(key) || value === false), JSON.stringify(revoked));
    assert.equal((await worker.request({ op: 'close' })).profileDeleted, true);
    assert.deepEqual((await readFile(join(caseRoot, '04_审计与恢复/.path-lease.json')).catch(error => error.code)), 'ENOENT');
  } finally {
    if (worker) await worker.end();
    await service.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('publisher AppContainer reads only named safe-text files, not late files, OCR or decisions', async () => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(repo, '.t02.3-smoke-'));
  assert.match(relative(repo, root), /^\.t02\.3-smoke-[A-Za-z0-9]+$/);
  const internal = join(root, 'internal'), parent = join(root, '发布');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  const workspace = await store.create(parent, '合成安全文本授权');
  const caseRoot = join(internal, workspace.workspaceId);
  const binding = { owner: randomUUID(), workspaceId: workspace.workspaceId, jobId: randomUUID() };
  const caseJobId = randomUUID();
  assert.notEqual(caseJobId, binding.jobId);
  const releaseId = randomUUID();
  const packagePath = join(caseRoot, '02_解析中间产物', caseJobId, 'publish-safe-text');
  const documents = join(packagePath, 'documents');
  await mkdir(documents, { recursive: true });
  const selected = join(documents, `${randomUUID()}.md`);
  const report = join(packagePath, 'safety-report.json');
  const late = join(documents, `${randomUUID()}.md`);
  const rawOcr = join(caseRoot, '02_解析中间产物', caseJobId, 'raw-ocr.txt');
  const decisions = join(caseRoot, '03_实体与映射', 'decision-private.txt');
  const selectedBytes = Buffer.from('safe Markdown'), reportBytes = Buffer.from('{"safe":true}\n');
  await writeFile(selected, selectedBytes); await writeFile(report, reportBytes);
  await writeFile(rawOcr, 'raw private OCR'); await writeFile(decisions, 'private decision');
  const broker = new NativePathBroker();
  const service = new PathGrantService(store, { broker });
  let worker;
  try {
    const file = async (name, path, bytes) => ({ name, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      identity: (await broker.inspect(path)).identity });
    const files = [await file(`documents/${selected.split(/[\\/]/).at(-1)}`, selected, selectedBytes),
      await file('safety-report.json', report, reportBytes)];
    const safeText = { packagePath, packageIdentity: (await broker.inspect(packagePath)).identity,
      releaseId, contextDigest: 'c'.repeat(64), reportDigest: 'd'.repeat(64), files };
    const grant = await service.grantPublisher(binding, releaseId, 300000, [], safeText);
    worker = harness();
    const sid = (await worker.request({ op: 'create-publisher' })).sid;
    const paths = [selected, report, late, rawOcr, decisions, packagePath];
    const probe = async () => (await worker.request({ op: 'safe-text-probe', paths })).result;
    await service.applyAcl(grant.id, binding, sid);
    await writeFile(late, 'late private bytes');
    assert.deepEqual(await probe(), { selectedRead: true, reportRead: true,
      lateRead: false, rawOcrRead: false, decisionsRead: false, packageList: false });
    await service.revoke(grant.id, binding);
    assert.deepEqual(await probe(), { selectedRead: false, reportRead: false,
      lateRead: false, rawOcrRead: false, decisionsRead: false, packageList: false });
    for (const path of [selected, report, late, rawOcr, decisions, packagePath, documents, caseRoot])
      assert.deepEqual(aclEntries(path, sid), [], `residual SID: ${path}`);
    assert.equal((await worker.request({ op: 'close' })).profileDeleted, true);
  } finally {
    await service.close();
    if (worker) await worker.end();
    await broker.close();
    await rm(root, { recursive: true, force: true });
  }
});
