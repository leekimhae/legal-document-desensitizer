import {createHash} from 'node:crypto';
import {releaseFailure,type ReleaseRequest,type ReleaseResponse} from '../../shared/release-contract.ts';
import {releaseRecoverViewSchema} from '../../shared/release-actions-contract.ts';
import {publishPlanReceiptSchema} from '../../shared/sidecar-contract.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import type {NativePathBroker} from '../paths/native-broker.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
import type {ReleaseAdoptionDeps} from './release-adoption-controller.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {openPublicationIntentV2,openDiscardIntentV2,adoptionSourceIntentV2,reconcilePublicationPendingV2} from './publication-intent-v2.ts';
import {ReleasePlanCredentialError,verifiedReleasePlanReceipt} from './release-plan-controller.ts';
import {buildPublicationManifest,publicationManifestBytes} from './publication-manifest.ts';
import {readPublicationStatusV2} from './publication-status-v2.ts';
import {registeredCaseStorage,withFinalCaseFences} from '../case/case-storage.ts';
import {ActivationError} from '../../shared/activation-contract.ts';
const sha=(value:Uint8Array)=>createHash('sha256').update(value).digest('hex');

/** A new, explicit request rejudges the known Native candidate against today's
 * protected case snapshot. It cannot inherit the original token's success. */
export async function adoptPublicationV2(deps:ReleaseAdoptionDeps,context:V2StorageContext,
 input:Extract<ReleaseRequest,{action:'release.recover';adopt:true}>,outerSignal:AbortSignal,applied:WeakSet<ReleaseResponse>):Promise<ReleaseResponse>{
 return deps.caseController.withReleasePointerScope(input.workspaceId,async scope=>{
  const signal=AbortSignal.any([scope.signal,outerSignal]),storage=await PublicationGenerationStore.open(scope.broker,context),head=await storage.resolveHead();
  let candidateId:string|undefined,pending=false,operationId:string|undefined;
  try{
   if(signal.aborted)throw new SidecarError('CANCELLED');
   const intent=await openPublicationIntentV2(scope.broker,context,storage,head,input);operationId=intent.metadata.operationId;
   if(intent.replay)return {protocolVersion:1,requestId:input.requestId,ok:true,result:releaseRecoverViewSchema.parse(intent.replay)};
   const original=await adoptionSourceIntentV2(scope.broker,context,input.releaseId);
   const candidate=await storage.holdAdoptionCandidate(head.leaseId,original);candidateId=candidate.leaseId;
   return await deps.caseController.withReleasePlanSnapshot({workspaceId:input.workspaceId,releaseId:input.releaseId},async(snapshot,caseSignal)=>{
    const active=AbortSignal.any([signal,caseSignal]);if(active.aborted)throw new SidecarError('CANCELLED');
    if(snapshot.readiness.previewDigest!==input.expectedPreviewDigest)throw new ReleasePlanCredentialError();
    const job={workspaceId:input.workspaceId,releaseId:input.releaseId,safeText:snapshot.safeText,safePages:snapshot.safePages,
     publicationBinding:{workspaceId:context.workspaceId,epochId:head.epochId}};
    const planned=publishPlanReceiptSchema.parse(await deps.planJob(job,active)),provenance=verifiedReleasePlanReceipt(job,planned);
    const index=candidate.manifest.entries.find(entry=>entry.path==='案件材料索引.md');
    if(!index||index.byteSize!==planned.indexBytes)throw new ReleasePlanCredentialError();
    const expected=buildPublicationManifest({workspaceId:context.workspaceId,epochId:head.epochId,releaseId:input.releaseId,provenance,
     entries:[...snapshot.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),
      ...snapshot.safePages.map(page=>({path:`assets/${page.sha256}.png`,byteSize:page.bytes,digest:page.sha256})),index]});
    if(!Buffer.from(publicationManifestBytes(expected)).equals(publicationManifestBytes(candidate.manifest))||
      sha(publicationManifestBytes(expected))!==planned.manifestDigest||expected.contentDigest!==planned.candidateContentDigest)throw new ReleasePlanCredentialError();
    const binding=storage.adoptionBinding(head.leaseId,candidate.leaseId,intent.metadata);
    const result=releaseRecoverViewSchema.parse({pointerRepaired:true,current:{releaseId:input.releaseId,manifestSha256:planned.manifestDigest},
     actions:[`recorded-publication:${input.releaseId}`],unreferenced:[]});
    if(active.aborted)throw new SidecarError('CANCELLED');
    const bound=registeredCaseStorage(scope.broker,context.caseRoot);if(!bound)throw new SidecarError('ISOLATION_REQUIRED');
    try{await bound.store.assertSnapshotCurrent();}catch(error){if(error instanceof ActivationError&&error.code==='STATE_CONFLICT')throw new ReleasePlanCredentialError();throw error;}
    await intent.begin(binding,result,snapshot.safeText.contextDigest,undefined,original);pending=true;
    if(active.aborted)throw new SidecarError('CANCELLED');
    await withFinalCaseFences(scope.broker,context,leases=>storage.adopt(head.leaseId,candidate!.leaseId,intent.metadata,leases));
    await intent.complete(result);
    const observed=await storage.resolveHead();try{await reconcilePublicationPendingV2(scope.broker,context,storage,observed);}finally{await storage.releaseHead(observed.leaseId);}
    const response:ReleaseResponse={protocolVersion:1,requestId:input.requestId,ok:true,result};applied.add(response);return response;
   },undefined,scope);
  }catch(error){if(pending)return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,operationId);throw error;}
  finally{try{if(candidateId)await storage.releaseCandidate(candidateId);}finally{await storage.releaseHead(head.leaseId);}}
 });
}

/** Discard is identity-bound reconciliation. Unknown disk objects remain
 * unreferenced; no version may be deleted just because it is not current. */
export async function discardPublicationV2(broker:NativePathBroker,context:V2StorageContext,input:Extract<ReleaseRequest,{action:'release.recover';adopt:false}>,signal:AbortSignal):Promise<ReleaseResponse>{
 const storage=await PublicationGenerationStore.open(broker,context),head=await storage.resolveHead();
 try{
  if(signal.aborted)throw new SidecarError('CANCELLED');
  const reading=await readPublicationStatusV2(broker,context),intent=await openDiscardIntentV2(broker,context,storage,head,input,reading);
  if(intent.replay)return {protocolVersion:1,requestId:input.requestId,ok:true,result:intent.replay};
  try{await intent.begin();if(signal.aborted)throw new SidecarError('CANCELLED');
    await reconcilePublicationPendingV2(broker,context,storage,head,undefined,intent.targets);await intent.complete();
    return {protocolVersion:1,requestId:input.requestId,ok:true,result:intent.result};
  }catch(error){if(intent.hasPending())return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,intent.operationId);throw error;}
 }finally{await storage.releaseHead(head.leaseId);}
}
