import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { readCommitted, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { readCaseFailureDiagnostics } from '../../desktop/electron/case/case-controller.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { caseRequestSchema, caseResponseSchema, matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { deriveReadiness, readinessPreviewDigest } from '../../desktop/shared/review-readiness-contract.ts';
import { publishSafeTextReceiptSchema } from '../../desktop/shared/sidecar-contract.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeController,
  prepareSid, root, scanRequest, send as sendCase, sha256 } from './fixtures/case-engine-chain.mjs';
import { addMixedImports, makeMixedRegionCase, MANUAL_VALUE, seedMarkdownRoute } from './fixtures/region-mixed-case.mjs';

const request = (info, action, rest = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: info.workspaceId, action, ...rest });
async function send(controller, input) {
  const parsed = caseRequestSchema.parse(input);
  const started = Date.now();
  console.log(JSON.stringify({ phase: 'mixed-region-action-start', action: input.action }));
  const answer = await sendCase(controller, parsed);
  console.log(JSON.stringify({ phase: 'mixed-region-action-complete', action: input.action,
    elapsedMs: Date.now() - started, ok: answer.ok, code: answer.error?.code,
    ...(answer.ok ? {} : { diagnostic: readCaseFailureDiagnostics().findLast(item => item.requestId === input.requestId) }) }));
  assert.equal(caseResponseSchema.safeParse(answer).success, true, `${input.action}: public response envelope`);
  assert.equal(matchesCaseResponse(parsed, answer), true, `${input.action}: response must match its action contract`);
  return answer;
}
async function successful(controller, input) {
  const answer = await send(controller, input);
  assert.equal(answer.ok, true, `${input.action}: ${JSON.stringify(answer)}`);
  return answer.result;
}
const documentIds = documents => documents.map(item => item.documentId).sort();
const normalizedPath = path => resolve(path).toLowerCase();

test('v2 mixed OCR and three verified-text routes retain the whole case through review, manual rules and safe publication', {
  skip: process.platform !== 'win32' || !existsSync(host), timeout: 3_600_000,
}, async t => {
  const info = await makeMixedRegionCase();
  // Observe the real copy operation, never substitute Main, the sidecar or its
  // broker. This proves staging copies only OCR pages, including later jobs.
  const originalCopy = NativePathBroker.prototype.copyNew;
  const stagedSources = new Set();
  NativePathBroker.prototype.copyNew = async function(source, destination, options) {
    const result = await originalCopy.call(this, source, destination, options);
    if (destination.includes(`${sep}region-input${sep}`)) stagedSources.add(normalizedPath(source));
    return result;
  };
  t.after(async () => {
    NativePathBroker.prototype.copyNew = originalCopy;
    await info.cleanup();
    assert.equal(existsSync(info.base), false, 'owned mixed case must not remain after the test');
  });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
  const sources = [{ documentId: info.ocr.materialId, text: info.ocr.text },
    ...info.verified.map(item => ({ documentId: item.materialId, text: item.text }))];
  const ids = documentIds(sources);
  const mdIds = info.verified.map(item => item.materialId).sort();
  const controller = await makeController(info);
  await successful(controller, scanRequest(info, { materialIds: ids, policyDigest: digestOf(defaultPolicy()) }));
  const scan = await withCaseLock(info.caseRoot, async broker => {
    const reading = await readCommitted(broker, info.caseRoot, 'scan.run');
    assert.equal(reading.kind, 'ok');
    return reading.container.payload;
  }, await info.store.storageContext(info.workspaceId));
  assert.deepEqual(documentIds(scan.documents), ids);
  for (const source of sources) {
    const bound = scan.documents.find(item => item.documentId === source.documentId);
    assert.equal(bound.textSha256, sha256(Buffer.from(source.text, 'utf8')));
  }
  const resolution = await successful(controller, request(info, 'resolve.run', {
    clientToken: randomUUID(), scanReceiptDigest: digestOf(scan),
  }));
  const plan = await successful(controller, request(info, 'region.plan'));
  assert.deepEqual(documentIds(plan.materials), [info.ocr.materialId]);
  assert.equal(plan.materials[0].text, info.ocr.text);
  assert.equal(plan.stats.pageCount, info.ocr.pages.length);
  assert.ok(plan.stats.boxCount > 0);
  assert.deepEqual([...stagedSources].sort(), info.ocr.pagePaths.map(normalizedPath).sort());
  const listed = await successful(controller, request(info, 'review.list'));
  assert.equal(listed.unconstrained, true);
  assert.equal(listed.rows.length, listed.stats.rowCount);
  assert.deepEqual([...new Set(listed.rows.map(row => row.documentId))].sort(), ids,
    'each fixture material must retain its findings in the public review view');
  for (const material of info.verified) assert.ok(listed.rows.some(row =>
    row.documentId === material.materialId && row.categoryId === 'phone' && row.text === material.phone),
  'each verified-text material must contribute its own sensitive finding');
  const pending = await successful(controller, request(info, 'region.final-plan'));
  assert.equal(pending.publishable, false);
  assert.ok(pending.blockers.includes('UNDECIDED'));
  for (const row of listed.rows) {
    const standing = await successful(controller, request(info, 'decisions.state'));
    await successful(controller, request(info, 'review.decide', {
      kind: 'confirm', rowId: row.rowId, actor: 'mixed-region-lawyer',
      expectedDecisionDigest: decisionTrailDigest(standing),
      reviewContextDigest: await reviewContextDigest(listed), clientToken: randomUUID(),
    }));
  }
  const anchor = info.verified[0];
  const start = anchor.text.indexOf(MANUAL_VALUE);
  const selection = { documentId: anchor.materialId, start, end: start + MANUAL_VALUE.length,
    categoryId: 'name', scope: 'every-material', token: null };
  const manualPlan = await successful(controller, request(info, 'manual.plan', selection));
  assert.equal(manualPlan.hitCount, 3);
  assert.equal(manualPlan.stats.caseMaterialCount, ids.length);
  assert.deepEqual(manualPlan.byMaterial.map(item => item.documentId).sort(), mdIds);
  const applied = await successful(controller, request(info, 'manual.apply', {
    ...selection, scopeDigest: manualPlan.planDigest, actor: 'mixed-region-lawyer', clientToken: randomUUID(),
  }));
  assert.deepEqual(documentIds(applied.documents), ids);
  assert.equal(applied.stats.inForceCount, 1);
  assert.equal(applied.stats.hitCount, 3);
  assert.deepEqual(documentIds(applied.hits), mdIds);
  for (const material of info.verified) {
    const draft = applied.documents.find(item => item.documentId === material.materialId);
    assert.equal(draft.text.includes(MANUAL_VALUE), false);
    assert.ok(draft.text.includes(manualPlan.token.effective));
  }
  const reopened = await makeController(info);
  assert.deepEqual(await successful(reopened, request(info, 'manual.state')), applied);
  const preview = await successful(reopened, request(info, 'review.preview', { layout: 'full' }));
  assert.deepEqual(documentIds(preview.documents), ids);
  assert.equal(preview.publishable, true);
  for (const source of sources) {
    const document = preview.documents.find(item => item.documentId === source.documentId);
    assert.equal(document.source.text, source.text);
    assert.ok(document.agent, 'every resolved fixture material must retain its Agent preview');
  }
  for (const material of info.verified) {
    const document = preview.documents.find(item => item.documentId === material.materialId);
    assert.equal(document.agent.text.includes(material.phone), false);
    assert.ok(document.agent.text.includes(material.label));
  }
  const final = await successful(reopened, request(info, 'region.final-plan'));
  assert.equal(final.publishable, true);
  assert.deepEqual(documentIds(final.materials), [info.ocr.materialId]);
  const render = await successful(reopened, request(info, 'region.render', {
    planDigest: final.planDigest, clientToken: randomUUID(),
  }));
  assert.equal(render.pages.length, info.ocr.pages.length);
  assert.ok(render.pages.every(page => page.documentId === info.ocr.materialId));
  assert.equal(render.planDigest, final.planDigest);
  assert.equal(render.contextDigest, final.contextDigest);
  assert.deepEqual([...stagedSources].sort(), info.ocr.pagePaths.map(normalizedPath).sort());
  const unconfirmed = await successful(reopened, request(info, 'review.readiness', { expectedPreviewDigest: null }));
  assert.deepEqual(unconfirmed.blockers, ['PREVIEW_NOT_CONFIRMED']);
  const before = await successful(reopened, request(info, 'review.readiness', { expectedPreviewDigest: unconfirmed.previewDigest }));
  assert.equal(before.ready, false);
  assert.deepEqual(before.blockers, ['PREVIEW_NOT_CONFIRMED']);
  const previewDigest = await readinessPreviewDigest(preview, final.contextDigest);
  const readinessFacts = { policyDigest: digestOf(defaultPolicy()), scanDigest: digestOf(scan),
    resolutionDigest: digestOf(resolution), finalContextDigest: final.contextDigest,
    previewDigest, renderDigest: render.renderDigest, imageState: 'current', sourceProblem: null,
    planBlockers: final.blockers };
  assert.deepEqual(unconfirmed, await deriveReadiness({ ...readinessFacts, expectedPreviewDigest: null }));
  const confirmed = await successful(reopened, request(info, 'review.confirm-preview', {
    expectedPreviewDigest: previewDigest, clientToken: randomUUID(),
  }));
  const ready = await successful(reopened, request(info, 'review.readiness', { expectedPreviewDigest: previewDigest }));
  assert.deepEqual(ready, await deriveReadiness({ ...readinessFacts, expectedPreviewDigest: previewDigest }));
  assert.deepEqual(confirmed, { previewDigest: ready.previewDigest,
    contextDigest: ready.contextDigest, renderDigest: render.renderDigest });
  assert.deepEqual(await (await makeController(info)).readPublicationPreviewWitness(info.workspaceId),
    { expectedPreviewDigest: ready.previewDigest });
  const releaseId = randomUUID();
  const reference = await reopened.preparePublishSafeText({ workspaceId: info.workspaceId,
    releaseId, expectedContextDigest: final.contextDigest });
  publishSafeTextReceiptSchema.parse({ releaseId: reference.releaseId, contextDigest: reference.contextDigest,
    reportDigest: reference.reportDigest,
    files: reference.files.map(({ name, bytes, sha256: digest }) => ({ name, bytes, sha256: digest })) });
  assert.equal(reference.releaseId, releaseId);
  assert.equal(reference.contextDigest, final.contextDigest);
  assert.equal(reference.files.length, 5, 'safe text must include four materials and one report');
  assert.equal(reference.files.at(-1).name, 'safety-report.json');
  const published = [];
  for (const file of reference.files.slice(0, -1)) {
    assert.ok(file.name.startsWith('documents/'));
    const body = await readFile(join(reference.packagePath, file.name));
    assert.equal(body.length, file.bytes);
    assert.equal(sha256(body), file.sha256);
    published.push(body.toString('utf8'));
  }
  for (const material of info.verified) {
    const documents = published.filter(text => text.includes(material.label));
    assert.equal(documents.length, 1, 'each text-route material must survive publication exactly once');
    assert.equal(documents[0].includes(material.phone), false);
    assert.equal(documents[0].includes(MANUAL_VALUE), false);
    assert.ok(documents[0].includes(manualPlan.token.effective));
  }
  assert.equal(published.filter(text => text.includes('到庭。')).length, 1);
  assert.equal(published.join('\n').includes('110101198503050039'), false);
  const assertNoRawStaging = async () => {
    for (const name of await readdir(join(info.caseRoot, '02_解析中间产物')))
      assert.equal(existsSync(join(info.caseRoot, '02_解析中间产物', name, 'region-input')), false,
        'completed or rejected jobs must not leave raw region input');
  };
  await assertNoRawStaging();
  async function refusesCurrentSources(label) {
    const rejected = await send(reopened, request(info, 'region.plan'));
    assert.equal(rejected.ok, false, label);
    assert.equal(rejected.error.code, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE', label);
    const reading = await successful(reopened, request(info, 'review.readiness', { expectedPreviewDigest: ready.previewDigest }));
    assert.equal(reading.ready, false, label);
    assert.ok(reading.blockers.includes('OCR_SOURCE_CHANGED'), label);
    await assert.rejects(reopened.preparePublishSafeText({ workspaceId: info.workspaceId,
      releaseId: randomUUID(), expectedContextDigest: final.contextDigest }),
    error => error.code === 'SENSITIVE_REGION_SOURCE_UNAVAILABLE', label);
    await assertNoRawStaging();
  }
  const imagePath = info.ocr.pagePaths[0];
  const originalImage = await readFile(imagePath);
  await writeFile(imagePath, Buffer.concat([originalImage, Buffer.from([0])]));
  try { await refusesCurrentSources('changed OCR page'); }
  finally { await writeFile(imagePath, originalImage); }
  const markdownPath = info.verified[0].markdownPath;
  const originalMarkdown = await readFile(markdownPath);
  await writeFile(markdownPath, Buffer.concat([originalMarkdown, Buffer.from('changed')]));
  try { await refusesCurrentSources('changed verified Markdown'); }
  finally { await writeFile(markdownPath, originalMarkdown); }
  const failedRouteId = randomUUID();
  await new RouteRecordStore(info.store).commit({ schemaVersion: 1, policyVersion: 'pdf-route-v1',
    workspaceId: info.workspaceId, materialId: anchor.materialId, sourceSha256: anchor.sourceSha256,
    routeJobId: failedRouteId, mode: 'force-markitdown', sample: null,
    attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 1,
      status: 'failed', jobId: null, errorCode: 'TRANSPORT_ERROR' }],
    status: 'failed', finalEngine: null, errorCode: 'TRANSPORT_ERROR', failureStage: 'engine',
    productionReady: false, completedAt: '2026-10-15T00:00:01.000Z', durationMs: 1 });
  const failedPath = join(info.caseRoot, '02_解析中间产物', failedRouteId, 'route.json');
  try { await refusesCurrentSources('newer failed route must not revive older Markdown'); }
  finally { await unlink(failedPath); await rmdir(dirname(failedPath)); }
  // Establish an independent good control before adding the fifth material:
  // its refusal must not be caused by the preceding corruption/failure probes.
  const restored = await successful(reopened, request(info, 'region.final-plan'));
  assert.equal(restored.contextDigest, final.contextDigest);
  const [extra] = await addMixedImports(info, [{ extension: '.pdf', label: '旧版文字路线',
    phone: '13700137000', text: '新增待识别材料。联系电话 13700137000。\n',
    fixture: 'tests/fixtures/T03.4/text-chinese.pdf' }], 3);
  await seedMarkdownRoute(info, extra);
  const routes = new RouteRecordStore(info.store);
  assert.equal((await routes.inputs(info.workspaceId)).length, 5);
  assert.equal((await routes.parsedTextSource(info.workspaceId, extra.materialId)).sourceKind, 'verified-text');
  await assert.rejects(routes.parsedTextSource(info.workspaceId, extra.materialId, { forRegion: true }),
    { code: 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' }, 'legacy PDF Markdown does not prove the page pixels are safe');
  await refusesCurrentSources('a fifth current material cannot be omitted from the old four-document receipt');
});
