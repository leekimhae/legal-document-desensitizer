import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { buildContainer, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { formatBytes } from '../../desktop/shared/activation-contract.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = sha('synthetic');
const api = () => import('../../desktop/electron/case/generation-store.ts');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-generations-')), broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  return { root, broker, workspaceId: randomUUID() };
}
function material(head, action = 'vault.seal') {
  return containerBytes(buildContainer({ action, operationId: randomUUID(), requestDigest: hex,
    inputDigest: hex, preStateDigest: head.bytes === null ? null : sha(head.bytes),
    resultPayload: { accepted: true }, stableDigest: hex, payload: { ciphertext: 'synthetic' } }));
}

test('WB05 native held reads distinguish only real absence and retain inserted records', async t => {
  assert.equal(typeof NativePathBroker.prototype.tryReadHeldFile, 'function');
  const { root, broker } = await fixture(t), info = await broker.inspect(root);
  const check = { anchor: root, anchorIdentity: info.identity };
  assert.deepEqual(await broker.tryReadHeldFile(join(root, 'missing'), check), { present: false });
  await assert.rejects(broker.tryReadHeldFile(join(root, 'missing-parent', 'file'), check));
  await mkdir(join(root, 'directory'));
  await assert.rejects(broker.tryReadHeldFile(join(root, 'directory'), check), { code: 'PATH_DENIED' });
  const path = join(root, 'source'); await writeFile(path, '中\u2028"\\');
  const source = await broker.tryReadHeldFile(path, check);
  assert.equal(source.present, true); assert.equal(source.data.toString(), '中\u2028"\\');
  const target = join(root, 'record'), record = Buffer.from('{"中文":"中\u2028"}');
  const inserted = await broker.activateHeld(target, record, { ...check, leases: [source.file.leaseId] });
  assert.equal(typeof inserted.leaseId, 'string');
  await assert.rejects(writeFile(target, 'changed'));
  assert.deepEqual(await readFile(target), record, 'C# preserves canonical UTF-8 bytes without re-encoding');
  await broker.releaseHeld(inserted.leaseId); await broker.releaseHeld(source.file.leaseId);
  await writeFile(target, 'after-release');
  await symlink(join(root, 'directory'), join(root, 'junction'), 'junction');
  await assert.rejects(broker.tryReadHeldFile(join(root, 'junction', 'absent'), check), { code: 'PATH_LINK' });
});

test('WB05 store initializes only empty roots and commits immutable consecutive generations', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const first = await store.resolveHead('mapping'); assert.equal(first.sequence, 0); assert.equal(first.bytes, null);
  const bytes1 = material(first), result1 = await store.commitContainerGeneration(first.leaseId, bytes1, { tokenDigest: hex });
  const second = await store.resolveHead('mapping'); assert.equal(second.sequence, 1); assert.deepEqual(second.bytes, bytes1);
  const bytes2 = material(second), result2 = await store.commitContainerGeneration(second.leaseId, bytes2, { tokenDigest: hex });
  const current = await store.resolveHead('mapping'); assert.equal(current.sequence, 2); assert.deepEqual(current.bytes, bytes2);
  assert.notEqual(result1.headDigest, result2.headDigest);
  assert.deepEqual(await readFile(result1.objectPath), bytes1, 'old generation remains byte-identical');
  await store.releaseHead(current.leaseId);
  await assert.rejects(CaseGenerationStore.createEmpty(broker, root, workspaceId), { code: 'FORMAT_UNSUPPORTED' });
  assert.equal((await readdir(root)).includes('mapping.json'), false);
});

test('WB05 two stores from one head produce exactly one successor and do not rebase automatically', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const firstStore = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const other = new NativePathBroker(); t.after(() => other.close());
  const secondStore = await CaseGenerationStore.open(other, root, workspaceId, (await broker.inspect(root)).identity, firstStore.formatSha256);
  const first = await firstStore.resolveHead('mapping'), second = await secondStore.resolveHead('mapping');
  const results = await Promise.allSettled([
    firstStore.commitContainerGeneration(first.leaseId, material(first), { tokenDigest: hex }),
    secondStore.commitContainerGeneration(second.leaseId, material(second), { tokenDigest: hex }),
  ]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.find(x => x.status === 'rejected').reason.code, 'STATE_CONFLICT');
  const head = await firstStore.resolveHead('mapping'); assert.equal(head.sequence, 1);
  await firstStore.releaseHead(head.leaseId); await other.close();
  assert.equal((await readdir(join(root, '04_审计与恢复/state-v2/mapping/objects'))).length, 1,
    'the losing operation must remove only its own unactivated object');
});

test('WB05 a head lease is consumed once before any asynchronous preparation', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const head = await store.resolveHead('mapping'), bytes = material(head);
  const originalMkdir = broker.mkdir.bind(broker);
  let unblock, enter;
  const gate = new Promise(resolve => { unblock = resolve; });
  const entered = new Promise(resolve => { enter = resolve; });
  let calls = 0;
  broker.mkdir = async (...args) => {
    if (++calls === 1) { enter(); await gate; }
    return originalMkdir(...args);
  };
  const first = store.commitContainerGeneration(head.leaseId, bytes, { tokenDigest: hex });
  await entered;
  let duplicate;
  try {
    duplicate = await store.commitContainerGeneration(head.leaseId, bytes, { tokenDigest: hex })
      .then(value => ({ value }), error => ({ error }));
    // A caller cannot release the protection already claimed by a commit.
    await store.releaseHead(head.leaseId);
  } finally { unblock(); }
  const firstOutcome = await first.then(value => ({ value }), error => ({ error }));
  assert.equal(duplicate.error?.code, 'STATE_CONFLICT');
  assert.ok(firstOutcome.value, firstOutcome.error?.code);
  assert.equal(calls, 1);
  const current = await store.resolveHead('mapping'); assert.equal(current.sequence, 1);
  await store.releaseHead(current.leaseId);
  await writeFile(firstOutcome.value.objectPath, 'released after commit');
});

test('WB05 failed second native read releases its unpublished lease while the session stays alive', async t => {
  const { root, broker } = await fixture(t);
  const scratch = join(root, 'compiler'); await mkdir(scratch);
  const source = join(scratch, 'GenerationLeases.cs'), executable = join(scratch, 'ReadFault.exe');
  const original = await readFile('desktop/native/GenerationLeases.cs', 'utf8');
  const marker = 'static byte[] ReadHeldBytes(PathLease lease, int length) {';
  assert.equal(original.split(marker).length, 2);
  // Compile a test-only variant; installed source/binary have no fault switch.
  await writeFile(source, original.replace(marker,
    `${marker}\n        if (lease.Path.EndsWith("read-fault",StringComparison.Ordinal)) Fail("PATH_CHANGED");`));
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const built = spawnSync(compiler, ['/nologo', '/codepage:65001', '/target:exe', '/platform:x64',
    '/reference:System.Web.Extensions.dll', `/out:${executable}`,
    join(process.cwd(), 'desktop/native/PathBroker.cs'), source,
    join(process.cwd(), 'desktop/native/PublicationGeneration.cs')], { encoding: 'utf8', windowsHide: true });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const path = join(root, 'read-fault'); await writeFile(path, 'synthetic');
  const identity = (await broker.inspect(root)).identity;
  const child = spawn(executable, [], { stdio: 'pipe', windowsHide: true });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  const reply = once(lines, 'line');
  try {
    child.stdin.write(JSON.stringify({ id: randomUUID(), op: 'read-held-file', path,
      anchor: root, anchorIdentity: identity }) + '\n');
    const response = JSON.parse((await reply)[0]);
    assert.equal(response.ok, false); assert.equal(response.code, 'PATH_CHANGED');
    await writeFile(path, 'released even though native session remains alive');
  } finally {
    child.stdin.end(); await exit; lines.close();
  }
});

test('WB05 damaged successor and missing current object refuse instead of falling back', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const head = await store.resolveHead('mapping');
  const result = await store.commitContainerGeneration(head.leaseId, material(head), { tokenDigest: hex });
  const marker = await readFile(result.activationPath);
  await writeFile(result.activationPath, '{broken');
  await assert.rejects(store.resolveHead('mapping'), { code: 'ACTIVATION_INVALID' });
  await writeFile(result.activationPath, marker);
  await rm(result.objectPath);
  await assert.rejects(store.resolveHead('mapping'), { code: 'OBJECT_INCOMPLETE' });
  await writeFile(result.activationPath, 'handles-were-released');
});

test('WB05 object digest and container action/precondition bindings cannot be bypassed', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  let head = await store.resolveHead('mapping');
  await assert.rejects(store.commitContainerGeneration(head.leaseId, material(head, 'policy.set'), { tokenDigest: hex }), { code: 'ACTIVATION_INVALID' });
  head = await store.resolveHead('mapping');
  const bytes = material(head), result = await store.commitContainerGeneration(head.leaseId, bytes, { tokenDigest: hex });
  head = await store.resolveHead('mapping');
  await assert.rejects(writeFile(result.objectPath, 'changed'), error => ['EPERM','EACCES','EBUSY'].includes(error.code));
  const stale = material({ bytes: null });
  await assert.rejects(store.commitContainerGeneration(head.leaseId, stale, { tokenDigest: hex }), { code: 'STATE_CONFLICT' });
  await writeFile(result.objectPath, 'changed-after-release');
  await assert.rejects(store.resolveHead('mapping'), { code: 'OBJECT_INCOMPLETE' });
});

test('WB05 unresolved v1 roots refuse without changing legacy bytes', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  await writeFile(join(root, 'legacy-mapping.json'), 'leave-me');
  await assert.rejects(CaseGenerationStore.createEmpty(broker, root, workspaceId), { code: 'FORMAT_UNSUPPORTED' });
  const store = await CaseGenerationStore.open(broker, root, workspaceId, (await broker.inspect(root)).identity, hex);
  await assert.rejects(store.resolveHead('mapping'), { code: 'FORMAT_UNSUPPORTED' });
  assert.equal(await readFile(join(root, 'legacy-mapping.json'), 'utf8'), 'leave-me');
});

test('WB05 format registration binds workspace and epoch even if a replacement is canonical', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const rootIdentity = (await broker.inspect(root)).identity;
  const wrongWorkspace = await CaseGenerationStore.open(broker, root, randomUUID(), rootIdentity, store.formatSha256);
  await assert.rejects(wrongWorkspace.resolveHead('mapping'), { code: 'FORMAT_UNSUPPORTED' });
  const path = join(root, 'storage-format.v2.json'), original = await readFile(path);
  const document = JSON.parse(original); document.epochId = randomUUID();
  await writeFile(path, formatBytes(document));
  await assert.rejects(store.resolveHead('mapping'), { code: 'FORMAT_UNSUPPORTED' });
  await writeFile(path, original);
  const head = await store.resolveHead('mapping'); assert.equal(head.sequence, 0);
  await store.releaseHead(head.leaseId);
});

test('WB05 Main rejects mismatched Native data and digest instead of accepting a false empty chain', async t => {
  const { root, broker, workspaceId } = await fixture(t); const { CaseGenerationStore } = await api();
  const store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const original = broker.tryReadHeldFile.bind(broker);
  broker.tryReadHeldFile = async (path, check) => {
    const result = await original(path, check);
    if (result.present && path.endsWith('storage-format.v2.json')) {
      const document = JSON.parse(result.data); document.epochId = randomUUID();
      result.data = Buffer.from(formatBytes(document));
    }
    return result;
  };
  await assert.rejects(store.resolveHead('mapping'), { code: 'FORMAT_UNSUPPORTED' });
  await writeFile(join(root, 'storage-format.v2.json'), 'all failed-read handles released');
});
