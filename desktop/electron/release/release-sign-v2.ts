import {createHash} from 'node:crypto';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import type {CaseController} from '../case/case-controller.ts';
import {registeredCaseStorage,withFinalCaseFences} from '../case/case-storage.ts';
import {appendArtifactLine,normalizedDigest} from '../case/commit-store.ts';
import {canonicalJson} from '../case/commit-container.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
import type {ReleaseSignInput} from './release-sign-controller.ts';
import type {ReleaseSignJobDeps} from './release-sign-job.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {publicationManifestBytes} from './publication-manifest.ts';
import {openSignIntent,SIGNATURE_ARTIFACT} from './release-sign-intent.ts';
import {runSignatureCalculation,signatureCalculationSchema} from './release-sign-engine-session.ts';
type Scope=Parameters<Parameters<CaseController['withReleasePointerScope']>[1]>[0];
const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
export class SignatureOutcomeUncertain extends SidecarError{
  readonly operationId:string;
  constructor(operationId:string){super('IDEMPOTENCY_INDETERMINATE');this.operationId=operationId;}
}
export async function runReleaseSignV2(deps:ReleaseSignJobDeps,context:V2StorageContext,
  input:ReleaseSignInput,scope:Scope,signal:AbortSignal){
 const publication=await PublicationGenerationStore.open(scope.broker,context),head=await publication.resolveHead();
 try{
  const manifest=head.manifest;if(!manifest)throw new SidecarError('SENSITIVE_SIGN_MANIFEST_INVALID');
  const raw=Buffer.from(publicationManifestBytes(manifest));
  if(manifest.releaseId!==input.releaseId||sha(raw)!==input.manifestSha256)throw new SidecarError('PATH_CHANGED');
  if(manifest.provenance.reportDigest!==input.safetyReportDigest)throw new SidecarError('SENSITIVE_SIGN_REPORT_DRIFT');
  const binding={workspaceId:context.workspaceId,epochId:head.epochId,headDigest:head.headDigest,
    sourcePlanDigest:manifest.provenance.sourcePlanDigest};
  const intent=await openSignIntent(scope.broker,context.caseRoot,input,binding);
  if(intent.replay)return intent.replay;
  let pending=false;
  try{return await deps.caseController.withReleasePlanSnapshot({workspaceId:input.workspaceId,releaseId:input.releaseId},async(snapshot,caseSignal)=>{
   const active=AbortSignal.any([signal,caseSignal]);if(active.aborted)throw new SidecarError('CANCELLED');
   const reportRef=snapshot.safeText.files.find(file=>file.name==='safety-report.json');
   const publishedReport=manifest.entries.find(entry=>entry.path==='safety-report.json');
   if(snapshot.safeText.releaseId!==manifest.releaseId||snapshot.safeText.reportDigest!==input.safetyReportDigest||!reportRef||!publishedReport||
     reportRef.sha256!==publishedReport.digest||reportRef.bytes!==publishedReport.byteSize)throw new SidecarError('SENSITIVE_SIGN_REPORT_DRIFT');
   const report=JSON.parse((await publication.read(head.leaseId,'safety-report.json')).toString('utf8')) as Record<string,unknown>;
   const materialReadings=[];for(const entry of manifest.entries){if(active.aborted)throw new SidecarError('CANCELLED');
    const bytes=await publication.read(head.leaseId,entry.path);materialReadings.push({path:entry.path,byteSize:bytes.length,digest:sha(bytes)});}
   const prepared=signatureCalculationSchema.parse(await (deps.calculationJob??runSignatureCalculation)(deps,input.workspaceId,{
    manifestBase64:raw.toString('base64'),manifestSha256:input.manifestSha256,report,materialReadings,publicationBinding:binding,
     recognitionVersion:snapshot.recognitionVersion,
    reviewer:input.reviewer,signedAt:new Date().toISOString(),correlationId:intent.operationId,ledgerBase64:intent.before?.toString('base64')??null},active));
   if(snapshot.recognitionVersion&&prepared.record.ruleSetVersion!==snapshot.recognitionVersion)throw new SidecarError('INVALID_RESPONSE');
   const current=await publication.resolveHead();try{if(current.headDigest!==head.headDigest||current.epochId!==head.epochId)throw new SidecarError('PATH_CHANGED');}
   finally{await publication.releaseHead(current.leaseId);}
   const storage=registeredCaseStorage(scope.broker,context.caseRoot);if(!storage)throw new SidecarError('ISOLATION_REQUIRED');
   await storage.store.assertSnapshotCurrent();
   if(active.aborted)throw new SidecarError('CANCELLED');
   await intent.begin(prepared,sha(canonicalJson({caseContext:snapshot.finalContextDigest,publicationBinding:binding})));pending=true;
   if(active.aborted)throw new SidecarError('CANCELLED');
   await withFinalCaseFences(scope.broker,context,async()=>{
    if(active.aborted)throw new SidecarError('CANCELLED');
    await appendArtifactLine(scope.broker,context.caseRoot,SIGNATURE_ARTIFACT,prepared.line,
     intent.before?.length??null,intent.before===null?null:normalizedDigest(intent.before));
   });
   return await intent.complete();
  },undefined,scope);}catch(error){if(pending||intent.hasPending())throw new SignatureOutcomeUncertain(intent.operationId);throw error;}
 }finally{await publication.releaseHead(head.leaseId);}
}
