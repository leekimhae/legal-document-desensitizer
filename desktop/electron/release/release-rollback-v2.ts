import {releaseFailure,type ReleaseRequest,type ReleaseResponse} from '../../shared/release-contract.ts';
import {releaseRollbackViewSchema} from '../../shared/release-actions-contract.ts';
import type {NativePathBroker} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {openPublicationIntentV2} from './publication-intent-v2.ts';

export async function rollbackReleaseV2(broker:NativePathBroker,context:V2StorageContext,
 input:Extract<ReleaseRequest,{action:'release.rollback'}>,signal:AbortSignal,applied:WeakSet<ReleaseResponse>):Promise<ReleaseResponse>{
 const storage=await PublicationGenerationStore.open(broker,context),head=await storage.resolveHead();
 try{
  const intent=await openPublicationIntentV2(broker,context,storage,head,input);
  if(intent.replay)return {protocolVersion:1,requestId:input.requestId,ok:true,result:releaseRollbackViewSchema.parse(intent.replay)};
  if(!head.manifest)throw new SidecarError('SENSITIVE_PUBLISH_NO_VERSION');
  if(head.manifest.releaseId===input.releaseId)throw new SidecarError('SENSITIVE_PUBLISH_ALREADY_CURRENT');
  const target=storage.activationHistory(head.leaseId).reverse().find(item=>item.releaseId===input.releaseId);
  if(!target)throw new SidecarError('SENSITIVE_PUBLISH_NO_VERSION');
  const binding=storage.rollbackBinding(head.leaseId,target.headDigest,intent.metadata);
  const result=releaseRollbackViewSchema.parse({current:{releaseId:target.releaseId,manifestSha256:target.manifestSha256},previousReleaseId:head.manifest.releaseId});
  if(signal.aborted)throw new SidecarError('CANCELLED');
  await intent.begin(binding,result,target.manifestSha256);
  try{
   if(signal.aborted)throw new SidecarError('CANCELLED');
   await storage.rollback(head.leaseId,target.headDigest,intent.metadata);
   await intent.complete(result);
   const response:ReleaseResponse={protocolVersion:1,requestId:input.requestId,ok:true,result};applied.add(response);return response;
  }catch{return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,intent.metadata.operationId);}
 }finally{await storage.releaseHead(head.leaseId);}
}
