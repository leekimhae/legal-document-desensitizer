import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,rm,readFile,writeFile,rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { CaseGenerationStore } from '../../desktop/electron/case/generation-store.ts';
import { CASE_RESOURCE_KEYS } from '../../desktop/shared/activation-contract.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'wb05-head-fences-')),brokers=[];t.after(async()=>{for(const broker of brokers)await broker.close();await rm(root,{recursive:true,force:true});});
  await mkdir(join(root,'internal'));await mkdir(join(root,'publish'));const store=new WorkspaceStore(join(root,'internal'),'0.1.0');
  const item=await store.createV2(join(root,'publish'),'synthetic');return {root,store,brokers,context:await store.storageContext(item.workspaceId)};}
async function snapshot(broker,context){const generations=await CaseGenerationStore.open(broker,context.caseRoot,context.workspaceId,context.case.rootIdentity,context.case.formatSha256),heads={};
  for(const key of CASE_RESOURCE_KEYS)heads[key]=(await generations.resolveHead(key)).headDigest;
  const state=join(context.caseRoot,'04_审计与恢复/state-v2');return {heads,ledgerSha256:sha(await readFile(join(state,'.idempotency.v2.jsonl'))),appendSha256:sha(await readFile(join(state,'.idempotency.append.v2.jsonl')))};}
test('WB05 final case fences reserve all six successor slots and both ledgers until Native linearization',async t=>{
  const {beginCaseHeadFences}=await import('../../desktop/electron/case/head-fences.ts'),f=await fixture(t),broker=new NativePathBroker();f.brokers.push(broker);
  const expected=await snapshot(broker,f.context),fence=await beginCaseHeadFences(broker,f.context,expected,randomUUID());
  const check={anchor:f.context.caseRoot,anchorIdentity:f.context.case.rootIdentity};
  for(const key of CASE_RESOURCE_KEYS){const slot=join(f.context.caseRoot,'04_审计与恢复/state-v2',key,'successors',`next-${expected.heads[key]}.json`);
    await assert.rejects(writeFile(slot,'competing successor'));}
  for(const name of ['.idempotency.v2.jsonl','.idempotency.append.v2.jsonl'])await assert.rejects(writeFile(join(f.context.caseRoot,'04_审计与恢复/state-v2',name),'changed'));
  const inserted=await broker.activateHeld(join(f.context.caseRoot,'04_审计与恢复/test-final-commit.json'),Buffer.from('{}'),{...check,leases:fence.leases});
  await assert.rejects(broker.deleteHeld(inserted.leaseId),{code:'PATH_DENIED'});await broker.releaseHeld(inserted.leaseId);
  await fence.close();for(const key of CASE_RESOURCE_KEYS)await assert.rejects(readFile(join(f.context.caseRoot,'04_审计与恢复/state-v2',key,'successors',`next-${expected.heads[key]}.json`)),{code:'ENOENT'});
});
test('WB05 interrupted owned fences recover by exact identity',async t=>{
  const {beginCaseHeadFences,recoverCaseHeadFences}=await import('../../desktop/electron/case/head-fences.ts'),f=await fixture(t),first=new NativePathBroker();
  const expected=await snapshot(first,f.context);await beginCaseHeadFences(first,f.context,expected,randomUUID());await first.close();
  const next=new NativePathBroker();try{await recoverCaseHeadFences(next,f.context);const generations=await CaseGenerationStore.open(next,f.context.caseRoot,f.context.workspaceId,f.context.case.rootIdentity,f.context.case.formatSha256);
    for(const key of CASE_RESOURCE_KEYS)assert.equal((await generations.resolveHead(key)).headDigest,expected.heads[key]);
  }finally{await next.close();}
});
test('WB05 recovery refuses a same-byte replacement and preserves every unverified successor slot',async t=>{
  const {beginCaseHeadFences,recoverCaseHeadFences}=await import('../../desktop/electron/case/head-fences.ts'),f=await fixture(t),first=new NativePathBroker();f.brokers.push(first);
  const expected=await snapshot(first,f.context);await beginCaseHeadFences(first,f.context,expected,randomUUID());await first.close();
  const key=CASE_RESOURCE_KEYS[0],path=join(f.context.caseRoot,'04_审计与恢复/state-v2',key,'successors',`next-${expected.heads[key]}.json`),bytes=await readFile(path);
  await rename(path,path+'.foreign-kept');await writeFile(path,bytes);
  const next=new NativePathBroker();f.brokers.push(next);await assert.rejects(recoverCaseHeadFences(next,f.context));
  for(const resource of CASE_RESOURCE_KEYS)await readFile(join(f.context.caseRoot,'04_审计与恢复/state-v2',resource,'successors',`next-${expected.heads[resource]}.json`));
  assert.deepEqual(await readFile(path),bytes);assert.deepEqual(await readFile(path+'.foreign-kept'),bytes);
});
