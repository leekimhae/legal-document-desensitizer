// Consumer integration with controlled parser products. Main, the native path
// broker, SidecarHost, Python jobs and V2 publication/signature writes are real.
// The BMP OCR PNGs/receipts are existing seeds; no parser or OCR model is run.
// These four sources are not the four pinned source files from the T snapshot.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { readCommitted, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { nativeCaseChannel } from '../../desktop/electron/case/register.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { DecisionJournalStore } from '../../desktop/electron/review/decision-journal-store.ts';
import { nativeReleaseChannel } from '../../desktop/electron/release/register.ts';
import { PublicationGenerationStore } from '../../desktop/electron/release/publication-generation-store.ts';
import { publicationManifestBytes } from '../../desktop/electron/release/publication-manifest.ts';
import { SIGNATURE_ARTIFACT } from '../../desktop/electron/release/release-sign-intent.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { caseRequestSchema, caseResponseSchema, matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { readinessPreviewDigest } from '../../desktop/shared/review-readiness-contract.ts';
import { releaseRequestSchema, releaseResponseSchema, matchesReleaseResponse } from '../../desktop/shared/release-contract.ts';
import { safeMarkdownReportSchema } from '../../desktop/shared/safe-markdown-contract.ts';
import { publishedMaterialPath } from '../../desktop/renderer/src/publication-view.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, prepareSid, root, scanRequest, sha256 } from './fixtures/case-engine-chain.mjs';
import { makeMixedRegionCase, MANUAL_VALUE } from './fixtures/region-mixed-case.mjs';

const ACTOR = 'unicode-lawyer', EDIT_TOKEN = '【电话88】', BEFORE_PHONE = '13700137000';
const idsOf = items => items.map(item => item.documentId).sort();
const normalizedPath = path => resolve(path).toLowerCase();
const scalarLength = text => [...text].length;
const request = (info, action, rest = {}) => ({ protocolVersion: 1, requestId: randomUUID(),
  workspaceId: info.workspaceId, action, ...rest });

async function successful(channel, input, schemas) {
  const parsed = schemas.request.parse(input), started = Date.now();
  console.log(JSON.stringify({ phase: 'unicode-native-action-start', action: input.action }));
  const answer = await channel.controller.handle(parsed, () => true);
  console.log(JSON.stringify({ phase: 'unicode-native-action-complete', action: input.action,
    elapsedMs: Date.now() - started, ok: answer.ok, code: answer.error?.code }));
  assert.equal(schemas.response.safeParse(answer).success, true, `${input.action}: response schema`);
  assert.equal(schemas.matches(parsed, answer), true, `${input.action}: response binding`);
  assert.equal(answer.ok, true, `${input.action}: ${JSON.stringify(answer)}`);
  return answer.result;
}
const caseSchemas = { request: caseRequestSchema, response: caseResponseSchema, matches: matchesCaseResponse };
const releaseSchemas = { request: releaseRequestSchema, response: releaseResponseSchema, matches: matchesReleaseResponse };

test('v2 non-BMP TXT and seeded OCR complete a signed four-material publication', {
  skip: process.platform !== 'win32', timeout: 3_600_000,
}, async t => {
  for (const host of ['PathBroker.exe', 'SidecarHost.exe', 'MineruHost.exe', 'SecretPrompt.exe'])
    assert.equal(existsSync(join(root, 'out/native', host)), true, `build the current ${host} before this test`);
  const originalText = await readFile('tests/fixtures/T03.3/txt-utf8.txt', 'utf8');
  assert.ok(originalText.includes('𠮷'), 'use the actual non-BMP T TXT fixture');
  const unicodeText = `TXT保留段。前置电话 ${BEFORE_PHONE}。\n${originalText}\n后置电话 13900139000。${MANUAL_VALUE}需要另行处理。\n`;
  const info = await makeMixedRegionCase({ unicodeText });
  let cases, releases;
  const originalCopy = NativePathBroker.prototype.copyNew, stagedSources = new Set();
  NativePathBroker.prototype.copyNew = async function(source, destination, options) {
    const result = await originalCopy.call(this, source, destination, options);
    if (destination.includes(`${sep}region-input${sep}`)) stagedSources.add(normalizedPath(source));
    return result;
  };
  t.after(async () => {
    NativePathBroker.prototype.copyNew = originalCopy;
    const errors = [];
    for (const channel of [releases, cases].filter(Boolean)) {
      try {
        channel.controller.cancelActive();
        assert.equal(await channel.controller.reclaim(), true, 'native channel authority reclaimed');
      } catch (error) { errors.push(error); }
    }
    try { await info.cleanup(); assert.equal(existsSync(info.base), false, 'owned case removed'); }
    catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'unicode native fixture cleanup failed');
  });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
  cases = nativeCaseChannel(info.store, { installRoot: root, recoveryRoot, scanTimeoutMs: 180_000 });
  releases = nativeReleaseChannel(info.store, cases, { installRoot: root, recoveryRoot });
  assert.equal((await cases.session.switchTo(info.workspaceId, {
    prepare: async id => { await info.store.open(id); },
  })).ok, true);
  assert.equal(releases.session, cases.session, 'both production channels share the same case epoch');
  const caseOk = (action, fields = {}) => successful(cases, request(info, action, fields), caseSchemas);
  const releaseOk = (action, fields = {}) => successful(releases, request(info, action, fields), releaseSchemas);
  const sources = [{ documentId: info.ocr.materialId, text: info.ocr.text },
    ...info.verified.map(item => ({ documentId: item.materialId, text: item.text }))];
  const ids = idsOf(sources), txt = info.verified.find(item => item.extension === '.txt');
  assert.equal(txt.text, unicodeText); assert.ok(txt.text.length > scalarLength(txt.text));
  assert.equal(info.ocr.text.length, scalarLength(info.ocr.text), 'OCR seed stays BMP');
  const routes = new RouteRecordStore(info.store), imported = await routes.inputs(info.workspaceId);
  assert.deepEqual(imported.map(item => item.materialId).sort(), ids);
  assert.equal(sha256(await readFile(txt.path)), txt.sourceSha256);
  assert.deepEqual(await readFile(txt.markdownPath), await readFile(txt.path), 'TXT parser seed uses the imported bytes');
  for (const [index, path] of info.ocr.pagePaths.entries()) {
    const bytes = await readFile(path);
    assert.equal(bytes.length, info.ocr.pages[index].image.bytes);
    assert.equal(sha256(bytes), info.ocr.pages[index].image.sha256, 'raw OCR seed image binds its receipt');
  }
  await successful(cases, scanRequest(info, { materialIds: ids, policyDigest: digestOf(defaultPolicy()) }), caseSchemas);
  const storage = await info.store.storageContext(info.workspaceId);
  const committed = action => withCaseLock(info.caseRoot, async broker => {
    const read = await readCommitted(broker, info.caseRoot, action);
    assert.equal(read.kind, 'ok', `${action}: committed container`);
    return read.container.payload;
  }, storage);
  const scan = await committed('scan.run');
  assert.deepEqual(idsOf(scan.documents), ids);
  for (const source of sources) {
    const bound = scan.documents.find(item => item.documentId === source.documentId);
    assert.equal(bound.textLength, scalarLength(source.text), 'scan binds code-point length');
    assert.equal(bound.textSha256, sha256(Buffer.from(source.text, 'utf8')));
  }
  const resolution = await caseOk('resolve.run', { clientToken: randomUUID(), scanReceiptDigest: digestOf(scan) });
  const rawResolution = await committed('resolve.run');
  assert.deepEqual(rawResolution, resolution, 'actual resolve container is the response source');
  assert.deepEqual(idsOf(resolution.documents), ids);
  const txtBound = resolution.documents.find(item => item.documentId === txt.materialId);
  assert.equal(txtBound.textLength, scalarLength(txt.text)); assert.notEqual(txtBound.textLength, txt.text.length);
  assert.equal(txtBound.textSha256, txt.sourceSha256);
  const plan = await caseOk('region.plan');
  assert.deepEqual(idsOf(plan.materials), [info.ocr.materialId]);
  assert.equal(plan.materials[0].text, info.ocr.text); assert.equal(plan.stats.pageCount, info.ocr.pages.length);
  assert.ok(plan.stats.boxCount > 0);
  assert.deepEqual([...stagedSources].sort(), info.ocr.pagePaths.map(normalizedPath).sort(), 'only verified OCR pages are staged');

  const listing = await caseOk('review.list'), contextDigest = await reviewContextDigest(listing);
  const before = listing.rows.find(row => row.documentId === txt.materialId && row.categoryId === 'phone' && row.text === BEFORE_PHONE);
  const after = listing.rows.find(row => row.documentId === txt.materialId && row.categoryId === 'phone' && row.text === txt.phone);
  assert.ok(before && after, 'sensitive findings exist before and after the non-BMP source');
  for (const [row, phone] of [[before, BEFORE_PHONE], [after, txt.phone]]) {
    const index = txt.text.indexOf(phone);
    assert.equal(row.start, scalarLength(txt.text.slice(0, index)));
    assert.equal(row.end - row.start, phone.length);
  }
  assert.notEqual(after.start, txt.text.indexOf(txt.phone), 'the later finding must not use a UTF-16 offset');
  const undecided = await caseOk('decisions.state');
  const edited = await caseOk('review.decide', { kind: 'edit', rowId: after.rowId, token: EDIT_TOKEN,
    actor: ACTOR, expectedDecisionDigest: decisionTrailDigest(undecided), reviewContextDigest: contextDigest, clientToken: randomUUID() });
  const editedRow = edited.entries.find(entry => entry.rowId === after.rowId);
  assert.equal(editedRow.state, 'edit'); assert.equal(editedRow.token, EDIT_TOKEN);
  const batch = { kind: 'replace', method: 'confirm', axis: 'row',
    values: listing.rows.filter(row => row.rowId !== after.rowId).map(row => row.rowId), token: null };
  const batchPlan = await caseOk('batch.plan', batch);
  assert.equal(batchPlan.affectedCount, batch.values.length);
  const decided = await caseOk('batch.apply', { ...batch, scopeDigest: batchPlan.scopeDigest, actor: ACTOR,
    expectedDecisionDigest: decisionTrailDigest(edited), reviewContextDigest: contextDigest, clientToken: randomUUID() });
  assert.equal(decided.stats.undecidedCount, 0); assert.equal(decided.stats.readyToPublish, true);
  assert.ok(decided.records.some(record => record.kind === 'edit' && record.rowId === after.rowId));
  assert.ok(decided.records.some(record => record.kind === 'confirm' && record.rowId === before.rowId));
  assert.equal(decided.entries.find(entry => entry.rowId === after.rowId).token, EDIT_TOKEN);
  const persistedDecisions = await new DecisionJournalStore(info.store).load(info.workspaceId);
  assert.deepEqual(persistedDecisions.records, decided.records, 'native read-back of the immutable decision trail');
  assert.equal(persistedDecisions.saltFingerprint, decided.saltFingerprint);

  const manualIndex = txt.text.lastIndexOf(MANUAL_VALUE), manualStart = scalarLength(txt.text.slice(0, manualIndex));
  assert.notEqual(manualStart, manualIndex, 'manual selection follows the non-BMP code point');
  const selection = { documentId: txt.materialId, start: manualStart, end: manualStart + scalarLength(MANUAL_VALUE),
    categoryId: 'name', scope: 'every-material', token: null };
  const manualPlan = await caseOk('manual.plan', selection);
  assert.equal(manualPlan.hitCount, info.verified.length);
  const manual = await caseOk('manual.apply', { ...selection, scopeDigest: manualPlan.planDigest, actor: ACTOR, clientToken: randomUUID() });
  assert.deepEqual(idsOf(manual.documents), ids); assert.equal(manual.stats.inForceCount, 1);
  assert.equal(manual.stats.hitCount, info.verified.length);
  const manualTxt = manual.documents.find(doc => doc.documentId === txt.materialId);
  assert.ok(manualTxt.text.includes('𠮷'));
  assert.ok(manualTxt.text.includes(manualPlan.token.effective));
  assert.equal(manualTxt.text.includes(MANUAL_VALUE), false);
  const final = await caseOk('region.final-plan');
  assert.equal(final.publishable, true); assert.deepEqual(idsOf(final.materials), [info.ocr.materialId]);
  const render = await caseOk('region.render', { planDigest: final.planDigest, clientToken: randomUUID() });
  assert.equal(render.planDigest, final.planDigest); assert.equal(render.contextDigest, final.contextDigest);
  assert.equal(render.pages.length, info.ocr.pages.length);
  assert.ok(render.pages.every(page => page.documentId === info.ocr.materialId));
  assert.ok(render.pages.every(page => page.outsideChangedPixelCount === 0));
  assert.ok(render.pages.some(page => page.boxCount > 0 && page.changedPixelCount > 0));
  const preview = await caseOk('review.preview', { layout: 'full' });
  assert.equal(preview.publishable, true); assert.deepEqual(idsOf(preview.documents), ids);
  for (const source of sources) assert.equal(preview.documents.find(doc => doc.documentId === source.documentId).source.text, source.text);
  const txtPreview = preview.documents.find(doc => doc.documentId === txt.materialId);
  // review.preview projects the resolution's suggestions. The final publication
  // below separately verifies the composed decision and manual replacements.
  const suggestedOccurrence = txtPreview.source.occurrences.find(row => row.rowId === after.rowId);
  const suggestedSpan = txtPreview.agent.spans.find(span => span.rowId === after.rowId);
  assert.ok(suggestedOccurrence, 'the later source occurrence keeps its review row identity');
  assert.equal(suggestedOccurrence.token, after.suggestedToken);
  assert.ok(suggestedSpan, 'the later code-point occurrence has its own Agent span');
  assert.equal([...txtPreview.agent.text].slice(suggestedSpan.start, suggestedSpan.end).join(''), after.suggestedToken);
  assert.ok(txtPreview.agent.text.includes('𠮷'));
  assert.equal(txtPreview.agent.text.includes(BEFORE_PHONE), false); assert.equal(txtPreview.agent.text.includes(txt.phone), false);
  const previewDigest = await readinessPreviewDigest(preview, final.contextDigest);
  const beforeConfirmation = await caseOk('review.readiness', { expectedPreviewDigest: previewDigest });
  assert.equal(beforeConfirmation.ready, false); assert.deepEqual(beforeConfirmation.blockers, ['PREVIEW_NOT_CONFIRMED']);
  const confirmed = await caseOk('review.confirm-preview', { expectedPreviewDigest: previewDigest, clientToken: randomUUID() });
  const ready = await caseOk('review.readiness', { expectedPreviewDigest: previewDigest });
  assert.equal(ready.ready, true); assert.deepEqual(ready.blockers, []);
  assert.equal(ready.previewDigest, previewDigest); assert.equal(ready.renderDigest, render.renderDigest);
  // Readiness binds policy/scan/resolution, final context, preview and render;
  // its combined context is distinct from the final region context alone.
  assert.deepEqual(confirmed, { previewDigest: ready.previewDigest,
    contextDigest: ready.contextDigest, renderDigest: ready.renderDigest });
  assert.deepEqual(await cases.controller.readPublicationPreviewWitness(info.workspaceId), { expectedPreviewDigest: previewDigest });

  const releasePlan = await releaseOk('release.plan', { expectedPreviewDigest: previewDigest });
  assert.equal(releasePlan.publishable, true); assert.deepEqual(releasePlan.blockers, []);
  const publishedNames = new Map(await Promise.all(ids.map(async id =>
    [id, basename(await publishedMaterialPath(releasePlan.releaseId, id))])));
  const safePageDigests = [...new Set(render.pages.map(page => page.sha256))].sort();
  const published = await releaseOk('release.publish', { releaseId: releasePlan.releaseId,
    planDigest: releasePlan.planDigest, reviewer: ACTOR, expectedPreviewDigest: previewDigest, clientToken: randomUUID() });
  assert.equal(published.current.releaseId, releasePlan.releaseId);
  const broker = new NativePathBroker();
  try {
    const publication = await PublicationGenerationStore.open(broker, storage), head = await publication.resolveHead();
    try {
      assert.equal(head.manifest.releaseId, releasePlan.releaseId);
      assert.equal(sha256(Buffer.from(publicationManifestBytes(head.manifest))), published.current.manifestSha256);
      assert.equal(head.manifest.provenance.reportDigest, releasePlan.provenance.reportDigest);
      const documents = [], pictures = [];
      for (const entry of head.manifest.entries) {
        const bytes = await publication.read(head.leaseId, entry.path);
        assert.equal(bytes.length, entry.byteSize); assert.equal(sha256(bytes), entry.digest);
        if (entry.path.startsWith('documents/') && entry.path.endsWith('.md'))
          documents.push({ name: basename(entry.path), text: bytes.toString('utf8') });
        if (entry.path.endsWith('.png')) pictures.push(entry);
      }
      assert.deepEqual(head.manifest.entries.map(entry => entry.path).sort(), [
        ...[...publishedNames.values()].map(name => `documents/${name}`),
        ...safePageDigests.map(digest => `assets/${digest}.png`), 'safety-report.json', '案件材料索引.md',
      ].sort(), 'only derived material documents, unique safe pages, report and index are published');
      assert.equal(documents.length, ids.length); assert.equal(pictures.length, safePageDigests.length);
      assert.deepEqual(pictures.map(page => page.digest).sort(), safePageDigests, 'publication uses the bound safe render bytes');
      for (const page of pictures)
        assert.equal(page.byteSize, render.pages.find(rendered => rendered.sha256 === page.digest).bytes);
      assert.deepEqual(documents.map(doc => doc.name).sort(), [...publishedNames.values()].sort());
      const publishedTxt = documents.find(doc => doc.name === publishedNames.get(txt.materialId)).text;
      assert.ok(publishedTxt.includes('𠮷') && publishedTxt.includes(EDIT_TOKEN) && publishedTxt.includes(manualPlan.token.effective));
      assert.equal(publishedTxt.includes(BEFORE_PHONE), false); assert.equal(publishedTxt.includes(txt.phone), false);
      assert.equal(publishedTxt.includes(MANUAL_VALUE), false);
      const report = safeMarkdownReportSchema.parse(JSON.parse((await publication.read(head.leaseId, 'safety-report.json')).toString('utf8')));
      assert.equal(report.reportDigest, releasePlan.provenance.reportDigest);
      assert.equal(report.documents.length, ids.length);
      assert.ok(report.documents.every(document => document.stats.refusedReferenceCount === 0), 'no external-reference refusal is hidden from signing');
    } finally { await publication.releaseHead(head.leaseId); }
  } finally { await broker.close(); }
  const signed = await releaseOk('release.sign', { releaseId: published.current.releaseId,
    manifestSha256: published.current.manifestSha256, safetyReportDigest: releasePlan.provenance.reportDigest,
    reviewer: ACTOR, clientToken: randomUUID() });
  assert.equal(signed.releaseId, published.current.releaseId); assert.equal(signed.manifestSha256, published.current.manifestSha256);
  assert.equal(signed.safetyReportDigest, releasePlan.provenance.reportDigest); assert.equal(signed.reviewer, ACTOR);
  const signatureRows = (await readFile(join(info.caseRoot, SIGNATURE_ARTIFACT), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(signatureRows.length, 1); assert.equal(signatureRows[0].recordDigest, signed.recordDigest);
  assert.equal(signatureRows[0].manifestDigest, signed.manifestSha256);
  assert.equal(signatureRows[0].reportDigest, signed.safetyReportDigest);
  const status = await releaseOk('release.status');
  assert.deepEqual(status.current, published.current); assert.deepEqual(status.issues, []); assert.deepEqual(status.unclaimed, []);
  assert.deepEqual(status.signing, { releaseId: signed.releaseId, manifestSha256: signed.manifestSha256,
    safetyReportDigest: signed.safetyReportDigest });
  assert.equal(sha256(await readFile(txt.path)), txt.sourceSha256, 'publishing never rewrites the raw TXT');
  for (const [index, path] of info.ocr.pagePaths.entries())
    assert.equal(sha256(await readFile(path)), info.ocr.pages[index].image.sha256, 'rendering never rewrites raw OCR pages');
  assert.deepEqual([...stagedSources].sort(), info.ocr.pagePaths.map(normalizedPath).sort());
  for (const name of await readdir(join(info.caseRoot, '02_解析中间产物')))
    assert.equal(existsSync(join(info.caseRoot, '02_解析中间产物', name, 'region-input')), false, 'no raw region staging remains');
  console.log(JSON.stringify({ phase: 'unicode-native-chain-complete', materials: ids.length,
    ocrPages: render.pages.length, txtUtf16Length: txt.text.length, txtCodePoints: scalarLength(txt.text),
    published: true, signed: true, modelExecuted: false }));
});
