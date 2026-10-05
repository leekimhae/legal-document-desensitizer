import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';
import {
  SENSITIVE_REGION_MAX_DOCUMENTS, SENSITIVE_REGION_MAX_OUTPUT_BYTES,
  SENSITIVE_REGION_MAX_PAGES, SENSITIVE_REGION_MAX_PIXELS, SENSITIVE_REGION_MAX_SIDE,
} from './region-contract.ts';

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const documentId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const page = z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES);
const count = z.number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS * 2000);
const workerPageBase = z.strictObject({
  documentId, page,
  name: z.string().regex(/^page-\d{4}-\d{4}\.png$/),
  bytes: z.number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  sha256: sha,
  boxCount: z.number().int().min(0).max(2000),
  boxPixelCount: count, changedPixelCount: count, filledPixelCount: count,
  outsideChangedPixelCount: z.literal(0),
  inputPixelSha256: sha, outputPixelSha256: sha,
  reencoded: z.boolean(),
});
const checkPaintStats = (value: Omit<z.infer<typeof workerPageBase>, 'name'>,
  context: z.RefinementCtx) => {
  if ((value.boxCount > 0) !== value.reencoded
      || (value.boxCount > 0) !== (value.changedPixelCount > 0)
      || value.changedPixelCount > value.boxPixelCount
      || value.filledPixelCount !== value.boxPixelCount
      || (value.boxCount === 0 && value.inputPixelSha256 !== value.outputPixelSha256)
      || (value.boxCount > 0 && value.inputPixelSha256 === value.outputPixelSha256))
    context.addIssue({ code: 'custom', message: 'Paint statistics disagree' });
};
const workerPage = workerPageBase.superRefine(checkPaintStats);
export const regionWorkerReceiptSchema = z.strictObject({
  planDigest: sha, contextDigest: sha,
  pages: z.array(workerPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
});
export type RegionWorkerReceipt = z.infer<typeof regionWorkerReceiptSchema>;

const manifestPage = workerPageBase.omit({ name: true }).extend({
  width: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  sourceSha256: sha,
}).superRefine(checkPaintStats);
export const regionManifestSchema = z.strictObject({
  version: z.literal('region-manifest-v1'), workspaceId: uuidSchema,
  planDigest: sha, contextDigest: sha,
  pages: z.array(manifestPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  renderDigest: sha,
});
export type RegionManifest = z.infer<typeof regionManifestSchema>;

export const regionRenderResultSchema = regionManifestSchema.omit({ version: true, workspaceId: true });
export const regionPageResultSchema = z.strictObject({
  documentId, page, renderDigest: sha, sha256: sha,
  bytes: z.number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  image: z.string().min(1).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4),
});
