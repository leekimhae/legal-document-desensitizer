import { PDF_OCR_MAX_PAGES } from './pdf-ocr-limits.ts';
import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';

export const pdfReasonSchema = z.enum(['NO_TEXT_LAYER', 'SPARSE_TEXT', 'GARBLED_TEXT', 'REPEATED_GLYPHS',
  'IMAGE_DOMINANT', 'MARKITDOWN_FAILED', 'TEXT_LOSS']);
const reasons = z.array(pdfReasonSchema).max(7);
export const pdfPageMetricSchema = z.strictObject({ page: z.number().int().min(1).max(PDF_OCR_MAX_PAGES), chars: z.number().int().min(0).max(1_000_000),
  badChars: z.number().int().min(0).max(1_000_000), imageCoveragePermille: z.number().int().min(0).max(1000), reasons });
export const pdfQualitySchema = z.strictObject({ policyVersion: z.literal('pdf-text-v1'), pageCount: z.number().int().min(1).max(PDF_OCR_MAX_PAGES),
  totalChars: z.number().int().min(0).max(200_000_000), reasons: reasons.min(1), pages: z.array(pdfPageMetricSchema).min(1).max(PDF_OCR_MAX_PAGES) });

export function samplePageNumbers(pageCount:number):number[] {
  if(!Number.isInteger(pageCount)||pageCount<1||pageCount>PDF_OCR_MAX_PAGES)throw new RangeError('INVALID_PAGE_COUNT');
  return [...new Set([1,Math.ceil(pageCount/4),Math.ceil(pageCount/2),Math.ceil(3*pageCount/4),pageCount])].sort((a,b)=>a-b);
}
const sampleReasons=new Set(['NO_TEXT_LAYER','SPARSE_TEXT','GARBLED_TEXT','REPEATED_GLYPHS','IMAGE_DOMINANT']);
export function preferredPdfEngine(samples:ReadonlyArray<z.infer<typeof pdfPageMetricSchema>>):'markitdown'|'mineru' {
  return samples.some(page=>page.reasons.some(reason=>sampleReasons.has(reason)))?'mineru':'markitdown';
}
export const pdfSampleResultSchema=z.strictObject({policyVersion:z.literal('pdf-route-v1'),pageCount:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),
  totalChars:z.number().int().min(0).max(5_000_000),samplePages:z.array(z.number().int().min(1).max(PDF_OCR_MAX_PAGES)).min(1).max(5),
  pages:z.array(pdfPageMetricSchema).min(1).max(5),reasons,
  preferredEngine:z.enum(['markitdown','mineru']),sourceSha256:z.string().regex(/^[a-f0-9]{64}$/)}).superRefine((value,ctx)=>{
    const issue=(message:string)=>ctx.addIssue({code:'custom',message});
    if(value.pageCount<1||value.pageCount>PDF_OCR_MAX_PAGES)return;
    if(value.pages.some(page=>page.badChars>page.chars))issue('badChars exceeds chars');
    if(JSON.stringify(value.samplePages)!==JSON.stringify(samplePageNumbers(value.pageCount)))issue('sample pages mismatch');
    if(JSON.stringify(value.pages.map(page=>page.page))!==JSON.stringify(value.samplePages))issue('page metrics mismatch');
    if(value.totalChars!==value.pages.reduce((sum,page)=>sum+page.chars,0))issue('total chars mismatch');
    const aggregated=[...new Set(value.pages.flatMap(page=>page.reasons))].sort();
    if(JSON.stringify(value.reasons)!==JSON.stringify(aggregated))issue('sample reasons mismatch');
    if(value.preferredEngine!==preferredPdfEngine(value.pages))issue('preferred engine mismatch');
  });
export type PdfSampleResult=z.infer<typeof pdfSampleResultSchema>;
export const mineruHandoffSchema = z.strictObject({ schemaVersion: z.literal(1), engine: z.literal('mineru'),
  state: z.literal('pending-runtime'), workspaceId: uuidSchema, materialId: uuidSchema, jobId: uuidSchema,
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/), quality: pdfQualitySchema });
export type MineruHandoff = z.infer<typeof mineruHandoffSchema>;
