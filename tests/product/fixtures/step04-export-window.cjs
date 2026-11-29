const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFile, readdir } = require('node:fs/promises');
const { existsSync, writeFileSync } = require('node:fs');
const { join, relative } = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const { app, dialog, nativeImage } = require('electron');
const { publicDocumentPath, verifyReviewedBytes } = require('./step04-text-proof.cjs');

const [base, install, mode] = process.argv.slice(2);
const result = {};
const mark = stage => {
  result.stage = stage;
  writeFileSync(join(base, 'result.json'), JSON.stringify(result));
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
app.setPath('userData', join(base, 'profile'));
app.disableHardwareAcceleration();
let window, files, workspaceId;
const cancelled = setInterval(() => {
  if (existsSync(join(base, 'cancel-window'))) {
    clearInterval(cancelled);
    window?.close();
    app.quit();
  }
}, 500);
cancelled.unref();
app.on('browser-window-created', (_, created) => {
  window = created;
  created.hide();
  created.webContents.setBackgroundThrottling(false);
});
dialog.showOpenDialog = async (_, options) => {
  if (options.title.includes('发布父目录')) return { canceled: false, filePaths: [join(base, 'output')] };
  if (options.title.includes('安全导入的案件材料')) return { canceled: false, filePaths: files };
  throw new Error('UNEXPECTED_DIALOG');
};
dialog.showMessageBoxSync = () => {
  assert.equal(result.stage, 'export');
  return 0;
};
dialog.showMessageBox = async () => ({ response: dialog.showMessageBoxSync(), checkboxChecked: false });
const js = expression => window.webContents.executeJavaScript(expression, true);
async function wait(expression) {
  const deadline = Date.now() + 900_000;
  while (Date.now() < deadline) {
    if (await js(expression)) return;
    if (await js("!!document.querySelector('.workspace [role=alert]')")) throw new Error('UI_REFUSAL');
    await delay(150);
  }
  throw new Error('UI_TIMEOUT');
}
async function click(selector) {
  const node = 'document.querySelector(' + JSON.stringify(selector) + ')';
  await wait(node + ' && !' + node + '.disabled');
  await js(node + '.click()');
}
async function ask(channel, action, fields = {}) {
  for (let i = 0; i < 20; i++) {
    const request = { protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...fields };
    const reply = await js('window.' + channel + '.request(' + JSON.stringify(request) + ')');
    if (reply.ok) return reply.result;
    if (reply.error.code !== 'BUSY') throw new Error(reply.error.code);
    await delay(300);
  }
  throw new Error('BUSY');
}

async function verifyScanPixels(version, entries) {
  const plan = await ask('caseActions', 'region.final-plan');
  const root = join(base, 'local', 'CaseRedactor', 'workspaces', workspaceId);
  const files = async dir => (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter(item => item.isFile()).map(item => join(item.parentPath, item.name));
  const inputImages = new Map();
  for (const name of await files(join(root, '02_解析中间产物'))) {
    if (!name.endsWith('.png')) continue;
    const bytes = await readFile(name);
    inputImages.set(hash(bytes), bytes);
  }
  const objects = await files(join(root, '04_审计与恢复', 'state-v2', 'region', 'objects'));
  let render;
  for (const path of objects) {
    const { payload } = JSON.parse(await readFile(path, 'utf8'));
    if (payload?.planDigest === plan.planDigest) render = payload;
  }
  assert.ok(render?.pages.length);
  let masked = 0, changed = 0;
  for (const row of render.pages) {
    const page = plan.materials.find(item => item.documentId === row.documentId)?.pages.find(item => item.page === row.page);
    assert.ok(page && inputImages.has(page.imageSha256));
    const published = entries.find(entry => entry.path === 'assets/' + row.sha256 + '.png');
    assert.ok(published);
    const before = nativeImage.createFromBuffer(inputImages.get(page.imageSha256)).getBitmap();
    const after = nativeImage.createFromBuffer(await readFile(join(version, published.path))).getBitmap();
    const mask = new Uint8Array(page.width * page.height);
    assert.equal(after.length, mask.length * 4);
    assert.equal(before.length, after.length);
    for (const { bbox: [x0, y0, x1, y1] } of page.boxes) {
      for (let y = y0; y < y1; y++) mask.fill(1, y * page.width + x0, y * page.width + x1);
    }
    for (let i = 0; i < mask.length; i++) {
      const oldPixel = before.readUInt32LE(i * 4), newPixel = after.readUInt32LE(i * 4);
      if (mask[i]) {
        assert.equal(newPixel, 0xff000000);
        masked++;
        if (oldPixel !== newPixel) changed++;
      } else assert.equal(newPixel, oldPixel);
    }
  }
  assert.ok(changed > 0);
  Object.assign(result, { maskedPixels: masked, changedPixels: changed, outsideChangedPixels: 0 });
}

async function verifyFiles(preview) {
  const pointer = (await ask('caseRelease', 'release.status')).current;
  const version = join(base, 'output', '02_Agent脱敏材料', 'versions', pointer.releaseId);
  const manifestBytes = await readFile(join(version, 'manifest.json'));
  assert.equal(hash(manifestBytes), pointer.manifestSha256);
  const entries = JSON.parse(manifestBytes).entries;
  const filesOnDisk = (await readdir(version, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(entry => relative(version, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  assert.deepEqual(filesOnDisk.sort(), ['manifest.json', ...entries.map(entry => entry.path)].sort());
  const originals = await Promise.all(files.map(async path => hash(await readFile(path))));
  const report = JSON.parse(await readFile(join(version, 'safety-report.json'), 'utf8'));
  const privateFields = ['surfaceForms', 'valueDigest', 'previousDigest', 'contextBefore', 'contextAfter'];
  const sourceTerms = new Set(), publishedTexts = [];
  let replacements = 0;
  for (const entry of entries) {
    assert.match(entry.path, /^(?:documents\/[\w-]+\.md|assets\/[a-f0-9]{64}\.png|案件材料索引\.md|safety-report\.json)$/u);
    const bytes = await readFile(join(version, entry.path));
    assert.equal(bytes.length, entry.byteSize);
    assert.equal(hash(bytes), entry.digest);
    assert.ok(!originals.includes(entry.digest));
    if (!entry.path.endsWith('.png')) {
      const contents = bytes.toString('utf8');
      for (const key of privateFields) assert.ok(!contents.includes(JSON.stringify(key)));
    }
    if (!entry.path.startsWith('documents/')) continue;
    const document = preview.documents.find(item => entry.path === publicDocumentPath(pointer.releaseId, item.documentId));
    assert.ok(document?.agent);
    const text = bytes.toString('utf8');
    const reviewedDigest = verifyReviewedBytes(document, bytes);
    const summary = report.documents.find(item => item.path === 'versions/' + pointer.releaseId + '/' + entry.path);
    assert.ok(summary?.sourceDigest === reviewedDigest && summary.safeDigest === hash(bytes));
    publishedTexts.push(text);
    const aliases = new Map();
    for (const occurrence of document.source.occurrences) {
      sourceTerms.add(occurrence.text);
      aliases.set(occurrence.token, (aliases.get(occurrence.token) ?? 0) + 1);
      replacements++;
    }
    for (const [token, count] of aliases) assert.equal(text.split(token).length - 1, count);
  }
  const materialFiles = entries.filter(entry => /^(?:assets|documents)\//u.test(entry.path));
  const residual = [...sourceTerms].filter(term => publishedTexts.some(text => text.includes(term))).length;
  assert.equal(residual, 0);
  assert.equal(entries.filter(entry => entry.path.startsWith('documents/')).length, files.length);
  const shown = await js("[...document.querySelectorAll('.export-files li code')].map(item=>item.textContent)");
  assert.deepEqual(shown.sort(), materialFiles.map(entry => entry.path).sort());
  result.safePages = materialFiles.filter(entry => entry.path.startsWith('assets/')).length;
  result.replacements = replacements;
  result.originalTerms = sourceTerms.size;
  result.remainingOriginalTerms = residual;
  result.exportMatchesReviewedBytes = true;
  if (mode === 'mixed') await verifyScanPixels(version, entries);
}

async function run() {
  files = (await readdir(join(base, 'input'))).map(file => join(base, 'input', file));
  mark('create');
  await import(pathToFileURL(join(install, 'out/main/index.js')).href);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && (!window || !window.webContents.getURL().includes('index.html') || window.webContents.isLoading())) await delay(100);
  assert.ok(window && window.webContents.getURL().includes('index.html'));
  await wait("!!document.querySelector('#case-label')");
  await js("(()=>{const i=document.querySelector('#case-label');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'步骤四验证');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click('[data-action=create-workspace]');
  await wait("!!document.querySelector('.workspace-summary small[title]')");
  workspaceId = await js("document.querySelector('.workspace-summary small').title");
  mark('import');
  await click('[data-action=select-files]');
  await wait("document.querySelectorAll('.material-list li').length===" + files.length);
  await click('[data-action=next-stage]');
  mark('parse');
  await click('[data-action=parse-pending]');
  await wait("document.querySelector('[data-batch-status]')?.textContent.includes('本批解析完成')");
  assert.ok(!await js("!!document.querySelector('[data-action=retry-failed]')"));
  mark('scan');
  await click('[data-case-recognition-load]');
  await click('[data-case-scan-run]');
  await wait("!!document.querySelector('[data-scan-state=current]')");
  await click('[data-action=next-stage]');
  mark('review');
  await click('[data-resolve-run]');
  await click('[data-review-accept-all]');
  await wait("document.querySelector('[data-review-confirmation] button')?.disabled === false");
  const before = await ask('caseActions', 'review.readiness', { expectedPreviewDigest: null });
  const blocked = await ask('caseRelease', 'release.plan', { expectedPreviewDigest: before.previewDigest });
  assert.equal(blocked.publishable, false);
  assert.ok(blocked.blockers.includes('PREVIEW_NOT_CONFIRMED'));
  assert.equal(blocked.blockers.includes('IMAGE_NOT_RENDERED'), mode === 'mixed');
  assert.ok(!blocked.blockers.includes('OCR_SOURCE_CHANGED'));
  mark('confirm');
  await click('[data-review-confirmation] button');
  await wait("document.querySelector('[data-review-confirmation] [data-review-readiness]')?.dataset.ready === 'true'");
  const preview = await ask('caseActions', 'review.preview');
  await click('[data-action=next-stage]');
  mark('automatic plan');
  const exportButton = "[...document.querySelectorAll('[data-release-panel] button')].find(b=>b.textContent.trim()==='导出已确认材料')";
  await wait(exportButton + '?.disabled === false');
  assert.equal(await js("document.querySelector('.export-controls input').value"), 'lawyer-001');
  assert.equal(await js("document.querySelector('[data-release-advanced]').open"), false);
  mark('export');
  await js(exportButton + '.click()');
  await wait("!!document.querySelector('.export-success')");
  await verifyFiles(preview);
  mark('verified');
}

run().then(() => app.quit()).catch(error => {
  // Only the stage and a short code may leave a private case.
  result.error = /^[A-Z_]+$/u.test(error.message) ? error.message : 'ASSERTION_FAILED';
  mark(result.stage);
  app.exit(1);
});
