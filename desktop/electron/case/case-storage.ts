import { NativePathBroker, PathError, type HeldFile } from '../paths/native-broker.ts';
import { CASE_CONTAINER_MAX_BYTES, CASE_LEDGER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import { V2CaseCommitStore } from './generation-commit-store.ts';
import { GenerationLedgerError, legacyAdmissionRow } from './generation-ledger.ts';
import { buildRow, type LedgerRow } from './idempotency-ledger.ts';
import { readLedger, CASE_ARTIFACTS, isV2Root } from './commit-store.ts';
import { verifyContainer } from './commit-container.ts';
import { join } from 'node:path';
import type { CaseErrorCode } from '../../shared/case-contract.ts';
import {beginCaseHeadFences} from './head-fences.ts';

interface RegisteredStorage {context:V2StorageContext;store:V2CaseCommitStore;append?:{file:HeldFile;bytes:Buffer}}
const bindings=new WeakMap<Readonly<NativePathBroker>,RegisteredStorage>();
export function registeredCaseStorage(broker:Readonly<NativePathBroker>,root:string):RegisteredStorage|undefined{
  const binding=bindings.get(broker);if(binding&&binding.context.caseRoot!==root)throw new GenerationLedgerError();return binding;
}
export async function withRegisteredCaseStorage<T>(supplied:V2StorageContext,operation:(broker:NativePathBroker)=>Promise<T>):Promise<T>{
  const context=structuredClone(supplied),broker=new NativePathBroker();let store:V2CaseCommitStore|undefined;
  try{
    try{await broker.lock(context.caseRoot,'workspace');}catch(error){if(error instanceof PathError&&error.code==='PATH_BUSY')throw new WorkspaceError('BUSY');throw error;}
    store=await V2CaseCommitStore.attach(context,broker);bindings.set(broker,{context,store});
    // Inspection verifies every activation and intent but writes no settlement.
    await readCaseAppendLedgerBytes(broker,context.caseRoot);await store.beginReadSnapshot();return await operation(broker);
  }finally{bindings.delete(broker);if(store)await store.close();else await broker.close();}
}
export function caseLedgerPath(broker:Readonly<NativePathBroker>,root:string,legacyPath:string):string{
  return registeredCaseStorage(broker,root)?`${root}/04_审计与恢复/state-v2/.idempotency.append.v2.jsonl`:legacyPath;
}
/** Actual verified bytes, retained by the enclosing broker for the whole
 * calculation. Never reconstruct encrypted binding digests from JSON objects. */
export async function readCaseContainerBytes(broker:NativePathBroker,root:string,action:keyof typeof CASE_ARTIFACTS):Promise<Buffer|null>{
  const binding=registeredCaseStorage(broker,root);if(binding)return binding.store.readBytesForScope(action);
  if(await isV2Root(root))throw new WorkspaceError('WORKSPACE_VERSION');
  const anchor=await broker.inspect(root),read=await broker.tryReadHeldFile(join(root,CASE_ARTIFACTS[action]),
    {anchor:root,anchorIdentity:anchor.identity,maxBytes:CASE_CONTAINER_MAX_BYTES});
  if(!read.present)return null;if(!verifyContainer(read.data).ok)throw new GenerationLedgerError();return read.data;
}
export async function readCaseAppendLedgerBytes(broker:NativePathBroker,root:string,_create=false):Promise<Buffer|null>{
  const binding=registeredCaseStorage(broker,root);if(!binding)throw new GenerationLedgerError();
  if(binding.append)return Buffer.from(binding.append.bytes);
  const path=caseLedgerPath(broker,root,''),check={anchor:root,anchorIdentity:binding.context.case.rootIdentity,
    identity:binding.context.case.appendLedgerIdentity,maxBytes:CASE_LEDGER_MAX_BYTES};
  const read=await broker.tryReadHeldFile(path,check);
  if(!read.present)throw new GenerationLedgerError();binding.append={file:read.file,bytes:Buffer.from(read.data)};return Buffer.from(read.data);
}
export async function releaseCaseAppendLedger(broker:NativePathBroker,root:string):Promise<void>{
  const binding=registeredCaseStorage(broker,root),append=binding?.append;if(!append)return;
  binding!.append=undefined;await broker.releaseHeld(append.file.leaseId);
}
export async function withFinalCaseFences<T>(broker:NativePathBroker,context:V2StorageContext,operation:(leases:string[])=>Promise<T>):Promise<T>{
  const bound=registeredCaseStorage(broker,context.caseRoot);if(!bound)throw new GenerationLedgerError();
  const append=await readCaseAppendLedgerBytes(broker,context.caseRoot);if(append===null)throw new GenerationLedgerError();
  const fences=await beginCaseHeadFences(broker,context,bound.store.finalSnapshotFacts(append));
  try{return await operation(fences.leases);}finally{await fences.close();}
}
export async function readCaseLedger(broker:NativePathBroker,root:string):Promise<
  {ok:true;rows:LedgerRow[]}|{ok:false;code:CaseErrorCode;detail:string}>{
  try{
    const binding=registeredCaseStorage(broker,root),append=await readLedger(broker,root);if(!append.ok||!binding)return append;
    const generations=await binding.store.inspectLedger();
    const rows=[...generations.map(legacyAdmissionRow),...append.rows].map((row,index)=>buildRow({...row,seq:index+1}));
    return {ok:true,rows};
  }catch{return {ok:false,code:'IDEMPOTENCY_LEDGER_INVALID',detail:'FORMAT_UNSUPPORTED'};}
}
/** Before an append mutation, reconcile container intents and exclude tokens
 * already owned by that protocol. Append seq remains local to its own file. */
export async function appendStorageAdmission(broker:NativePathBroker,root:string,workspaceId:string,token:string):Promise<CaseErrorCode|null>{
  const binding=registeredCaseStorage(broker,root);if(!binding)return null;
  if(binding.context.workspaceId!==workspaceId)return 'FORBIDDEN';
  try{const rows=await binding.store.inspectLedger(true);if(rows.some(row=>row.token===token))return 'IDEMPOTENCY_TOKEN_REUSED';
    await binding.store.beginReadSnapshot();return null;}
  catch{return 'IDEMPOTENCY_LEDGER_INVALID';}
}
