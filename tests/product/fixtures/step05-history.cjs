const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, mkdtemp, readFile, readdir, writeFile } = require('node:fs/promises');
const { basename, join, resolve } = require('node:path');
const { fill, makeDocx, shot } = require('./aliases-restore-journey.cjs');
const { chooseNative, chooseWarning } = require('./step05-native-dialog.cjs');

const get = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const all = selector => '[...document.querySelectorAll(' + JSON.stringify(selector) + ')]';
const action = name => '[data-action="' + name + '"]';
const reports = '[data-restore-report] tbody tr';
const queue = [];
let warningExpected = false, warningCount = 0, chooserCount = 0, privateParent, observedWarning, resultRecord;

async function choose(open, options) {
  const next = queue.shift();
  assert.ok(next, 'UNEXPECTED_CHOOSER');
  assert.ok(options.properties.includes(next.property));
  if (next.property === 'multiSelections') assert.ok(options.properties.includes('openFile'));
  if (next.output) assert.equal(resolve(options.defaultPath), resolve(privateParent));
  resultRecord.dialogStage = next.output ? 'output' : next.property;
  const answer = await chooseNative(open, options, next.paths).catch(error => {
    resultRecord.driverError = /^(?:Native |Owned )[a-zA-Z ,=()0-9]+$/u.test(error.message)
      ? error.message : 'NATIVE_DRIVER_FAILED';
    throw error;
  });
  chooserCount++;
  return answer;
}

async function warn(open, options) {
  assert.ok(warningExpected, 'UNEXPECTED_WARNING');
  const copy = [options.title, options.message, options.detail].join(' ');
  assert.match(copy, /项目|案件/u);
  assert.match(copy, /未命中|未匹配|无匹配/u);
  assert.match(copy, /1/u);
  assert.ok(!copy.includes('13800138000') && !copy.includes('王五'));
  warningExpected = false;
  const answer = await chooseWarning(open, options);
  observedWarning = { title: options.title, message: options.message, choice: options.buttons[answer.response] };
  warningCount++;
  return answer;
}

async function digest(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

async function visiblePoint(io, selector) {
  const point = await io.js('(' + (async function (selector) {
    const element = document.querySelector(selector);
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rect = element.getBoundingClientRect();
    const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
    const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
    return element.checkVisibility() && element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  }).toString() + ')(' + JSON.stringify(selector) + ')');
  assert.ok(point, 'TARGET_NOT_VISIBLE');
  return point;
}

async function clickVisible(io, selector) {
  await io.wait(get(selector) + ' && !' + get(selector) + '.disabled');
  const point = await visiblePoint(io, selector);
  const input = io.window.webContents.debugger;
  input.attach('1.3');
  try {
    for (const [type, buttons] of [['mousePressed', 1], ['mouseReleased', 0]]) {
      await input.sendCommand('Input.dispatchMouseEvent', { ...point, type, button: 'left', buttons, clickCount: 1 });
    }
  } finally { input.detach(); }
}

async function verify(io) {
  const { js, click, wait, base, install, mark, result } = io;
  resultRecord = result;
  const { workspaceId, publishRootName } = JSON.parse(await readFile(join(base, 'saved.json'), 'utf8'));
  const foreign = JSON.parse(await readFile(join(base, 'foreign.json'), 'utf8'));
  const { name, company } = JSON.parse(await readFile(join(base, 'batch-tokens.json'), 'utf8'));
  assert.notEqual(foreign.workspaceId, workspaceId);
  assert.ok(![name, company, '【企业77】'].includes(foreign.token));
  assert.ok(io.window.isVisible());
  await wait(get(action('open-workspace')) + '?.disabled === false');
  const activeWorkspace = () => js("window.caseWorkspace.request({protocolVersion:1, requestId:crypto.randomUUID(), action:'status'}).then(r=>r.ok ? r.workspace?.workspaceId ?? null : r.error.code)");
  assert.equal(await activeWorkspace(), null);
  assert.ok(!await js('!!' + get('.workspace-summary small[title]')));
  await click('a[href="#restore"]');
  const selector = id => '[data-restore-case="' + id + '"]';
  await wait('!!' + get(selector(foreign.workspaceId)) + ' && !!' + get(selector(workspaceId)));
  assert.equal(await js(all('[data-restore-case]:checked') + '.length'), 0);
  result.historyProjects = await js(all('[data-restore-case]') + '.length');
  assert.equal(result.historyProjects, 2);
  await clickVisible(io, selector(workspaceId));
  await wait(get(selector(workspaceId)) + '?.checked');
  // Historical batch assertions below deliberately exercise the retained original format.
  await js("(()=>{const e=document.querySelector('[data-restore-format]');e.value='original';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(get('.task-board') + "?.innerText.includes('步骤四验证')");
  await js(get('[data-artifact-restore]') + ".scrollIntoView({block:'start'})");
  await js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  await shot(io, '05-历史案件选择.png');
  await fill(io, '[data-restore-input]', '签字：' + name);
  await click(action('restore-text'));
  await wait(get('[data-restore-output]') + "?.value === '签字：王五'");
  result.pasteWithoutOpeningWorkspace = true;

  privateParent = join(base, 'output');
  const run = join(privateParent, publishRootName, 'output', 'run-01');
  await mkdir(run, { recursive: true });
  const stage = await mkdtemp(join(run, 'stage3-'));
  const md = join(stage, '答复.md'), txt = join(stage, '摘要.txt'), docx = join(stage, '意见.docx');
  await writeFile(md, '# ' + name + '\r\n' + name + '代表' + company + '。');
  await writeFile(txt, company + '。另列【企业77】与【人名987】。');
  makeDocx(install, docx, name, company);
  const sources = [md, txt, docx];
  const before = await Promise.all(sources.map(digest));
  await click(action('restore-file-mode'));
  const batch = async (kind, paths, dest) => {
    queue.push({ property: kind === 'folder' ? 'openDirectory' : 'multiSelections', paths },
      { property: 'openDirectory', paths: [dest], output: true });
    await clickVisible(io, action(kind === 'folder' ? 'restore-folder' : 'restore-file'));
  };
  const readReports = () => js(all(reports) + '.map(r=>({name:r.dataset.sourceName,status:r.dataset.status,' +
    'cells:[...r.querySelectorAll("td")].map(td=>td.textContent.trim())}))');
  const waitRows = async (name, status) => wait(all(reports) + '.some(r=>r.dataset.sourceName===' +
    JSON.stringify(name) + ' && r.dataset.status===' + JSON.stringify(status) + ')');

  mark('batch three formats');
  await batch('files', sources, privateParent);
  await waitRows(basename(md), 'success');
  const rows = await readReports();
  assert.equal(rows.length, 3);
  const outputs = [
    [md, '答复-复敏.md', '# 王五\r\n王五代表清原科技有限公司。', 3, 0, 0],
    [txt, '摘要-复敏.txt', '清原科技有限公司。另列【企业77】与【人名987】。', 1, 1, 1],
    [docx, '意见-复敏.md', '签字：王五\n\n| 单位 | 清原科技有限公司 |\n| --- | --- |', 2, 0, 0],
  ];
  for (const [source, target, expected, hits, ambiguous, missing] of outputs) {
    const row = rows.find(item => item.name === basename(source));
    assert.equal(row?.status, 'success');
    assert.deepEqual(row.cells.slice(0, 4), [target, String(hits), String(ambiguous), String(missing)]);
    assert.ok((await readFile(join(privateParent, target))).equals(Buffer.from(expected)), 'OUTPUT_BYTES_MISMATCH');
  }
  assert.deepEqual(await Promise.all(sources.map(digest)), before);
  assert.equal(chooserCount, 2);
  result.multiSelect = { files: 3, privateDirectorySelections: 1, matchedOccurrences: 6,
    ambiguousTypes: 1, unmatchedTypes: 1, exactBodies: 3, unchangedOriginals: 3 };
  await visiblePoint(io, '[data-restore-report]');
  await shot(io, '05-批量复敏结果.png');

  const refusePublication = async (files, root) => {
    for (const destination of [root, join(root, 'versions')]) {
      const originalEntries = (await readdir(destination)).sort();
      const expectedChoosers = chooserCount + 2;
      await batch('files', files, destination);
      await wait(get('[data-restore-error]') + "?.textContent.includes('发布目录') && !" + get(action('restore-file')) + '.disabled');
      assert.equal(chooserCount, expectedChoosers);
      assert.deepEqual((await readdir(destination)).sort(), originalEntries);
    }
  };
  mark('block another Agent root and child');
  await refusePublication(sources, join(base, 'other-output', foreign.publishRootName));
  result.blockedWrites = 0;

  mark('wrong project warning');
  const foreignInput = join(base, 'foreign-draft.txt');
  await writeFile(foreignInput, '电话：' + foreign.token);
  const bytes = await digest(foreignInput);
  warningExpected = true;
  await batch('files', [foreignInput], privateParent);
  await waitRows(basename(foreignInput), 'skipped');
  const [skipped] = await readReports();
  assert.deepEqual(skipped.cells.slice(1, 4), ['0', '0', '1']);
  assert.equal(warningCount, 1);
  assert.ok(!(await readdir(privateParent)).includes('foreign-draft-复敏.txt'));
  assert.ok(!(await js(get('[data-artifact-restore]') + '.innerText')).includes('13800138000'));
  assert.equal(await digest(foreignInput), bytes);
  result.crossCaseWarning = { ...observedWarning, skipped: 1, matches: 0, unmatchedTypes: 1, writes: 0, leakedOriginals: 0 };

  mark('restore folder for other case');
  await clickVisible(io, selector(foreign.workspaceId));
  privateParent = join(base, 'other-output');
  const folder = join(base, '独立产物'), sub = join(folder, '子目录');
  await mkdir(sub, { recursive: true });
  await writeFile(join(folder, '根稿.md'), foreign.token);
  await writeFile(join(sub, '子稿.txt'), foreign.token + '。');
  await writeFile(join(folder, '忽略.pdf'), 'unsupported');
  await batch('folder', [folder], privateParent);
  await waitRows('根稿.md', 'success');
  assert.equal((await readReports()).length, 2);
  assert.equal(await readFile(join(privateParent, '根稿-复敏.md'), 'utf8'), '13800138000');
  assert.equal(await readFile(join(privateParent, '子稿-复敏.txt'), 'utf8'), '13800138000。');
  mark('block first case publication and child');
  await refusePublication([foreignInput], join(base, 'output', publishRootName));
  result.blockedOtherCases = [foreign.publishRootName, publishRootName];
  result.blockedDestinations = 4;
  assert.equal(warningCount, 1);
  assert.equal(queue.length, 0);
  assert.equal(await activeWorkspace(), null);
  result.folder = { supportedFiles: 2, exactBodies: 2, unsupportedOmitted: 1 };
  result.nativeChoosers = chooserCount;
}

module.exports = { choose, warn, verify };
