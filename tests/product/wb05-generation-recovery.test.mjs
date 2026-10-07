import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { NativePathBroker, PathError } from '../../desktop/electron/paths/native-broker.ts';
import { CaseGenerationStore } from '../../desktop/electron/case/generation-store.ts';
import { buildContainer, containerBytes } from '../../desktop/electron/case/commit-container.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const api = () => import('../../desktop/electron/case/generation-recovery.ts');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-generation-recovery-')), broker = new NativePathBroker();
  t.after(async () => { await broker.close(); const part = relative(tmpdir(), root);
    assert.ok(!isAbsolute(part) && part.startsWith('wb05-generation-recovery-') && !part.includes('..'));
    await rm(root, { recursive:true, force:true }); });
  const workspaceId = randomUUID(), store = await CaseGenerationStore.createEmpty(broker, root, workspaceId);
  const rootIdentity = (await broker.inspect(root)).identity;
  return { root, broker, store, workspaceId, rootIdentity };
}
async function intent(f, preStateDigest = null) {
  const head = await f.store.resolveHead('policy'), generationId = randomUUID(), operationId = randomUUID(), tokenDigest = sha(randomUUID());
  const bytes = containerBytes(buildContainer({ action:'policy.set',operationId,requestDigest:sha('request'),inputDigest:sha('input'),
    preStateDigest,resultPayload:{revision:head.sequence+1},stableDigest:sha('stable'),payload:{text:'synthetic'} }));
  const binding = { workspaceId:f.workspaceId,epochId:head.epochId,resourceKey:'policy',predecessorDigest:head.headDigest,
    operationId,generationId,tokenDigest,requestDigest:sha('request'),objectSha256:sha(bytes),objectBytes:bytes.length };
  return { head, generationId, operationId, tokenDigest, bytes, binding };
}

test('WB05 planned generation and protected history identify the original operation after later commits', async t => {
  const f = await fixture(t), first = await intent(f);
  const a = await f.store.commitContainerGeneration(first.head.leaseId, first.bytes, { tokenDigest:first.tokenDigest,generationId:first.generationId });
  assert.equal(a.generationId, first.generationId);
  const second = await intent(f, sha(first.bytes));
  await f.store.commitContainerGeneration(second.head.leaseId, second.bytes, { tokenDigest:second.tokenDigest,generationId:second.generationId });
  const head = await f.store.resolveHead('policy');
  try {
    const history = f.store.activationHistory(head.leaseId); assert.equal(history.length, 2);
    history[0].record.operationId = randomUUID();
    const original = await f.store.readActivatedSuccessor(head.leaseId, first.head.headDigest);
    assert.equal(original.record.operationId, first.operationId); assert.deepEqual(original.bytes, first.bytes);
    await assert.rejects(writeFile(a.objectPath, 'changed'));
    await assert.rejects(rename(a.objectPath, a.objectPath + '-moved'));
    assert.equal(await f.store.readActivatedSuccessor(head.leaseId, head.headDigest), null);
    await assert.rejects(f.store.readActivatedSuccessor(head.leaseId, sha('foreign predecessor')), { code:'ACTIVATION_INVALID' });
  } finally { await f.store.releaseHead(head.leaseId); }
  await writeFile(a.objectPath, first.bytes);
});

test('WB05 invalid planned generation ID consumes the lease without creating an object', async t => {
  const f = await fixture(t), first = await intent(f);
  await assert.rejects(f.store.commitContainerGeneration(first.head.leaseId, first.bytes,
    { tokenDigest:first.tokenDigest,generationId:'../foreign' }), { code:'ACTIVATION_INVALID' });
  assert.deepEqual(await readdir(join(f.root, '04_审计与恢复/state-v2/policy/objects')), []);
});

test('WB05 historical container corruption cannot be used as an idempotency result', async t => {
  const f = await fixture(t), first = await intent(f);
  const a = await f.store.commitContainerGeneration(first.head.leaseId, first.bytes, {tokenDigest:first.tokenDigest,generationId:first.generationId});
  const second = await intent(f, sha(first.bytes));
  await f.store.commitContainerGeneration(second.head.leaseId, second.bytes, {tokenDigest:second.tokenDigest,generationId:second.generationId});
  await writeFile(a.objectPath, 'corrupt historical object');
  const head = await f.store.resolveHead('policy');
  try { await assert.rejects(f.store.readActivatedSuccessor(head.leaseId, first.head.headDigest), { code:'OBJECT_INCOMPLETE' }); }
  finally { await f.store.releaseHead(head.leaseId); }
});

async function orphan(t) {
  const f = await fixture(t), first = await intent(f), activate = f.broker.activateHeld.bind(f.broker);
  f.broker.activateHeld = async () => { throw new PathError('PATH_IO'); };
  await assert.rejects(f.store.commitContainerGeneration(first.head.leaseId, first.bytes,
    {tokenDigest:first.tokenDigest,generationId:first.generationId}), {code:'OUTCOME_UNCERTAIN'});
  f.broker.activateHeld = activate;
  return { ...f, first, objectPath:join(f.root, '04_审计与恢复/state-v2/policy/objects',first.generationId,'container.json'),
    ownerPath:join(f.root,'04_审计与恢复/state-v2/operations',first.operationId,'candidate.json') };
}
test('WB05 unactivated candidate cleanup uses persistent ownership and exact Native identities', async t => {
  const f = await orphan(t), {inspectOwnedCandidate} = await api();
  const owned = await inspectOwnedCandidate(f.broker, f.root, f.rootIdentity, f.first.binding);
  assert.ok(owned); await owned.cleanup(); await owned.cleanup();
  assert.deepEqual(await readdir(join(f.root,'04_审计与恢复/state-v2/policy/objects')), []);
  assert.deepEqual(await readdir(join(f.root,'04_审计与恢复/state-v2/operations')), []);
});
test('WB05 missing ownership or changed candidate identity never deletes existing material', async t => {
  const f = await orphan(t), {inspectOwnedCandidate} = await api(), owner = await readFile(f.ownerPath);
  await rm(f.ownerPath);
  await assert.rejects(inspectOwnedCandidate(f.broker,f.root,f.rootIdentity,f.first.binding), {code:'OUTCOME_UNCERTAIN'});
  assert.deepEqual(await readFile(f.objectPath), f.first.bytes);
  await writeFile(f.ownerPath,owner); await rename(f.objectPath,f.objectPath+'-original'); await writeFile(f.objectPath,f.first.bytes);
  await assert.rejects(inspectOwnedCandidate(f.broker,f.root,f.rootIdentity,f.first.binding), {code:'OUTCOME_UNCERTAIN'});
  assert.deepEqual(await readFile(f.objectPath), f.first.bytes);
  assert.deepEqual(await readFile(f.objectPath+'-original'), f.first.bytes);
});
