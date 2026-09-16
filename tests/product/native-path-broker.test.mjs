import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, link, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

test('native path broker locks identity and rejects traversal, links and collisions', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 't023-native-')); const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const file = join(root, '中文.txt'); await writeFile(file, '合成内容');
  const info = await broker.inspect(file); assert.equal(info.directory, false);
  assert.equal((await broker.read(file, { identity: info.identity, maxBytes: 100 })).toString(), '合成内容');
  assert.equal(await broker.hash(file, { identity: info.identity, maxBytes: 100 }), createHash('sha256').update('合成内容').digest('hex'));
  for (const bad of [root + '/x/../中文.txt', file + ':ads', 'C:relative', '\\\\?\\C:\\foo', 'https://example.com/a']) await assert.rejects(broker.inspect(bad));
  const outside = join(root, 'outside'); await mkdir(outside); await writeFile(join(outside, 'x.txt'), 'outside');
  await symlink(outside, join(root, 'junction'), 'junction'); await assert.rejects(broker.inspect(join(root, 'junction/x.txt')), { code: 'PATH_LINK' });
  await link(file, join(root, 'hard.txt')); await assert.rejects(broker.inspect(file), { code: 'PATH_LINK' });
  const destination = join(root, 'output.txt'); await broker.writeNew(destination, Buffer.from('first'));
  await assert.rejects(broker.writeNew(destination, Buffer.from('second')), { code: 'PATH_COLLISION' });
  assert.equal(await readFile(destination, 'utf8'), 'first');
  const identity = (await broker.inspect(destination)).identity; await rename(destination, join(root, 'old.txt')); await writeFile(destination, 'replaced');
  await assert.rejects(broker.read(destination, { identity, maxBytes: 100 }), { code: 'PATH_CHANGED' });
});

test('native operations verify the granted root identity and bounded reads', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 't023-anchor-')); const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const anchor = join(root, 'grant'); await mkdir(anchor); const info = await broker.inspect(anchor);
  await writeFile(join(anchor, 'a.txt'), '12345');
  await assert.rejects(broker.read(join(anchor, 'a.txt'), { maxBytes: 3 }), { code: 'PATH_LIMIT' });
  await rename(anchor, join(root, 'old')); await mkdir(anchor); await writeFile(join(anchor, 'a.txt'), 'new');
  await assert.rejects(broker.read(join(anchor, 'a.txt'), { anchor, anchorIdentity: info.identity, maxBytes: 10 }), { code: 'PATH_CHANGED' });
});

test('failed ACL grants cannot revoke a pre-existing lease owned by another broker', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root=await mkdtemp(join(tmpdir(),'t023-acl-owner-'));const owner=new NativePathBroker(),other=new NativePathBroker();
  const file=join(root,'file.txt');await writeFile(file,'synthetic');const info=await owner.inspect(file);const sid='S-1-15-2-100-200-300-400-500-600-700';
  t.after(async()=>{await owner.acl(file,sid,'read',true,{identity:info.identity});await owner.close();await other.close();await rm(root,{recursive:true,force:true});});
  await owner.acl(file,sid,'read',false,{identity:info.identity});
  await assert.rejects(other.acl(file,sid,'read',false,{identity:info.identity}),{code:'PATH_COLLISION'});
  await other.acl(file,sid,'read',true,{identity:info.identity});
  await assert.rejects(owner.acl(file,sid,'read',false,{identity:info.identity}),{code:'PATH_COLLISION'});
});

test('ACL revocation works for large untrusted output and does not touch junction targets', async(t)=>{
  const {NativePathBroker}=await import('../../desktop/electron/paths/native-broker.ts');
  const root=await mkdtemp(join(tmpdir(),'t023-acl-tree-')), output=join(root,'output'),outside=join(root,'outside');await mkdir(output);await mkdir(outside);
  const owner=new NativePathBroker(),other=new NativePathBroker(),sid='S-1-15-2-101-201-301-401-501-601-701';
  const a=await owner.inspect(output),b=await owner.inspect(outside);
  t.after(async()=>{await owner.acl(output,sid,'output',true,{identity:a.identity});await owner.acl(outside,sid,'read',true,{identity:b.identity});await owner.close();await other.close();await rm(root,{recursive:true,force:true});});
  await owner.acl(output,sid,'output',false,{identity:a.identity});await owner.acl(outside,sid,'read',false,{identity:b.identity});
  for(let i=0;i<1025;i++)await writeFile(join(output,`${i}.txt`),'x');
  await symlink(outside,join(output,'escape'),'junction');
  await owner.acl(output,sid,'output',true,{identity:a.identity});
  await assert.rejects(other.acl(outside,sid,'read',false,{identity:b.identity}),{code:'PATH_COLLISION'});
  await rm(join(output,'escape'));for(let i=0;i<1025;i++)await rm(join(output,`${i}.txt`));
  await other.acl(output,sid,'output',false,{identity:a.identity});await other.acl(output,sid,'output',true,{identity:a.identity});
});
