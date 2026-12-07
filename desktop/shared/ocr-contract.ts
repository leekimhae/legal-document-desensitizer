import { PDF_OCR_MAX_JSON_BYTES, PDF_OCR_MAX_PAGES, PDF_OCR_MAX_TOTAL_BYTES } from './pdf-ocr-limits.ts';
import { z } from 'zod';
import { pdfReasonSchema } from './pdf-routing-contract.ts';

const sha=z.string().regex(/^[a-f0-9]{64}$/),coord=z.number().min(-1e6).max(1e6);
const artifact=z.strictObject({path:z.string().regex(/^(?:document\.md|pages\/page-\d{4}\.png|crops\/p\d{4}-b\d{4}\.png)$/),sha256:sha,bytes:z.number().int().min(1).max(32*1024*1024)});
const bbox=z.tuple([coord,coord,coord,coord]);
const page=z.strictObject({page:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),width:z.number().int().min(1).max(2400),height:z.number().int().min(1).max(2400),
 pdfWidth:z.number().positive().max(14400),pdfHeight:z.number().positive().max(14400),rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),
 cropBox:bbox,pixelToPdf:z.tuple([coord,coord,coord,coord,coord,coord]),image:artifact});
// Only inert table markup is retained. No URI-bearing attributes or style/script.
export function inertTableHtml(value:string):boolean {
 if(!value.startsWith('<table>')||!value.endsWith('</table>'))return false;
 const stack:string[]=[];
 const tokens=value.match(/<[^>]*>|[^<]+/g)??[];
 if(tokens.join('')!==value)return false;
 for(const token of tokens){
  if(!token.startsWith('<'))continue;
  const m=/^<(\/?)(table|thead|tbody|tfoot|tr|td|th|br)((?: (?:colspan|rowspan)="(?:[1-9]|[1-9][0-9]|100)")*)>$/.exec(token);
  if(!m||m[3]&&!['td','th'].includes(m[2]))return false;
  if(m[2]==='br'){if(m[1]||m[3])return false;continue;}
  if(m[1]){if(m[3]||stack.pop()!==m[2])return false;}else stack.push(m[2]);
 }
 return stack.length===0;
}
const maxPdfBlocks = PDF_OCR_MAX_PAGES * 2000;
const block=z.strictObject({id:z.string().regex(/^p\d{4}-b\d{4}$/),kind:z.enum(['paragraph','table','image']),sourceType:z.string().min(1).max(64).regex(/^[a-z_]+$/),
 page:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),bbox,pdfQuad:z.tuple([coord,coord,coord,coord,coord,coord,coord,coord]),text:z.string().max(1_000_000),html:z.string().max(1_000_000).nullable(),crop:artifact.nullable()});
export const ocrDocumentSchema=z.strictObject({schemaVersion:z.literal(1),engine:z.literal('mineru'),productionReady:z.boolean(),sourceSha256:sha,
 pageCount:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),markdown:artifact,pages:z.array(page).min(1).max(PDF_OCR_MAX_PAGES),blocks:z.array(block).max(maxPdfBlocks)}).superRefine((doc,ctx)=>{
 const invalid=()=>ctx.addIssue({code:'custom',message:'Invalid OCR provenance'});
 if(doc.pages.length!==doc.pageCount||doc.markdown.path!=='document.md')invalid();
 const ids=new Set<string>(),paths=new Set<string>(['document.md']);let total=doc.markdown.bytes;
 for(const [i,p] of doc.pages.entries()){
  if(p.page!==i+1||p.image.path!==`pages/page-${String(p.page).padStart(4,'0')}.png`||p.cropBox[0]>=p.cropBox[2]||p.cropBox[1]>=p.cropBox[3])invalid();
  const [a,b,c,d]=p.pixelToPdf;if(Math.abs(a*d-b*c)<1e-12)invalid();
  paths.add(p.image.path);total+=p.image.bytes;
 }
 const counts=new Map<number,number>();
 for(const b of doc.blocks){
  const p=doc.pages[b.page-1],n=(counts.get(b.page)??0)+1;counts.set(b.page,n);
  if(n>2000||ids.has(b.id)||!b.id.startsWith(`p${String(b.page).padStart(4,'0')}-`)){invalid();continue;}ids.add(b.id);
  if(!p){invalid();continue;}
  const [x0,y0,x1,y1]=b.bbox;
  if(x0<0||y0<0||x1>p.width||y1>p.height||x0>=x1||y0>=y1)invalid();
  const [a,c,bm,d,e,f]=p.pixelToPdf;
  for(const [i,[x,y]] of [[x0,y0],[x1,y0],[x1,y1],[x0,y1]].entries()){
   if(Math.abs(b.pdfQuad[i*2]-(a*x+bm*y+e))>.02||Math.abs(b.pdfQuad[i*2+1]-(c*x+d*y+f))>.02)invalid();
  }
  if(b.kind==='table'?b.html===null||!inertTableHtml(b.html):b.html!==null)invalid();
  if(b.kind==='paragraph'?b.crop!==null:b.crop===null)invalid();
  if(b.crop){if(b.crop.path!==`crops/${b.id}.png`||paths.has(b.crop.path))invalid();paths.add(b.crop.path);total+=b.crop.bytes;}
 }
 if(total>PDF_OCR_MAX_TOTAL_BYTES)ctx.addIssue({code:'custom',message:'DOCUMENT_LIMIT_EXCEEDED'});
});
// A structured text page has no pixels or PDF coordinates. Image-region
// redaction remains reserved for the original, raster-backed PDF schema.
export const structuredTextDocumentSchema=z.strictObject({
 schemaVersion:z.literal(1),engine:z.literal('mineru'),format:z.enum(['docx','html','txt']),
 productionReady:z.boolean(),sourceSha256:sha,pageCount:z.number().int().min(1).max(20),
 markdown:z.strictObject({path:z.literal('document.md'),sha256:sha,bytes:z.number().int().min(0).max(32*1024*1024)}),
 pages:z.array(z.strictObject({page:z.number().int().min(1).max(20)})).min(1).max(20),
 blocks:z.array(z.strictObject({page:z.number().int().min(1).max(20),
  kind:z.enum(['paragraph','heading','table','list-item']),text:z.string().max(32*1024*1024)})).max(40000),
}).superRefine((doc,ctx)=>{
 const counts=new Map<number,number>();let last=0;
 if(doc.pages.length!==doc.pageCount||doc.pages.some((page,index)=>page.page!==index+1))
  ctx.addIssue({code:'custom',message:'Invalid logical pages'});
 for(const block of doc.blocks){
  const count=(counts.get(block.page)??0)+1;
  if(block.page<last||block.page>doc.pageCount||count>2000){
   ctx.addIssue({code:'custom',message:'Invalid logical block order'});break;
  }
  last=block.page;counts.set(last,count);
 }
});
export const paddleDocumentSchema=z.union([ocrDocumentSchema,structuredTextDocumentSchema]);
export type OcrDocument=z.infer<typeof ocrDocumentSchema>;
// `ocr-quality-v1`: measured, never inferred.  Every number is an integer so the
// report cannot drift between the Python worker and this validator.
export const LOW_CONFIDENCE_MEAN_LOGPROB_MILLI=-1500;
// Per sampled page: the routing baseline (`pdf-route-v1`, text layer) beside the
// OCR measurement of the same page, plus a fixed verdict.  No subjective score.
export const sampleComparisonSchema=z.strictObject({page:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),
 sample:z.strictObject({chars:z.number().int().min(0).max(1_000_000),badChars:z.number().int().min(0).max(1_000_000),
  imageCoveragePermille:z.number().int().min(0).max(1000),reasons:z.array(pdfReasonSchema).max(7)}),
 ocr:z.strictObject({chars:z.number().int().min(0).max(1_000_000),badChars:z.number().int().min(0).max(1_000_000),
  meanLogprobMilli:z.number().int().min(-1_000_000).max(0).nullable()}),
 verdict:z.enum(['recovered','ocr-thin','ocr-empty','both-empty','consistent'])});
export type SampleComparison=z.infer<typeof sampleComparisonSchema>;
const confidenceReasonSchema=z.enum(['LOGPROBS_UNAVAILABLE','MODEL_GENERATE_UNAVAILABLE','SCORED_OUTPUT_UNAVAILABLE','SCORED_PATCH_FAILED']);
const confidenceSchema=z.strictObject({available:z.boolean(),tokenCount:z.number().int().min(0).max(40_000_000_000),
 meanLogprobMilli:z.number().int().min(-1_000_000).max(0).nullable(),minLogprobMilli:z.number().int().min(-1_000_000).max(0).nullable(),
 perplexityMilli:z.number().int().min(1000).max(1_000_000_000).nullable(),
 scoredBlocks:z.number().int().min(0).max(maxPdfBlocks),totalBlocks:z.number().int().min(0).max(maxPdfBlocks),reason:confidenceReasonSchema.nullable()});
function validConfidence(value:z.infer<typeof confidenceSchema>):boolean {
 if(value.scoredBlocks>value.totalBlocks)return false;
 if(value.available)return value.reason===null&&value.tokenCount>0&&value.meanLogprobMilli!==null&&
  value.minLogprobMilli!==null&&value.perplexityMilli!==null&&value.minLogprobMilli<=value.meanLogprobMilli&&value.minLogprobMilli<=0;
 return value.reason!==null&&value.tokenCount===0&&value.meanLogprobMilli===null&&value.minLogprobMilli===null&&value.perplexityMilli===null;
}
const pageQualitySchema=z.strictObject({page:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),chars:z.number().int().min(0).max(2_000_000),
 badChars:z.number().int().min(0).max(2_000_000),blank:z.boolean(),lowConfidence:z.boolean(),confidence:confidenceSchema});
export const ocrQualityBase=z.strictObject({policyVersion:z.literal('ocr-quality-v1'),pageCount:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),
 totalChars:z.number().int().min(0).max(32*1024*1024),totalBadChars:z.number().int().min(0).max(32*1024*1024),
 blankRatePermille:z.number().int().min(0).max(1000),garbledRatePermille:z.number().int().min(0).max(1000),
 blankPages:z.array(z.number().int().min(1).max(PDF_OCR_MAX_PAGES)).max(PDF_OCR_MAX_PAGES),lowConfidencePages:z.array(z.number().int().min(1).max(PDF_OCR_MAX_PAGES)).max(PDF_OCR_MAX_PAGES),
 confidence:confidenceSchema,pages:z.array(pageQualitySchema).min(1).max(PDF_OCR_MAX_PAGES)});
export const ocrQualitySchema=ocrQualityBase.superRefine((quality,ctx)=>{
 const invalid=()=>ctx.addIssue({code:'custom',message:'Invalid OCR quality report'});
 if(quality.pages.length!==quality.pageCount)return invalid();
 for(const [index,page] of quality.pages.entries()){
  if(page.page!==index+1||page.badChars>page.chars||page.blank!==(page.chars===0)||!validConfidence(page.confidence))return invalid();
  const low=page.chars>0&&page.confidence.available&&page.confidence.meanLogprobMilli!==null&&page.confidence.meanLogprobMilli<=LOW_CONFIDENCE_MEAN_LOGPROB_MILLI;
  if(page.lowConfidence!==low)return invalid();
 }
 if(quality.totalChars!==quality.pages.reduce((sum,page)=>sum+page.chars,0))return invalid();
 if(quality.totalBadChars!==quality.pages.reduce((sum,page)=>sum+page.badChars,0))return invalid();
 const blanks=quality.pages.filter(page=>page.blank).map(page=>page.page),lows=quality.pages.filter(page=>page.lowConfidence).map(page=>page.page);
 if(JSON.stringify(quality.blankPages)!==JSON.stringify(blanks)||JSON.stringify(quality.lowConfidencePages)!==JSON.stringify(lows))return invalid();
 if(quality.blankRatePermille!==Math.floor(blanks.length*1000/quality.pageCount))return invalid();
 if(quality.garbledRatePermille!==(quality.totalChars===0?0:Math.floor(quality.totalBadChars*1000/quality.totalChars)))return invalid();
 if(quality.confidence.totalBlocks!==quality.pages.reduce((sum,page)=>sum+page.confidence.totalBlocks,0))return invalid();
 if(quality.confidence.scoredBlocks!==quality.pages.reduce((sum,page)=>sum+page.confidence.scoredBlocks,0))return invalid();
 if(!validConfidence(quality.confidence))return invalid();
 const scored=quality.pages.map(page=>page.confidence).filter(item=>item.available);
 if(quality.confidence.available){
  if(quality.confidence.tokenCount!==scored.reduce((sum,item)=>sum+item.tokenCount,0))return invalid();
  if(quality.confidence.minLogprobMilli!==Math.min(...scored.map(item=>item.minLogprobMilli as number)))return invalid();
 }else if(quality.confidence.scoredBlocks!==0)return invalid();
});
export type OcrQuality=z.infer<typeof ocrQualitySchema>;
export const ocrResultSchema=z.strictObject({engine:z.literal('mineru'),state:z.literal('ocr-complete'),output:z.literal('ocr.json'),sha256:sha,
 bytes:z.number().int().min(1).max(PDF_OCR_MAX_JSON_BYTES),sourceSha256:sha,pageCount:z.number().int().min(1).max(PDF_OCR_MAX_PAGES),quality:ocrQualitySchema,productionReady:z.boolean()}).superRefine((result,ctx)=>{
 if(result.quality.pageCount!==result.pageCount)ctx.addIssue({code:'custom',message:'Invalid OCR quality provenance'});
});
export function ocrArtifacts(doc:OcrDocument){return [doc.markdown,...doc.pages.map(p=>p.image),...doc.blocks.flatMap(b=>b.crop?[b.crop]:[])];}
// The public quality report: engine measurements plus the routing baseline.
// It repeats no recognised text and no path, so it is safe to expose through IPC summaries.
export const ocrQualityReportSchema=z.strictObject({...ocrQualityBase.shape,
 sampleComparison:z.array(sampleComparisonSchema).min(1).max(5).nullable()});
export type OcrQualityReport=z.infer<typeof ocrQualityReportSchema>;
