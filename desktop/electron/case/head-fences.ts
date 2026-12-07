import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import {NativePathBroker,type HeldFile} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {exists} from '../workspace/recovery-io.ts';
import {strictJson} from '../ipc/strict-json.ts';
import {CaseGenerationStore} from './generation-store.ts';
import {bytesDigest,canonicalJson} from './commit-container.ts';
import {CASE_RESOURCE_KEYS,ActivationError,type CaseResourceKey} from '../../shared/activation-contract.ts';
import {CASE_LEDGER_MAX_BYTES} from '../../shared/case-storage-limits.ts';

export interface CaseFenceSnapshot{heads:Record<CaseResourceKey,string>;ledgerSha256:string;appendSha256:string}
const hash=z.string().regex(/^[a-f0-9]{64}$/u),identity=z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/u);
const headSchema=z.strictObject({resourceKey:z.enum(CASE_RESOURCE_KEYS),headDigest:hash});
const intentSchema=z.strictObject({schemaVersion:z.literal(1),protocol:z.literal('wb05-case-head-fence-v1'),operationId:z.uuid(),
  workspaceId:z.uuid(),rootIdentity:identity,epochId:z.uuid(),heads:z.array(headSchema).length(6),ledgerSha256:hash,appendSha256:hash})
  .refine(v=>new Set(v.heads.map(h=>h.resourceKey)).size===6);
const rowSchema=z.strictObject({schemaVersion:z.literal(1),operationId:z.uuid(),resourceKey:z.enum(CASE_RESOURCE_KEYS),
  headDigest:hash,identity,bytes:z.number().int().min(1).max(4096),sha256:hash});
const releasedSchema=z.strictObject({schemaVersion:z.literal(1),operationId:z.uuid(),intentSha256:hash});
const encode=(v:unknown)=>Buffer.from(canonicalJson(v)+'\n');
const parse=(b:Buffer):unknown=>strictJson(new TextDecoder('utf-8',{fatal:true}).decode(b));
function fail():never{throw new ActivationError('STATE_CONFLICT');}
const rootPath=(c:V2StorageContext)=>join(c.caseRoot,'04_审计与恢复/head-fences');
const slot=(c:V2StorageContext,k:CaseResourceKey,d:string)=>join(c.caseRoot,'04_审计与恢复/state-v2',k,'successors',`next-${d}.json`);
function guard(c:V2StorageContext,operationId:string,k:CaseResourceKey,d:string){return encode({schemaVersion:1,
  protocol:'wb05-case-head-reservation-v1',workspaceId:c.workspaceId,epochId:c.case.epochId,operationId,resourceKey:k,predecessorDigest:d});}

/** Recover only exact owned reservations. A real activation or unknown leaf is
 * never deleted. No recovery path interprets a reservation as business state. */
export async function recoverCaseHeadFences(broker:NativePathBroker,c:V2StorageContext):Promise<void>{
  const root=rootPath(c),check={anchor:c.caseRoot,anchorIdentity:c.case.rootIdentity};if(!await exists(root))return;
  const names=await broker.listNames(root,check);if(names.length>4096)fail();
  for(const operationId of names){z.uuid().parse(operationId);const journal=join(root,operationId),held:string[]=[];
    try{const reading=await broker.tryReadHeldFile(join(journal,'intent.json'),check);if(!reading.present)fail();held.push(reading.file.leaseId);
      const intent=intentSchema.parse(parse(reading.data));
      if(intent.operationId!==operationId||intent.workspaceId!==c.workspaceId||intent.rootIdentity!==c.case.rootIdentity||intent.epochId!==c.case.epochId)fail();
      const allowed=new Set(['intent.json','released.json',...CASE_RESOURCE_KEYS.map(k=>k+'.json')]);
      if((await broker.listNames(journal,check)).some(n=>!allowed.has(n)))fail();
      const released=await broker.tryReadHeldFile(join(journal,'released.json'),check);
      if(released.present){held.push(released.file.leaseId);const value=releasedSchema.parse(parse(released.data));
        if(value.operationId!==operationId||value.intentSha256!==bytesDigest(reading.data))fail();continue;}
      const owned:HeldFile[]=[];
      try{for(const head of intent.heads){const path=slot(c,head.resourceKey,head.headDigest),row=await broker.tryReadHeldFile(join(journal,head.resourceKey+'.json'),check);
          if(!row.present){if(await exists(path))fail();continue;}held.push(row.file.leaseId);
          const fact=rowSchema.parse(parse(row.data)),bytes=guard(c,operationId,head.resourceKey,head.headDigest);
          if(fact.operationId!==operationId||fact.resourceKey!==head.resourceKey||fact.headDigest!==head.headDigest||fact.bytes!==bytes.length||fact.sha256!==bytesDigest(bytes))fail();
          if(await exists(path))owned.push(await broker.holdOwnedFile(path,{...check,identity:fact.identity,expectedBytes:fact.bytes,expectedSha256:fact.sha256}));
        }
        for(const file of owned)await broker.deleteHeld(file.leaseId);
        await broker.writeNew(join(journal,'released.json'),encode({schemaVersion:1,operationId,intentSha256:bytesDigest(reading.data)}),check);
      }finally{for(const file of owned)await broker.releaseHeld(file.leaseId);}
    }finally{for(const id of held)await broker.releaseHeld(id);}
  }
}

/** Reserve every elected next slot with CREATE_NEW. Competing successors either
 * win first (refusal) or cannot be inserted until after the final activation. */
export async function beginCaseHeadFences(broker:NativePathBroker,c:V2StorageContext,expected:CaseFenceSnapshot,operationId=randomUUID()){
  z.uuid().parse(operationId);const check={anchor:c.caseRoot,anchorIdentity:c.case.rootIdentity},root=rootPath(c);
  if(!await exists(root))await broker.mkdir(root,check);
  const journal=join(root,operationId);await broker.mkdir(journal,check);
  const heads=CASE_RESOURCE_KEYS.map(resourceKey=>({resourceKey,headDigest:expected.heads[resourceKey]}));
  const intent=encode(intentSchema.parse({schemaVersion:1,protocol:'wb05-case-head-fence-v1',operationId,workspaceId:c.workspaceId,
    rootIdentity:c.case.rootIdentity,epochId:c.case.epochId,heads,ledgerSha256:expected.ledgerSha256,appendSha256:expected.appendSha256}));
  const owned:HeldFile[]=[],retained:string[]=[],headIds:string[]=[];let generations:CaseGenerationStore|undefined;
  let closing:Promise<void>|undefined;
  const close=()=>closing??=(async()=>{try{for(const file of owned)await broker.deleteHeld(file.leaseId);
      await broker.writeNew(join(journal,'released.json'),encode({schemaVersion:1,operationId,intentSha256:bytesDigest(intent)}),check);
    }finally{for(const id of headIds)await generations!.releaseHead(id);for(const id of retained)await broker.releaseHeld(id);}})();
  try{
    retained.push((await broker.createHeldFile(join(journal,'intent.json'),intent,check)).leaseId);
    generations=await CaseGenerationStore.open(broker,c.caseRoot,c.workspaceId,c.case.rootIdentity,c.case.formatSha256);
    for(const [name,digest,expectedIdentity]of [['.idempotency.v2.jsonl',expected.ledgerSha256,undefined],
      ['.idempotency.append.v2.jsonl',expected.appendSha256,c.case.appendLedgerIdentity]] as const){
      const read=await broker.tryOpenHeldFile(join(c.caseRoot,'04_审计与恢复/state-v2',name),
        {...check,maxBytes:CASE_LEDGER_MAX_BYTES,...(expectedIdentity?{identity:expectedIdentity}:{})});
      if(!read.present||read.file.sha256!==digest)fail();retained.push(read.file.leaseId);
    }
    for(const head of heads){const elected=await generations.resolveHead(head.resourceKey);headIds.push(elected.leaseId);
      if(elected.headDigest!==head.headDigest)fail();retained.push(...generations.retainedLeaseIds(elected.leaseId));
      const file=await broker.createHeldFile(slot(c,head.resourceKey,head.headDigest),guard(c,operationId,head.resourceKey,head.headDigest),check);owned.push(file);
      retained.push((await broker.createHeldFile(join(journal,head.resourceKey+'.json'),encode({schemaVersion:1,operationId,...head,
        identity:file.identity,bytes:file.bytes,sha256:file.sha256}),check)).leaseId);
    }
    return {leases:[...new Set([...retained,...owned.map(f=>f.leaseId)])],close};
  }catch(error){await close();throw error;}
}
