const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { access, readFile, writeFile } = require('node:fs/promises');
const { basename, join } = require('node:path');
const { clipboard } = require('electron');

const first = '云桥刑事业务中心', second = '云桥全国刑事业务中心';
const custom = '【企业77】', third = '清原科技有限公司', person = '王五';
const get = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const action = name => '[data-action="' + name + '"]';
let outputPath;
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
  const { js, click, wait, mark, base, result } = io;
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
  const active = JSON.parse(await readFile(join(base, 'saved.json'), 'utf8')).workspaceId;
  await wait(get('[data-restore-case="' + active + '"]') + '?.checked');
  result.activeCasePreselected = true;
  assert.ok(!await js('!!' + get('[data-release-panel]')));
  assert.ok(!await js('!!' + get(action('next-stage'))));
  await guide(io, 'restore');
  assert.equal(await js("document.querySelector('[data-restore-format]').value"), 'docx');
  mark('save Word through full Main');
  await fill(io, '[data-restore-input]', '# 合成律师意见 Legal Memo\n\n**签字**：' + tokens[1] + '\n\n1. 单位：' + tokens[2] + '\n- 核对证据\n\n| 项目 | 内容 |\n| --- | --- |\n| 姓名 | ' + tokens[1] + ' |');
  await click(action('restore-text'));
  await wait(get('[data-restore-output]') + '?.value.includes(' + JSON.stringify(person) + ')');
  const word = join(base, '实案链合成Word复敏.docx');
  outputPath = word;
  await click(action('save-restored-text'));
  await wait(get('[data-restore-saved]') + '?.textContent.includes(' + JSON.stringify(basename(word)) + ')');
  const wordBytes = await readFile(word);
  assert.equal(wordBytes.subarray(0, 2).toString(), 'PK');
  const wordText = execFileSync(join(io.install, '.runtime/python/python.exe'), ['-I', '-B',
    join(io.install, 'python-core/desensitizer_core/artifact_document.py')], { input: wordBytes, encoding: 'utf8', windowsHide: true });
  assert.ok(wordText.includes(person) && wordText.includes(third));
  if (process.env.STEP04_EVIDENCE_DIR) await writeFile(join(process.env.STEP04_EVIDENCE_DIR, '实案链合成Word复敏.docx'), wordBytes);
  result.wordDefaultFullMain = true;
  // This existing journey also covers the retained legacy text output.
  await js("(()=>{const e=document.querySelector('[data-restore-format]');e.value='original';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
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
  await wait(get('[data-restore-saved]') + '?.textContent.includes(' + JSON.stringify(basename(saved)) + ')');
  assert.ok(!(await js(get('[data-restore-saved]') + '.textContent')).includes(base));
  assert.ok((await readFile(saved, 'utf8')) === expected);

  mark('refuse Agent directory');
  const blocked = join(io.publishRoot, 'versions', '禁止写入.txt');
  outputPath = blocked;
  await click(action('save-restored-text'));
  await wait(get('[data-restore-error]') + "?.textContent.includes('发布目录')");
  await assert.rejects(access(blocked), { code: 'ENOENT' });
  result.blockedAgentDescendant = true;
  await writeFile(join(base, 'batch-tokens.json'), JSON.stringify({ name: tokens[1], company: tokens[2] }));
  mark('return to step 04');
  assert.equal(await js(get(action('previous-stage')) + '.hash'), '#publish');
  await click(action('previous-stage'));
  await wait('!!' + get('[data-release-panel]'));
  assert.ok(!await js('!!' + get('[data-artifact-restore]')));
  result.returnedToExport = true;
}

module.exports = { guide, merge, verifyMerge, verifyRestore, makeDocx, selectOutput, fill, shot };
