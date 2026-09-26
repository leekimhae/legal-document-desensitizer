import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { commitContainerSchema } from '../../desktop/electron/case/commit-container.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { qualityReport } from './fixtures/ocr-quality.mjs';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeCase, makeController,
  prepareSid, root, scanRequest, send } from './fixtures/case-engine-chain.mjs';

const DIGEST = 'a'.repeat(64);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const request = (info, action, fields = {}) => ({ protocolVersion: 1,
  requestId: randomUUID(), workspaceId: info.workspaceId, action, ...fields });
async function successful(controller, input) {
  const reply = await send(controller, input);
  assert.equal(reply.ok, true, `${input.action}: ${JSON.stringify(reply)}`);
  return reply.result;
}

test('only a trusted Main method may prepare safe text, and missing current OCR facts refuse',
  { skip: process.platform !== 'win32', timeout: 180_000 }, async (t) => {
    const info = await makeCase('安全文本准备');
    t.after(async () => { await rm(info.base, { recursive: true, force: true }); });
    const controller = await makeController(info);
    assert.equal(typeof controller.preparePublishSafeText, 'function');
    await assert.rejects(controller.preparePublishSafeText({
      workspaceId: randomUUID(), releaseId: randomUUID(),
      expectedContextDigest: DIGEST,
    }), (error) => error.code === 'WORKSPACE_CONFLICT');
    await assert.rejects(controller.preparePublishSafeText({
      workspaceId: info.workspaceId, releaseId: randomUUID(),
      expectedContextDigest: DIGEST,
    }), (error) => error.code === 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    const jobs = join(info.caseRoot, '02_解析中间产物');
    for (const name of await readdir(jobs))
      assert.equal(existsSync(join(jobs, name, 'publish-safe-text')), false);
    const publicAttempt = await controller.handle({ protocolVersion: 1,
      requestId: randomUUID(), action: 'publish.safe-text',
      workspaceId: info.workspaceId }, () => true);
    assert.equal(publicAttempt.ok, false);
    assert.equal(publicAttempt.error.code, 'INVALID_REQUEST');
  });

test('current OCR, decisions and safe pages produce only a checked internal text package',
  { skip: process.platform !== 'win32' || !existsSync(host), timeout: 3_600_000 }, async (t) => {
    const fixture = JSON.parse(await readFile('tests/product/fixtures/region-materials.json', 'utf8'))
      .cases[0].materials[0];
    const info = await makeCase('安全文本真实作业', { extension: '.pdf',
      sourceBytes: await readFile('tests/fixtures/T03.4/text-short.pdf') });
    t.after(async () => { await rm(info.base, { recursive: true, force: true }); });
    const recoveryRoot = join(info.base, 'recovery');
    await mkdir(recoveryRoot, { recursive: true });
    grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
    const source = (await new RouteRecordStore(info.store).inputs(info.workspaceId))[0];
    const jobId = randomUUID();
    const directory = join(info.caseRoot, '02_解析中间产物', jobId);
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
        image: { path: imagePath, sha256: sha(image), bytes: image.length } });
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
      markdown: { path: 'document.md', sha256: sha(markdown), bytes: markdown.length },
      pages, blocks };
    const ocr = Buffer.from(JSON.stringify(document));
    await writeFile(join(directory, 'ocr.json'), ocr);
    const result = { engine: 'mineru', state: 'ocr-complete', output: 'ocr.json',
      sha256: sha(ocr), bytes: ocr.length, sourceSha256: source.sha256,
      pageCount: pages.length, quality: qualityReport(pages.length), productionReady: false };
    await writeFile(join(directory, 'ocr-complete.json'), JSON.stringify({ schemaVersion: 1,
      workspaceId: info.workspaceId, materialId: info.materialId, jobId, result }));
    await new RouteRecordStore(info.store).commit({ schemaVersion: 1,
      policyVersion: 'pdf-route-v1', workspaceId: info.workspaceId,
      materialId: info.materialId, routeJobId: randomUUID(), sourceSha256: source.sha256,
      mode: 'force-mineru', sample: null,
      attempts: [{ engine: 'mineru', engineVersion: '3.4.5', durationMs: 10,
        status: 'succeeded', jobId }], status: 'succeeded', finalEngine: 'mineru',
      quality: { ...qualityReport(pages.length), sampleComparison: null },
      artifact: { jobId, output: 'ocr.json', sha256: sha(ocr), bytes: ocr.length },
      productionReady: false, completedAt: '2026-09-23T10:00:00.000Z', durationMs: 20 });
    const controller = await makeController(info);
    await successful(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
    const scan = commitContainerSchema.parse(JSON.parse(await readFile(
      join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json'), 'utf8')));
    await successful(controller, request(info, 'resolve.run', {
      clientToken: randomUUID(), scanReceiptDigest: digestOf(scan.payload) }));
    const listed = await successful(controller, request(info, 'review.list'));
    assert.ok(listed.rows.length > 0);
    for (const row of listed.rows) {
      const state = await successful(controller, request(info, 'decisions.state'));
      await successful(controller, request(info, 'review.decide', {
        kind: 'confirm', rowId: row.rowId, actor: '刘律师',
        expectedDecisionDigest: decisionTrailDigest(state),
        reviewContextDigest: await reviewContextDigest(listed), clientToken: randomUUID(),
      }));
    }
    const plan = await successful(controller, request(info, 'region.final-plan'));
    assert.equal(plan.publishable, true);
    await successful(controller, request(info, 'region.render', {
      planDigest: plan.planDigest, clientToken: randomUUID() }));
    const releaseId = randomUUID();
    const reference = await controller.preparePublishSafeText({ workspaceId: info.workspaceId,
      releaseId, expectedContextDigest: plan.contextDigest });
    assert.equal(reference.releaseId, releaseId);
    assert.equal(reference.contextDigest, plan.contextDigest);
    assert.equal(reference.files.length, 2);
    assert.equal(reference.files.at(-1).name, 'safety-report.json');
    assert.equal(reference.files[0].name.startsWith('documents/'), true);
    const publicText = await readFile(join(reference.packagePath, reference.files[0].name), 'utf8');
    assert.equal(publicText.includes('110101198503050039'), false);
    for (const name of await readdir(join(info.caseRoot, '02_解析中间产物')))
      assert.equal(existsSync(join(info.caseRoot, '02_解析中间产物', name,
        'region-input')), false, `raw staged OCR survived ${name}`);
    await assert.rejects(controller.preparePublishSafeText({ workspaceId: info.workspaceId,
      releaseId: randomUUID(), expectedContextDigest: DIGEST }),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
  });
