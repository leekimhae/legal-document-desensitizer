// Synthetic `ocr-quality-v1` reports for contract tests. The numbers are fixed,
// never derived from the code under test, so a report that changes shape fails
// loudly instead of agreeing with itself.
import { samplePageNumbers } from '../../../desktop/shared/pdf-routing-contract.ts';

const sampleReasons = new Set(['NO_TEXT_LAYER', 'SPARSE_TEXT', 'GARBLED_TEXT', 'REPEATED_GLYPHS', 'IMAGE_DOMINANT']);
const unavailable = reason => ({ available: false, tokenCount: 0, meanLogprobMilli: null, minLogprobMilli: null,
  perplexityMilli: null, scoredBlocks: 0, totalBlocks: 1, reason });

/** An unscored report: the pinned model could not report log-probabilities. */
export function qualityReport(pages = 1, chars = 3, reason = 'MODEL_GENERATE_UNAVAILABLE') {
  const detail = Array.from({ length: pages }, (unused, index) => ({ page: index + 1, chars, badChars: 0,
    blank: chars === 0, lowConfidence: false, confidence: unavailable(reason) }));
  const blanks = chars === 0 ? detail.map(page => page.page) : [];
  return { policyVersion: 'ocr-quality-v1', pageCount: pages, totalChars: chars * pages, totalBadChars: 0,
    blankRatePermille: Math.floor(blanks.length * 1000 / pages), garbledRatePermille: 0, blankPages: blanks,
    lowConfidencePages: [], confidence: { ...unavailable(reason), totalBlocks: pages }, pages: detail };
}

/** One entry per page; `null` marks a page the model could not score. */
export function scoredReport(pages, chars = 3, reason = 'LOGPROBS_UNAVAILABLE') {
  const confidence = logprobs => logprobs === null
    ? { ...unavailable(reason), totalBlocks: 1 }
    : { available: true, tokenCount: logprobs.length, meanLogprobMilli: Math.round(logprobs.reduce((a, b) => a + b, 0) * 1000 / logprobs.length),
      minLogprobMilli: Math.round(Math.min(...logprobs) * 1000), perplexityMilli: Math.round(Math.exp(-logprobs.reduce((a, b) => a + b, 0) / logprobs.length) * 1000),
      scoredBlocks: 1, totalBlocks: 1, reason: null };
  const detail = pages.map((logprobs, index) => ({ page: index + 1, chars, badChars: 0, blank: chars === 0,
    lowConfidence: chars > 0 && confidence(logprobs).available && confidence(logprobs).meanLogprobMilli <= -1500,
    confidence: confidence(logprobs) }));
  const scored = detail.filter(page => page.confidence.available);
  const tokens = scored.reduce((sum, page) => sum + page.confidence.tokenCount, 0);
  const document = tokens === 0 ? { ...unavailable(reason), totalBlocks: detail.length }
    : { available: true, tokenCount: tokens,
      meanLogprobMilli: Math.round(scored.reduce((sum, page) => sum + page.confidence.meanLogprobMilli * page.confidence.tokenCount, 0) / tokens),
      minLogprobMilli: Math.min(...scored.map(page => page.confidence.minLogprobMilli)),
      perplexityMilli: Math.round(Math.exp(-scored.reduce((sum, page) => sum + page.confidence.meanLogprobMilli * page.confidence.tokenCount, 0) / tokens / 1000) * 1000),
      scoredBlocks: scored.length, totalBlocks: detail.length, reason: null };
  return { policyVersion: 'ocr-quality-v1', pageCount: pages.length, totalChars: chars * pages.length, totalBadChars: 0,
    blankRatePermille: 0, garbledRatePermille: 0, blankPages: [], lowConfidencePages: detail.filter(page => page.lowConfidence).map(page => page.page),
    confidence: document, pages: detail };
}

/** A bounded text-layer sample from `pdf-route-v1`, for the routing baseline. */
export function pdfSample(pageCount, measured = {}) {
  const samplePages = samplePageNumbers(pageCount);
  const pages = samplePages.map(page => ({ page, chars: measured[page]?.chars ?? 200, badChars: measured[page]?.badChars ?? 0,
    imageCoveragePermille: measured[page]?.imageCoveragePermille ?? 0, reasons: measured[page]?.reasons ?? [] }));
  const reasons = [...new Set(pages.flatMap(page => page.reasons))].sort();
  const unusable = pages.some(page => page.reasons.some(reason => sampleReasons.has(reason)));
  return { policyVersion: 'pdf-route-v1', pageCount, totalChars: pages.reduce((sum, page) => sum + page.chars, 0),
    samplePages, pages, reasons, preferredEngine: unusable ? 'mineru' : 'markitdown', sourceSha256: 'a'.repeat(64) };
}
