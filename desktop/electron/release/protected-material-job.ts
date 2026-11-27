import {createHash,randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {agentAccessMaterialSchema} from '../../shared/agent-access-contract.ts';
import {agentMaterialEngineResultSchema,agentMaterialParamsSchema,sidecarRequestSchema} from '../../shared/sidecar-contract.ts';
import {withCaseLock} from '../case/commit-store.ts';
import {createControlledMaterialLease} from '../paths/controlled-material-lease.ts';
import {NativeHostTransport} from '../sidecar/host-transport.ts';
import {SHARED_ACL_CLEANUP_TIMEOUT_MS} from '../sidecar/service.ts';
import {SidecarError,superviseConversation} from '../sidecar/supervisor.ts';
import {withProtectedReleaseAccess} from './protected-release-access.ts';
import type {ReleaseAccessBinding,ReleaseAccessEngineDeps} from './release-access-engine-session.ts';
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
/** A retained activation snapshot authorizes one leaf for one isolated job. */
export async function runProtectedMaterialJob(deps:ReleaseAccessEngineDeps,input:ReleaseAccessBinding&{path:string},signal:AbortSignal){
 return withProtectedReleaseAccess(input,signal,async scope=>{
  const prefix=`versions/${input.releaseId}/`,relative=input.path.startsWith(prefix)?input.path.slice(prefix.length):'';
  if(!/^documents\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md$/u.test(relative))throw new SidecarError('PATH_DENIED');
  const entry=scope.head.manifest?.entries.find(row=>row.path===relative);if(!entry)throw new SidecarError('PATH_DENIED');
  const bytes=await scope.publication.read(scope.head.leaseId,relative);
  if(bytes.length!==entry.byteSize||sha(bytes)!==entry.digest)throw new SidecarError('PUBLICATION_CHANGED');
  return withCaseLock(scope.context.caseRoot,async broker=>{
   const filePath=join(scope.context.publishRoot,'versions',input.releaseId,relative);
   const info=await broker.inspect(filePath,{anchor:scope.context.publishRoot,anchorIdentity:scope.context.publication.rootIdentity});
   const reference=agentMaterialParamsSchema.parse({filePath,fileIdentity:info.identity,relativePath:relative,
    sourceSha256:entry.digest,sourceBytes:entry.byteSize,releaseId:input.releaseId});
   const jobId=randomUUID(),lease=await createControlledMaterialLease({...scope,broker},
    {owner:randomUUID(),workspaceId:input.workspaceId,jobId},reference);
   try{
    if(scope.signal.aborted)throw new SidecarError('CANCELLED');
    await mkdir(deps.recoveryRoot,{recursive:true});await broker.inspect(deps.recoveryRoot);
    if(deps.onBeforeHostPrepare){
     await deps.onBeforeHostPrepare({
      jobId,workspaceId:input.workspaceId,releaseId:input.releaseId,filePath,
      recoveryRoot:deps.recoveryRoot,installRoot:deps.installRoot,phase:'before-host-prepare'});
     if(scope.signal.aborted)throw new SidecarError('CANCELLED');
    }
    const frame=sidecarRequestSchema.parse({protocolVersion:1,type:'request',requestId:randomUUID(),jobId,
     caseId:input.workspaceId,method:'agent.read-material',params:reference,timeoutMs:deps.timeoutMs??60000});
    const host=new NativeHostTransport(deps.installRoot),answer=superviseConversation(host,frame,{
     workingDirectory:scope.context.publishRoot,signal:scope.signal,cleanupTimeoutMs:SHARED_ACL_CLEANUP_TIMEOUT_MS,
     onPrepared:sid=>lease.apply(sid),onExited:()=>lease.revoke()});
    try{host.send({protocolVersion:1,type:'host.prepare',jobId,installRoot:deps.installRoot,recoveryRoot:deps.recoveryRoot});}
    catch{host.terminate();}
    const terminal=await answer;if(terminal.type!=='result')throw new SidecarError('INVALID_RESPONSE');
    const result=agentMaterialEngineResultSchema.safeParse(terminal.result);
    if(!result.success)throw new SidecarError('INVALID_RESPONSE');
    const material=agentAccessMaterialSchema.safeParse(result.data.material);
    if(!material.success||material.data.path!==relative||material.data.digest!==entry.digest||material.data.byteSize!==entry.byteSize)
     throw new SidecarError('INVALID_RESPONSE');
    return {material:material.data,headingOrigin:result.data.headingOrigin};
   }finally{try{await lease.revoke();}catch{throw new SidecarError('PATH_RECOVERY');}}
  },scope.context);
 });
}
