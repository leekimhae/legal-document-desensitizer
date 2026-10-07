import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import { V2CaseCommitStore } from './generation-commit-store.ts';
import { GenerationLedgerError, legacyAdmissionRow } from './generation-ledger.ts';
import { buildRow, type LedgerRow } from './idempotency-ledger.ts';
import { readLedger } from './commit-store.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';

interface RegisteredStorage {context:V2StorageContext;store:V2CaseCommitStore}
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
    await store.inspectLedger();return await operation(broker);
  }finally{bindings.delete(broker);if(store)await store.close();else await broker.close();}
}
export function caseLedgerPath(broker:Readonly<NativePathBroker>,root:string,legacyPath:string):string{
  return registeredCaseStorage(broker,root)?`${root}/04_审计与恢复/state-v2/.idempotency.append.v2.jsonl`:legacyPath;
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
  try{const rows=await binding.store.inspectLedger(true);return rows.some(row=>row.token===token)?'IDEMPOTENCY_TOKEN_REUSED':null;}
  catch{return 'IDEMPOTENCY_LEDGER_INVALID';}
}
