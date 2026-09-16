import { z } from 'zod';
import { errorSchema, uuidSchema } from './ipc-contract.ts';
import { ocrResultSchema } from './ocr-contract.ts';

export const MAX_FRAME_BYTES = 1_048_576;
export const CANCEL_GRACE_MS = 1_000;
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
export const sidecarRequestSchema = z.discriminatedUnion('method',[statusRequest,convertRequest,sampleRequest,mineruRequest,ocrRequest]);
export const conversionResultSchema = z.strictObject({output:z.enum(['document.md','mineru-request.json']),sha256:z.string().regex(/^[a-f0-9]{64}$/),
  bytes:z.number().int().min(0).max(32*1024*1024),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
export const pdfSampleFileResultSchema=z.strictObject({output:z.literal('pdf-sample.json'),sha256:z.string().regex(/^[a-f0-9]{64}$/),
  bytes:z.number().int().min(1).max(1024*1024),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)});
export const sidecarCancelSchema = z.strictObject({
  ...identity, type: z.literal('cancel'), reason: z.enum(['CANCELLED', 'TIMEOUT']),
});
export const sidecarMessageSchema = z.discriminatedUnion('type', [
  sidecarRequestSchema,
  sidecarCancelSchema,
  z.strictObject({ ...sequenced, type: z.literal('progress'), stage: z.enum(['starting', 'checking','converting','sampling','loading-model','ready','rendering','recognizing','writing','complete']), percent: z.number().int().min(0).max(100) }),
  z.strictObject({ ...sequenced, type: z.literal('result'), result: z.union([z.strictObject({ core: z.literal('ready') }),conversionResultSchema,pdfSampleFileResultSchema,mineruReadySchema,ocrResultSchema]) }),
  z.strictObject({ ...sequenced, type: z.literal('error'), error: errorSchema }),
]);
export type SidecarMessage = z.infer<typeof sidecarMessageSchema>;
export type SidecarRequest = z.infer<typeof sidecarRequestSchema>;
export type SidecarCancel = z.infer<typeof sidecarCancelSchema>;
