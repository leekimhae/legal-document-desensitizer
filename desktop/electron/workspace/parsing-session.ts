import {join} from 'node:path';
import {NativePathBroker} from '../paths/native-broker.ts';
import {WorkspaceError} from './layout.ts';
import type {WorkspaceStore} from './workspace-store.ts';

// Capabilities exist only as object identities in Main. A renderer value can never
// opt a store into the recovery-free path or claim another worker's lifecycle lock.
const sessions=new WeakMap<WorkspaceStore,{workspaceId:string;live:boolean;aclTail:Promise<unknown>;grantStarted:boolean}>();
const retainedLocks=new Set<NativePathBroker>();
export function isParsingSession(store:WorkspaceStore):boolean{return sessions.get(store)?.live===true;}
export function noteParsingGrant(store:WorkspaceStore):void{
 const session=sessions.get(store);if(!session)return;
 if(!session.live)throw new WorkspaceError('WORKSPACE_CONFLICT');session.grantStarted=true;
}
export function withParsingAcl<T>(store:WorkspaceStore,operation:()=>Promise<T>):Promise<T>{
 const session=sessions.get(store);if(!session)return operation();
 if(!session.live)throw new WorkspaceError('WORKSPACE_CONFLICT');
 const task=session.aclTail.then(()=>{if(!session.live)throw new WorkspaceError('WORKSPACE_CONFLICT');return operation();});
 session.aclTail=task.catch(()=>undefined);return task;
}
export function parsingLeaseJournal(store:WorkspaceStore,workspaceId:string,caseRoot:string,grantId:string):string|null{
 const session=sessions.get(store);if(!session)return null;
 if(!session.live||session.workspaceId!==workspaceId)throw new WorkspaceError('WORKSPACE_CONFLICT');
 return join(caseRoot,`04_审计与恢复/.path-lease-${grantId}.json`);
}
/** The ordinary workspace mutex excludes all other disk transactions; the ACL
 * mutex prevents recovery from reclaiming a live sibling. Only scoped workers
 * receive the facade. Each inner transaction is short and serialized in Main. */
export async function withParsingSession<T>(store:WorkspaceStore,workspaceId:string,operation:(scoped:WorkspaceStore)=>Promise<T>):Promise<T>{
 return store.transaction(workspaceId,async context=>{
  const broker=new NativePathBroker();try{await broker.lock(context.caseRoot,'acl');}catch(error){await broker.close();throw error;}
  const capability={workspaceId,live:true,aclTail:Promise.resolve() as Promise<unknown>,grantStarted:false};let tail:Promise<unknown>=Promise.resolve(),clean=false;
  const assert=(id:string)=>{if(!capability.live||id!==workspaceId)throw new WorkspaceError('WORKSPACE_CONFLICT');};
  const scoped=new Proxy(store,{get(target,key){
   if(key==='transaction')return <R>(id:string,run:(value:typeof context)=>Promise<R>)=>{
    assert(id);const task=tail.then(()=>{assert(id);return run(context);});tail=task.catch(()=>undefined);return task;};
   if(key==='businessContext')return (id:string)=>{assert(id);return target.businessContext(id);};
   if(key==='recover'||key==='open'||key==='create'||key==='createV2')return ()=>{throw new WorkspaceError('BUSY');};
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
  sessions.set(scoped,capability);
  try{const result=await operation(scoped);await tail;await capability.aclTail;clean=true;return result;}
  finally{capability.live=false;
   // A cleanup failure must keep the lifecycle lock alive. Restart recovery can
   // reclaim it only after this Main process (and therefore its broker) has exited.
   if(clean||!capability.grantStarted)await broker.close();else retainedLocks.add(broker);
  }
 });
}
