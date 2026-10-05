import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { delivery, htmlName } from '../demo/build-offline-demo.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(root, 'artifacts/offline-demo');
const playwrightPath = process.env.OFFLINE_DEMO_PLAYWRIGHT;
const { chromium } = await import(playwrightPath ? pathToFileURL(playwrightPath).href : 'playwright');
const temporary = await mkdtemp(join(root, '.offline-demo-smoke-'));
const copied = join(temporary, '另一台电脑 中文路径 空格');
const folderName = '法律文书脱敏助手-离线演示';
const archive = join(delivery, '法律文书脱敏助手-Windows离线演示.zip');
const evidence = { schemaVersion: 1, status: 'running', checks: {}, browser: '', screenshots: [] };
let browser;

try {
  await mkdir(copied);
  await mkdir(artifacts, { recursive: true });
  const password = (await readFile(join(delivery, '解压密码.txt'), 'utf8')).trim();
  const zipBytes = await readFile(archive);
  // Each non-directory ZIP entry must use WinZip AES-256, not weak ZipCrypto.
  let count = 0;
  for (let offset = 0; offset < zipBytes.length - 46; offset++) {
    if (zipBytes.readUInt32LE(offset) !== 0x02014b50) continue;
    const flags = zipBytes.readUInt16LE(offset + 8);
    const method = zipBytes.readUInt16LE(offset + 10);
    const length = zipBytes.readUInt16LE(offset + 28);
    const extraLength = zipBytes.readUInt16LE(offset + 30);
    const name = zipBytes.subarray(offset + 46, offset + 46 + length).toString('utf8');
    if (name.endsWith('/')) continue;
    assert.equal(flags & 1, 1, 'Archive entry is not encrypted.');
    assert.equal(method, 99, 'Archive entry does not use AES.');
    const extra = zipBytes.subarray(offset + 46 + length, offset + 46 + length + extraLength);
    let aes256 = false;
    for (let i = 0; i + 4 <= extra.length; i += 4 + extra.readUInt16LE(i + 2)) {
      if (extra.readUInt16LE(i) === 0x9901) aes256 = extra[i + 8] === 3;
    }
    assert.ok(aes256, 'Archive entry does not use AES-256.');
    count++;
  }
  assert.equal(count, 4);
  const wrong = spawnSync('tar.exe', ['-x', '-O', '--passphrase', 'intentionally-wrong', '-f', archive,
    `${folderName}/${htmlName}`], { windowsHide: true, timeout: 10000 });
  assert.notEqual(wrong.status, 0);
  assert.equal(wrong.stdout.length, 0);
  evidence.checks.aes256AndWrongPasswordRejected = true;
  const extract = spawnSync('tar.exe', ['-x', '--passphrase', password, '-f', archive, '-C', copied],
    { windowsHide: true, timeout: 10000, encoding: 'utf8' });
  assert.equal(extract.status, 0, extract.stderr);
  const packagePath = join(copied, folderName);
  const manifest = JSON.parse(await readFile(join(packagePath, 'manifest.json'), 'utf8'));
  assert.deepEqual((await readdir(packagePath)).sort(), [...manifest.files.map((file) => file.name), 'manifest.json'].sort());
  for (const entry of manifest.files) {
    const bytes = await readFile(join(packagePath, entry.name));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
  }
  evidence.checks.archiveExtractedAndManifestVerified = true;
  const fileUrl = pathToFileURL(join(packagePath, htmlName)).href;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  evidence.browser = await browser.version();
  const context = await browser.newContext({ offline: true, viewport: { width: 1366, height: 768 } });
  const offlineProbe = await context.newPage();
  await assert.rejects(offlineProbe.goto('http://offline-demo.invalid/', { timeout: 5000 }), /ERR_INTERNET_DISCONNECTED/);
  await offlineProbe.close();
  evidence.checks.browserNetworkActuallyDisconnected = true;
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', (request) => { if (!request.url().startsWith('file:') && !request.url().startsWith('data:')) requests.push(request.url()); });
  await page.goto(fileUrl);
  await page.getByRole('heading', { name: '律师复核脱敏建议' }).waitFor();
  assert.equal(await page.locator('.topbar').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(15, 46, 46)');
  evidence.checks.fileOpenedOfflineWithStyles = true;
  const capture = async (name) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: join(artifacts, name), fullPage: true });
    evidence.screenshots.push(name);
  };
  await capture('review-1366.png');
  await page.getByRole('button', { name: /发布给 Agent/ }).click();
  await page.getByRole('button', { name: '返回律师复核', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '发布 Agent 材料目录', exact: true }).count(), 0);
  evidence.checks.unreviewedPublicationBlocked = true;
  await page.getByRole('button', { name: /导入材料/ }).click();
  await page.getByRole('heading', { name: '导入案件材料', exact: true }).waitFor();
  await capture('import-1366.png');
  await page.getByRole('button', { name: /建立本地工作副本/ }).click();
  await page.getByRole('heading', { name: '解析与文字识别', exact: true }).waitFor();
  await page.getByRole('button', { name: /开始识别敏感信息/ }).click();
  const category = page.getByRole('checkbox', { name: /姓名/ });
  await category.uncheck();
  assert.ok((await page.locator('.sanitized .paper').innerText()).includes('陈建国'));
  await category.check();
  assert.ok(!(await page.locator('.sanitized .paper').innerText()).includes('陈建国'));
  evidence.checks.categoriesUpdatePreview = true;
  await page.locator('.selectable-source').evaluate((element) => {
    const text = element.firstChild;
    const start = text.textContent.indexOf('周明');
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + 2);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const editor = page.getByRole('region', { name: '人工选词脱敏设置' });
  await editor.waitFor();
  await page.getByRole('textbox', { name: '系统建议代称', exact: true }).fill('项目负责人甲');
  await page.getByRole('button', { name: /确认.*规则|应用.*规则|确认人工脱敏/ }).click();
  assert.equal((await page.locator('.sanitized .paper').innerText()).match(/项目负责人甲/g)?.length, 3);
  await page.getByRole('button', { name: '撤销人工规则', exact: true }).click();
  assert.equal((await page.locator('.sanitized .paper').innerText()).match(/周明/g)?.length, 3);
  evidence.checks.manualForwardRuleAndUndo = true;
  await page.getByRole('button', { name: /全部确认替换/ }).click();
  await page.getByRole('button', { name: /进入发布检查/ }).click();
  await page.getByRole('button', { name: '发布 Agent 材料目录', exact: true }).click();
  await page.getByText('演示发布已完成', { exact: true }).waitFor();
  evidence.checks.fourStageWorkflowAndSimulatedPublish = true;
  await capture('published-1366.png');
  await page.reload();
  await page.getByRole('heading', { name: '律师复核脱敏建议' }).waitFor();
  await page.getByText('1 项待确认', { exact: true }).waitFor();
  evidence.checks.reloadResetsDemo = true;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await capture('review-1920.png');
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  evidence.checks.noNetworkRequestsOrBrowserErrors = true;
  evidence.archiveSha256 = createHash('sha256').update(zipBytes).digest('hex');
  evidence.htmlSha256 = manifest.files.find((entry) => entry.name === htmlName).sha256;
  evidence.scope = 'Actual local file opened in installed Windows Edge, clean browser context forced offline, freshly extracted to a Chinese path with spaces. No physical second computer or OS-wide disconnection was available.';
  evidence.status = 'passed';
} catch (error) {
  evidence.status = 'failed';
  evidence.error = String(error);
  throw error;
} finally {
  if (browser) await browser.close();
  assert.match(relative(root, temporary), /^\.offline-demo-smoke-[A-Za-z0-9]+$/);
  await rm(temporary, { recursive: true, force: true });
  evidence.temporaryRemoved = true;
  evidence.capturedAt = new Date().toISOString();
  await mkdir(artifacts, { recursive: true });
  await writeFile(join(artifacts, 'acceptance.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence));
}
