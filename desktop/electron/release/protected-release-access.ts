import {randomUUID,createHash} from 'node:crypto';
import {RELEASE_TTL_MAX_MS} from '../../shared/release-actions-contract.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {NativePathBroker} from '../paths/native-broker.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
import {PublicationGenerationStore,type PublicationHead} from './publication-generation-store.ts';
import {publicationManifestBytes} from './publication-manifest.ts';
export interface ProtectedAccessBinding{workspaceId:string;releaseId:string;manifestSha256:string;privateSessionId?:string}
interface Session{context:V2StorageContext;broker:NativePathBroker;publication:PublicationGenerationStore;head:PublicationHead;
  releaseId:string;manifestSha256:string;expires:number;abort:AbortController;pending:Set<Promise<unknown>>;
  timer?:ReturnType<typeof setTimeout>;closed:boolean;cleanup?:Promise<void>}
const sessions=new Map<string,Session>(),closing=new Map<string,Session>();let creating=0,cleanupFailed=false;
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const fail=(code:string):never=>{throw new SidecarError(code);};
function find(input:ProtectedAccessBinding):Session{
 const session=input.privateSessionId?sessions.get(input.privateSessionId):undefined;if(!session)return fail('PATH_REVOKED');
 if(session.context.workspaceId!==input.workspaceId||session.releaseId!==input.releaseId||session.manifestSha256!==input.manifestSha256)return fail('PATH_DENIED');
 return session;
}
async function dispose(id:string,session:Session):Promise<void>{
 if(session.cleanup)return session.cleanup;session.closed=true;sessions.delete(id);clearTimeout(session.timer);session.abort.abort();
 closing.set(id,session);session.cleanup=(async()=>{await Promise.allSettled([...session.pending]);
  try{await session.publication.releaseHead(session.head.leaseId);}finally{await session.broker.close();}
 })().catch(()=>{cleanupFailed=true;return fail('PATH_RECOVERY');}).finally(()=>closing.delete(id));return session.cleanup;
}
/** Only Main receives this private capability. No filesystem ACL or root path
 * is handed to the caller; physical worker read ACLs are separate short jobs. */
export async function issueProtectedReleaseAccess(supplied:V2StorageContext,ttlMs:number,signal:AbortSignal){
 if(cleanupFailed)return fail('PATH_RECOVERY');
 if(sessions.size+closing.size+creating>=64)return fail('RESOURCE_LIMIT');
 if(!Number.isInteger(ttlMs)||ttlMs<1||ttlMs>RELEASE_TTL_MAX_MS)return fail('RESOURCE_LIMIT');
 if(signal.aborted)return fail('CANCELLED');creating++;
 const context=structuredClone(supplied),broker=new NativePathBroker();let retained=false;
 try{const publication=await PublicationGenerationStore.open(broker,context),head=await publication.resolveHead();
  if(!head.manifest)return fail('SENSITIVE_ACCESS_POINTER_ABSENT');
  if(signal.aborted)return fail('CANCELLED');
  const id=randomUUID(),manifestSha256=sha(publicationManifestBytes(head.manifest));
  const session:Session={context,broker,publication,head,releaseId:head.manifest.releaseId,manifestSha256,expires:Date.now()+ttlMs,
   abort:new AbortController(),pending:new Set(),closed:false};
  session.timer=setTimeout(()=>{void dispose(id,session).catch(()=>{});},ttlMs);session.timer.unref();
  sessions.set(id,session);retained=true;return {releaseId:session.releaseId,manifestSha256,privateSessionId:id};
 }finally{creating--;if(!retained)await broker.close();}
}
export async function releaseProtectedReleaseAccess(input:ProtectedAccessBinding):Promise<void>{
 if(cleanupFailed)return fail('PATH_RECOVERY');
 if(!input.privateSessionId)return;const session=sessions.get(input.privateSessionId)??closing.get(input.privateSessionId);if(!session)return;
 if(session.context.workspaceId!==input.workspaceId||session.releaseId!==input.releaseId||session.manifestSha256!==input.manifestSha256)return fail('PATH_DENIED');
 await dispose(input.privateSessionId,session);
}
async function assertCurrent(session:Session):Promise<void>{
 if(session.closed)return fail('PATH_REVOKED');if(Date.now()>=session.expires)return fail('PATH_EXPIRED');
 let current:PublicationHead|undefined;
 try{current=await session.publication.resolveHead();if(current.epochId!==session.head.epochId||current.headDigest!==session.head.headDigest)return fail('PUBLICATION_CHANGED');}
 catch{return fail('PUBLICATION_CHANGED');}
 finally{if(current)await session.publication.releaseHead(current.leaseId);}
}
export async function withProtectedReleaseAccess<T>(input:ProtectedAccessBinding,signal:AbortSignal,
 operation:(scope:{context:V2StorageContext;broker:NativePathBroker;publication:PublicationGenerationStore;head:PublicationHead;
   signal:AbortSignal})=>Promise<T>):Promise<T>{
 if(cleanupFailed)return fail('PATH_RECOVERY');const session=find(input),active=AbortSignal.any([signal,session.abort.signal]);
 const pending=(async()=>{if(active.aborted)return fail('CANCELLED');await assertCurrent(session);
  const result=await operation({context:session.context,broker:session.broker,publication:session.publication,head:session.head,signal:active});
  if(active.aborted)return fail('CANCELLED');await assertCurrent(session);return result;})();
 session.pending.add(pending);try{return await pending;}finally{session.pending.delete(pending);}
}
