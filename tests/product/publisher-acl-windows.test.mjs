import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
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
    const granted = (await worker.request({ op: 'publish-probe', mode: 'granted', paths })).result;
    const { engineVersionName, engineJournalName, engineLedgerName, ...grantedChecks } = granted;
    assert.equal(engineVersionName, 'synthetic-engine');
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
    const revoked = (await worker.request({ op: 'publish-probe', mode: 'revoked', paths })).result;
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
