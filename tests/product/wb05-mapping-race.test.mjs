import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { commitReplace, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { spawnSync } from 'node:child_process';
import { newSaltRecord, readSaltRecord, saltRecordText, ensureSaltRecord } from '../../desktop/electron/case/passphrase-record.ts';

const sha = value => createHash('sha256').update(value).digest('hex');
function request(root, value) {
  const resultPayload = { mappingCount: 1 };
  return { caseRoot: root, action: 'vault.seal', workspaceId: 'wb05-mapping', token: randomUUID(),
    requestId: randomUUID(), requestDigest: sha(value), inputDigest: sha('synthetic-input'),
    stableDigest: sha(canonicalJson(resultPayload)), resultPayload,
    payload: { encryptedEnvelope: Buffer.from(value).toString('base64') } };
}

test('mapping replacement refuses a real junction installed after the final directory inspection without external writes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-mapping-race-'));
  const section = join(root, '03_实体与映射');
  const outside = await mkdtemp(join(tmpdir(), 'wb05-mapping-outside-'));
  const originalInspect = NativePathBroker.prototype.inspect;
  t.after(async () => {
    NativePathBroker.prototype.inspect = originalInspect;
    for (const path of [root, outside]) {
      const part = relative(tmpdir(), path);
      assert.ok(!isAbsolute(part) && part.startsWith('wb05-mapping-') && !part.includes('..'));
      await rm(path, { recursive: true, force: true });
    }
  });
  await mkdir(section);
  await mkdir(join(root, '04_审计与恢复'));
  assert.equal((await withCaseLock(root, broker => commitReplace(broker, request(root, 'old-ciphertext')))).kind, 'committed');
  const externalFile = join(outside, 'mapping.json');
  await writeFile(externalFile, 'external-sentinel');
  const before = await readFile(externalFile);
  let attackCreated = false;
  NativePathBroker.prototype.inspect = async function(path, ...args) {
    const info = await originalInspect.call(this, path, ...args);
    if (path === section && !attackCreated) {
      await rename(section, `${section}.retired`);
      await symlink(outside, section, 'junction');
      attackCreated = true;
    }
    return info;
  };
  let outcome;
  try { outcome = await withCaseLock(root, broker => commitReplace(broker, request(root, 'new-ciphertext'))); }
  catch (error) { outcome = { kind: 'refused', code: error.code }; }
  assert.equal(attackCreated, true, 'the actual Windows junction must have been installed');
  assert.deepEqual(await readFile(externalFile), before, 'external bytes must remain unchanged');
  assert.equal(outcome.kind, 'refused');
  assert.ok(['PATH_LINK', 'PATH_CHANGED', 'IDEMPOTENCY_RESULT_UNAVAILABLE'].includes(outcome.code), JSON.stringify(outcome));
  // A second acquisition proves the rejected write did not retain the case lock.
  await withCaseLock(root, async () => {});
});

test('salt record rejects a valid external hard-linked record instead of adopting its content', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-mapping-salt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const section = join(root, '03_实体与映射'); await mkdir(section);
  const outside = join(root, 'external-salt.json');
  await writeFile(outside, saltRecordText(newSaltRecord()));
  await link(outside, join(section, 'vault-passphrase.json'));
  const before = await readFile(outside);
  assert.equal((await readSaltRecord(root)).kind, 'refused');
  assert.deepEqual(await readFile(outside), before);
});

test('salt creation refuses a real directory junction before emitting any external temporary bytes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-mapping-salt-create-'));
  const section = join(root, '03_实体与映射'); const outside = join(root, 'outside');
  await mkdir(section); await mkdir(outside);
  const realAtomicWrite = NativePathBroker.prototype.atomicWrite;
  t.after(async () => { NativePathBroker.prototype.atomicWrite = realAtomicWrite; await rm(root, { recursive: true, force: true }); });
  let attackCreated = false;
  NativePathBroker.prototype.atomicWrite = async function(path, ...args) {
    if (path === join(section, 'vault-passphrase.json') && !attackCreated) {
      await rename(section, `${section}.retired`); await symlink(outside, section, 'junction'); attackCreated = true;
    }
    return realAtomicWrite.call(this, path, ...args);
  };
  await assert.rejects(ensureSaltRecord(root, { sealed: false }), { code: 'PATH_LINK' });
  assert.equal(attackCreated, true);
  assert.deepEqual(await readdir(outside), []);
});

test('native atomic mapping publication keeps normal replacement, CAS refusal, collisions and hard-link refusal', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-mapping-atomic-'));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const path = join(root, 'mapping.json'); const old = Buffer.from('old'); const next = Buffer.from('next');
  await broker.atomicWrite(path, old, { mode: 'create' });
  const before = await broker.inspect(path);
  const check = { mode: 'replace', identity: before.identity, expectedBytes: old.length, expectedSha256: sha(old) };
  await assert.rejects(broker.atomicWrite(path, next, { ...check, expectedSha256: sha('wrong') }), { code: 'PATH_CHANGED' });
  assert.deepEqual(await readFile(path), old);
  await broker.atomicWrite(path, next, check);
  assert.deepEqual(await readFile(path), next);
  await assert.rejects(broker.atomicWrite(path, old, { mode: 'create' }), { code: 'PATH_COLLISION' });
  assert.deepEqual(await readFile(path), next);
  const identity = (await broker.inspect(path)).identity;
  const outside = join(root, 'external.txt'); await writeFile(outside, 'outside');
  await rename(path, `${path}.retired`); await link(outside, path);
  await assert.rejects(broker.atomicWrite(path, old, { mode: 'replace', identity, expectedBytes: next.length, expectedSha256: sha(next) }), { code: 'PATH_LINK' });
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  assert.equal((await readdir(root)).some(name => name.endsWith('.tmp')), false);
});

test('native validation failure after CREATE_NEW removes its own unpromoted temporary file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-mapping-create-failure-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const code = await readFile('desktop/native/PathBroker.cs', 'utf8');
  const marker = 'FileInfo info; if (!GetFileInformationByHandle(handle, out info)) NativeFailure();';
  assert.equal(code.split(marker).length, 2, 'the actual handle validation seam must be unique');
  // Only the validation return is failed; CREATE_NEW, writer and cleanup remain
  // the real native implementation compiled from the current product source.
  const source = join(root, 'PathBroker.cs'); const executable = join(root, 'PathBroker.exe');
  await writeFile(source, code.replace(marker,
    'if (expected.Contains("\\\\.wb05-")) Fail("PATH_CHANGED"); ' + marker));
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const built = spawnSync(compiler, ['/nologo', '/codepage:65001', '/target:exe', '/platform:x64',
    '/reference:System.Web.Extensions.dll', `/out:${executable}`, source,
    join(process.cwd(), 'desktop/native/GenerationLeases.cs'),
    join(process.cwd(), 'desktop/native/PublicationGeneration.cs')], { encoding: 'utf8', windowsHide: true });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const output = spawnSync(executable, [], { input: JSON.stringify({ id: randomUUID(),
    op: 'atomic-write', path: join(root, 'mapping.json'), access: 'create', data: Buffer.from('synthetic').toString('base64') }) + '\n',
    encoding: 'utf8', windowsHide: true, timeout: 10000 });
  assert.equal(output.status, 0, output.stderr);
  assert.equal(JSON.parse(output.stdout).code, 'PATH_CHANGED');
  assert.equal((await readdir(root)).some(name => name.endsWith('.tmp')), false,
    'a failed validation must delete the newly-created object before closing its handle');
  await assert.rejects(readFile(join(root, 'mapping.json')), { code: 'ENOENT' });
});
