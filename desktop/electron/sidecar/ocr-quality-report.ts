import { type OcrQuality, type OcrQualityReport, type SampleComparison, ocrQualityReportSchema } from '../../shared/ocr-contract.ts';
import { type PdfSampleResult } from '../../shared/pdf-routing-contract.ts';

// A text layer that cannot be trusted must not be treated as a baseline for
// "how much text this page really has"; those pages are expected to be the
// ones OCR recovers.
const UNUSABLE=new Set(['NO_TEXT_LAYER','SPARSE_TEXT','GARBLED_TEXT']);

/** Fixed, text-free verdict for one sampled page. No subjective score. */
export function sampleVerdict(sample:{chars:number;reasons:readonly string[]},ocr:{chars:number}):SampleComparison['verdict'] {
 if(ocr.chars===0)return sample.chars===0?'both-empty':'ocr-empty';
 if(sample.chars===0||sample.reasons.some(reason=>UNUSABLE.has(reason)))return 'recovered';
 if(ocr.chars*100<sample.chars*50)return 'ocr-thin';
 return 'consistent';
}

/** The public quality report: engine measurements plus the routing baseline. */
export function ocrQualityReport(quality:OcrQuality,sample:PdfSampleResult|null):OcrQualityReport {
 return ocrQualityReportSchema.parse({...quality,sampleComparison:sample?compare(quality,sample):null});
}

function compare(quality:OcrQuality,sample:PdfSampleResult):SampleComparison[] {
 if(sample.pageCount!==quality.pageCount)throw new RangeError('OCR_PAGE_COUNT_MISMATCH');
 const byPage=new Map(quality.pages.map(page=>[page.page,page]));
 return sample.samplePages.map((number,index)=>{
  const source=sample.pages[index],ocr=byPage.get(number);
  if(!source||!ocr||source.page!==number)throw new RangeError('OCR_SAMPLE_PAGE_MISMATCH');
  const mean=ocr.confidence.available?ocr.confidence.meanLogprobMilli:null;
  const item={chars:ocr.chars,badChars:ocr.badChars,meanLogprobMilli:mean};
  return {page:number,sample:{chars:source.chars,badChars:source.badChars,imageCoveragePermille:source.imageCoveragePermille,reasons:source.reasons},
   ocr:item,verdict:sampleVerdict(source,ocr)};
 });
}
