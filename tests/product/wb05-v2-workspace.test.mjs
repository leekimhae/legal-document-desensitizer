import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, rename, cp, symlink } from 'node:fs/promises';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { WorkspaceStore, configurationManifestSchema } from '../../desktop/electron/workspace/workspace-store.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { CaseGenerationStore } from '../../desktop/electron/case/generation-store.ts';
import { buildContainer, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { canonicalBytes, formatBytes } from '../../desktop/shared/activation-contract.ts';
import { isPublishRootName, localPublishMinute } from '../../desktop/shared/publish-root.ts';
import { workspaceSummarySchema } from '../../desktop/shared/workspace-contract.ts';
import { activatedPublicationV2Fixture } from './fixtures/activated-publication-v2-fixture.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const api = () => import('../../desktop/electron/workspace/v2-workspace.ts');
const moduleUrl = pathToFileURL(join(process.cwd(), 'desktop/electron/workspace/workspace-store.ts')).href;
async function fixture(t, checkpoint) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-v2-workspace-'));
  t.after(async () => {
    const part = relative(tmpdir(), root);
    assert.ok(!isAbsolute(part) && part.startsWith('wb05-v2-workspace-') && !part.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  const internal = join(root, 'internal'), parent = join(root, 'publish'); await mkdir(internal); await mkdir(parent);
  return { root, internal, parent, store: new WorkspaceStore(internal, '0.1.0', { checkpoint }) };
}
async function initialManifest(internal, id) {
  return JSON.parse(await readFile(join(internal, id, '00_任务配置/versions/00000001.json')));
}

test('publication names use a single bounded leaf and the local calendar minute', () => {
  assert.equal(localPublishMinute(new Date(2025, 0, 2, 0, 1, 59)), '2025-01-02_00-01');
  const schema = workspaceSummarySchema.shape.publishRootName;
  for (const name of ['2026-11-29_23-06', '2000-02-29_23-59', '0004-02-29_00-00',
    '2024-02-29', '2026-11-29', '02_Agent脱敏材料', '02_aGeNt脱敏材料']) {
    assert.equal(isPublishRootName(name), true, name);
    assert.equal(schema.safeParse(name).success, true, name);
  }
  for (const name of ['2026-1-2', ' 2026-11-29', '/2026-11-29', 'C:\\cases\\2026-11-29', '2026-11-29/versions',
    '../02_Agent脱敏材料', '2026-11-29\n', '2026-02-29_00-00', '1900-02-29', '0000-01-01', '2026-00-01',
    '2026-13-01', '2026-11-00', '2026-11-31', '2026-11-29_24-00', '2026-11-29_23-60', '2026-11-29_23:06',
    '2026-11-29_9-06', '2026-11-29_23-6', '2026-11-29_23-06-01']) {
    assert.equal(isPublishRootName(name), false, name);
    assert.equal(schema.safeParse(name).success, false, name);
  }
});

test('ordinary date parents are selectable while actual publication ancestors are reserved', async t => {
  const f = await fixture(t), outer = join(f.parent, '2026-03-04');
  await mkdir(outer);
  const created = await f.store.createV2(outer, '普通日期父目录');
  const { publishRoot } = await f.store.storageContext(created.workspaceId);
  assert.equal(publishRoot, join(outer, created.publishRootName));
  for (const parent of [publishRoot, join(publishRoot, 'versions')]) {
    await assert.rejects(f.store.createV2(parent, 'nested V2'), { code: 'WORKSPACE_INVALID' });
    await assert.rejects(f.store.create(parent, 'nested V1'), { code: 'WORKSPACE_INVALID' });
  }
  const legacy = join(f.parent, '02_AGeNt脱敏材料', 'output');
  const marked = join(f.parent, 'renamed'), descendant = join(marked, 'subdir');
  await mkdir(legacy, { recursive: true }); await mkdir(descendant, { recursive: true });
  await writeFile(join(marked, 'publication-format.v2.json'), 'damaged marker');
  for (const parent of [legacy, descendant])
    await assert.rejects(f.store.createV2(parent, 'nested'), { code: 'WORKSPACE_INVALID' });
});

for (const historicalName of ['02_Agent脱敏材料', '2026-11-29']) {
  test(`a historical V2 creation journal retains ${historicalName} on recovery and reopen`, async t => {
    const f = await fixture(t, async point => { if (point === 'v2:intent') throw Error('stop before binding'); });
    await assert.rejects(f.store.createV2(f.parent, '历史 V2'), /stop before binding/);
    const [journal] = await readdir(f.internal), path = join(f.internal, journal, 'intent.json');
    const intent = JSON.parse(await readFile(path));
    intent.publishRoot = join(f.parent, historicalName);
    await writeFile(path, canonicalBytes(intent));
    const reopened = new WorkspaceStore(f.internal, '0.1.0');
    assert.deepEqual(await reopened.registeredPublishRoots(), [intent.publishRoot], 'reserve the target of an incomplete creation');
    assert.equal((await reopened.recover()).recovered, 1);
    assert.equal((await reopened.open(intent.workspaceId)).publishRootName, historicalName);
    assert.equal((await reopened.storageContext(intent.workspaceId)).publishRoot, intent.publishRoot);
    assert.deepEqual(await reopened.registeredPublishRoots(), [intent.publishRoot]);
    // A second workspace can coexist in the same parent using the new name.
    const second = await reopened.createV2(f.parent, '日期 V2');
    assert.deepEqual(new Set(await readdir(f.parent)), new Set([historicalName, second.publishRootName]));
  });
}

test('restore exclusions refuse conflicting V2 origin records or a different sealed manifest', async t => {
  const f = await fixture(t), created = await f.store.createV2(f.parent, 'bound exclusion');
  const journal = join(f.internal, `.v2-creation-${created.workspaceId}`);
  const intent = JSON.parse(await readFile(join(journal, 'intent.json')));
  intent.publishRoot = join(f.parent, '2025-02-18');
  let previous = canonicalBytes(intent);
  await writeFile(join(journal, 'intent.json'), previous);
  for (const name of ['root.json', 'publication.json', 'complete.json']) {
    const path = join(journal, name), link = JSON.parse(await readFile(path));
    link.predecessorDigest = sha(previous);
    previous = canonicalBytes(link);
    await writeFile(path, previous);
    // Even if every predecessor digest is recomputed, the immutable first
    // manifest still names the original root.
    await assert.rejects(f.store.registeredPublishRoots(), { code: 'WORKSPACE_INVALID' });
  }
});

test('WB05 explicit Main v2 registration creates separate bound roots and supports immutable case storage', async t => {
  assert.equal(typeof WorkspaceStore.prototype.createV2, 'function');
  const f = await fixture(t), created = await f.store.createV2(f.parent, '合成 v2');
  assert.deepEqual(Object.keys(created).sort(), ['caseLabel', 'publication', 'publishRootName', 'revision', 'storageFormat', 'workspaceId']);
  const context = await f.store.storageContext(created.workspaceId), manifest = await initialManifest(f.internal, created.workspaceId);
  assert.equal(created.publishRootName, localPublishMinute(new Date(manifest.createdAt)));
  assert.equal(context.publishRoot, join(f.parent, created.publishRootName));
  assert.equal(manifest.schemaVersion, 2); assert.equal(manifest.dataVersion, 2); assert.equal(manifest.layoutVersion, 2);
  assert.equal(configurationManifestSchema.safeParse(manifest).success, false, 'the old app rejects this manifest');
  assert.notEqual(context.case.epochId, context.publication.epochId);
  for (const [root, name, bound] of [[context.caseRoot, 'storage-format.v2.json', context.case],
    [context.publishRoot, 'publication-format.v2.json', context.publication]]) {
    const bytes = await readFile(join(root, name)); assert.equal(sha(bytes), bound.formatSha256);
    const format = JSON.parse(bytes); assert.equal(format.workspaceId, created.workspaceId); assert.equal(format.epochId, bound.epochId);
  }
  assert.deepEqual((await readdir(context.publishRoot)).sort(), ['activation-v2', 'publication-format.v2.json', 'versions']);
  assert.equal((await readdir(context.caseRoot)).includes('mapping.json'), false);
  const broker = new NativePathBroker();
  try {
    const store = await CaseGenerationStore.open(broker, context.caseRoot, created.workspaceId,
      context.case.rootIdentity, context.case.formatSha256);
    const head = await store.resolveHead('mapping'), digest = sha('synthetic');
    const bytes = containerBytes(buildContainer({ action: 'vault.seal', operationId: randomUUID(), requestDigest: digest,
      inputDigest: digest, preStateDigest: null, resultPayload: { accepted: true }, stableDigest: digest,
      payload: { ciphertext: 'synthetic-only' } }));
    await store.commitContainerGeneration(head.leaseId, bytes, { tokenDigest: digest });
    const current = await store.resolveHead('mapping'); assert.deepEqual(current.bytes, bytes); await store.releaseHead(current.leaseId);
  } finally { await broker.close(); }
  const fresh = new WorkspaceStore(f.internal, '0.1.0');
  assert.deepEqual(await fresh.open(created.workspaceId), created);
  assert.equal((await fresh.recover()).recovered, 0, 'completed roots must not be initialized again');
  assert.deepEqual(await fresh.storageContext(created.workspaceId), context);
});

test('WB05 v2 format replacement and changed root identities refuse without adopting a new epoch', async t => {
  const f = await fixture(t), created = await f.store.createV2(f.parent, 'binding');
  const context = await f.store.storageContext(created.workspaceId);
  for (const [root, name] of [[context.caseRoot, 'storage-format.v2.json'], [context.publishRoot, 'publication-format.v2.json']]) {
    const path = join(root, name), original = await readFile(path), format = JSON.parse(original); format.epochId = randomUUID();
    await writeFile(path, formatBytes(format));
    await assert.rejects(f.store.open(created.workspaceId), { code: 'WORKSPACE_INVALID' });
    await writeFile(path, original);
  }
  await rename(context.caseRoot, context.caseRoot + '-original');
  await cp(context.caseRoot + '-original', context.caseRoot, { recursive: true });
  await assert.rejects(f.store.open(created.workspaceId), { code: 'WORKSPACE_INVALID' });
});

test('a v2 workspace can reopen and obtain restore context with WorkBuddy output present', async t => {
  const f = await activatedPublicationV2Fixture(t);
  const workspaceId = f.context.workspaceId;
  const before = await f.store.businessContext(workspaceId);
  const original = await f.store.open(workspaceId);
  const output = join(before.publishRoot, 'output'), workbuddy = join(before.publishRoot, '.workbuddy');
  await mkdir(output);
  await mkdir(workbuddy);
  await writeFile(join(output, 'draft.md'), 'synthetic output');
  await writeFile(join(workbuddy, 'session.json'), '{}');

  const fresh = new WorkspaceStore(dirname(before.caseRoot), '0.1.0');
  assert.deepEqual(await fresh.businessContext(workspaceId), before);
  assert.deepEqual(await fresh.open(workspaceId), original);
  const head = await f.publication.resolveHead();
  try {
    assert.deepEqual(head.manifest, f.manifest);
    assert.equal(sha(await f.publication.read(head.leaseId, f.documentPath)),
      f.manifest.entries.find(entry => entry.path === f.documentPath).digest);
    for (const path of ['output/draft.md', '.workbuddy/session.json'])
      await assert.rejects(f.publication.read(head.leaseId, path), { code: 'OBJECT_INCOMPLETE' });
  } finally { await f.publication.releaseHead(head.leaseId); }
  assert.equal(await readFile(join(output, 'draft.md'), 'utf8'), 'synthetic output');
  assert.equal(await readFile(join(workbuddy, 'session.json'), 'utf8'), '{}');
});

test('a v2 workspace refuses unexpected root entries, files and junctions posing as WorkBuddy directories', async t => {
  const f = await fixture(t), created = await f.store.createV2(f.parent, 'synthetic');
  const { publishRoot } = await f.store.businessContext(created.workspaceId);
  const outside = join(f.root, 'outside');
  await mkdir(outside);
  const read = () => f.store.businessContext(created.workspaceId);
  const unexpected = join(publishRoot, 'unexpected');
  await mkdir(unexpected);
  await assert.rejects(read, { code: 'WORKSPACE_INVALID' });
  await rm(unexpected, { recursive: true });
  for (const name of ['output', '.workbuddy']) {
    const path = join(publishRoot, name);
    await writeFile(path, 'synthetic');
    await assert.rejects(read, { code: 'WORKSPACE_INVALID' });
    await rm(path);
    await symlink(outside, path, 'junction');
    await assert.rejects(read, { code: 'WORKSPACE_INVALID' });
    await rm(path);
  }
});

test('WB05 strict v2 registration rejects mixed versions and unknown fields', async t => {
  const f = await fixture(t), created = await f.store.createV2(f.parent, 'schema');
  const { v2ManifestSchema } = await api(), manifest = await initialManifest(f.internal, created.workspaceId);
  assert.equal(v2ManifestSchema.safeParse(manifest).success, true);
  for (const patch of [{ dataVersion: 1 }, { layoutVersion: 1 }, { schemaVersion: 3 }, { extra: true },
    { storage: { ...manifest.storage, extra: true } },
    { storage: { ...manifest.storage, case: { ...manifest.storage.case, epochId: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA' } } }])
    assert.equal(v2ManifestSchema.safeParse({ ...manifest, ...patch }).success, false);
});

test('WB05 configuration changes preserve initial storage registration and recover interruption', async t => {
  let stop = false;
  const f = await fixture(t, async point => { if (stop && point === 'configuration:version') throw Error('configuration stop'); });
  const created = await f.store.createV2(f.parent, 'before'), before = await f.store.storageContext(created.workspaceId);
  stop = true;
  await assert.rejects(f.store.saveConfiguration(created.workspaceId, 1, 'unfinished'), /configuration stop/);
  const fresh = new WorkspaceStore(f.internal, '0.1.0');
  assert.equal((await fresh.open(created.workspaceId)).caseLabel, 'before');
  const after = await fresh.saveConfiguration(created.workspaceId, 1, 'after'); assert.equal(after.revision, 2);
  assert.deepEqual(await fresh.storageContext(created.workspaceId), before);
  const config = join(before.caseRoot, '00_任务配置'), path = join(config, 'versions/00000002.json');
  const manifest = JSON.parse(await readFile(path)); manifest.storage.case.formatSha256 = sha('replacement');
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n'); await writeFile(path, bytes);
  await writeFile(join(config, 'current.json'), JSON.stringify({ schemaVersion: 1, workspaceId: created.workspaceId,
    revision: 2, manifestSha256: sha(bytes) }));
  await assert.rejects(fresh.open(created.workspaceId), { code: 'WORKSPACE_INVALID' });
});

test('WB05 default v1 creation remains separate and old contexts refuse v2 until business wiring is ready', async t => {
  const f = await fixture(t), legacy = await f.store.create(f.parent, 'old');
  const original = await initialManifest(f.internal, legacy.workspaceId);
  const oldPath = join(f.internal, legacy.workspaceId, '00_任务配置/versions/00000001.json'), oldBytes = await readFile(oldPath);
  const nextParent = join(f.root, 'next'); await mkdir(nextParent);
  const v2 = await f.store.createV2(nextParent, 'new');
  assert.equal(original.dataVersion, 1); assert.deepEqual(await f.store.open(legacy.workspaceId), legacy);
  assert.deepEqual(await readFile(oldPath), oldBytes);
  assert.ok((await f.store.importContext(legacy.workspaceId)).caseRoot);
  await assert.rejects(f.store.importContext(v2.workspaceId), { code: 'WORKSPACE_VERSION' });
  await assert.rejects(f.store.publicationBinding(v2.workspaceId), { code: 'WORKSPACE_VERSION' });
  await assert.rejects(f.store.storageContext(legacy.workspaceId), { code: 'WORKSPACE_VERSION' });
});

test('WB05 v2 creation collision never changes existing publication or creates registration', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 23, 6, 59) });
  const f = await fixture(t), publish = join(f.parent, '2026-11-29_23-06'); await mkdir(publish);
  const path = join(publish, 'sentinel'); await writeFile(path, 'existing bytes');
  await assert.rejects(f.store.createV2(f.parent, 'collision'), { code: 'WORKSPACE_COLLISION' });
  assert.equal(await readFile(path, 'utf8'), 'existing bytes'); assert.deepEqual(await readdir(f.internal), []);
  t.mock.timers.tick(1000);
  const next = await f.store.createV2(f.parent, 'next minute');
  assert.equal(next.publishRootName, '2026-11-29_23-07');
  assert.equal(await readFile(path, 'utf8'), 'existing bytes');
});

test('WB05 damaged completed registration cannot block opening or creating unrelated workspaces', async t => {
  const f = await fixture(t), legacy = await f.store.create(f.parent, 'healthy-v1');
  const v2Parent = join(f.root, 'v2'); await mkdir(v2Parent);
  const v2 = await f.store.createV2(v2Parent, 'healthy-v2');
  const damagedParent = join(f.root, 'damaged'); await mkdir(damagedParent);
  const damaged = await f.store.createV2(damagedParent, 'damaged');
  const originalFormat = await readFile(join(damagedParent, damaged.publishRootName, 'publication-format.v2.json'));
  const originalManifest = await readFile(join(f.internal, damaged.workspaceId, '00_任务配置/versions/00000001.json'));
  await rename(damagedParent, damagedParent + '-moved');
  const fresh = new WorkspaceStore(f.internal, '0.1.0');
  assert.deepEqual(await fresh.open(legacy.workspaceId), legacy);
  assert.deepEqual(await fresh.open(v2.workspaceId), v2);
  await assert.rejects(fresh.open(damaged.workspaceId));
  assert.deepEqual(new Set(await fresh.registeredPublishRoots()), new Set([
    join(f.parent, legacy.publishRootName), join(v2Parent, v2.publishRootName), join(damagedParent, damaged.publishRootName),
  ]), 'restore must protect even a detached publication');
  for (const [name, method] of [['another-v1', 'create'], ['another-v2', 'createV2']]) {
    const parent = join(f.root, name); await mkdir(parent);
    assert.equal((await fresh[method](parent, name)).revision, 1);
  }
  assert.equal((await fresh.recover()).recovered, 0, 'no incomplete creation is left to recover');
  assert.deepEqual(await readdir(damagedParent + '-moved'), [damaged.publishRootName]);
  assert.deepEqual(await readFile(join(damagedParent + '-moved', damaged.publishRootName, 'publication-format.v2.json')), originalFormat);
  assert.deepEqual(await readFile(join(f.internal, damaged.workspaceId, '00_任务配置/versions/00000001.json')), originalManifest);
});

test('WB05 creation crash before root identity is durable refuses unknown root without cleanup', async t => {
  const f = await fixture(t, async point => { if (point === 'v2:root-created') throw Error('unbound root stop'); });
  await assert.rejects(f.store.createV2(f.parent, 'gap'), /unbound root stop/);
  const id = (await readdir(f.internal)).find(name => /^[0-9a-f-]{36}$/.test(name)); assert.ok(id);
  const path = join(f.internal, id, 'unknown-sentinel'); await writeFile(path, 'must not adopt or delete');
  await assert.rejects(new WorkspaceStore(f.internal, '0.1.0').recover(), { code: 'WORKSPACE_RECOVERY' });
  assert.equal(await readFile(path, 'utf8'), 'must not adopt or delete'); assert.deepEqual(await readdir(f.parent), []);
});

test('WB05 a real publication-parent junction during recovery cannot receive initialization bytes', async t => {
  let established = false;
  const f = await fixture(t, async point => {
    if (point !== 'v2:root-bound' || established) return;
    await rename(f.parent, f.parent + '-original'); await symlink(join(f.root, 'outside'), f.parent, 'junction'); established = true;
  });
  const outside = join(f.root, 'outside'); await mkdir(outside); await writeFile(join(outside, 'sentinel'), 'external bytes');
  await assert.rejects(f.store.createV2(f.parent, 'junction'));
  assert.equal(established, true); assert.deepEqual(await readdir(outside), ['sentinel']);
  assert.equal(await readFile(join(outside, 'sentinel'), 'utf8'), 'external bytes');
});

for (const point of ['v2:intent', 'v2:root-bound', 'v2:publication-bound', 'v2:registration']) {
  test(`WB05 real process stop and fresh-process v2 creation recovery: ${point}`, { timeout: 30000 }, async t => {
    const f = await fixture(t);
    const code = `import {WorkspaceStore} from ${JSON.stringify(moduleUrl)};const store=new WorkspaceStore(${JSON.stringify(f.internal)},'0.1.0',{checkpoint:async point=>{if(point===${JSON.stringify(point)}){process.send({point});await new Promise(()=>{});}}});await store.createV2(${JSON.stringify(f.parent)},'process');`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const exited = once(child, 'exit'); let stderr = ''; child.stderr.on('data', bytes => { stderr += bytes; });
    t.after(async () => { if (child.exitCode === null && !child.killed) { child.kill(); await exited; } });
    const reached = await Promise.race([once(child, 'message'), exited.then(() => { throw Error(`child exited: ${stderr}`); })]);
    assert.equal(reached[0].point, point); child.kill(); await exited;
    const recoverCode = `import {WorkspaceStore} from ${JSON.stringify(moduleUrl)};const store=new WorkspaceStore(${JSON.stringify(f.internal)},'0.1.0');const a=await store.recover();const b=await store.recover();console.log(JSON.stringify({a,b}));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', recoverCode], { windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const recovery = JSON.parse(result.stdout); assert.equal(recovery.a.recovered, 1); assert.equal(recovery.b.recovered, 0);
    const id = (await readdir(f.internal)).find(name => /^[0-9a-f-]{36}$/.test(name));
    assert.equal((await f.store.open(id)).revision, 1);
    assert.equal((await f.store.storageContext(id)).workspaceId, id);
  });
}
