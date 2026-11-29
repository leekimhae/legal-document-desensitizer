// Parser products are synthetic seeds with real imported-source and artifact
// digests. The consuming Main/controller/sidecar/engine path remains real.
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RouteRecordStore } from '../../../desktop/electron/sidecar/route-record-store.ts';
import { qualityReport } from './ocr-quality.mjs';
import { makeCase, sha256 } from './case-engine-chain.mjs';

export const MANUAL_VALUE = '保密事项';
const COMPLETED_AT = '2026-10-15T00:00:00.000Z';

export async function addMixedImports(info, descriptions, sequence) {
  const batchId = randomUUID();
  const directory = join(info.caseRoot, '01_原始材料', batchId);
  await mkdir(directory, { recursive: true });
  const importedAt = COMPLETED_AT;
  const materials = [];
  const files = [];
  for (const description of descriptions) {
    const materialId = randomUUID();
    const bytes = description.fixture ? await readFile(description.fixture) :
      Buffer.from(description.extension === '.html' ? `<html><body><p>${description.text}</p></body></html>` : description.text, 'utf8');
    const path = join(directory, `${materialId}${description.extension}`);
    await writeFile(path, bytes);
    await chmod(path, 0o444);
    const name = `${description.label}${description.extension}`;
    const sourceSha256 = sha256(bytes);
    files.push({ materialId, name, bytes: bytes.length, sha256: sourceSha256,
      extension: description.extension, importedAt, sourcePath: `C:\\mixed-source\\${name}`,
      selectionRoot: 'C:\\mixed-source', relativeSource: name, sourceSha256,
      mime: description.extension === '.pdf' ? 'application/pdf' : description.extension === '.docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : description.extension === '.html' ? 'text/html' : 'text/plain',
      sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' } });
    materials.push({ ...description, materialId, path, sourceSha256 });
  }
  await writeFile(join(info.caseRoot, '00_任务配置', 'imports', `${batchId}.json`),
    JSON.stringify({ schemaVersion: 1, workspaceId: info.workspaceId, batchId, sequence,
      importedAt, appVersion: '1.0.0', files, rejected: [] }));
  return materials;
}

export async function seedMarkdownRoute(info, material) {
  const jobId = randomUUID();
  const directory = join(info.caseRoot, '02_解析中间产物', jobId);
  await mkdir(directory, { recursive: true });
  const body = Buffer.from(material.text, 'utf8');
  const markdownPath = join(directory, 'document.md');
  await writeFile(markdownPath, body);
  const route = { schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId: info.workspaceId,
    materialId: material.materialId, sourceSha256: material.sourceSha256, routeJobId: randomUUID(),
    mode: 'force-markitdown', sample: null,
    attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 1, status: 'succeeded', jobId }],
    status: 'succeeded', finalEngine: 'markitdown',
    artifact: { jobId, output: 'document.md', sha256: sha256(body), bytes: body.length },
    productionReady: false, completedAt: COMPLETED_AT, durationMs: 1 };
  await new RouteRecordStore(info.store).commit(route);
  return { ...material, jobId, route, markdownPath };
}

export async function makeMixedRegionCase({ unicodeText } = {}) {
  if (unicodeText !== undefined && typeof unicodeText !== 'string') throw new TypeError('unicodeText must be a string');
  const fixture = JSON.parse(await readFile('tests/product/fixtures/region-materials.json', 'utf8')).cases[0].materials[0];
  const info = await makeCase('v2 混合来源图片区域接线', { extension: '.pdf', storageVersion: 2,
    sourceBytes: await readFile('tests/fixtures/T03.4/text-short.pdf') });
  try {
    const source = (await new RouteRecordStore(info.store).inputs(info.workspaceId))[0];
    const jobId = randomUUID();
    const directory = join(info.caseRoot, '02_解析中间产物', jobId);
    await mkdir(join(directory, 'pages'), { recursive: true });
    const pages = [], blocks = [];
    for (const page of fixture.pages) {
      const image = Buffer.from(page.image, 'base64');
      const path = `pages/page-${String(page.page).padStart(4, '0')}.png`;
      await writeFile(join(directory, path), image);
      pages.push({ page: page.page, width: page.width, height: page.height,
        pdfWidth: page.width, pdfHeight: page.height, rotation: 0, cropBox: [0, 0, page.width, page.height],
        pixelToPdf: [1, 0, 0, -1, 0, page.height],
        image: { path, sha256: sha256(image), bytes: image.length } });
      for (const block of page.blocks) {
        const [x0, y0, x1, y1] = block.bbox;
        blocks.push({ id: block.blockId, kind: 'paragraph', sourceType: 'text', page: page.page,
          bbox: block.bbox, pdfQuad: [x0, page.height - y0, x1, page.height - y0,
            x1, page.height - y1, x0, page.height - y1], text: block.text, html: null, crop: null });
      }
    }
    const markdown = Buffer.from(fixture.text, 'utf8');
    await writeFile(join(directory, 'document.md'), markdown);
    const ocr = Buffer.from(JSON.stringify({ schemaVersion: 1, engine: 'mineru', productionReady: false,
      sourceSha256: source.sha256, pageCount: pages.length,
      markdown: { path: 'document.md', sha256: sha256(markdown), bytes: markdown.length }, pages, blocks }));
    await writeFile(join(directory, 'ocr.json'), ocr);
    const result = { engine: 'mineru', state: 'ocr-complete', output: 'ocr.json', sha256: sha256(ocr),
      bytes: ocr.length, sourceSha256: source.sha256, pageCount: pages.length,
      quality: qualityReport(pages.length), productionReady: false };
    await writeFile(join(directory, 'ocr-complete.json'), JSON.stringify({ schemaVersion: 1,
      workspaceId: info.workspaceId, materialId: info.materialId, jobId, result }));
    await new RouteRecordStore(info.store).commit({ schemaVersion: 1, policyVersion: 'pdf-route-v1',
      workspaceId: info.workspaceId, materialId: info.materialId, routeJobId: randomUUID(),
      sourceSha256: source.sha256, mode: 'force-mineru', sample: null,
      attempts: [{ engine: 'mineru', engineVersion: '3.4.5', durationMs: 1, status: 'succeeded', jobId }],
      status: 'succeeded', finalEngine: 'mineru', quality: { ...qualityReport(pages.length), sampleComparison: null },
      artifact: { jobId, output: 'ocr.json', sha256: sha256(ocr), bytes: ocr.length },
      productionReady: false, completedAt: COMPLETED_AT, durationMs: 1 });
    const descriptions = [
      { extension: '.docx', label: 'DOCX保留段', phone: '13800138000', fixture: 'tests/fixtures/T03.3/docx-structure.docx' },
      { extension: '.txt', label: 'TXT保留段', phone: '13900139000' },
      { extension: '.html', label: 'HTML保留段', phone: '13600136000' },
    ].map(item => ({ ...item, text: item.extension === '.txt' && unicodeText !== undefined ? unicodeText
      : `${item.label}。联系电话 ${item.phone}。${MANUAL_VALUE}需要另行处理。\n` }));
    const imported = await addMixedImports(info, descriptions, 2);
    const verified = [];
    for (const material of imported) verified.push(await seedMarkdownRoute(info, material));
    return { ...info, verified, ocr: { materialId: info.materialId, text: fixture.text,
      pages, directory, pagePaths: pages.map(page => join(directory, page.image.path)) } };
  } catch (error) { await info.cleanup(); throw error; }
}
