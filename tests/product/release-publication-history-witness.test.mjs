import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {releaseIntentFixture} from './helpers/release-intent-fixture.mjs';
import {openReleasePointerIntent, pointerBytes, publicationHistoryWitness,
  settleReleasePointerRecovery} from '../../desktop/electron/release/release-pointer-intent.ts';
import {publicationHistoryWitnessSchema, sidecarRequestSchema} from '../../desktop/shared/sidecar-contract.ts';
import {releaseRequestSchema} from '../../desktop/shared/release-contract.ts';
import {releaseRecoverViewSchema} from '../../desktop/shared/release-actions-contract.ts';

const request=()=>({protocolVersion:1,requestId:randomUUID(),workspaceId:'case-a',
  action:'release.publish',releaseId:randomUUID(),planDigest:'a'.repeat(64),
  expectedPreviewDigest:'b'.repeat(64),reviewer:'lawyer-1',clientToken:randomUUID()});
const current=input=>({releaseId:input.releaseId,manifestSha256:'c'.repeat(64)});

test('only independently observed durable publication supplies the history witness', async t=>{
  const f=await releaseIntentFixture(t), input=request(), after=pointerBytes(current(input));
  await writeFile(join(f.publishRoot,'current.json'),after);
  assert.equal(await publicationHistoryWitness(f.broker,f.store,input.workspaceId,after),undefined);
  const prior=current(request());
  await writeFile(join(f.publishRoot,'current.json'),pointerBytes(prior));
  const intent=await openReleasePointerIntent(f.broker,f.store,input);
  await intent.begin({current:current(input),reached:[]},'d'.repeat(64));
  await writeFile(join(f.publishRoot,'current.json'),after);
  const witness=await publicationHistoryWitness(f.broker,f.store,input.workspaceId,after);
  assert.deepEqual(witness,{...current(input),expectedPointerSha256:f.sha(after),previousReleaseId:prior.releaseId});
  await writeFile(join(f.publishRoot,'current.json'),pointerBytes(current(request())));
  await assert.rejects(publicationHistoryWitness(f.broker,f.store,input.workspaceId,after),
    {code:'IDEMPOTENCY_DIVERGENCE'});
});

test('explicit abandoned publication cannot supply a history repair witness',async t=>{
  const f=await releaseIntentFixture(t),input=request();
  const intent=await openReleasePointerIntent(f.broker,f.store,input);
  await intent.begin({current:current(input),reached:[]},'d'.repeat(64));
  await settleReleasePointerRecovery(f.broker,f.store,input.workspaceId,false);
  const after=pointerBytes(current(input));
  await writeFile(join(f.publishRoot,'current.json'),after);
  assert.equal(await publicationHistoryWitness(f.broker,f.store,input.workspaceId,after),undefined);
});

test('a later non-edge publication settlement cannot replace the real adoption predecessor',async t=>{
  const f=await releaseIntentFixture(t),original=request(),pending=request(),other=request();
  const originalIntent=await openReleasePointerIntent(f.broker,f.store,original);
  await originalIntent.begin({current:current(original),reached:[]},'d'.repeat(64));
  await writeFile(join(f.publishRoot,'current.json'),pointerBytes(current(original)));
  await originalIntent.complete({current:current(original),reached:[]});
  const unresolved=await openReleasePointerIntent(f.broker,f.store,pending);
  await unresolved.begin({current:current(pending),reached:[]},'d'.repeat(64));
  await mkdir(join(f.publishRoot,'versions',pending.releaseId));
  async function adopt(publication){
    const input={protocolVersion:1,requestId:randomUUID(),workspaceId:publication.workspaceId,
      action:'release.recover',adopt:true,releaseId:publication.releaseId,
      expectedPreviewDigest:publication.expectedPreviewDigest,clientToken:randomUUID()};
    const intent=await openReleasePointerIntent(f.broker,f.store,input);
    const receipt={pointerRepaired:true,current:current(publication),
      actions:[`repaired-pointer:${publication.releaseId}`],unreferenced:[]};
    await intent.begin({...receipt,actions:[]},'d'.repeat(64));
    await writeFile(join(f.publishRoot,'current.json'),pointerBytes(current(publication)));
    await intent.complete(receipt);
    await settleReleasePointerRecovery(f.broker,f.store,input.workspaceId,true);
  }
  await adopt(other);
  await adopt(pending);
  const witness=await publicationHistoryWitness(f.broker,f.store,pending.workspaceId,
    pointerBytes(current(pending)));
  assert.equal(witness.previousReleaseId,other.releaseId,
    'old pending publish backfilled after adoption supplies no publication edge');
});

test('history witness stays internal and closed for discard and guarded adoption',()=>{
  const input=request();
  const witness={...current(input),expectedPointerSha256:'d'.repeat(64),previousReleaseId:null};
  assert.equal(publicationHistoryWitnessSchema.safeParse(witness).success,true);
  const frame={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
    method:'publish.recover',timeoutMs:30000,params:{rootPath:'C:\\case\\02_Agent脱敏材料',
      rootIdentity:'12345678:0123456789abcdef',rootKey:'a'.repeat(64),adopt:false,publishedWitness:witness}};
  assert.equal(sidecarRequestSchema.safeParse(frame).success,true);
  for(const bad of [null,{...witness,extra:true},{...witness,expectedPointerSha256:null},
    {...witness,previousReleaseId:'v1'},{...witness,manifestSha256:'A'.repeat(64)}]){
    assert.equal(sidecarRequestSchema.safeParse({...frame,params:{...frame.params,publishedWitness:bad}}).success,false);
  }
  assert.equal(sidecarRequestSchema.safeParse({...frame,params:{...frame.params,adopt:true,
    releaseId:input.releaseId,expectedPointerSha256:null,expectedManifestSha256:'a'.repeat(64)}}).success,true);
  assert.equal(releaseRequestSchema.safeParse({protocolVersion:1,requestId:randomUUID(),
    workspaceId:input.workspaceId,action:'release.recover',adopt:false,expectedPreviewDigest:null,
    clientToken:randomUUID(),publishedWitness:witness}).success,false);
});

test('history bookkeeping action is reported with an exact UUID and no new path capability',()=>{
  const id=randomUUID(), view={pointerRepaired:false,current:null,
    actions:[`recorded-publication:${id}`],unreferenced:[]};
  assert.equal(releaseRecoverViewSchema.safeParse(view).success,true);
  for(const action of ['recorded-publication','recorded-publication:v1',
    `recorded-publication:${id.toUpperCase()}`,`recorded-publication:${id}:extra`,
    `recorded-publication:C:\\case`, 'recorded-publication:../history']){
    assert.equal(releaseRecoverViewSchema.safeParse({...view,actions:[action]}).success,false,action);
  }
});
