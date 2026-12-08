import { z } from 'zod';
import {
  SENSITIVE_REGION_MAX_CASE_PAGES, SENSITIVE_REGION_MAX_DOCUMENTS, SENSITIVE_REGION_MAX_PAGES,
  SENSITIVE_REGION_MAX_SIDE,
  SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE,
} from './region-contract.ts';
import { SENSITIVE_MAX_CASE_FINDINGS, SENSITIVE_RESOLUTION_VERSION, type CaseScanReceipt,
  type SensitiveResolutionReceipt } from './sensitive-contract.ts';

export const FINAL_REGIONS_VERSION = 'sensitive-final-regions-v1';
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const docId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const rowId = z.string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const ruleId = z.string().regex(/^rule-\d{6}$/);
const blockId = z.string().regex(/^p\d{4}-b\d{4}$/);
const coordinate = z.number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bbox = z.tuple([coordinate, coordinate, coordinate, coordinate]);
const fill = z.tuple([z.literal(0), z.literal(0), z.literal(0), z.literal(255)]);

const box = z.strictObject({
  blockId, page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox, fill,
  rowIds: z.array(rowId).max(SENSITIVE_MAX_CASE_FINDINGS),
  ruleIds: z.array(ruleId).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
}).refine((value) => value.rowIds.length + value.ruleIds.length > 0,
  'A final box must name a standing decision or manual rule');

const page = z.strictObject({
  page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  imageSha256: sha,
  boxes: z.array(box).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
});
const material = z.strictObject({
  documentId: docId, pages: z.array(page).min(1).max(SENSITIVE_REGION_MAX_PAGES),
});

export const finalRegionPlanSchema = z.strictObject({
  finalRegionVersion: z.literal(FINAL_REGIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  sourceDigest: sha, resolutionDigest: sha, decisionDigest: sha, manualDigest: sha,
  contextDigest: sha, planDigest: sha,
  fill, publishable: z.boolean(),
  blockers: z.array(z.enum(['UNRESOLVED_CONFLICT', 'UNDECIDED'])).max(2),
  materials: z.array(material).max(SENSITIVE_REGION_MAX_DOCUMENTS),
}).superRefine((value, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (value.publishable !== (value.blockers.length === 0)
      || new Set(value.blockers).size !== value.blockers.length)
    issue('Blockers and publishability disagree');
  if (value.materials.reduce((total, item) => total + item.pages.length, 0) > SENSITIVE_REGION_MAX_CASE_PAGES)
    issue('Too many pages in the case');
  const documents = new Set<string>();
  for (const item of value.materials) {
    if (documents.has(item.documentId)) issue('Duplicate document');
    documents.add(item.documentId);
    for (const [index, onePage] of item.pages.entries()) {
      // The worker paints one verified OCR file at a time. Its dimensions are
      // bounded by the OCR side limit in the page schema above.
      if (onePage.page !== index + 1) issue('Invalid page sequence');
      const blocks = new Set<string>();
      for (const oneBox of onePage.boxes) {
        const [left, top, right, bottom] = oneBox.bbox;
        if (oneBox.page !== onePage.page || !oneBox.blockId.startsWith(`p${String(onePage.page).padStart(4, '0')}-`)
            || left >= right || top >= bottom || right > onePage.width || bottom > onePage.height)
          issue('Box is outside its OCR page');
        if (blocks.has(oneBox.blockId)) issue('Duplicate OCR block box');
        blocks.add(oneBox.blockId);
        if (new Set(oneBox.rowIds).size !== oneBox.rowIds.length
            || new Set(oneBox.ruleIds).size !== oneBox.ruleIds.length)
          issue('Duplicate box origin');
      }
    }
  }
});

export type FinalRegionPlan = z.infer<typeof finalRegionPlanSchema>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** A final page must use the scan that still describes the resolved source.
 * Resolution adds case-wide mention/identity fields and replaces a scan's local
 * token, so compare the original finding fields after omitting those additions. */
export function regionSourceMatchesScan(policy: { enabled: readonly string[] },
scan: Pick<CaseScanReceipt, 'enabled' | 'documents' | 'ruleSetVersion'>,
resolution: Pick<SensitiveResolutionReceipt, 'enabled' | 'documents' | 'ruleSetVersion'>): boolean {
  if (scan.ruleSetVersion !== resolution.ruleSetVersion || canonical(policy.enabled) !== canonical(scan.enabled)
    || canonical(policy.enabled) !== canonical(resolution.enabled)
    || scan.documents.length !== resolution.documents.length) return false;
  for (let index = 0; index < scan.documents.length; index += 1) {
    const scanned = scan.documents[index];
    const resolved = resolution.documents[index];
    if (scanned.documentId !== resolved.documentId
      || scanned.textSha256 !== resolved.textSha256
      || scanned.textLength !== resolved.textLength
      || scanned.findings.length !== resolved.findings.length) return false;
    for (let position = 0; position < scanned.findings.length; position += 1) {
      const base = Object.fromEntries(Object.entries(resolved.findings[position])
        .filter(([key]) => !['mentionId', 'entityId', 'suggestedToken'].includes(key)));
      const scannedBase = Object.fromEntries(Object.entries(scanned.findings[position])
        .filter(([key]) => key !== 'suggestedToken'));
      if (canonical(base) !== canonical(scannedBase)) return false;
    }
  }
  return true;
}

async function digest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Synchronous shape checks stay usable by Zod at the IPC boundary; the digest
// check is explicit because WebCrypto is asynchronous in both Main and Renderer.
export async function verifyFinalRegionPlanDigests(plan: FinalRegionPlan): Promise<boolean> {
  const context = {
    sourceDigest: plan.sourceDigest, resolutionDigest: plan.resolutionDigest,
    decisionDigest: plan.decisionDigest, manualDigest: plan.manualDigest,
  };
  if (await digest(context) !== plan.contextDigest) return false;
  const { planDigest, ...payload } = plan;
  return await digest(payload) === planDigest;
}
