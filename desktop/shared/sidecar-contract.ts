import { PDF_OCR_TIMEOUT_MS } from './pdf-ocr-limits.ts';
import { z } from 'zod';
import {signaturePublicationBindingSchema} from './signature-v2-contract.ts';
import { ERROR_MESSAGES, errorSchema, uuidSchema } from './ipc-contract.ts';
import { isPublishRootName, PUBLISH_ROOT_NAME_SOURCE } from './publish-root.ts';
import { ocrResultSchema } from './ocr-contract.ts';
import { releaseRecoverViewSchema, releaseStatusViewSchema, recoveryWarningViewSchema,
  recoveryGrantViewSchema, recoveryGrantIdSchema, releaseReviewerSchema,
  accessMaterialDisplaySchema } from './release-actions-contract.ts';
import { PUBLISH_CHECKPOINTS, PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_MAX_SAFE_PAGES } from './atomic-release-contract.ts';
import { SENSITIVE_VAULT_MAX_RECORDS, SENSITIVE_VAULT_MAX_VALUES } from './sensitive-contract.ts';
import { PUBLISH_MAX_MANIFEST_BYTES } from './publication-limits.ts';
import { SENSITIVE_REGION_MAX_INDEX_BYTES } from './region-contract.ts';
import { CASE_CONTAINER_MAX_BYTES } from './case-storage-limits.ts';
import { auditEntityProjectionSchema, auditDocumentProjectionSchema } from './release-audit-contract.ts';

export const MAX_FRAME_BYTES = 1_048_576;
export const MAX_CASE_FRAME_BYTES = 96 * 1024 * 1024;
export function sidecarRequestLimitCode(method: unknown) {
  switch (method) {
    case 'sensitive.scan': return 'SENSITIVE_SCAN_LIMIT_EXCEEDED';
    case 'sensitive.resolve': return 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED';
    case 'sensitive.vault-seal': return 'SENSITIVE_VAULT_LIMIT_EXCEEDED';
    case 'sensitive.manual':
    case 'sensitive.region-plan':
    case 'sensitive.region-final-plan':
    case 'sensitive.region-render':
    case 'sensitive.publish-safe-text':
    case 'sensitive.signature':
    case 'sensitive.recovery-session':
    case 'sensitive.audit-verify':
    case 'publish.inspect':
    case 'publish.recover':
    case 'publish.plan':
    case 'publish.prepare':
    case 'publish.publish':
      return 'RESOURCE_LIMIT';
    default: return undefined;
  }
}
export const CANCEL_GRACE_MS = 1_000;
// A secret frame carries no JSON: its body is a label, a salt and the raw bytes.
// The label exists so the host can tell "this is a secret" from "this is a
// message" without a discriminator field, and so a frame that happens to parse
// as JSON is still refused rather than read as one.  It is spelled here because
// both ends of the pipe have to agree on it, and a literal in two files is a
// constant with two values the moment one of them is edited.
export const SECRET_LABEL = Buffer.from('SEN1', 'ascii');
/** The largest secret this boundary accepts.  A passphrase is bounded by the KDF
 *  module at 1024 bytes; the frame's ceiling is higher so that the refusal
 *  arrives from the layer that knows what a passphrase is. */
export const MAX_SECRET_BYTES = 4096;
const identity = { protocolVersion: z.literal(1), requestId: uuidSchema, jobId: uuidSchema, caseId: uuidSchema };
const sequenced = { ...identity, sequence: z.number().int().min(1).max(1_000_000) };
const statusRequest = z.strictObject({
  ...identity, type: z.literal('request'), method: z.literal('core.status'), params: z.strictObject({}),
  timeoutMs: z.number().int().min(1).max(1_800_000),
});
// Keep both grammars in the exported schema. Each POSIX slash starts a nonempty
// segment, and the lookahead excludes the complete segments "." and "..".
const absolutePath = z.string().min(2).max(1024)
  // oxlint-disable-next-line no-control-regex
  .regex(/^(?:[A-Za-z]:[\\/][^\u0000-\u001f<>:"|?*]+|(?:\/(?!\.{1,2}(?:\/|$))[^\u0000-\u001f\\/]+)+)$/u);
const fileIdentity=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
export const conversionParamsSchema = z.strictObject({inputPath:absolutePath,outputPath:absolutePath,inputIdentity:fileIdentity,outputDirectoryIdentity:fileIdentity,
  format:z.enum(['docx','txt','html','pdf']),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
const mineruRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('mineru.initialize'),
  params:z.strictObject({}),timeoutMs:z.number().int().min(1).max(840000)});
export const mineruReadySchema=z.strictObject({engine:z.literal('mineru'),state:z.literal('ready'),device:z.literal('cpu'),
  modelRevision:z.string().regex(/^[a-f0-9]{64}$/),productionReady:z.boolean()});
const ocrRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('mineru.ocr'),
 params:conversionParamsSchema,timeoutMs:z.number().int().min(1).max(PDF_OCR_TIMEOUT_MS)})
 .refine(request=>request.params.format==='pdf'||request.timeoutMs<=840000);
// The three case-channel engine methods.  Their params are the stage's own
// vocabulary, so they are carried as an opaque object here and validated by the
// worker that owns the shape; the host checks the frame's envelope (ids, method
// name, timeout) and the keys it must route on, which is the part that stops a
// frame from reaching the wrong job.
const caseInput = z.strictObject({inputPath:absolutePath,outputPath:absolutePath,inputIdentity:fileIdentity,
  outputDirectoryIdentity:fileIdentity,format:z.literal('txt'),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),
  input:z.record(z.string(),z.unknown())});
const scanRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.scan'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const resolveRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.resolve'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const vaultSealRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.vault-seal'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const manualRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.manual'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const regionRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.region-plan'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const finalRegionRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.region-final-plan'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const renderRegionRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.region-render'),
  params:caseInput,timeoutMs:z.number().int().min(1).max(1800000)});
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const safeTextReference=z.strictObject({
  indexSha256:digest,indexBytes:z.number().int().min(1).max(SENSITIVE_REGION_MAX_INDEX_BYTES),
  indexIdentity:fileIdentity,releaseId:uuidSchema,expectedContextDigest:digest,
});
const safeTextRequest=z.strictObject({...identity,type:z.literal('request'),
  method:z.literal('sensitive.publish-safe-text'),
  params:caseInput.extend({input:safeTextReference}).refine(
    (params)=>params.sourceSha256===params.input.indexSha256),
  timeoutMs:z.number().int().min(1).max(1800000)});
// The publication root is selected by trusted Main, identity-pinned by the
// native broker, and independently checked by the worker. A frame cannot choose
// an ACL principal: secure writes use the worker's own AppContainer token SID.
const publishRoot = z.strictObject({
  rootPath: absolutePath.regex(new RegExp('[\\\\/]' + PUBLISH_ROOT_NAME_SOURCE + '$', 'u')).refine(path => {
    const parts = path.split(/[\\/]/u);
    return isPublishRootName(parts.at(-1) ?? '') && parts.every(part => !/[. ]$/u.test(part));
  }),
  rootIdentity: fileIdentity,
  rootKey: z.string().regex(/^[a-f0-9]{64}$/),
});
const inspectPublishRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.inspect'),
  params:publishRoot,timeoutMs:z.number().int().min(1).max(1800000)});
export const publicationHistoryWitnessSchema=z.strictObject({releaseId:uuidSchema,
  manifestSha256:digest,expectedPointerSha256:digest,previousReleaseId:uuidSchema.nullable()});
export type PublicationHistoryWitness=z.infer<typeof publicationHistoryWitnessSchema>;
const recoverPublishRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.recover'),
  params:z.discriminatedUnion('adopt',[
    publishRoot.extend({adopt:z.literal(false),publishedWitness:publicationHistoryWitnessSchema.optional()}),
    publishRoot.extend({adopt:z.literal(true),releaseId:uuidSchema,
      expectedPointerSha256:digest.nullable(),expectedManifestSha256:digest,
      publishedWitness:publicationHistoryWitnessSchema.optional()}),
  ]),timeoutMs:z.number().int().min(1).max(1800000)});
const rollbackPublishRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.rollback'),
  params:publishRoot.extend({releaseId:uuidSchema}),timeoutMs:z.number().int().min(1).max(1800000)});
const safeTextBoundFileSchema=z.strictObject({
  name:z.string().regex(/^(?:documents\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md|safety-report\.json)$/),
  bytes:z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES),sha256:digest,identity:fileIdentity,
});
export const sealedSafeTextPackageSchema=z.strictObject({
  packagePath:absolutePath.regex(/[\\/]02_解析中间产物[\\/][a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}[\\/]publish-safe-text$/u),
  packageIdentity:fileIdentity,contextDigest:digest,
  files:z.array(safeTextBoundFileSchema).min(2).max(65),
}).superRefine((value,ctx)=>{
  const names=value.files.map((file)=>file.name);
  if(names.at(-1)!=='safety-report.json'||new Set(names).size!==names.length
    ||names.slice(0,-1).some((name)=>!name.startsWith('documents/')))
    ctx.addIssue({code:'custom',message:'The sealed package lists unique documents and one final report'});
});
export const publishSealedRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.publish'),
  params:publishRoot.extend({releaseId:uuidSchema,sourcePlanDigest:digest,indexDigest:digest,
    reportDigest:digest,safeText:sealedSafeTextPackageSchema,
    safePages:z.array(z.strictObject({sha256:digest,bytes:z.number().int().min(1).max(PUBLISH_MAX_FILE_BYTES),
      identity:fileIdentity})).max(PUBLISH_MAX_SAFE_PAGES)}),timeoutMs:z.number().int().min(1).max(1800000)});
const publicationBindingSchema=z.strictObject({workspaceId:uuidSchema,epochId:uuidSchema});
export const publishPlanRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.plan'),
  params:z.strictObject({releaseId:uuidSchema,safeText:sealedSafeTextPackageSchema,
    publicationBinding:publicationBindingSchema.optional(),
    safePages:z.array(z.strictObject({sha256:digest,bytes:z.number().int().min(1).max(PUBLISH_MAX_FILE_BYTES),
      identity:fileIdentity})).max(PUBLISH_MAX_SAFE_PAGES)}),timeoutMs:z.number().int().min(1).max(1800000)})
  .refine(value=>!value.params.publicationBinding||value.params.publicationBinding.workspaceId===value.caseId);
export const publishPrepareRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('publish.prepare'),
  params:z.strictObject({releaseId:uuidSchema,sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest,
    publicationBinding:publicationBindingSchema,candidate:z.strictObject({path:absolutePath,identity:fileIdentity,
      files:z.array(z.strictObject({name:z.string().regex(/^(safety-report\.json|案件材料索引\.md|documents\/[a-f0-9-]{36}\.md|assets\/[a-f0-9]{64}\.png)$/),identity:fileIdentity})).min(3).max(PUBLISH_MAX_ENTRIES)}),
    safeText:sealedSafeTextPackageSchema,safePages:z.array(z.strictObject({sha256:digest,
      bytes:z.number().int().min(1).max(PUBLISH_MAX_FILE_BYTES),identity:fileIdentity})).max(PUBLISH_MAX_SAFE_PAGES)}),
  timeoutMs:z.number().int().min(1).max(1800000)})
  .refine(value=>value.params.publicationBinding.workspaceId===value.caseId)
  .refine(value=>{const expected=new Set([...value.params.safeText.files.map(file=>file.name),
    ...value.params.safePages.map(file=>`assets/${file.sha256}.png`),'案件材料索引.md']);
    return value.params.candidate.files.length===expected.size&&new Set(value.params.candidate.files.map(file=>file.name)).size===expected.size&&
      value.params.candidate.files.every(file=>expected.has(file.name));});
const agentMaterialRelativePath=z.string().regex(/^documents\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md$/);
export const agentMaterialParamsSchema=z.strictObject({
  filePath:absolutePath,fileIdentity,relativePath:agentMaterialRelativePath,
  sourceSha256:digest,sourceBytes:z.number().int().min(0).max(MAX_FRAME_BYTES),releaseId:uuidSchema,
}).refine((params)=>{
  const parts = params.filePath.split(/[\\/]/u);
  return isPublishRootName(parts.at(-5) ?? '') && parts.every(part => !/[. ]$/u.test(part))
    && parts.slice(-4).join('/').toLowerCase() === `versions/${params.releaseId}/${params.relativePath}`;
},
  'A bound material must be below its fixed release version');
const agentMaterialRequest=z.strictObject({...identity,type:z.literal('request'),
  method:z.literal('agent.read-material'),params:agentMaterialParamsSchema,
  timeoutMs:z.number().int().min(1).max(1800000)});
export const signatureParamsSchema = z.strictObject({
  manifestBase64: z.string().min(1).max(Math.ceil(PUBLISH_MAX_MANIFEST_BYTES / 3) * 4),
  manifestSha256: digest, report: z.record(z.string(), z.unknown()).nullable(),
  materialReadings: z.array(z.strictObject({ path: z.string().min(1).max(1024),
    byteSize: z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES), digest })).min(1).max(PUBLISH_MAX_ENTRIES),
  reviewer: z.string().min(1).max(64), signedAt: z.string().min(20).max(30),
  correlationId: uuidSchema, ledgerBase64: z.string().max(MAX_FRAME_BYTES).nullable(),
  publicationBinding: signaturePublicationBindingSchema.optional(),
  recognitionVersion: z.enum(['sensitive-rules-v4', 'sensitive-rules-v5']).optional(),
});
const signatureRequest = z.strictObject({ ...identity, type: z.literal('request'),
  method: z.literal('sensitive.signature'), params: signatureParamsSchema,
  timeoutMs: z.number().int().min(1).max(600_000) }).refine(request=>!request.params.publicationBinding||
    request.params.publicationBinding.workspaceId===request.caseId,'Signature workspace binding mismatch');
export const recoveryCommitContextSchema = z.strictObject({ operationId: uuidSchema,
  requestDigest: digest, inputDigest: digest, preStateDigest: digest.nullable() });
export const recoverySessionParamsSchema = z.strictObject({
  envelopeBase64: z.string().min(1).max(MAX_CASE_FRAME_BYTES - 65536), saltRecordBase64: z.string().min(1).max(8192),
  caseRootIdentity: fileIdentity, recoveryDirectoryIdentity: fileIdentity, inputDigest: digest,
});
const recoverySessionRequest = z.strictObject({ ...identity, type: z.literal('request'),
  method: z.literal('sensitive.recovery-session'), params: recoverySessionParamsSchema,
  timeoutMs: z.number().int().min(1).max(600_000) });
export const recoveryCommandSchema = z.discriminatedUnion('stage', [
  z.strictObject({ ...identity, type: z.literal('recovery.command'), stage: z.literal('confirm'),
    data: z.strictObject({ warningSha256: digest, warningText: z.string().min(1).max(4096), actor: releaseReviewerSchema }) }),
  z.strictObject({ ...identity, type: z.literal('recovery.command'), stage: z.literal('run'),
    data: z.strictObject({ grantId: recoveryGrantIdSchema, commitContext: recoveryCommitContextSchema }) }),
  z.strictObject({ ...identity, type: z.literal('recovery.command'), stage: z.literal('commit'),
    data: z.strictObject({ containerSha256: digest }) }),
]);
export const recoveryStagedViewSchema = z.strictObject({
  operationId: uuidSchema, containerSha256: digest, artifactSha256: digest,
  artifactBytes: z.number().int().min(1).max(CASE_CONTAINER_MAX_BYTES),
  recordCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS), valueCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
});
export const recoveryStateSchema = z.discriminatedUnion('stage', [
  z.strictObject({ ...sequenced, type: z.literal('recovery.state'), stage: z.literal('warning'), data: recoveryWarningViewSchema }),
  z.strictObject({ ...sequenced, type: z.literal('recovery.state'), stage: z.literal('confirmed'), data: recoveryGrantViewSchema }),
  z.strictObject({ ...sequenced, type: z.literal('recovery.state'), stage: z.literal('secret-required'), data: z.strictObject({}) }),
  z.strictObject({ ...sequenced, type: z.literal('recovery.state'), stage: z.literal('staged'), data: recoveryStagedViewSchema }),
]);
export const auditReadParamsSchema = z.strictObject({ logBase64: z.string().max(MAX_FRAME_BYTES),
  logSha256: digest, limit: z.number().int().min(1).max(100) });
export const auditVerifyParamsSchema = z.strictObject({ envelopeBase64: z.string().min(1).max(MAX_CASE_FRAME_BYTES - 65536),
  saltRecordBase64: z.string().min(1).max(8192),
  entities: z.array(auditEntityProjectionSchema).max(SENSITIVE_VAULT_MAX_RECORDS).nullable(),
  documents: z.array(auditDocumentProjectionSchema).max(4096).nullable() });
export const migrationParamsSchema=z.strictObject({oldCaseId:uuidSchema,newCaseId:uuidSchema,
  mode:z.enum(['reencrypt','verify']),envelopeBase64:z.string().min(1).max(700000),
  oldSaltRecordBase64:z.string().min(1).max(8192),newSaltRecordBase64:z.string().min(1).max(8192),
  targetEnvelopeBase64:z.string().min(1).max(700000).nullable()}).refine(value=>value.oldCaseId!==value.newCaseId&&
    (value.mode==='verify')===(value.targetEnvelopeBase64!==null),'Explicit new identity and mode binding');
const migrationRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('sensitive.migrate-vault'),
  params:migrationParamsSchema,timeoutMs:z.number().int().min(1).max(600000)}).refine(value=>value.caseId===value.params.newCaseId);
const auditReadRequest = z.strictObject({ ...identity, type: z.literal('request'), method: z.literal('sensitive.audit-read'),
  params: auditReadParamsSchema, timeoutMs: z.number().int().min(1).max(60_000) });
const auditVerifyRequest = z.strictObject({ ...identity, type: z.literal('request'), method: z.literal('sensitive.audit-verify'),
  params: auditVerifyParamsSchema, timeoutMs: z.number().int().min(1).max(60_000) });
export const sidecarRequestSchema = z.discriminatedUnion('method',[migrationRequest,auditReadRequest,auditVerifyRequest,recoverySessionRequest,signatureRequest,statusRequest,
  mineruRequest,ocrRequest,scanRequest,resolveRequest,vaultSealRequest,manualRequest,regionRequest,
  finalRegionRequest,renderRegionRequest,safeTextRequest,
  inspectPublishRequest,recoverPublishRequest,rollbackPublishRequest,publishSealedRequest,publishPlanRequest,publishPrepareRequest,
  agentMaterialRequest]);
// The engine's receipts, carried through the boundary.  `resultPayload` is what
// the ledger stores and the renderer sees, so the frame's copy is checked for
// the one property that matters at this layer: it is an object, not a scalar, and
// it is the same object the worker reported.  The action's own schema parses it
// on the Main side.
export const caseEngineResultSchema = z.strictObject({engine:z.enum(['sensitive']),state:z.literal('complete'),
  receipt:z.record(z.string(),z.unknown()),productionReady:z.literal(false)});
const safeTextFileSchema=z.strictObject({
  name:z.string().regex(/^(?:documents\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md|safety-report\.json)$/),
  bytes:z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES),sha256:digest,
});
export const publishSafeTextReceiptSchema=z.strictObject({
  releaseId:uuidSchema,contextDigest:digest,reportDigest:digest,
  files:z.array(safeTextFileSchema).min(2).max(65),
}).superRefine((value,ctx)=>{
  const names=value.files.map((file)=>file.name);
  if (names.at(-1)!=='safety-report.json'||new Set(names).size!==names.length
      ||names.slice(0,-1).some((name)=>!name.startsWith('documents/')))
    ctx.addIssue({code:'custom',message:'The package has one final report and unique document names'});
});
export const safeTextEngineResultSchema=z.strictObject({
  engine:z.literal('sensitive'),state:z.literal('complete'),
  operation:z.literal('publish-safe-text'),receipt:publishSafeTextReceiptSchema,
  productionReady:z.literal(false),
});
const publishEngineBase = { engine:z.literal('publish'), state:z.literal('complete'),
  productionReady:z.literal(false) };
const publishRollbackReceiptSchema = z.strictObject({
  releaseId:uuidSchema,
  previousReleaseId:uuidSchema.nullable(),
  current:z.strictObject({releaseId:uuidSchema,manifestSha256:z.string().regex(/^[a-f0-9]{64}$/)}),
}).refine((receipt)=>receipt.releaseId===receipt.current.releaseId,
  'The rollback pointer must name the returned release');
const publishSealedReceiptSchema=z.strictObject({
  current:z.strictObject({releaseId:uuidSchema,manifestSha256:digest}),
  reached:z.array(z.enum(PUBLISH_CHECKPOINTS as unknown as [string,...string[]]))
    .length(PUBLISH_CHECKPOINTS.length).refine((items)=>
      items.every((item,index)=>item===PUBLISH_CHECKPOINTS[index]),
      'A successful publish reaches every engine checkpoint in order'),
});
export const publishPlanReceiptSchema=z.strictObject({releaseId:uuidSchema,
  sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest,candidateContentDigest:digest,
  manifestDigest:digest,
  materialByteSizes:z.array(z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES)).max(PUBLISH_MAX_ENTRIES - 2),
  reportBytes:z.number().int().min(1).max(PUBLISH_MAX_FILE_BYTES),
  indexBytes:z.number().int().min(1).max(PUBLISH_MAX_FILE_BYTES)});
// A result frame has no request method field. The operation discriminator keeps
// the three engine operations from admitting one another's raw state.
export const publishEngineResultSchema = z.discriminatedUnion('operation', [
  z.strictObject({ ...publishEngineBase, operation:z.literal('inspect'), receipt:releaseStatusViewSchema }),
  z.strictObject({ ...publishEngineBase, operation:z.literal('recover'),
    receipt:releaseRecoverViewSchema }),
  z.strictObject({ ...publishEngineBase, operation:z.literal('rollback'),
    receipt:publishRollbackReceiptSchema }),
  z.strictObject({ ...publishEngineBase, operation:z.literal('publish'),
    receipt:publishSealedReceiptSchema }),
  z.strictObject({ ...publishEngineBase, operation:z.literal('plan'),
    receipt:publishPlanReceiptSchema }),
  z.strictObject({ ...publishEngineBase, operation:z.literal('prepare'),
    receipt:publishPlanReceiptSchema }),
]);
export const agentMaterialEngineResultSchema=accessMaterialDisplaySchema.safeExtend({
  engine:z.literal('agent'),state:z.literal('complete'),operation:z.literal('read-material'),
  productionReady:z.literal(false),
});
export const sidecarCancelSchema = z.strictObject({
  ...identity, type: z.literal('cancel'), reason: z.enum(['CANCELLED', 'TIMEOUT']),
});
// Sensitive engine codes are pass-through refusals. Their wire message is fixed
// and cannot quote case text; Main maps the code to the lawyer-facing sentence.
const sensitiveEngineErrorSchema = z.strictObject({
  code: z.string().regex(/^SENSITIVE_[A-Z0-9_]{3,63}$/),
  message: z.literal(ERROR_MESSAGES.INTERNAL_ERROR),
});
export const sidecarMessageSchema = z.discriminatedUnion('type', [
  sidecarRequestSchema,
  recoveryCommandSchema,
  recoveryStateSchema,
  sidecarCancelSchema,
  z.strictObject({ ...sequenced, type: z.literal('progress'), stage: z.enum(['starting', 'checking','converting','loading-model','ready','rendering','recognizing','writing','staging-created','candidate-filled','candidate-prepared','version-committed','pointer-written','pointer-switched','instructions-written','done','recovered','complete']), percent: z.number().int().min(0).max(100) }),
  z.strictObject({ ...sequenced, type: z.literal('result'), result: z.union([z.strictObject({ core: z.literal('ready') }),mineruReadySchema,ocrResultSchema,caseEngineResultSchema,safeTextEngineResultSchema,publishEngineResultSchema,agentMaterialEngineResultSchema]) }),
  z.strictObject({ ...sequenced, type: z.literal('error'),
    error: z.union([errorSchema, sensitiveEngineErrorSchema]) }),
]);
export type SidecarMessage = z.infer<typeof sidecarMessageSchema>;
export type SidecarRequest = z.infer<typeof sidecarRequestSchema>;
export type SidecarCancel = z.infer<typeof sidecarCancelSchema>;
