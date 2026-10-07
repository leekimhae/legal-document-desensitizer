import { z } from 'zod';
import { sensitivePolicySchema } from './sensitive-contract.ts';
export const legacyExportReceiptSchema=z.strictObject({sourceWorkspaceId:z.uuid(),releaseId:z.uuid(),
  manifestSha256:z.string().regex(/^[a-f0-9]{64}$/u),files:z.number().int().min(1).max(2048),
  bytes:z.number().int().min(1).max(68719476736),verified:z.literal(true)});
export const migrationSignatureHistorySchema=z.strictObject({sourceWorkspaceId:z.uuid(),format:z.literal('release-signature-v1'),
  releaseId:z.uuid(),reviewer:z.string().min(1).max(80),signedAt:z.string().min(1).max(40),
  manifestSha256:z.string().regex(/^[a-f0-9]{64}$/u),recordDigest:z.string().regex(/^[a-f0-9]{32}$/u)});
export const migrationViewSchema = z.strictObject({ sourceWorkspaceId: z.uuid(), sourceDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  originals: z.number().int().min(0).max(256), historyFiles: z.number().int().min(1).max(4096),
  decisions: z.number().int().min(0).max(20000), batches: z.number().int().min(0).max(20000),
  manualActs: z.number().int().min(0).max(2000), publications: z.number().int().min(0).max(4096),
  signatures: z.number().int().min(0).max(4096), hasEncryptedMapping: z.boolean(),
  signatureHistory:z.array(migrationSignatureHistorySchema).max(50),signatureHistoryTruncated:z.boolean(),
  legacyState:z.strictObject({hasScan:z.boolean(),hasResolution:z.boolean(),hasRegion:z.boolean(),
    hasPreviewConfirmation:z.boolean(),policy:sensitivePolicySchema.nullable()}).optional(),
  legacyPublications:z.array(z.strictObject({releaseId:z.uuid(),manifestSha256:z.string().regex(/^[a-f0-9]{64}$/u),
    entryCount:z.number().int().min(1).max(2048),byteCount:z.number().int().min(0).max(68719476736)})).max(4096).optional(),
  pendingOperations:z.array(z.strictObject({operationId:z.uuid(),targetWorkspaceId:z.uuid(),
    state:z.enum(['needs-reconcile','registered'])})).max(64).optional(),
  requiresNewReview: z.literal(true) });
export type MigrationView = z.infer<typeof migrationViewSchema>;
export const migrationReceiptSchema = z.strictObject({ operationId: z.uuid(), sourceWorkspaceId: z.uuid(),
  targetWorkspaceId: z.uuid(), provenanceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  originals: z.number().int().min(0).max(256), historyFiles: z.number().int().min(1).max(4096),
  mappingAuthenticated: z.boolean(), requiresNewReview: z.literal(true) });
