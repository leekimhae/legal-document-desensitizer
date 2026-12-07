import { PDF_OCR_MAX_JSON_BYTES, PDF_OCR_MAX_PAGES, PDF_OCR_TIMEOUT_MS } from './pdf-ocr-limits.ts';
import { z } from 'zod';
import { ocrQualityReportSchema } from './ocr-contract.ts';
import { errorCodeSchema, uuidSchema } from './ipc-contract.ts';
import { pdfReasonSchema, pdfSampleResultSchema } from './pdf-routing-contract.ts';

export const routeModeSchema=z.enum(['auto','force-mineru']);
// Closed cases retain their original wire provenance.
const recordedModeSchema=z.enum(['auto','force-markitdown','force-mineru']);
export const routeEngineSchema=z.enum(['markitdown','mineru']);
export const routeEngineVersions=Object.freeze({markitdown:'0.1.7',mineru:'paddleocr-3.7.0'} as const);
export const routeInputSchema=z.strictObject({workspaceId:uuidSchema,materialId:uuidSchema,mode:routeModeSchema,
 timeoutMs:z.number().int().min(1).max(PDF_OCR_TIMEOUT_MS).default(PDF_OCR_TIMEOUT_MS)});
const attemptSchema=z.strictObject({engine:routeEngineSchema,engineVersion:z.enum(['0.1.7','3.4.5','paddleocr-3.7.0']),durationMs:z.number().int().nonnegative(),status:z.enum(['succeeded','failed','quality-rejected']),jobId:uuidSchema.nullable(),
 errorCode:errorCodeSchema.optional(),reasons:z.array(pdfReasonSchema).min(1).max(7).optional()}).superRefine((a,ctx)=>{
 if(!(a.engineVersion===routeEngineVersions[a.engine]||a.engine==='mineru'&&a.engineVersion==='3.4.5')||(a.jobId===null&&a.status!=='failed')||(a.status==='succeeded'&&(a.errorCode||a.reasons))||
  (a.status==='failed'&&(!a.errorCode||a.reasons))||(a.status==='quality-rejected'&&(a.engine!=='markitdown'||a.errorCode!=='INVALID_RESPONSE')))
  ctx.addIssue({code:'custom',message:'Invalid attempt'});
});
const common={schemaVersion:z.literal(1),policyVersion:z.literal('pdf-route-v1'),workspaceId:uuidSchema,materialId:uuidSchema,routeJobId:uuidSchema,completedAt:z.iso.datetime(),durationMs:z.number().int().nonnegative(),
 mode:recordedModeSchema,attempts:z.array(attemptSchema).max(2),status:z.enum(['succeeded','failed','cancelled']),finalEngine:routeEngineSchema.nullable(),
 errorCode:errorCodeSchema.optional(),failureStage:z.enum(['sampling','before-engine','engine']).optional(),productionReady:z.literal(false)};
const artifactSchema=z.strictObject({jobId:uuidSchema,output:z.enum(['document.md','ocr.json']),sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().min(0).max(PDF_OCR_MAX_JSON_BYTES)});
const fallbackCodes=new Set(['INTERNAL_ERROR','TRANSPORT_ERROR','TIMEOUT','MODEL_LOAD_FAILED','MEMORY_LIMIT']);
function validEmptyAttempts(route:{attempts:unknown[];status:string;failureStage?:string;errorCode?:string}):boolean {
 return route.attempts.length>0||route.status!=='succeeded'&&(route.failureStage==='sampling'||route.failureStage==='before-engine'&&
  (route.status==='cancelled'&&route.errorCode==='CANCELLED'||route.status==='failed'&&route.errorCode==='TIMEOUT'));
}
export const routeRecordSchema=z.strictObject({...common,sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),sample:pdfSampleResultSchema.nullable(),
 quality:ocrQualityReportSchema.optional(),artifact:artifactSchema.optional()}).superRefine((r,ctx)=>{
 const invalid=()=>ctx.addIssue({code:'custom',message:'Invalid route provenance'}),last=r.attempts.at(-1);
 if(new Set(r.attempts.map(a=>a.engine)).size!==r.attempts.length)invalid();
 if(r.attempts.some(a=>a.jobId===r.routeJobId)||new Set(r.attempts.flatMap(a=>a.jobId?[a.jobId]:[])).size!==r.attempts.filter(a=>a.jobId).length)invalid();
 if(r.mode!=='auto'&&(r.sample!==null||r.attempts.length>1||r.attempts.some(a=>a.engine!==r.mode.slice(6))))invalid();
 if(r.sample&&r.sample.sourceSha256!==r.sourceSha256)invalid();
 if(r.sample&&r.attempts.length&&r.attempts[0].engine!==r.sample.preferredEngine)invalid();
 if(r.attempts.length===2&&r.attempts[0].status!=='quality-rejected'&&!fallbackCodes.has(r.attempts[0].errorCode??''))invalid();
 if(r.status==='succeeded'){
  if(!last||last.status!=='succeeded'||r.finalEngine!==last.engine||r.errorCode||r.failureStage||!r.artifact||r.artifact.jobId!==last.jobId||r.artifact.output!==(last.engine==='mineru'?'ocr.json':'document.md'))invalid();
 }else if(r.artifact||r.finalEngine!==null||!r.errorCode||!r.failureStage||r.attempts.some(a=>a.status==='succeeded'))invalid();
 // A quality report exists exactly when a MinerU engine produced the artefact it measures.
 if((r.status==='succeeded'&&r.finalEngine==='mineru')!==(r.quality!==undefined))invalid();
 if(r.quality){
  const comparison=r.quality.sampleComparison;
  if(r.quality.pageCount!==(r.sample?r.sample.pageCount:r.quality.pageCount))invalid();
  if(r.sample){
   if(!comparison||comparison.length!==r.sample.samplePages.length)invalid();
   else if(comparison.some((item,index)=>item.page!==r.sample!.samplePages[index]))invalid();
  }else if(comparison!==null)invalid();
 }
 if(r.status==='cancelled'&&r.errorCode!=='CANCELLED'||r.status==='failed'&&r.errorCode==='CANCELLED')invalid();
 if(r.attempts.slice(0,-1).some(a=>a.status==='succeeded'))invalid();
 if(r.attempts.length&&r.status!=='succeeded'&&r.failureStage!=='engine')invalid();
 if(!validEmptyAttempts(r))invalid();
});
const publicSample=z.strictObject({policyVersion:z.literal('pdf-route-v1'),pageCount:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),samplePages:z.array(z.number().int().min(1).max(PDF_OCR_MAX_PAGES)).min(1).max(5),
 reasons:z.array(pdfReasonSchema).max(7),preferredEngine:routeEngineSchema});
export const routeSummarySchema=z.strictObject({...common,sample:publicSample.nullable(),quality:ocrQualityReportSchema.nullable()}).superRefine((r,ctx)=>{
 const last=r.attempts.at(-1),invalid=()=>ctx.addIssue({code:'custom',message:'Invalid route summary'});
 if(new Set(r.attempts.map(a=>a.engine)).size!==r.attempts.length)invalid();
 if(r.status==='succeeded'?(!last||last.status!=='succeeded'||r.finalEngine!==last.engine||r.errorCode||r.failureStage):
  (r.finalEngine!==null||!r.errorCode||!r.failureStage||r.attempts.some(a=>a.status==='succeeded')))invalid();
 if(r.status==='cancelled'&&r.errorCode!=='CANCELLED'||r.status==='failed'&&r.errorCode==='CANCELLED')invalid();
 if(!validEmptyAttempts(r))invalid();
 if(r.mode!=='auto'&&(r.sample||r.attempts.length>1||r.attempts.some(a=>a.engine!==r.mode.slice(6))))invalid();
 if((r.status==='succeeded'&&r.finalEngine==='mineru')!==(r.quality!==null))invalid();
 if(r.quality&&r.sample&&(!r.quality.sampleComparison||r.quality.sampleComparison.length!==r.sample.samplePages.length))invalid();
 if(r.quality&&!r.sample&&r.quality.sampleComparison!==null)invalid();
});
export type RouteRecord=z.infer<typeof routeRecordSchema>;
export type RouteSummary=z.infer<typeof routeSummarySchema>;
export function compareRouteSummaries(a:Pick<RouteSummary,'completedAt'|'routeJobId'>,b:Pick<RouteSummary,'completedAt'|'routeJobId'>):number {
 return Date.parse(b.completedAt)-Date.parse(a.completedAt)||a.routeJobId.localeCompare(b.routeJobId);
}
export function routeSummary(record:RouteRecord):RouteSummary {
 const {sourceSha256:_source,artifact:_artifact,quality,sample,...summary}=routeRecordSchema.parse(record);
 return routeSummarySchema.parse({...summary,quality:quality??null,
  sample:sample?{policyVersion:sample.policyVersion,pageCount:sample.pageCount,samplePages:sample.samplePages,reasons:sample.reasons,preferredEngine:sample.preferredEngine}:null});
}
