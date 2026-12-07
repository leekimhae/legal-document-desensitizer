import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, link, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

/** The DACL entries `icacls` reports that name this SID.  Read back from the file
 *  system: the question an anchor answers is what the disk says, not what the call
 *  asked for. */
function aclEntries(path, sid) {
  const done = spawnSync('icacls', [path], { encoding: 'utf8' });
  assert.equal(done.status, 0, `icacls failed: ${done.stderr}`);
  return done.stdout.split(/\r?\n/).filter((line) => line.includes(sid));
}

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

test('native checked chunks read a safe page above the one MiB pipe frame', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb03-page-chunks-'));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const path = join(root, 'safe.png');
  const original = Buffer.alloc(1_200_007, 83);
  await writeFile(path, original);
  const parent = await broker.inspect(root);
  const item = await broker.inspect(path, { anchor: root, anchorIdentity: parent.identity });
  const check = { anchor: root, anchorIdentity: parent.identity, identity: item.identity,
    maxBytes: 8 * 1024 * 1024 };
  const assembled = Buffer.concat([
    await broker.readChunk(path, 0, 1_000_000, check),
    await broker.readChunk(path, 1_000_000, 200_007, check),
  ]);
  assert.deepEqual(assembled, original);
  await assert.rejects(broker.readChunk(path, original.length - 1, 2, check), { code: 'PATH_LIMIT' });
});

test('native held large files use bounded chunks and keep the checked identity', async t => {
  const {NativePathBroker}=await import('../../desktop/electron/paths/native-broker.ts');
  const root=await mkdtemp(join(tmpdir(),'case-held-chunks-')),broker=new NativePathBroker();
  t.after(async()=>{await broker.close();await rm(root,{recursive:true,force:true});});
  const target=join(root,'container.json'),payload=Buffer.alloc(3*1024*1024+17,85);
  const check={anchor:root,anchorIdentity:(await broker.inspect(root)).identity};
  await assert.rejects(broker.createHeldFile(target,payload,check),{code:'PATH_LIMIT'});
  const created=await broker.createHeldFile(target,payload,{...check,maxBytes:4*1024*1024});
  assert.equal(created.sha256,createHash('sha256').update(payload).digest('hex'));
  await broker.releaseHeld(created.leaseId);
  await assert.rejects(broker.tryReadHeldFile(target,check),{code:'PATH_LIMIT'});
  await assert.rejects(broker.tryReadHeldFile(target,{...check,maxBytes:2*1024*1024}),{code:'PATH_LIMIT'});
  const read=await broker.tryReadHeldFile(target,{...check,identity:created.identity,maxBytes:4*1024*1024});
  assert.ok(read.present);
  assert.deepEqual(read.data,payload);
  await broker.releaseHeld(read.file.leaseId);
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

// The case root is granted `anchor` so a job can open it and pass through it to
// reach the files it was granted by name.  The claim that makes this a *minimum*
// is not "it works" but "it reaches nothing else", and the DACL is where that is
// decided - so this reads the DACL back rather than trusting the call.
test('an anchor grant is the directory itself and reaches nothing under it', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 't023-anchor-acl-')); const broker = new NativePathBroker();
  const caseRoot = join(root, '案件根'), section = join(caseRoot, '01_原始材料'), file = join(section, 'a.txt');
  await mkdir(section, { recursive: true }); await writeFile(file, '合成内容');
  const sid = 'S-1-15-2-102-202-302-402-502-602-702';
  const anchor = await broker.inspect(caseRoot);
  t.after(async () => { await broker.acl(caseRoot, sid, 'anchor', true, { identity: anchor.identity }); await broker.close(); await rm(root, { recursive: true, force: true }); });

  // A file has nothing to be passed through to, so the level does not apply to it.
  await assert.rejects(broker.acl(file, sid, 'anchor', false, { identity: (await broker.inspect(file)).identity }), { code: 'PATH_DENIED' });

  await broker.acl(caseRoot, sid, 'anchor', false, { identity: anchor.identity });
  const entries = aclEntries(caseRoot, sid);
  assert.equal(entries.length, 1, `expected exactly one entry for the container, got: ${entries.join(' | ')}`);
  const entry = entries[0];
  // Not inheritable: an inheritable anchor would be a recursive grant under a
  // smaller name.
  assert.equal(/\(OI\)|\(CI\)|\(IO\)/.test(entry), false, `the anchor is inheritable: ${entry}`);
  assert.match(entry, /(^|[(,])RA([,)]|$)/, `the anchor does not grant read attributes: ${entry}`);
  assert.match(entry, /(^|[(,])X([,)]|$)/, `the anchor does not grant traverse: ${entry}`);
  // Reads and writes are the reaches that must not be here.
  for (const wider of ['F', 'M', 'W', 'D', 'RD'])
    assert.equal(new RegExp(`\\(${wider}[,)]`).test(entry), false, `the anchor grants ${wider}: ${entry}`);

  // "And nothing under it" is a statement about the disk, not about the flag.
  assert.deepEqual(aclEntries(section, sid), [], 'a subdirectory of the case root carries the container');
  assert.deepEqual(aclEntries(file, sid), [], 'a file under the case root carries the container');

  // Revocation takes back exactly what was given - no more, and no less.
  await broker.acl(caseRoot, sid, 'anchor', true, { identity: anchor.identity });
  assert.deepEqual(aclEntries(caseRoot, sid), [], 'revocation left the container on the case root');
});

test('publisher parent create grant does not inherit into existing children', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04-parent-acl-'));
  const broker = new NativePathBroker();
  const unrelated = join(root, 'unrelated.txt');
  const existing = join(root, '.CaseRedactor.publish-state.json');
  await writeFile(unrelated, 'unrelated');
  await writeFile(existing, 'synthetic journal');
  const sid = 'S-1-15-2-103-203-303-403-503-603-703';
  const parent = await broker.inspect(root);
  const journal = await broker.inspect(existing, { anchor: root, anchorIdentity: parent.identity });
  t.after(async () => {
    try {
      await Promise.allSettled([
        broker.acl(existing, sid, 'publish-file', true, { identity: journal.identity, anchor: root, anchorIdentity: parent.identity }),
        broker.acl(root, sid, 'publish-parent', true, { identity: parent.identity }),
      ]);
    } finally {
      await broker.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  await broker.acl(root, sid, 'publish-parent', false, { identity: parent.identity });
  const parentEntries = aclEntries(root, sid);
  assert.equal(parentEntries.length, 1);
  assert.equal(/\(OI\)|\(CI\)|\(IO\)/.test(parentEntries[0]), false);
  for (const right of ['F', 'M', 'W', 'D', 'DC', 'WDAC'])
    assert.equal(new RegExp(`\\(${right}[,)]`).test(parentEntries[0]), false, `publisher parent has ${right}: ${parentEntries[0]}`);
  assert.deepEqual(aclEntries(unrelated, sid), []);
  assert.deepEqual(aclEntries(existing, sid), []);

  await broker.acl(existing, sid, 'publish-file', false, { identity: journal.identity, anchor: root, anchorIdentity: parent.identity });
  assert.equal(aclEntries(existing, sid).length, 1);
  assert.deepEqual(aclEntries(unrelated, sid), []);
  await broker.acl(existing, sid, 'publish-file', true, { identity: journal.identity, anchor: root, anchorIdentity: parent.identity });
  await broker.acl(root, sid, 'publish-parent', true, { identity: parent.identity });
  assert.deepEqual(aclEntries(root, sid), []);
  assert.deepEqual(aclEntries(existing, sid), []);
});
