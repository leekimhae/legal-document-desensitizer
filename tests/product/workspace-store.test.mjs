import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

const moduleUrl = new URL('../../desktop/electron/workspace/workspace-store.ts', import.meta.url);
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 't021-合成-'));
  t.after(async () => {
    const child = relative(resolve(tmpdir()), resolve(root));
    assert.ok(!isAbsolute(child) && child.startsWith('t021-合成-') && !child.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  const { WorkspaceStore } = await import(moduleUrl);
  const internal = join(root, '内部'); const parent = join(root, '成果');
  await mkdir(internal); await mkdir(parent);
  return { root, internal, parent, store: new WorkspaceStore(internal, '0.1.0') };
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('creates the fixed separate trees, hashed manifest and honest empty publication; reopening uses disk', async (t) => {
  const { store, internal, parent } = await fixture(t);
  const result = await store.create(parent, '合成案件 A');
  assert.match(result.workspaceId, /^[0-9a-f-]{36}$/);
  assert.equal(result.revision, 1);
  assert.equal(result.publication, 'unpublished');
  assert.equal(result.publishRootName, '02_Agent脱敏材料');
  assert.doesNotMatch(JSON.stringify(result), /内部|成果|"publishRoot"/);
  const root = join(internal, result.workspaceId);
  assert.deepEqual((await readdir(root)).sort(), ['00_任务配置', '01_原始材料', '02_解析中间产物', '03_实体与映射', '04_审计与恢复', '05_发布暂存']);
  const publish = join(parent, '02_Agent脱敏材料');
  assert.deepEqual((await readdir(publish)).sort(), ['current.json', 'versions']);
  assert.deepEqual(await readdir(join(publish, 'versions')), []);
  assert.deepEqual(JSON.parse(await readFile(join(publish, 'current.json'))), { schemaVersion: 1, releaseId: null, manifestSha256: null });
  const pointer = JSON.parse(await readFile(join(root, '00_任务配置/current.json')));
  const bytes = await readFile(join(root, '00_任务配置/versions/00000001.json'));
  assert.equal(pointer.manifestSha256, digest(bytes));
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.dataVersion, 1); assert.equal(manifest.layoutVersion, 1); assert.equal(manifest.appVersion, '0.1.0');
  const { WorkspaceStore } = await import(moduleUrl);
  assert.deepEqual(await new WorkspaceStore(internal, '0.1.0').open(result.workspaceId), result);
});

test('a case the publisher has published into can still be opened', async (t) => {
  const { store, parent } = await fixture(t);
  const a = await store.create(parent, 'A');
  const publish = join(parent, '02_Agent脱敏材料');
  // What the publish layer leaves behind: a version directory, the note at the
  // root, and a pointer naming that version with the digest of its manifest.  The
  // application writes none of this, and it has to be able to *read* it - a read
  // that insisted on a pristine folder would make every case that gets published
  // unopenable, and the folder is the publisher's target rather than this layer's.
  const releaseId = '11111111-2222-4333-8444-555555555555';
  const version = join(publish, 'versions', releaseId);
  await mkdir(join(version, 'documents'), { recursive: true });
  await writeFile(join(version, 'documents/x.md'), '# 合成材料\n');
  await writeFile(join(version, 'manifest.json'), '{}\n');
  await writeFile(join(publish, 'AGENTS.md'), '# 这份目录\n');
  await writeFile(join(publish, 'current.json'),
    JSON.stringify({ schemaVersion: 1, releaseId, manifestSha256: digest('synthetic manifest') }));
  assert.equal((await store.open(a.workspaceId)).caseLabel, 'A');
  // …and it is still a folder this layer refuses to be surprised by: a name the
  // publish layer does not write is not made acceptable by having published.
  await writeFile(join(publish, 'secret.txt'), 'synthetic');
  await assert.rejects(store.open(a.workspaceId));
});

test('separate cases never reuse IDs or directories; existing publish root is untouched', async (t) => {
  const { store, parent, root, internal } = await fixture(t);
  const a = await store.create(parent, 'A');
  const before = await readFile(join(parent, '02_Agent脱敏材料/current.json'));
  await assert.rejects(store.create(parent, 'B'), { code: 'WORKSPACE_COLLISION' });
  assert.deepEqual(await readdir(internal), [a.workspaceId]);
  assert.deepEqual(await readFile(join(parent, '02_Agent脱敏材料/current.json')), before);
  const second = join(root, '第二案'); await mkdir(second);
  const b = await store.create(second, 'B'); assert.notEqual(a.workspaceId, b.workspaceId);
});

test('configuration changes preserve immutable versions and reject stale concurrent saves', async (t) => {
  const { store, parent, internal } = await fixture(t);
  const a = await store.create(parent, 'A');
  const firstFile = join(internal, a.workspaceId, '00_任务配置/versions/00000001.json');
  const first = await readFile(firstFile);
  const settled = await Promise.allSettled([store.saveConfiguration(a.workspaceId, 1, 'B'), store.saveConfiguration(a.workspaceId, 1, 'C')]);
  assert.equal(settled.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await store.open(a.workspaceId)).revision, 2);
  assert.deepEqual(await readFile(firstFile), first);
  await assert.rejects(store.saveConfiguration(a.workspaceId, 1, 'D'));
  assert.equal((await store.open(a.workspaceId)).revision, 2);
});

test('corrupt manifest, future schemas, missing layout, stale locks and unknown files fail closed', async (t) => {
  for (const damage of ['hash', 'future', 'missing', 'lock', 'extra']) {
    const { store, parent, internal } = await fixture(t);
    const a = await store.create(parent, 'A'); const root = join(internal, a.workspaceId);
    if (damage === 'missing') await rm(join(root, '03_实体与映射'), { recursive: true });
    if (damage === 'lock') await mkdir(join(root, '00_任务配置/.write-lock'));
    if (damage === 'extra') await writeFile(join(parent, '02_Agent脱敏材料/secret.txt'), 'synthetic');
    if (damage === 'hash' || damage === 'future') {
      const file = join(root, '00_任务配置/versions/00000001.json');
      const value = JSON.parse(await readFile(file)); value.dataVersion = 999;
      const bytes = JSON.stringify(value); await writeFile(file, bytes);
      if (damage === 'future') {
        const pointerFile = join(root, '00_任务配置/current.json'); const pointer = JSON.parse(await readFile(pointerFile));
        pointer.manifestSha256 = digest(bytes); await writeFile(pointerFile, JSON.stringify(pointer));
      }
    }
    await assert.rejects(store.open(a.workspaceId));
  }
});

test('rejects intersecting roots, traversal IDs, junction parents and linked manifests', async (t) => {
  const { store, parent, internal, root } = await fixture(t);
  await assert.rejects(store.create(internal, 'A'));
  await assert.rejects(store.create(root, 'A'));
  await assert.rejects(store.open('../escape'));
  const alias = join(root, '链接'); await symlink(parent, alias, 'junction');
  await assert.rejects(store.create(alias, 'A'));
  const a = await store.create(parent, 'A');
  const file = join(internal, a.workspaceId, '00_任务配置/versions/00000001.json');
  await link(file, join(root, 'hardlink.json'));
  await assert.rejects(store.open(a.workspaceId));
});

test('existing future revision is never overwritten or selected by a failed commit', async (t) => {
  const { store, parent, internal } = await fixture(t);
  const a = await store.create(parent, 'A');
  const config = join(internal, a.workspaceId, '00_任务配置');
  const previous = await readFile(join(config, 'current.json'));
  await writeFile(join(config, 'versions/00000002.json'), 'uncommitted synthetic content');
  await assert.rejects(store.saveConfiguration(a.workspaceId, 1, 'B'));
  assert.deepEqual(await readFile(join(config, 'current.json')), previous);
  assert.equal(await readFile(join(config, 'versions/00000002.json'), 'utf8'), 'uncommitted synthetic content');
  assert.equal((await store.open(a.workspaceId)).caseLabel, 'A');
});

test('a second case cannot be created inside another case publication tree', async (t) => {
  const { store, parent, internal } = await fixture(t);
  const first = await store.create(parent, 'A');
  const publication = join(parent, '02_Agent脱敏材料');
  const before = await readFile(join(publication, 'current.json'));
  for (const selected of [publication, join(publication, 'versions')]) await assert.rejects(store.create(selected, 'B'));
  assert.deepEqual(await readdir(internal), [first.workspaceId]);
  assert.deepEqual(await readFile(join(publication, 'current.json')), before);
  assert.equal((await store.open(first.workspaceId)).caseLabel, 'A');
});
