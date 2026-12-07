import assert from 'node:assert/strict';
import test from 'node:test';
import { ocrQualityReportSchema, ocrResultSchema, ocrQualitySchema } from '../../desktop/shared/ocr-contract.ts';
import { ocrQualityReport, sampleVerdict } from '../../desktop/electron/sidecar/ocr-quality-report.ts';
import { qualityReport, pdfSample, scoredReport } from './fixtures/ocr-quality.mjs';
import { pdfSampleResultSchema } from '../../desktop/shared/pdf-routing-contract.ts';
import { encodeFrame, FrameDecoder } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { MAX_FRAME_BYTES } from '../../desktop/shared/sidecar-contract.ts';
import { randomUUID } from 'node:crypto';

test('250 and 1000 page PDFs retain their sample and quality report within a single metadata frame', () => {
  for (const count of [250, 1000]) {
    const sample = pdfSampleResultSchema.parse(pdfSample(count));
    const quality = qualityReport(count, 0);
    const report = ocrQualityReport(quality, sample);
    assert.equal(report.sampleComparison.at(-1).page, count);
    const result = { engine: 'mineru', state: 'ocr-complete', output: 'ocr.json', bytes: 64 * 1024 ** 2,
      sha256: 'a'.repeat(64), sourceSha256: 'b'.repeat(64), pageCount: count, quality, productionReady: true };
    const message = { protocolVersion: 1, type: 'result', jobId: randomUUID(), caseId: randomUUID(),
      requestId: randomUUID(), sequence: 1, result };
    const frame = encodeFrame(message);
    assert.ok(frame.length - 4 <= MAX_FRAME_BYTES);
    assert.equal(new FrameDecoder().push(frame)[0].result.quality.blankPages.at(-1), count);
  }
  assert.equal(ocrQualitySchema.safeParse(qualityReport(1001)).success, false);
  assert.equal(pdfSampleResultSchema.safeParse({ ...pdfSample(1000), pageCount: 1001 }).success, false);
});

test('quality schema accepts only internally consistent reports', () => {
  assert.equal(ocrQualitySchema.safeParse(qualityReport(1)).success, true);
  assert.equal(ocrQualitySchema.safeParse(scoredReport([[-0.2, -0.4], [-1.0, -1.2]])).success, true);
  const report = qualityReport(2);
  for (const broken of [{ ...report, pageCount: 3 }, { ...report, totalChars: 7 }, { ...report, totalBadChars: 1 },
    { ...report, blankPages: [1] }, { ...report, garbledRatePermille: 1 }, { ...report, pages: report.pages.slice(1) },
    { ...report, confidence: { ...report.confidence, totalBlocks: 1 } },
    { ...report, pages: [{ ...report.pages[0], lowConfidence: true }, report.pages[1]] },
    { ...report, pages: [{ ...report.pages[0], blank: true }, report.pages[1]] },
    { ...report, pages: [{ ...report.pages[0], confidence: { ...report.pages[0].confidence, available: true } }, report.pages[1]] },
    { ...report, pages: [{ ...report.pages[0], extra: 1 }, report.pages[1]] }])
    assert.equal(ocrQualitySchema.safeParse(broken).success, false, JSON.stringify(broken).slice(0, 120));
  for (const broken of [{ ...report.confidence, scoredBlocks: 2 }, { ...report.confidence, reason: null },
    { ...report.confidence, tokenCount: 1 }])
    assert.equal(ocrQualitySchema.safeParse({ ...report, confidence: broken }).success, false);
});

test('a result carries a report for exactly its own pages', () => {
  const result = { engine: 'mineru', state: 'ocr-complete', output: 'ocr.json', sha256: 'a'.repeat(64), bytes: 10,
    sourceSha256: 'b'.repeat(64), pageCount: 2, quality: qualityReport(2), productionReady: false };
  assert.equal(ocrResultSchema.safeParse(result).success, true);
  assert.equal(ocrResultSchema.safeParse({ ...result, pageCount: 1 }).success, false);
  assert.equal(ocrResultSchema.safeParse({ ...result, quality: undefined }).success, false);
  assert.equal(ocrResultSchema.safeParse({ ...result, quality: { ...result.quality, page: 1 } }).success, false);
});

test('the report repeats measurements and adds only the routing baseline', () => {
  const quality = qualityReport(2);
  assert.deepEqual(ocrQualityReport(quality, null), { ...quality, sampleComparison: null });
  const report = ocrQualityReport(quality, pdfSample(2, { 1: { chars: 0, reasons: ['NO_TEXT_LAYER'] }, 2: { chars: 400 } }));
  assert.equal(report.sampleComparison.length, 2);
  assert.deepEqual(Object.keys(report.sampleComparison[0].ocr).sort(), ['badChars', 'chars', 'meanLogprobMilli']);
  assert.equal(report.sampleComparison[0].verdict, 'recovered');
  assert.equal(report.sampleComparison[1].verdict, 'ocr-thin');
  assert.equal(ocrQualityReportSchema.safeParse(report).success, true);
});

test('a comparison that cannot be bound to the sample fails instead of passing silently', () => {
  const quality = qualityReport(2);
  assert.throws(() => ocrQualityReport(quality, pdfSample(3)), { message: 'OCR_PAGE_COUNT_MISMATCH' });
  const late = pdfSample(2);
  late.pages[1] = { ...late.pages[1], page: 2 };
  late.samplePages = [1, 3];
  late.pages[0] = { ...late.pages[0], page: 1 };
  assert.throws(() => ocrQualityReport(quality, late), { message: 'OCR_SAMPLE_PAGE_MISMATCH' });
});

test('verdicts are a fixed reading of the two measurements, never a score', () => {
  const page = (chars, reasons = []) => ({ page: 1, chars, badChars: 0, imageCoveragePermille: 0, reasons });
  assert.equal(sampleVerdict(page(0, ['NO_TEXT_LAYER']), { chars: 0 }), 'both-empty');
  assert.equal(sampleVerdict(page(120), { chars: 0 }), 'ocr-empty');
  assert.equal(sampleVerdict(page(0), { chars: 5 }), 'recovered');
  assert.equal(sampleVerdict(page(120, ['SPARSE_TEXT']), { chars: 5 }), 'recovered');
  assert.equal(sampleVerdict(page(1000), { chars: 100 }), 'ocr-thin');
  assert.equal(sampleVerdict(page(1000), { chars: 500 }), 'consistent');
});

test('scored reports keep the token-weighted mean and the weakest token', () => {
  const report = scoredReport([[-0.2, -0.4], [-2.0, -3.0]]);
  assert.equal(report.pages[0].lowConfidence, false);
  assert.equal(report.pages[1].lowConfidence, true);
  assert.deepEqual(report.lowConfidencePages, [2]);
  assert.equal(report.confidence.tokenCount, 4);
  assert.equal(report.confidence.meanLogprobMilli, -1400);
  assert.equal(report.confidence.minLogprobMilli, -3000);
  assert.equal(ocrQualitySchema.safeParse(report).success, true);
  const unscored = scoredReport([[-0.2], null]);
  assert.equal(unscored.pages[1].confidence.available, false);
  assert.equal(unscored.pages[1].confidence.reason, 'LOGPROBS_UNAVAILABLE');
  assert.equal(unscored.lowConfidencePages.length, 0);
  assert.equal(ocrQualitySchema.safeParse(unscored).success, true);
});
