const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { access, mkdir, readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { clipboard } = require('electron');

const first = '云桥刑事业务中心', second = '云桥全国刑事业务中心';
const custom = '【企业77】', third = '清原科技有限公司', person = '王五';
const get = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const action = name => '[data-action="' + name + '"]';
let inputPath, outputPath;
function selectInput() {
  assert.ok(inputPath);
  const path = inputPath;
  inputPath = undefined;
  return { canceled: false, filePaths: [path] };
}
function selectOutput(options) {
  assert.notEqual(outputPath, undefined);
  const path = outputPath ?? options.defaultPath;
  outputPath = undefined;
  return { canceled: false, filePath: path };
}

async function fill({ wait, js }, selector, value) {
  const el = get(selector);
  await wait(el + '?.disabled === false');
  await js('(()=>{const e=' + el + ";Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e," +
    JSON.stringify(value) + ");e.dispatchEvent(new Event('input',{bubbles:true}));})()");
}

async function shot({ window }, filename) {
  if (!process.env.STEP04_EVIDENCE_DIR) return;
  const image = await window.webContents.capturePage();
  assert.ok(!image.isEmpty());
  await writeFile(join(process.env.STEP04_EVIDENCE_DIR, filename), image.toPNG());
}

async function guide({ js, window, result }, stage) {
  assert.ok(window.isVisible());
  window.setContentSize(1920, 960);
  const geometry = await js('(' + (async function (stage) {
    const deadline = performance.now() + 5000;
    while (innerWidth !== 1920 && performance.now() < deadline) {
      await new Promise(done => setTimeout(done, 25));
    }
    const select = document.querySelector('[data-action="font-scale"]');
    select.value = 'largest';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const side = [...document.querySelectorAll('[data-step-guide]')].find(e => e.offsetWidth && e.dataset.stage === stage);
    const panel = document.querySelector('.workspace-heading').getBoundingClientRect();
    const foot = document.querySelector('[data-step-footer]').getBoundingClientRect();
    const board = document.querySelector('.task-board').getBoundingClientRect();
    const rect = side?.getBoundingClientRect();
    return {
      width: innerWidth, stage: side?.dataset.stage, largest: document.querySelector('.app-shell').dataset.font,
      guideText: !!side && ['基础步骤', '高级操作'].every(s => side.innerText.includes(s)),
      aligned: Math.abs(panel.left - foot.left) <= 1 && Math.abs(panel.right - foot.right) <= 1,
      gap: Math.round(panel.left - board.right), separate: !!rect && rect.left >= panel.right - 1 && rect.right <= innerWidth + 1,
    };
  }).toString() + ')(' + JSON.stringify(stage) + ')');
  assert.equal(geometry.width, 1920);
  assert.equal(geometry.stage, stage);
  assert.equal(geometry.largest, 'largest');
  assert.ok(geometry.aligned && geometry.separate && geometry.guideText && geometry.gap >= 0 && geometry.gap <= 56,
    JSON.stringify(geometry));
  (result.guides ??= []).push(stage);
}

async function verifyMerge({ js, wait }, alias) {
  for (const [file, terms] of [['材料甲.txt', [first]], ['材料乙.txt', [first, second]]]) {
    const button = "[...document.querySelectorAll('.comparison-documents button')].find(b=>b.textContent.trim()===" + JSON.stringify(file) + ')';
    await wait(button + '?.disabled === false');
    await js(button + '.click()');
    await wait(button + "?.getAttribute('aria-pressed') === 'true'");
    const source = get('[data-review-paper=source]'), draft = get('[data-review-paper=draft]');
    await wait(draft + '?.textContent.split(' + JSON.stringify(alias) + ').length === ' + (1 + terms.length));
    for (const term of terms) {
      assert.ok(await js(source + '.textContent.includes(' + JSON.stringify(term) + ')'));
      assert.ok(!await js(draft + '.textContent.includes(' + JSON.stringify(term) + ')'));
    }
  }
}

async function merge(io) {
  const { js, click, wait, mark } = io;
  mark('choose two names');
  await click('[data-review-merge-toggle]');
  for (const [word, count] of [[first, 2], [second, 1]]) {
    const box = "[...document.querySelectorAll('[data-review-merge-option]')].find(b=>b.labels?.[0]?.textContent.includes(" + JSON.stringify(word) + '))';
    await wait(box + '?.disabled === false');
    const label = await js(box + '.labels[0].textContent');
    assert.match(label, new RegExp(count + '\\s*处'));
    await js(box + '.click()');
  }
  await fill(io, '[data-review-merge-token]', custom);
  await click('[data-review-merge-apply]');
  mark('merged across documents');
  await verifyMerge(io, custom);
  await js(get('[data-review-comparison]') + ".scrollIntoView({block:'start'})");
  await shot(io, '03-合并后.png');
  mark('refresh review');
  await click('[data-review-actions-load]');
  await verifyMerge(io, custom);
  return custom;
}

// A minimal Word file exercises text split between runs and an independent table cell.
// The two aliases are read from the product's published Markdown.
function makeDocx(install, path, nameToken, companyToken) {
  const script = [
    'import stat, sys, zipfile',
    'from xml.sax.saxutils import escape',
    'path, a, b = sys.argv[1:]',
    'def run(s): return "<w:r><w:t>" + escape(s) + "</w:t></w:r>"',
    'body = "<w:p>" + run("签字：" + a[:2]) + run(a[2:]) + "</w:p><w:tbl><w:tr><w:tc><w:p>" + run("单位") + "</w:p></w:tc><w:tc><w:p>" + run(b) + "</w:p></w:tc></w:tr></w:tbl>"',
    'with zipfile.ZipFile(path,"x",zipfile.ZIP_DEFLATED) as z:',
    ' for raw in (r"word\\theme/", r"word\\_rels/"):',
    '  marker = zipfile.ZipInfo()',
    '  marker.filename = raw',
    '  marker.external_attr = stat.S_IFDIR << 16',
    '  z.writestr(marker, b"")',
    ' z.writestr("[Content_Types].xml", \'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>\')',
    ' z.writestr("_rels/.rels", \'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>\')',
    ' z.writestr("word/document.xml", \'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>\'+body+"</w:body></w:document>")',
  ].join('\n');
  execFileSync(join(install, '.runtime/python/python.exe'), ['-B', '-c', script, path, nameToken, companyToken],
    { windowsHide: true });
}

async function verifyRestore(io, documents) {
  const { js, click, wait, mark, base, install, result } = io;
  const sample = documents.find(doc => doc.includes('被告人'));
  const tokens = sample.match(/^【企业77】。被告人(【[^】]+】)。(【[^】]+】)。$/u);
  assert.ok(tokens && tokens[1] !== tokens[2]);
  assert.deepEqual(documents.map(doc => doc.split(custom).length - 1).sort(), [1, 2]);
  result.mergedExportHits = 3;
  mark('open step 05');
  assert.ok(!await js('!!' + get('[data-artifact-restore]')));
  assert.equal(await js(get(action('next-stage')) + '.hash'), '#restore');
  await click(action('next-stage'));
  await wait('!!' + get('[data-artifact-restore]'));
  assert.ok(!await js('!!' + get('[data-release-panel]')));
  assert.ok(!await js('!!' + get(action('next-stage'))));
  await guide(io, 'restore');
  // Different every run: a previous successful copy cannot satisfy this readback.
  const runTag = '\n合成校验号：' + randomUUID();
  const input = '答复：' + tokens[1] + '代表' + tokens[2] + '。签字：' + tokens[1] + '。\n另列' + custom + '、【人名987】。' + runTag;
  const expected = '答复：' + person + '代表' + third + '。签字：' + person + '。\n另列' + custom + '、【人名987】。' + runTag;
  mark('paste restore');
  await fill(io, '[data-restore-input]', input);
  await click(action('restore-text'));
  await wait(get('[data-restore-output]') + '?.value === ' + JSON.stringify(expected));
  assert.match(await js(get('[data-restore-count]') + '.textContent'), /3/u);
  assert.ok((await js(get('[data-restore-unmatched]') + '.textContent')).includes('【人名987】'));
  assert.ok((await js(get('[data-restore-ambiguous]') + '.textContent')).includes(custom));
  mark('copy restored text');
  await click(action('copy-restored-text'));
  // Chromium writes to the Windows clipboard asynchronously and its plain
  // text format uses CRLF. Never include the clipboard contents in a failure.
  const windowsText = expected.replaceAll('\n', '\r\n');
  let copied = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    const actual = await clipboard.readText();
    if ((actual === expected || actual === windowsText) && await js(
      "[...document.querySelectorAll('[data-artifact-restore] [role=status]')].some(p=>p.textContent==='已复制还原后的正文。')")) {
      copied = true;
      break;
    }
    await new Promise(done => setTimeout(done, 25));
  }
  if (!copied) throw Error('CLIPBOARD_TEXT_MISMATCH');
  result.pasteReplacements = 3;
  result.unknownPreserved = result.ambiguousPreserved = result.clipboardVerified = true;
  await js(get('[data-artifact-restore]') + ".scrollIntoView({block:'start'})");
  await shot(io, '05-本机复敏.png');
  mark('save paste');
  const saved = join(base, '另存正文.txt');
  outputPath = saved;
  await click(action('save-restored-text'));
  await wait(get('[data-restore-saved]') + '?.textContent.includes(' + JSON.stringify(saved) + ')');
  assert.ok((await readFile(saved, 'utf8')) === expected);

  mark('refuse Agent directory');
  const blocked = join(base, 'output', '02_Agent脱敏材料', 'versions', '禁止写入.txt');
  outputPath = blocked;
  await click(action('save-restored-text'));
  await wait(get('[data-restore-error]') + "?.textContent.includes('02_Agent脱敏材料')");
  await assert.rejects(access(blocked), { code: 'ENOENT' });
  result.blockedAgentDescendant = true;
  // Reading and writing via the file chooser must work with the same current case.
  await js(get(action('restore-file-mode')) + '.click()');
  const privateParent = join(base, 'output');
  const publishRoot = join(privateParent, '02_Agent脱敏材料');
  const stage = join(publishRoot, 'output', 'run-01', 'stage3');
  await mkdir(stage, { recursive: true });
  await mkdir(join(publishRoot, '.workbuddy'));
  for (const ext of ['md', 'txt', 'docx']) {
    mark('restore ' + ext);
    const sourcePath = join(stage, 'Agent草拟-' + ext + '.' + ext);
    if (ext === 'docx') makeDocx(install, sourcePath, tokens[1], tokens[2]);
    else await writeFile(sourcePath, input);
    const out = join(privateParent, 'Agent草拟-' + ext + '-复敏' + (ext === 'txt' ? '.txt' : '.md'));
    const originalBytes = await readFile(sourcePath);
    if (ext === 'docx') {
      const unsafe = join(stage, '已复敏.md');
      inputPath = sourcePath;
      outputPath = unsafe;
      await click(action('restore-file'));
      await wait(get('[data-restore-error]') + "?.textContent.includes('02_Agent脱敏材料')");
      assert.match(await js(get('[data-restore-error]') + '.textContent'), /真实信息.*私有目录/u);
      await assert.rejects(access(unsafe), { code: 'ENOENT' });
    }
    inputPath = sourcePath;
    outputPath = null; // Accept the actual default offered by the save dialog.
    await click(action('restore-file'));
    await wait(get('[data-restore-saved]') + '?.textContent.includes(' + JSON.stringify(out) + ')');
    const restored = await readFile(out, 'utf8');
    if (ext === 'docx') {
      assert.ok(restored.includes('签字：' + person) && restored.includes('单位') && restored.includes(third));
      assert.ok(!restored.includes('【'));
    } else assert.ok(restored === expected);
    assert.ok(originalBytes.equals(await readFile(sourcePath)));
    (result.restoredFileTypes ??= []).push(ext);
  }
  mark('return to step 04');
  assert.equal(await js(get(action('previous-stage')) + '.hash'), '#publish');
  await click(action('previous-stage'));
  await wait('!!' + get('[data-release-panel]'));
  assert.ok(!await js('!!' + get('[data-artifact-restore]')));
  result.returnedToExport = true;
}

module.exports = { guide, merge, verifyMerge, verifyRestore, selectInput, selectOutput };
