import type {ReleaseRequest,ReleaseResponse} from '../../shared/release-contract.ts';
import {releaseFailure} from '../../shared/release-contract.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {openPublicationIntentV2} from './publication-intent-v2.ts';
import {deriveReleasePlanDigest,ReleasePlanCredentialError,verifiedReleasePlanReceipt} from './release-plan-controller.ts';
import {publishPlanReceiptSchema} from '../../shared/sidecar-contract.ts';
import {releasePublishedSchema} from '../../shared/release-actions-contract.ts';
import {verifyPreparedPublication} from './verify-prepared-publication.ts';
import type {ReleasePublishControllerDeps} from './release-publish-controller.ts';
import {cleanupPrivatePublicationCandidate} from './private-publication-candidate.ts';
import {registeredCaseStorage,withFinalCaseFences} from '../case/case-storage.ts';
import {ActivationError} from '../../shared/activation-contract.ts';

/** The case scope retains every dependency while a publication head is held.
 * Only the final Native request has external write authority. */
export async function publishReleaseV2(deps:ReleasePublishControllerDeps,context:V2StorageContext,
  input:Extract<ReleaseRequest,{action:'release.publish'}>,outerSignal:AbortSignal,
  observe:Parameters<ReleasePublishControllerDeps['caseController']['withPublicationLock']>[2],
  applied:WeakSet<ReleaseResponse>):Promise<ReleaseResponse>{
 return deps.caseController.withReleasePointerScope(input.workspaceId,async scope=>{
  const signal=AbortSignal.any([scope.signal,outerSignal]);if(signal.aborted)throw new SidecarError('CANCELLED');
  const storage=await PublicationGenerationStore.open(scope.broker,context),head=await storage.resolveHead();
  try{
   const intent=await openPublicationIntentV2(scope.broker,context,storage,head,input);
   if(intent.replay)return {protocolVersion:1,requestId:input.requestId,ok:true,result:intent.replay};
   const credential={workspaceId:input.workspaceId,releaseId:input.releaseId,planDigest:input.planDigest};
   const expectedContextDigest=intent.resume?.inputDigest??deps.plan.peekFinalContextDigest(credential);
   const publication={workspaceId:context.workspaceId,epochId:head.epochId,headDigest:head.headDigest};
   const publicationBinding={workspaceId:context.workspaceId,epochId:head.epochId};
   let planned:unknown,pending=false;
   try{
    const outcome=await deps.caseController.withPublicationLock({workspaceId:input.workspaceId,releaseId:input.releaseId,expectedContextDigest},
     async(snapshot,caseSignal)=>{
      const active=AbortSignal.any([signal,caseSignal]);if(active.aborted)throw new SidecarError('CANCELLED');
      if(!deps.prepareJob)throw new SidecarError('INVALID_RESPONSE');
      const plan=publishPlanReceiptSchema.parse(planned),provenance=verifiedReleasePlanReceipt({releaseId:input.releaseId,
       safeText:snapshot.safeText,safePages:snapshot.safePages},plan);
      const job={workspaceId:input.workspaceId,releaseId:input.releaseId,safeText:snapshot.safeText,
       safePages:snapshot.safePages,publicationBinding,...provenance};
      const prepared=await deps.prepareJob(job,active);
      try{
      if(active.aborted)throw new SidecarError('CANCELLED');
      const manifest=await verifyPreparedPublication(scope.broker,context,job,prepared,plan);
      const bound=registeredCaseStorage(scope.broker,context.caseRoot);if(!bound)throw new SidecarError('ISOLATION_REQUIRED');
      try{await bound.store.assertSnapshotCurrent();}catch(error){if(error instanceof ActivationError&&error.code==='STATE_CONFLICT')throw new ReleasePlanCredentialError();throw error;}
      const binding=storage.candidateBinding(head.leaseId,manifest,intent.metadata);
      const receipt=releasePublishedSchema.parse({current:{releaseId:input.releaseId,manifestSha256:plan.manifestDigest},reached:[]});
      await intent.begin(binding,receipt,expectedContextDigest,prepared.ownership);pending=true;
      if(active.aborted)throw new SidecarError('CANCELLED');
      await withFinalCaseFences(scope.broker,context,leases=>{
        if(active.aborted)throw new SidecarError('CANCELLED');
        return storage.commit(head.leaseId,{sourceRoot:prepared.candidate.path,manifest,...intent.metadata},leases);
      });
      return receipt;
      }finally{await cleanupPrivatePublicationCandidate(scope.broker,context,prepared.ownership);}
     },observe,async(snapshot,caseSignal)=>{
      const active=AbortSignal.any([signal,caseSignal]);if(active.aborted)throw new SidecarError('CANCELLED');
      if(input.expectedPreviewDigest!==snapshot.readiness.previewDigest||snapshot.safeText.releaseId!==input.releaseId||
        snapshot.safeText.contextDigest!==expectedContextDigest)throw new ReleasePlanCredentialError();
      planned=await deps.planJob({workspaceId:input.workspaceId,releaseId:input.releaseId,safeText:snapshot.safeText,
       safePages:snapshot.safePages,publicationBinding},active);
      const provenance=verifiedReleasePlanReceipt({releaseId:input.releaseId,safeText:snapshot.safeText,safePages:snapshot.safePages},planned);
      const recomputed={readiness:snapshot.readiness,provenance,publication,caseHeadsDigest:snapshot.caseHeadsDigest};
      if(intent.resume){if(deriveReleasePlanDigest({...credential,...recomputed})!==input.planDigest)throw new ReleasePlanCredentialError();}
      else deps.plan.consumeInLock(credential,recomputed);
     },scope);
    if(outcome.state!=='complete')return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,intent.metadata.operationId);
    const receipt=releasePublishedSchema.parse(outcome.value);
    if(receipt.current.releaseId!==outcome.observedPointer.releaseId||receipt.current.manifestSha256!==outcome.observedPointer.manifestSha256)
      return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,intent.metadata.operationId);
    await intent.complete(receipt);
    const response:ReleaseResponse={protocolVersion:1,requestId:input.requestId,ok:true,result:receipt};applied.add(response);return response;
   }catch(error){if(pending)return releaseFailure(input.requestId,'IDEMPOTENCY_INDETERMINATE',undefined,intent.metadata.operationId);throw error;}
  }finally{await storage.releaseHead(head.leaseId);}
 });
}
