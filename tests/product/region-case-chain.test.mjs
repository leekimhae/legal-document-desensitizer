import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { commitContainerSchema } from '../../desktop/electron/case/commit-container.ts';
import { readCommitted, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { qualityReport } from './fixtures/ocr-quality.mjs';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeCase, makeController,
  prepareSid, root, scanRequest, send as sendCase, sha256 } from './fixtures/case-engine-chain.mjs';

const send = async (controller, input) => {
  const started = Date.now();
  console.log(JSON.stringify({ phase: 'region-action-start', action: input.action, at: new Date().toISOString() }));
  const answer = await sendCase(controller, input);
  console.log(JSON.stringify({ phase: 'region-action-complete', action: input.action,
    elapsedMs: Date.now() - started, ok: answer.ok, code: answer.error?.code }));
  return answer;
};

const request = (info, action, rest = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: info.workspaceId, action, ...rest });
const successful = async (controller, input) => {
  const answer = await send(controller, input);
  assert.equal(answer.ok, true, `${input.action}: ${JSON.stringify(answer)}`);
  return answer.result;
};

for(const storageVersion of [1,2])test(`${storageVersion===2?'WB05 v2 ':''}final region plan and safe page bind sealed OCR, decisions and restart reads`, {
  skip: process.platform !== 'win32' || !existsSync(host), timeout: 3_600_000,
}, async (t) => {
  const fixture = JSON.parse(await readFile('tests/product/fixtures/region-materials.json', 'utf8'))
    .cases[0].materials[0];
  const info = await makeCase('OCR 区域接线', { extension: '.pdf',storageVersion,
    sourceBytes: await readFile('tests/fixtures/T03.4/text-short.pdf') });
  const recoveryRoot = join(info.base, 'recovery');
  t.after(async () => {
    await info.cleanup();
    assert.equal(existsSync(info.base), false, 'completed region fixture must not remain');
  });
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
    workspaceId: info.workspaceId, materialId: info.materialId, jobId, result }));
  const route = { schemaVersion: 1, policyVersion: 'pdf-route-v1',
    workspaceId: info.workspaceId, materialId: info.materialId, routeJobId: randomUUID(),
    sourceSha256: source.sha256, mode: 'force-mineru', sample: null,
    attempts: [{ engine: 'mineru', engineVersion: '3.4.5', durationMs: 10,
      status: 'succeeded', jobId }], status: 'succeeded', finalEngine: 'mineru',
    quality: { ...qualityReport(pages.length), sampleComparison: null },
    artifact: { jobId, output: 'ocr.json', sha256: sha256(ocr), bytes: ocr.length },
    productionReady: false, completedAt: '2026-09-23T10:00:00.000Z', durationMs: 20 };
  await new RouteRecordStore(info.store).commit(route);
  const controller = await makeController(info);
  await successful(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
  const scanContainer = storageVersion===2 ? await withCaseLock(info.caseRoot,async broker=>{
    const current=await readCommitted(broker,info.caseRoot,'scan.run');assert.equal(current.kind,'ok');return current.container;
  },await info.store.storageContext(info.workspaceId)) : commitContainerSchema.parse(JSON.parse(await readFile(
    join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json'), 'utf8')));
  await successful(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload),
  }));
  const plan = await successful(controller, request(info, 'region.plan'));
  assert.equal(plan.materials[0].documentId, info.materialId);
  assert.equal(plan.materials[0].text, fixture.text);
  assert.ok(plan.stats.boxCount > 0);
  assert.equal('image' in plan.materials[0].pages[0], false);
  for (const name of await readdir(join(info.caseRoot, '02_解析中间产物')))
    assert.equal(existsSync(join(info.caseRoot, '02_解析中间产物', name, 'region-input')), false,
      `raw OCR page copy survived region.plan job ${name}`);
  const early = await successful(controller, request(info, 'region.final-plan'));
  assert.equal(early.publishable, false);
  assert.ok(early.blockers.includes('UNDECIDED'));
  const listed = await successful(controller, request(info, 'review.list'));
  assert.ok(listed.rows.length > 0);
  for (const row of listed.rows) {
    const before = await successful(controller, request(info, 'decisions.state'));
    await successful(controller, request(info, 'review.decide', {
      kind: 'confirm', rowId: row.rowId, actor: '刘律师',
      expectedDecisionDigest: decisionTrailDigest(before),
      reviewContextDigest: await reviewContextDigest(listed), clientToken: randomUUID(),
    }));
  }
  const final = await successful(controller, request(info, 'region.final-plan'));
  assert.equal(final.publishable, true);
  const token = randomUUID();
  const render = await successful(controller, request(info, 'region.render', {
    planDigest: final.planDigest, clientToken: token,
  }));
  assert.equal(render.planDigest, final.planDigest);
  assert.equal(render.pages.length, pages.length);
  const replay = await successful(controller, request(info, 'region.render', {
    planDigest: final.planDigest, clientToken: token,
  }));
  assert.deepEqual(replay, render);
  const reused = await send(controller, request(info, 'region.render', {
    planDigest: '0'.repeat(64), clientToken: token,
  }));
  assert.equal(reused.ok, false);
  assert.equal(reused.error.code, 'IDEMPOTENCY_TOKEN_REUSED');
  const storedPage = join(info.caseRoot, '05_发布暂存', 'regions', 'pages',
    `${render.pages[0].sha256}.png`);
  const storedBytes = await readFile(storedPage);
  await writeFile(storedPage, Buffer.from('tampered safe page'));
  try {
    const corruptedReplay = await send(controller, request(info, 'region.render', {
      planDigest: final.planDigest, clientToken: token,
    }));
    assert.equal(corruptedReplay.ok, false);
    assert.equal(corruptedReplay.error.code, 'SENSITIVE_REGION_MANIFEST_TAMPERED');
    const corruptedReadiness = await send(controller, request(info, 'review.readiness', {
      expectedPreviewDigest: null,
    }));
    assert.equal(corruptedReadiness.ok, true);
    assert.equal(corruptedReadiness.result.ready, false);
    assert.deepEqual(corruptedReadiness.result.blockers, ['PREVIEW_NOT_CONFIRMED', 'IMAGE_STALE']);
    assert.equal(corruptedReadiness.result.renderDigest, null, 'a damaged safe image cannot supply a render witness');
    const corruptedPage = await send(controller, request(info, 'region.page', {
      renderDigest: render.renderDigest, documentId: info.materialId, page: 1,
    }));
    assert.equal(corruptedPage.ok, false);
    assert.equal(corruptedPage.error.code, 'SENSITIVE_REGION_MANIFEST_TAMPERED');
  } finally { await writeFile(storedPage, storedBytes); }
  const readSafe = async (owner) => await successful(owner, request(info, 'region.page', {
    renderDigest: render.renderDigest, documentId: info.materialId, page: 1,
  }));
  const safe = await readSafe(controller);
  assert.equal(safe.sha256, render.pages[0].sha256);
  assert.ok(Buffer.from(safe.image, 'base64').length > 0);
  assert.deepEqual(await readSafe(await makeController(info)), safe);
  const unconfirmed = await successful(controller, request(info, 'review.readiness', {
    expectedPreviewDigest: null,
  }));
  assert.deepEqual(unconfirmed.blockers, ['PREVIEW_NOT_CONFIRMED']);
  const ready = await successful(controller, request(info, 'review.readiness', {
    expectedPreviewDigest: unconfirmed.previewDigest,
  }));
  assert.equal(ready.ready, false, 'reading the preview is not a lawyer confirmation');
  assert.deepEqual(ready.blockers, ['PREVIEW_NOT_CONFIRMED']);
  assert.equal(ready.contextDigest, unconfirmed.contextDigest);
  await assert.rejects(() => controller.readPublicationPreviewWitness(info.workspaceId),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers.includes('PREVIEW_NOT_CONFIRMED'));
  const confirmationToken = randomUUID();
  const confirmed = await successful(controller, request(info, 'review.confirm-preview', {
    expectedPreviewDigest: ready.previewDigest, clientToken: confirmationToken,
  }));
  assert.deepEqual(confirmed, { previewDigest: ready.previewDigest,
    contextDigest: ready.contextDigest, renderDigest: ready.renderDigest });
  assert.deepEqual(await successful(controller, request(info, 'review.confirm-preview', {
    expectedPreviewDigest: ready.previewDigest, clientToken: confirmationToken,
  })), confirmed);
  assert.deepEqual(await (await makeController(info)).readPublicationPreviewWitness(info.workspaceId),
    { expectedPreviewDigest: ready.previewDigest });
  for (const owner of [controller, await makeController(info)]) {
    for (const expectedPreviewDigest of [null, ready.previewDigest]) {
      const persisted = await successful(owner, request(info, 'review.readiness', { expectedPreviewDigest }));
      assert.equal(persisted.ready, true, 'a current saved confirmation survives controller recreation');
      assert.deepEqual(persisted.blockers, []);
      assert.equal(persisted.contextDigest, ready.contextDigest);
    }
    const staleCaller = await successful(owner, request(info, 'review.readiness', {
      expectedPreviewDigest: 'f'.repeat(64),
    }));
    assert.deepEqual(staleCaller.blockers, ['PREVIEW_STALE']);
  }
  const pagePath = join(directory, pages[0].image.path);
  const originalPage = await readFile(pagePath);
  await writeFile(pagePath, Buffer.concat([originalPage, Buffer.from([0])]));
  try {
    const changedPage = await send(controller, request(info, 'region.plan'));
    assert.equal(changedPage.ok, false);
    assert.equal(changedPage.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    const changedSafe = await send(controller, request(info, 'region.page', {
      renderDigest: render.renderDigest, documentId: info.materialId, page: 1,
    }));
    assert.equal(changedSafe.ok, false);
    assert.equal(changedSafe.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    const changedReadiness = await successful(controller, request(info, 'review.readiness', {
      expectedPreviewDigest: ready.previewDigest,
    }));
    assert.equal(changedReadiness.ready, false);
    assert.ok(changedReadiness.blockers.includes('OCR_SOURCE_CHANGED'));
    assert.ok(changedReadiness.blockers.includes('IMAGE_STALE'));
    assert.ok(changedReadiness.blockers.includes('PREVIEW_STALE'));
    await assert.rejects(() => controller.readPublicationPreviewWitness(info.workspaceId),
      (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
        && error.blockers.includes('PREVIEW_STALE'));
  } finally { await writeFile(pagePath, originalPage); }
  const restored = await successful(controller, request(info, 'region.plan'));
  assert.equal(restored.regionDigest, plan.regionDigest,
    'restoring the exact OCR page must restore the original coordinate plan');
  const completionPath = join(directory, 'ocr-complete.json');
  const originalCompletion = await readFile(completionPath);
  const completion = JSON.parse(originalCompletion.toString('utf8'));
  completion.result.sha256 = '0'.repeat(64);
  await writeFile(completionPath, JSON.stringify(completion));
  const tampered = await send(controller, request(info, 'region.plan'));
  assert.equal(tampered.ok, false);
  assert.equal(tampered.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  await writeFile(completionPath, originalCompletion);
  const standing = await successful(controller, request(info, 'decisions.state'));
  const chosen = standing.entries.find((entry) => entry.seq !== null);
  assert.ok(chosen);
  await successful(controller, request(info, 'review.decide', {
    kind: 'revoke', rowId: chosen.rowId, revokes: chosen.seq, actor: '刘律师',
    expectedDecisionDigest: decisionTrailDigest(standing),
    reviewContextDigest: await reviewContextDigest(listed), clientToken: randomUUID(),
  }));
  const oldPage = await send(controller, request(info, 'region.page', {
    renderDigest: render.renderDigest, documentId: info.materialId, page: 1,
  }));
  assert.equal(oldPage.ok, false);
  assert.equal(oldPage.error.code, 'SENSITIVE_REGION_STALE');
  const changedDecision = await successful(controller, request(info, 'review.readiness', {
    expectedPreviewDigest: ready.previewDigest,
  }));
  assert.ok(changedDecision.blockers.includes('UNDECIDED'));
  assert.ok(changedDecision.blockers.includes('IMAGE_STALE'));
  assert.ok(changedDecision.blockers.includes('PREVIEW_STALE'));
});
