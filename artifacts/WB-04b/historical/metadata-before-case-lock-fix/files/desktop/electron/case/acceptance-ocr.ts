// Synthetic sealed OCR route shared by the controller and real-window boards.
// No model runs here; the product must still revalidate the receipt, route,
// source hash and every page through the native broker before using the text.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RouteRecordStore } from '../sidecar/route-record-store.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';

type FixturePage = { page: number; width: number; height: number; image: string;
  blocks: Array<{ blockId: string; text: string; bbox: [number, number, number, number] }> };
type Fixture = { text: string; pages: FixturePage[] };
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
async function whenIdle<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try { return await work(); }
    catch (error) {
      if (!(error instanceof WorkspaceError) || error.code !== 'BUSY' || attempt === 3) throw error;
      await delay(500 * (attempt + 1));
    }
  }
  throw new Error('unreachable route retry');
}

function qualityReport(count: number) {
  const unavailable = { available: false, tokenCount: 0, meanLogprobMilli: null,
    minLogprobMilli: null, perplexityMilli: null, scoredBlocks: 0, totalBlocks: 1,
    reason: 'MODEL_GENERATE_UNAVAILABLE' };
  return { policyVersion: 'ocr-quality-v1', pageCount: count, totalChars: count * 3,
    totalBadChars: 0, blankRatePermille: 0, garbledRatePermille: 0, blankPages: [],
    lowConfidencePages: [], confidence: { ...unavailable, totalBlocks: count },
    pages: Array.from({ length: count }, (_, index) => ({ page: index + 1, chars: 3,
      badChars: 0, blank: false, lowConfidence: false, confidence: unavailable })) };
}

export async function stageSealedOcrRoute(store: WorkspaceStore, workspaceId: string,
  caseRoot: string, materialId: string): Promise<{ text: string;
    pages: Array<{ imageSha256: string; boxes: Array<{ blockId: string; bbox: [number, number, number, number] }> }> }> {
  const fixtureText = await readFile(resolve('tests/product/fixtures/region-materials.json'), 'utf8');
  const fixture = (JSON.parse(fixtureText) as { cases: Array<{ materials: Fixture[] }> })
    .cases[0].materials[0];
  const routes = new RouteRecordStore(store);
  const source = (await whenIdle(() => routes.inputs(workspaceId)))
    .find((item) => item.materialId === materialId);
  if (!source) throw new Error('OCR acceptance source missing');
  const jobId = randomUUID();
  const directory = join(caseRoot, '02_解析中间产物', jobId);
  await mkdir(join(directory, 'pages'), { recursive: true });
  const pages = [];
  const blocks = [];
  for (const page of fixture.pages) {
    const image = Buffer.from(page.image, 'base64');
    const imagePath = `pages/page-${String(page.page).padStart(4, '0')}.png`;
    await writeFile(join(directory, imagePath), image);
    pages.push({ page: page.page, width: page.width, height: page.height,
      pdfWidth: page.width, pdfHeight: page.height, rotation: 0,
      cropBox: [0, 0, page.width, page.height],
      pixelToPdf: [1, 0, 0, -1, 0, page.height],
      image: { path: imagePath, sha256: sha256(image), bytes: image.length } });
    for (const block of page.blocks) {
      const [x0, y0, x1, y1] = block.bbox;
      blocks.push({ id: block.blockId, kind: 'paragraph', sourceType: 'text', page: page.page,
        bbox: block.bbox, pdfQuad: [x0, page.height - y0, x1, page.height - y0,
          x1, page.height - y1, x0, page.height - y1], text: block.text,
        html: null, crop: null });
    }
  }
  const markdown = Buffer.from(fixture.text, 'utf8');
  await writeFile(join(directory, 'document.md'), markdown);
  const document = { schemaVersion: 1, engine: 'mineru', productionReady: false,
    sourceSha256: source.sha256, pageCount: pages.length,
    markdown: { path: 'document.md', sha256: sha256(markdown), bytes: markdown.length },
    pages, blocks };
  const ocr = Buffer.from(JSON.stringify(document));
  await writeFile(join(directory, 'ocr.json'), ocr);
  const result = { engine: 'mineru', state: 'ocr-complete', output: 'ocr.json',
    sha256: sha256(ocr), bytes: ocr.length, sourceSha256: source.sha256,
    pageCount: pages.length, quality: qualityReport(pages.length), productionReady: false };
  await writeFile(join(directory, 'ocr-complete.json'), JSON.stringify({ schemaVersion: 1,
    workspaceId, materialId, jobId, result }));
  await whenIdle(() => routes.commit({ schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId,
    materialId, routeJobId: randomUUID(), sourceSha256: source.sha256,
    mode: 'force-mineru', sample: null,
    attempts: [{ engine: 'mineru', engineVersion: '3.4.5', durationMs: 10,
      status: 'succeeded', jobId }], status: 'succeeded', finalEngine: 'mineru',
    quality: { ...qualityReport(pages.length), sampleComparison: null },
    artifact: { jobId, output: 'ocr.json', sha256: sha256(ocr), bytes: ocr.length },
    productionReady: false, completedAt: '2026-09-23T10:00:00.000Z', durationMs: 20 }));
  return { text: fixture.text, pages: pages.map((page) => ({ imageSha256: page.image.sha256,
    boxes: fixture.pages.find((sourcePage) => sourcePage.page === page.page)?.blocks.map((block) => ({
      blockId: block.blockId, bbox: block.bbox,
    })) ?? [] })) };
}
