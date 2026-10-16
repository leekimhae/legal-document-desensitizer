// Imports the delivered Main. Dialog selection is scripted; every operation is
// performed by the delivered renderer bridges and their production IPC handlers.
import assert from 'node:assert/strict';
import { app, dialog } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { capturePagePng } from './capture-page.mjs';
import { waitForUi } from './ui-wait.mjs';

const packageRoot = process.env.WB04A_PACKAGE;
const resultPath = process.env.WB04A_PACKAGE_RESULT;
const savedPath = process.env.WB04A_PACKAGE_SAVED;
const session = process.env.WB04A_PACKAGE_SESSION;
const workspaceId = process.env.WB04A_PACKAGE_WORKSPACE;
const caseRoot = process.env.WB04A_PACKAGE_CASE;
const materialIds = JSON.parse(process.env.WB04A_PACKAGE_MATERIALS ?? '[]');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object'
  && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
const digest = (value) => sha(Buffer.from(canonical(value)));
const transcript = { session, pid: process.pid, workspaceId, materialIds, status: 'running', steps: [],
  dialogs: [], checks: {}, directEngineInvocation: false, identity: null };
const flush = () => writeFile(resultPath, JSON.stringify(transcript, null, 2) + '\n');
let currentStage = 'load delivered application';
const stage = async (name) => { currentStage = name; transcript.stage = name;
  console.log(`[packaged IPC] ${name}`); await flush(); };
let window, loaded = false;
app.on('browser-window-created', (_event, created) => {
  window ??= created; created.webContents.on('did-finish-load', () => { loaded = true; });
});
dialog.showOpenDialog = async (_window, options) => {
  const matched = String(options?.title).includes('已有的内部工作区');
  transcript.dialogs.push({ title: options?.title, matched, caseRoot: matched ? caseRoot : null });
  return { canceled: !matched, filePaths: matched ? [caseRoot] : [] };
};
async function until(expression, budgetMs = 300_000) {
  return waitForUi(expression, { budgetMs, stage: currentStage, now: Date.now, wait: delay,
    evaluate: (script) => window.webContents.executeJavaScript(script, true) });
}
async function click(selector) {
  await until(`(() => { const button=document.querySelector(${JSON.stringify(selector)});
    if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
    button.click(); return true; })()`);
}
async function ask(channel, action, fields = {}, allowFailure = false) {
  await stage(`${channel}.${action}`);
  const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...fields };
  const begin = Date.now(); let response;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    response = await window.webContents.executeJavaScript(
      `window.${channel}.request(${JSON.stringify({ ...input, requestId: randomUUID() })})`, true);
    transcript.steps.push({ channel, action, attempt, elapsedMs: Date.now() - begin, response }); await flush();
    if (response.ok || response.error?.code !== 'BUSY' || attempt === 4) break;
    await delay(500 * attempt);
  }
  if (!allowFailure) assert.equal(response.ok, true, `${action}: ${JSON.stringify(response.error)}`);
  return allowFailure ? response : response.result;
}
async function journey() {
  const identity = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(app.getName(), identity.name); assert.equal(app.getVersion(), identity.version);
  transcript.identity = { name: app.getName(), version: app.getVersion(), matches: true };
  const entry = join(packageRoot, 'out/main/index.js');
  transcript.packageEntry = { path: entry, sha256: sha(await readFile(entry)) };
  await import(pathToFileURL(entry).href);
  const deadline = Date.now() + 60_000;
  while ((!window || !loaded) && Date.now() < deadline) await delay(50);
  assert.ok(window && loaded, 'delivered renderer did not load');
  transcript.renderer = { url: window.webContents.getURL(),
    preload: window.webContents.getLastWebPreferences().preload };
  await stage('open case through delivered UI');
  await click('[data-action="open-workspace"]');
  await until(`document.querySelector('.workspace-summary')?.textContent?.includes(${JSON.stringify(workspaceId)}) === true`);
  transcript.checks.openedSameCase = true;
  if (session === 'publish') {
    const policy = await ask('caseActions', 'policy.get');
    const catalog = JSON.parse(process.env.WB04A_PACKAGE_CATALOG);
    const updated = await ask('caseActions', 'policy.set', { expectedPolicyDigest: policy.policyDigest,
      policy: { policyVersion: catalog.policyVersion, enabled: catalog.categories.map((item) => item.id) },
      clientToken: randomUUID() });
    const scan = await ask('caseActions', 'scan.run', { policyDigest: updated.policyDigest,
      materialIds, timeoutMs: 180_000, clientToken: randomUUID() });
    const { policyDigest: _policyDigest, ...receipt } = scan;
    await ask('caseActions', 'resolve.run', { scanReceiptDigest: digest(receipt), clientToken: randomUUID() });
    const listing = await ask('caseActions', 'review.list');
    assert.ok(listing.rows.length > 0, 'synthetic OCR produced no review rows');
    const reviewContextDigest = digest({ reviewVersion: listing.reviewVersion,
      resolutionVersion: listing.resolutionVersion, rows: listing.rows });
    for (const row of listing.rows) {
      const decisions = await ask('caseActions', 'decisions.state');
      await ask('caseActions', 'review.decide', { kind: row.suggestedToken ? 'confirm' : 'keep', rowId: row.rowId,
        actor: 'wb04a-synthetic-reviewer', reviewContextDigest,
        expectedDecisionDigest: decisions.records.at(-1)?.digest ?? '0'.repeat(64), clientToken: randomUUID() });
    }
    transcript.checks.realOcrReviewed = true;
    await window.webContents.executeJavaScript("location.hash='#review'", true);
    await until("document.querySelector('[data-region-plan]') !== null");
    await stage('generate and visually load safe pages');
    await click('[data-region-plan] .region-actions button:nth-child(2)');
    await until("document.querySelector('[data-final-region-plan]') !== null");
    await click('[data-region-plan] .region-actions button:nth-child(3)');
    await until("document.querySelector('[data-safe-render]') !== null", 900_000);
    const pageCount = await window.webContents.executeJavaScript("document.querySelectorAll('[data-safe-render] button').length");
    assert.ok(pageCount > 0);
    transcript.safePagesDisplayed = [];
    for (let index = 1; index <= pageCount; index += 1) {
      const label = await window.webContents.executeJavaScript(
        `document.querySelector('[data-safe-render] button:nth-of-type(${index})')?.textContent`);
      const expectedPage = /第 (\d+) 页/u.exec(label)?.[1]; assert.ok(expectedPage);
      await click(`[data-safe-render] button:nth-of-type(${index})`);
      await until(`(() => {const image=document.querySelector('[data-safe-picture]'); return image instanceof HTMLImageElement && image.complete && image.naturalWidth>0 && image.getAttribute('data-safe-picture')===${JSON.stringify(expectedPage)};})()`);
      transcript.safePagesDisplayed.push(Number(await window.webContents.executeJavaScript(
        "document.querySelector('[data-safe-picture]')?.getAttribute('data-safe-picture')")));
    }
    transcript.safePageCount = pageCount; transcript.checks.safePagesDisplayed = true;
    assert.deepEqual(transcript.safePagesDisplayed, Array.from({ length: pageCount }, (_, index) => index + 1),
      'displayed safe pages must form a complete unique sequence');
    const finalPlan = await ask('caseActions', 'region.final-plan');
    const preview = await ask('caseActions', 'review.preview');
    const previewDigest = digest({ preview, contextDigest: finalPlan.contextDigest });
    await ask('caseActions', 'review.confirm-preview', { expectedPreviewDigest: previewDigest, clientToken: randomUUID() });
    const readiness = await ask('caseActions', 'review.readiness', { expectedPreviewDigest: previewDigest });
    assert.equal(readiness.ready, true); transcript.checks.ready = true;
    const plan = await ask('caseRelease', 'release.plan', { expectedPreviewDigest: previewDigest });
    assert.equal(plan.publishable, true);
    const published = await ask('caseRelease', 'release.publish', { releaseId: plan.releaseId,
      planDigest: plan.planDigest, reviewer: 'wb04a-synthetic-reviewer', expectedPreviewDigest: previewDigest,
      clientToken: randomUUID() });
    assert.equal(published.current.releaseId, plan.releaseId);
    transcript.publicationCurrent = published.current;
    await writeFile(savedPath, JSON.stringify({ current: published.current, previewDigest }) + '\n');
    transcript.checks.publishedThroughIpc = true;
  } else {
    assert.equal(session, 'restart');
    const saved = JSON.parse(await readFile(savedPath, 'utf8'));
    transcript.publicationCurrent = saved.current;
    const status = await ask('caseRelease', 'release.status');
    assert.deepEqual(status.current, saved.current); transcript.checks.persistedPublication = true;
    const grant = await ask('caseRelease', 'access.grant', { ttlMs: 600_000, clientToken: randomUUID() });
    const pointerReply = await ask('caseRelease', 'access.read', { grantId: grant.grantId, path: 'current.json' });
    assert.equal(JSON.parse(pointerReply.text).releaseId, saved.current.releaseId);
    const versionPath = join(process.env.WB04A_PACKAGE_PUBLISH_ROOT, 'versions', saved.current.releaseId);
    const manifest = JSON.parse(await readFile(join(versionPath, 'manifest.json'), 'utf8'));
    const file = manifest.entries.find((entry) => entry.path.startsWith('documents/'));
    assert.ok(file);
    const path = `versions/${saved.current.releaseId}/${file.path}`;
    const display = await ask('caseRelease', 'access.read', { grantId: grant.grantId, path });
    assert.deepEqual(Object.keys(display ?? {}).sort(), ['headingOrigin', 'material']);
    const material = display.material;
    assert.deepEqual(Object.keys(material ?? {}).sort(), ['byteSize', 'digest', 'documentId', 'heading', 'paragraphs', 'path']);
    assert.ok(Array.isArray(material.paragraphs) && material.paragraphs.length <= 512
      && material.paragraphs.every((paragraph) => typeof paragraph === 'string'));
    assert.ok(display.headingOrigin === 'none' ? material.heading === null && material.paragraphs.length === 0
      : display.headingOrigin === 'markdown' ? typeof material.heading === 'string'
        : display.headingOrigin === 'first-paragraph' && material.paragraphs.length > 0
          && material.paragraphs[0].length > 0 && material.heading === material.paragraphs[0]);
    assert.equal(material.digest, file.digest); assert.equal(material.byteSize, file.byteSize);
    transcript.checks.isolatedMaterialRead = true;
    await ask('caseRelease', 'access.revoke', { grantId: grant.grantId, clientToken: randomUUID() });
    const refused = await ask('caseRelease', 'access.read', { grantId: grant.grantId, path }, true);
    assert.equal(refused.ok, false); assert.equal(refused.error.code, 'PATH_REVOKED');
    transcript.checks.revokedLeaseRefused = true;
  }
  await stage('show current version in delivered publication page');
  await window.webContents.executeJavaScript("location.hash='#publish'", true);
  await until("document.querySelector('[data-release-tab=\"publish\"]') !== null");
  await click('[data-release-tab="publish"] .release-actions button:first-child');
  const currentLabel = `当前版本：${transcript.publicationCurrent.releaseId}`;
  await until(`document.querySelector('[data-release-tab="publish"]')?.textContent?.includes(${JSON.stringify(currentLabel)}) === true`);
  transcript.publicationPage = await window.webContents.executeJavaScript(`(() => {
    const panel=document.querySelector('[data-release-tab="publish"]');
    document.querySelector('[data-release-panel]').scrollIntoView({block:'start'});
    return {hash:location.hash, visibleText:panel.textContent};
  })()`, true);
  transcript.checks.currentVersionDisplayed = true;
  await delay(100);
  const imagePath = process.env.WB04A_PACKAGE_SCREENSHOT;
  const bytes = await capturePagePng(window.webContents); await writeFile(imagePath, bytes);
  transcript.screenshot = { path: imagePath, sha256: sha(bytes) };
  transcript.status = 'passed'; await flush(); app.exit(0);
}
app.whenReady().then(journey).catch(async (error) => {
  transcript.status = 'failed'; transcript.error = String(error?.stack ?? error);
  await flush(); app.exit(1);
});
