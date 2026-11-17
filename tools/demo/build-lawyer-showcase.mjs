import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const sourceDir = join(root, 'demo-standalone/lawyer-showcase');
export const deliveryDir = join(root, 'releases/lawyer-showcase-20261117');
export const folderName = '律师离线展示版';
export const entryName = '双击开始演示.html';
export const defaultOutputDir = join(deliveryDir, folderName);
export const defaultArchivePath = join(deliveryDir, '律师离线展示版-20261117.zip');
export const uiBasisFiles = ['desktop/renderer/src/App.tsx', 'desktop/renderer/src/styles.css', 'desktop/renderer/src/shell-model.ts'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFile(path, 'utf8');

export function assembleShowcaseHtml(template, javascript, css) {
  for (const token of ['<!-- SHOWCASE_STYLE -->', '<!-- SHOWCASE_SCRIPT -->']) {
    assert.equal(template.split(token).length, 2, `Expected one ${token} marker.`);
  }
  assert.ok(!/@import\b|<\/style/i.test(css), 'Styles must be self-contained.');
  for (const [, , value] of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    assert.ok(value.startsWith('data:'), 'Styles cannot depend on external files.');
  }
  assert.ok(!/<script\b|<(?:link|iframe|object|embed)\b|(?:src|href)\s*=\s*["'](?:https?:|\/\/)/i.test(template), 'Unexpected resource in source template.');
  const script = javascript.replace(/<\/script/gi, text => text.replace('/', '\\/'));
  const digest = createHash('sha256').update(script).digest('base64');
  const csp = `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const policy = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  const html = template.replace('<!-- SHOWCASE_STYLE -->', `${policy}\n<style>${css}</style>`)
    .replace('<!-- SHOWCASE_SCRIPT -->', `<script>${script}</script>`);
  assert.ok(!/<script[^>]+src=|<link[^>]+href=|type="module"/i.test(html), 'The delivered HTML must stand alone.');
  return html;
}

const instructions = [
  '法律文书脱敏助手 · 律师离线展示版',
  '版本：OFFLINE-LAWYER-DEMO-01 / 2026-11-17',
  '',
  '开始展示',
  '1. 右键 ZIP → 全部解压。不要在压缩包预览窗口中直接打开。无需密码。',
  `2. 打开解压后的文件夹，双击“${entryName}”。`,
  '3. 使用 Microsoft Edge 或 Google Chrome。如默认打开到其他程序，右键 → 打开方式 → Microsoft Edge。',
  '4. 可断网使用，无需安装、管理员权限、Python、Node 或本地服务器。',
  '5. 点击页面“全屏展示”或按 F11；按 Esc/F11 退出。字号可在页面右上角调整。',
  '',
  '演示顺序',
  '添加示例材料 → 模拟解析 → 律师复核 → 模拟生成成果。具体话术见“讲解提纲.txt”。',
  '复核时可切换文书、选择脱敏类别、逐项确认替换或保留、修改代称、人工补充遗漏并撤销。',
  '人工框选只作用于预置虚构文本。页面不接受真实案件文件。',
  '未完成复核会阻断生成；修改决定后需重新检查生成。',
  '“下载”保存本次操作得到的虚构脱敏文本；“示例成果”目录是预制样例，内容不会随页面操作改变。',
  '',
  '重来与备用',
  '点击“一键重置”或刷新页面即可回到初始状态。关闭浏览器即结束，没有后台服务。',
  '“截图备份”目录可用于投影时讲解。manifest.json 是文件大小与 SHA-256 清单。',
  '建议出发前在实际携带的电脑上断网打开并操作一次。',
  '',
  '展示边界',
  '全部案件、姓名、号码和材料为虚构。解析/OCR结果为预置模拟；复核、替换、人工规则和文本下载实际作用于示例文字。',
  '本版没有真实 OCR、签署、加密或案件目录发布；不表示正式软件验收通过，也不供真实案件使用。',
  '不读取本机案件文件，不发起网络请求，不连接外部 AI 或云服务。',
];
const outline = [
  '律师展示讲解提纲（建议 10–15 分钟）',
  '',
  '开场 / 1 分钟',
  '这是一个虚构房屋买卖纠纷的离线交互演示。重点看机器给建议后，律师如何决定处理范围、纠正遗漏，以及最后能交给 AI 助手什么。',
  '',
  '第一步 添加材料 / 1 分钟',
  '点击添加预置材料，介绍起诉状、合同和证据说明。说明正式产品的材料处理目标；本页没有读取电脑上的真实文件。',
  '',
  '第二步 自动解析 / 1 分钟',
  '点击模拟解析，查看每份材料的示例结果。强调这是预置识别结果，不是现场 OCR 速度或准确率测试。',
  '',
  '第三步 律师复核 / 5–7 分钟',
  '1. 左侧看建议，右侧对照原文与脱敏稿。待复核项尚未替换，确认后再改变。',
  '2. 确认一个姓名的替换，再切到另一份文书，查看同一人物使用统一代称。',
  '3. 保留一项原文，说明是否脱敏由律师判断；切换类别可调整本次展示范围。',
  '4. 将周明作为示例遗漏：在原文中框选并补充人工规则，查看全案替换；撤销后再补充。',
  '5. 可修改代称；确认时介绍批量操作仅用于本次虚构示例。',
  '',
  '第四步 导出材料 / 2–3 分钟',
  '先在尚有待复核项时进入，演示阻断；返回完成复核并再次生成。',
  '说明原件、识别原文和身份映射不属于可交给 AI 的成果。这里展示的是这一边界，不是正式安全验收。',
  '下载本次虚构脱敏稿；也可打开随包预制的“示例成果”。返回修改一条决定后，再演示重新检查。',
  '',
  '结束',
  '一句话：机器发现、律师决定，交给 AI 助手的是经过复核的脱敏材料。下一位观众前点击“一键重置”。',
];
const writeText = (path, lines) => writeFile(path, '\uFEFF' + (Array.isArray(lines) ? lines.join('\r\n') : lines), 'utf8');

export const requiredFiles = [entryName, '使用说明.txt', '讲解提纲.txt', '示例成果/虚构案件_脱敏稿示例.txt', '示例成果/关于这些样例.txt'];
export const screenshotNames = ['01-添加材料.png', '02-模拟解析.png', '03-律师复核.png', '04-未复核阻断.png', '05-生成成果.png', '06-大屏复核.png'];
const allowedFiles = new Set([...requiredFiles, 'manifest.json', ...screenshotNames.map(name => `截图备份/${name}`)]);
const sourcePins = async sourceDirectory => Object.fromEntries(await Promise.all(
  ['index.html', 'styles.css', 'model.mjs', 'app.mjs'].map(async name => [name, sha256(await readFile(join(sourceDirectory, name)))])
));
const uiBasisPins = async () => Object.fromEntries(await Promise.all(uiBasisFiles.map(async name => [name, sha256(await readFile(join(root, name)))])));

async function inspectDelivery(outputDir) {
  const files = [];
  let rootEntries;
  try { rootEntries = await readdir(outputDir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return files; throw error; }
  const walk = async (dir, entries) => {
    for (const item of (entries || await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, item.name);
      if (item.isSymbolicLink()) throw new Error('No symlinks allowed in delivery.');
      const name = relative(outputDir, path).replaceAll('\\', '/');
      if (item.isDirectory()) {
        assert.ok(['示例成果', '截图备份'].includes(name), `Unexpected delivery directory: ${name}`);
        await walk(path);
      } else {
        assert.ok(allowedFiles.has(name), `Unexpected delivery file: ${name}`);
        if (item.name === 'manifest.json') continue;
        const bytes = await readFile(path);
        files.push({ name, bytes: bytes.length, sha256: sha256(bytes) });
      }
    }
  };
  await walk(outputDir, rootEntries);
  return files;
}

export async function refreshManifest(outputDir, { sourceDirectory = sourceDir, builtSourcePins, builtUiPins, requireScreenshots = false } = {}) {
  const files = await inspectDelivery(outputDir);
  for (const name of [...requiredFiles, ...(requireScreenshots ? screenshotNames.map(name => `截图备份/${name}`) : [])]) {
    assert.ok(files.some(file => file.name === name), `Missing delivery file: ${name}`);
  }
  const currentPins = await sourcePins(sourceDirectory);
  const currentUiPins = await uiBasisPins();
  if (!builtSourcePins) {
    const previous = JSON.parse(await read(join(outputDir, 'manifest.json')));
    assert.equal(previous.task, 'OFFLINE-LAWYER-DEMO-01', 'Unexpected existing delivery.');
    assert.deepEqual(currentPins, previous.sourceSha256, 'Source changed after build; rebuild the HTML before packaging.');
    assert.deepEqual(currentUiPins, previous.uiBasisSha256, 'Desktop UI changed after build; rebuild the HTML before packaging.');
    assert.equal(files.find(file => file.name === entryName).sha256, previous.files.find(file => file.name === entryName)?.sha256, 'Delivered HTML changed after build.');
  }
  const manifest = {
    schemaVersion: 1, kind: 'lawyer-offline-showcase', task: 'OFFLINE-LAWYER-DEMO-01',
    entry: entryName, realCaseProcessing: false,
    scope: '虚构案例 / 交互演示；解析、OCR及发布为模拟；复核替换与文本下载作用于示例文字。',
    files,
    sourceSha256: builtSourcePins || currentPins,
    uiBasisSha256: builtUiPins || currentUiPins,
  };
  await writeFile(join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

export async function buildShowcase({ outputDir = defaultOutputDir, sourceDirectory = sourceDir } = {}) {
  await inspectDelivery(outputDir);
  const existingNames = await readdir(outputDir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  if (existingNames.length) {
    const previous = JSON.parse(await read(join(outputDir, 'manifest.json')));
    assert.equal(previous.task, 'OFFLINE-LAWYER-DEMO-01', 'Refusing to overwrite a foreign delivery directory.');
  }
  const builtSourcePins = await sourcePins(sourceDirectory);
  const builtUiPins = await uiBasisPins();
  const { build } = await import('vite');
  const result = await build({
    root: sourceDirectory, configFile: false, envFile: false, publicDir: false, logLevel: 'warn',
    build: { write: false, target: 'es2020', minify: true, sourcemap: false,
      lib: { entry: join(sourceDirectory, 'app.mjs'), name: 'LawyerShowcase', formats: ['iife'] },
      rollupOptions: { output: { inlineDynamicImports: true } } },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(item => item.output);
  assert.equal(outputs.length, 1, 'Expected exactly one inline script, with no external assets.');
  const javascript = outputs[0];
  assert.equal(javascript.type, 'chunk');
  assert.deepEqual(javascript.imports, []);
  assert.deepEqual(javascript.dynamicImports, []);
  assert.deepEqual(await sourcePins(sourceDirectory), builtSourcePins, 'Source changed during build.');
  assert.deepEqual(await uiBasisPins(), builtUiPins, 'Desktop UI changed during build.');
  const styles = await read(join(root, 'desktop/renderer/src/styles.css')) + '\n/* Offline showcase content adapters */\n' + await read(join(sourceDirectory, 'styles.css'));
  const html = assembleShowcaseHtml(await read(join(sourceDirectory, 'index.html')), javascript.code, styles);
  await mkdir(join(outputDir, '示例成果'), { recursive: true });
  await writeFile(join(outputDir, entryName), html, 'utf8');
  await writeText(join(outputDir, '使用说明.txt'), instructions);
  await writeText(join(outputDir, '讲解提纲.txt'), outline);
  const model = await import(pathToFileURL(join(sourceDirectory, 'model.mjs')).href);
  let state = model.simulateAnalysis(model.addDemoMaterials(model.createState()));
  for (const entity of state.entities) state = model.reviewEntity(state, entity.id, 'replace');
  const manual = model.addManualRule(state, '周明', '项目负责人甲');
  assert.ok(manual.ok, manual.error);
  const published = model.publishDraft(manual.state);
  assert.ok(published.ok, published.error);
  await writeText(join(outputDir, '示例成果/虚构案件_脱敏稿示例.txt'), model.getExportText(published.state));
  await writeText(join(outputDir, '示例成果/关于这些样例.txt'), [
    '本目录是预制的虚构案件成果样例，不随页面操作变化。',
    '模拟状态：确认全部启用建议，另将遗漏示例“周明”替换为“项目负责人甲”。',
    '页面“下载”可保存本次实际操作得到的虚构脱敏稿。',
    '样例不是原始案件，不是正式发布目录，也不包含真实映射、密钥或签署。',
  ]);
  const manifest = await refreshManifest(outputDir, { sourceDirectory, builtSourcePins, builtUiPins });
  return { outputDir, entry: join(outputDir, entryName), files: manifest.files.length };
}

export async function packageShowcase({ outputDir = defaultOutputDir, archivePath = defaultArchivePath, python = process.env.SHOWCASE_PYTHON || 'python', requireScreenshots = false } = {}) {
  await refreshManifest(outputDir, { requireScreenshots });
  await mkdir(dirname(archivePath), { recursive: true });
  // Python is a build-time dependency only; the delivered folder needs only a browser.
  const zipCode = [
    'import pathlib, sys, zipfile',
    'source = pathlib.Path(sys.argv[1]).resolve()',
    'target = pathlib.Path(sys.argv[2]).resolve()',
    'assert source != target and source not in target.parents, "Archive must be outside source"',
    'with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:',
    ' for path in sorted(source.rglob("*")):',
    '  if path.is_file(): archive.write(path, pathlib.Path(source.name) / path.relative_to(source))',
    'with zipfile.ZipFile(target) as archive:',
    ' assert archive.testzip() is None',
  ].join('\n');
  execFileSync(python, ['-c', zipCode, resolve(outputDir), resolve(archivePath)], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  const bytes = await readFile(archivePath);
  await writeFile(archivePath + '.sha256.txt', `${sha256(bytes)}  ${relative(dirname(archivePath), archivePath)}\n`);
  return { archivePath, bytes: bytes.length, sha256: sha256(bytes) };
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  if (process.argv.includes('--help')) console.log('build-lawyer-showcase: build HTML and ZIP; --package-only refreshes ZIP; --with-screenshots requires six backup images.');
  else {
    const action = process.argv.includes('--package-only') ? Promise.resolve() : buildShowcase();
    action.then(() => packageShowcase({ requireScreenshots: process.argv.includes('--with-screenshots') })).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error); process.exitCode = 1; });
  }
}
