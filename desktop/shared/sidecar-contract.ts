import { z } from 'zod';
import { ERROR_MESSAGES, errorSchema, uuidSchema } from './ipc-contract.ts';
import { ocrResultSchema } from './ocr-contract.ts';

export const MAX_FRAME_BYTES = 1_048_576;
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
// Control characters are deliberately forbidden in the shared JSON Schema.
// oxlint-disable-next-line no-control-regex
const absolutePath = z.string().min(4).max(1024).regex(/^[A-Za-z]:[\\/][^\u0000-\u001f<>:"|?*]+$/u);
const fileIdentity=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
export const conversionParamsSchema = z.strictObject({inputPath:absolutePath,outputPath:absolutePath,inputIdentity:fileIdentity,outputDirectoryIdentity:fileIdentity,
  format:z.enum(['docx','txt','html','pdf']),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
const convertRequest = z.strictObject({...identity,type:z.literal('request'),method:z.literal('document.convert'),
  params:conversionParamsSchema,timeoutMs:z.number().int().min(1).max(1_800_000)});
const sampleRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('document.pdf-sample'),
  params:conversionParamsSchema.extend({outputPath:absolutePath.regex(/[\\/]pdf-sample\.json$/i),format:z.literal('pdf')}),
  timeoutMs:z.number().int().min(1).max(1_800_000)});
const mineruRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('mineru.initialize'),
  params:z.strictObject({}),timeoutMs:z.number().int().min(1).max(840000)});
export const mineruReadySchema=z.strictObject({engine:z.literal('mineru'),state:z.literal('ready'),device:z.literal('cpu'),
  modelRevision:z.literal('bff20d4ae2bf202df9f45284b4d43681555a97ed'),productionReady:z.literal(false)});
const ocrRequest=z.strictObject({...identity,type:z.literal('request'),method:z.literal('mineru.ocr'),
 params:conversionParamsSchema.extend({format:z.literal('pdf')}),timeoutMs:z.number().int().min(1).max(840000)});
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
export const sidecarRequestSchema = z.discriminatedUnion('method',[statusRequest,convertRequest,sampleRequest,
  mineruRequest,ocrRequest,scanRequest,resolveRequest,vaultSealRequest,manualRequest,regionRequest,
  finalRegionRequest,renderRegionRequest]);
// The engine's receipts, carried through the boundary.  `resultPayload` is what
// the ledger stores and the renderer sees, so the frame's copy is checked for
// the one property that matters at this layer: it is an object, not a scalar, and
// it is the same object the worker reported.  The action's own schema parses it
// on the Main side.
export const caseEngineResultSchema = z.strictObject({engine:z.enum(['sensitive']),state:z.literal('complete'),
  receipt:z.record(z.string(),z.unknown()),productionReady:z.literal(false)});
export const conversionResultSchema = z.strictObject({output:z.enum(['document.md','mineru-request.json']),sha256:z.string().regex(/^[a-f0-9]{64}$/),
  bytes:z.number().int().min(0).max(32*1024*1024),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
export const pdfSampleFileResultSchema=z.strictObject({output:z.literal('pdf-sample.json'),sha256:z.string().regex(/^[a-f0-9]{64}$/),
  bytes:z.number().int().min(1).max(1024*1024),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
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
  sidecarCancelSchema,
  z.strictObject({ ...sequenced, type: z.literal('progress'), stage: z.enum(['starting', 'checking','converting','sampling','loading-model','ready','rendering','recognizing','writing','complete']), percent: z.number().int().min(0).max(100) }),
  z.strictObject({ ...sequenced, type: z.literal('result'), result: z.union([z.strictObject({ core: z.literal('ready') }),conversionResultSchema,pdfSampleFileResultSchema,mineruReadySchema,ocrResultSchema,caseEngineResultSchema]) }),
  z.strictObject({ ...sequenced, type: z.literal('error'),
    error: z.union([errorSchema, sensitiveEngineErrorSchema]) }),
]);
export type SidecarMessage = z.infer<typeof sidecarMessageSchema>;
export type SidecarRequest = z.infer<typeof sidecarRequestSchema>;
export type SidecarCancel = z.infer<typeof sidecarCancelSchema>;
