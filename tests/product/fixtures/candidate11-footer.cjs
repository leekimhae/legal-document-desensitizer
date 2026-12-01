const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const directory = process.argv[2];
const stageLabels = { import: '添加材料', recognize: '自动解析', review: '复核结果', publish: '导出材料', restore: '产物复敏' };

function measureWorkflow() {
  const rail = document.querySelector('.workflow-rail');
  const cards = [...rail.querySelectorAll('li > a')];
  const boxes = cards.map(item => item.getBoundingClientRect());
  const contains = (outer, inner) => inner.width > 0 && inner.height > 0
    && inner.left >= outer.left - 1 && inner.right <= outer.right + 1
    && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
  return {
    viewport: innerWidth, count: rail.querySelector('.rail-heading span').textContent,
    label: rail.querySelector('nav').getAttribute('aria-label'),
    titleFont: parseFloat(getComputedStyle(cards[0].querySelector('strong')).fontSize),
    links: cards.map(item => [item.hash, ...Array.from(item.querySelectorAll('.stage-index, strong, small'), el => el.textContent)]),
    row: boxes.every((box, index) => contains(rail.getBoundingClientRect(), box)
      && box.left >= 0 && box.right <= innerWidth + 1 && Math.abs(box.top - boxes[0].top) <= 1
      && Math.abs(box.height - boxes[0].height) <= 1 && (!index || boxes[index - 1].right <= box.left + 1)),
    textFits: cards.every((card, index) => [...card.querySelectorAll('.stage-index, strong, small')].every(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()];
      return node.checkVisibility() && lines.length === 1 && contains(boxes[index], lines[0])
        && contains(node.getBoundingClientRect(), lines[0]);
    })),
  };
}

async function measureStage(stage, scale) {
  location.hash = stage;
  const select = document.querySelector('[data-action="font-scale"]');
  select.value = scale;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  for (let i = 0; i < 100 && (document.querySelector('.workspace')?.dataset.stage !== stage ||
    document.querySelector('.app-shell')?.dataset.font !== scale); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  await new Promise(resolve => setTimeout(resolve, 10));
  const main = document.querySelector('.workspace');
  const guide = document.querySelector('[data-step-guide]');
  if (!guide) return { error: 'The current step has no guide' };
  const toggle = guide.querySelector('[data-guide-toggle]');
  const narrow = innerWidth < 1200;
  const collapsed = toggle ? !toggle.parentElement.open : false;
  if (toggle && collapsed) toggle.click();
  const box = element => element.getBoundingClientRect();
  const board = box(document.querySelector('.task-board'));
  const cards = [...main.querySelectorAll(':scope > .workspace-heading, :scope > .workspace-tools, :scope > .import-card, :scope > .review-workbench, :scope > .step-footer')].map(box);
  const contents = [...guide.querySelectorAll('li')];
  const guideBox = box(guide);
  const layout = {
    stage: guide.dataset.stage, scale: document.querySelector('.app-shell').dataset.font,
    current: document.querySelector('.workflow-rail [aria-current="step"]')?.hash,
    counter: main.querySelector('.workspace-heading .eyebrow').textContent,
    label: guide.querySelector('[data-guide-title]')?.textContent,
    sections: [...guide.querySelectorAll('h3')].map(heading => heading.textContent),
    basic: guide.querySelector('ol').textContent, advanced: guide.querySelector('ul').textContent,
    basicCount: guide.querySelectorAll('ol li').length, advancedCount: guide.querySelectorAll('ul li').length,
    guideFits: contents.every(item => item.checkVisibility() && box(item).left >= guideBox.left && box(item).right <= guideBox.right + 1 && item.scrollWidth <= item.clientWidth + 1),
    fits: main.scrollWidth <= main.clientWidth + 1 && guide.scrollWidth <= guide.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
    responsive: narrow ? !!toggle && collapsed && main.contains(guide) :
      !toggle && guideBox.left >= cards[0].right && guideBox.right <= innerWidth && cards[0].left - board.right <= 24 && cards[0].left >= board.right,
    aligned: cards.every(item => Math.abs(item.left - cards[0].left) <= 1 && Math.abs(item.right - cards[0].right) <= 1),
    width: cards[0].width, guideFont: parseFloat(getComputedStyle(contents[0]).fontSize),
    releaseEntry: !!main.querySelector('[data-release-panel]'),
    restoreEntry: !!main.querySelector('[data-artifact-restore] textarea[data-restore-input]')
  };
  if (toggle) toggle.click();
  return layout;
}

async function checkRestoreNavigation(empty) {
  const find = selector => document.querySelector(selector);
  const action = name => find('[data-action="' + name + '"]');
  const wait = async predicate => {
    for (let remaining = 100; remaining > 0; remaining--) {
      if (predicate()) return;
      await new Promise(done => setTimeout(done, 20));
    }
    throw Error('Timed out waiting for ' + predicate + ' on ' + location.hash + ', initially empty=' + empty
      + ', restore error=' + (find('[data-restore-error]')?.textContent ?? 'none'));
  };
  location.hash = 'publish';
  await wait(() => find('[data-release-panel]'));
  const next = action('next-stage');
  if (next?.hash !== '#restore' || !next.textContent.includes('05 产物复敏')) throw Error('Missing step 05 footer link');
  next.click();
  await wait(() => find('[data-restore-case]'));
  if (action('next-stage') || find('[data-release-panel]')) throw Error('Unexpected terminal step content');
  const historyId = '00000000-0000-4000-8000-000000000002';
  const safeCalls = [];
  const originalBridge = window.caseRestore;
  window.caseRestore = { request: async request => {
    if (request.action === 'list-cases') return originalBridge.request(request);
    safeCalls.push(request);
    if (empty && ['batch-files', 'batch-folder'].includes(request.action)) {
      return { protocolVersion: 1, requestId: request.requestId, ok: true, result: { files: [
        { sourceName: request.action + '.docx', outputName: '一-复敏.docx', count: 3, ambiguousCount: 1, unmatchedCount: 2, status: 'success', code: null, formatNote: 'word-basic-layout' },
        { sourceName: '二.md', outputName: null, count: 0, ambiguousCount: 0, unmatchedCount: 5, status: 'skipped', code: null },
      ] } };
    }
    return { protocolVersion: 1, requestId: request.requestId, ok: false,
      error: { code: 'UNLOCK_REQUIRED', message: '请先解锁映射' } };
  } };
  if (empty) {
    if (find('[data-restore-case]:checked') || !find('[data-restore-input]').disabled) throw Error('No project selected at startup');
    const history = find('[data-restore-case="' + historyId + '"]');
    history.click();
    await wait(() => !find('[data-restore-input]').disabled && find('[data-board-case]').textContent === '合成历史项目');
    action('restore-file-mode').click();
    for (const chooser of ['restore-file', 'restore-folder']) {
      await wait(() => action(chooser)?.disabled === false);
      action(chooser).click();
      const name = chooser === 'restore-file' ? 'batch-files.docx' : 'batch-folder.docx';
      await wait(() => find('[data-restore-report] tbody tr')?.dataset.sourceName === name
        && find('[data-restore-report] tbody tr:nth-child(2)')?.dataset.status === 'skipped');
      const first = find('[data-restore-report] tbody tr');
      if ([...first.cells].map(cell => cell.textContent).join('|') !== name + '|一-复敏.docx|3|1|2|部分还原|Word 基本正文排版；复杂内容未保留，请核对')
        throw Error('Incorrect per-file report');
    }
    if (safeCalls.map(request => request.action).join(',') !== 'batch-files,batch-folder'
        || safeCalls.some(request => request.workspaceId !== historyId || request.outputFormat !== 'docx')) throw Error('History selection lost during batch restore');
    const lockedId = '00000000-0000-4000-8000-000000000003', oldId = '00000000-0000-4000-8000-000000000004';
    find('[data-restore-case="' + lockedId + '"]').click();
    await wait(() => action('restore-file').disabled && !find('[data-restore-report]'));
    if (!action('open-restore-unlock') || !find('.restore-unlock').textContent.includes('合成加密案'))
      throw Error('Locked historical project points to another case');
    action('restore-text-mode').click();
    await wait(() => find('[data-restore-input]')?.disabled);
    const back = action('previous-stage');
    if (back?.hash !== '#publish' || !back.textContent.includes('04 导出材料')) throw Error('Missing step 04 footer link');
    const workspaceBridge = window.caseWorkspace;
    let attempts = 0;
    window.caseWorkspace = { request: async request => {
      if (request.action !== 'open-registered') return workspaceBridge.request(request);
      attempts++;
      await new Promise(done => setTimeout(done, 60));
      const expectedId = attempts <= 3 ? lockedId : oldId;
      if (request.workspaceId !== expectedId) throw Error('Unexpected workspace switch');
      if (attempts === 1) return { protocolVersion: 1, requestId: request.requestId, ok: false,
        error: { code: 'INVALID_REQUEST', message: '工作区请求格式不符合约定。' } };
      return { protocolVersion: 1, requestId: request.requestId, ok: true, cancelled: false, workspace: {
        workspaceId: attempts === 2 ? historyId : expectedId,
        caseLabel: expectedId === lockedId ? '合成加密案' : '合成旧格式案', revision: 1, publication: 'unpublished',
        storageFormat: expectedId === lockedId ? 'activation-v2' : 'legacy-v1',
      } };
    } };
    for (const attempt of [1, 2]) {
      action('open-restore-unlock').click();
      await wait(() => action('open-restore-unlock')?.disabled);
      await wait(() => attempts === attempt && !action('open-restore-unlock')?.disabled && find('[data-restore-error]'));
      if (location.hash !== '#restore' || find('[data-release-panel]')) throw Error('Switched to an unverified recovery target');
    }
    action('open-restore-unlock').click();
    await wait(() => location.hash === '#publish/recover' && find('[data-release-tab="recover"]')?.checkVisibility());
    if (find('[data-board-case]').textContent !== '合成加密案') throw Error('Wrong case in recovery');
    action('next-stage').click();
    await wait(() => find('[data-restore-case]:checked')?.value === lockedId);
    find('[data-restore-case="' + oldId + '"]').click();
    await wait(() => action('open-restore-migration') && action('restore-text').disabled);
    action('open-restore-migration').click();
    await wait(() => location.hash === '#import' && find('.workspace-tools').open && find('.migration-panel')?.checkVisibility());
    if (attempts !== 4 || find('[data-board-case]').textContent !== '合成旧格式案' || find('.migration-panel').dataset.storageFormat !== 'legacy-v1')
      throw Error('Wrong migration target');
    window.caseWorkspace = workspaceBridge;
  } else {
    const selected = find('[data-restore-case]:checked');
    if (selected?.value !== '00000000-0000-4000-8000-000000000001')
      throw Error('Active workspace is not preselected');
    const input = find('[data-restore-input]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '【人名1】');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(() => !action('restore-text').disabled);
    action('restore-text').click();
    await wait(() => action('open-restore-unlock'));
    action('open-restore-unlock').click();
    await wait(() => location.hash === '#publish/recover' && find('[data-release-tab="recover"]')?.checkVisibility());
    action('next-stage').click();
    await wait(() => find('[data-restore-input]')?.value === '【人名1】');
    action('previous-stage').click();
    await wait(() => location.hash === '#publish' && find('[data-release-panel]'));
    action('next-stage').click();
    await wait(() => find('[data-restore-input]')?.value === '');
    action('previous-stage').click();
    await wait(() => find('[data-release-panel]'));
    if (safeCalls.length !== 1 || safeCalls[0].action !== 'text' || safeCalls[0].workspaceId !== selected.value)
      throw Error('Unexpected restore calls');
  }
  window.caseRestore = originalBridge;
  return { restoreMounted: !!find('[data-artifact-restore]'), writes: window.layoutProbe.writes };
}

app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  await window.loadFile(join(directory, 'index.html'));
  for (const width of [1920, 1366, 960, 700]) {
    window.setContentSize(width, 800);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await window.webContents.executeJavaScript('innerWidth') === width) break;
      await new Promise(done => setTimeout(done, 20));
    }
    const viewport = await window.webContents.executeJavaScript('innerWidth');
    assert.equal(viewport, width, 'Viewport after resize; requested ' + width + ', native content ' + window.getContentSize());
    let previousFont = 0;
    let previousTitleFont = 0;
    for (const scale of ['standard', 'large', 'largest']) {
      let currentFont;
      for (const [stage, label] of Object.entries(stageLabels)) {
        const result = await window.webContents.executeJavaScript(`(${measureStage})(${JSON.stringify(stage)}, ${JSON.stringify(scale)})`);
        const details = JSON.stringify({ width, scale, stage, result });
        assert.equal(result.stage, stage, details);
        assert.equal(result.scale, scale, details);
        const number = String(Object.keys(stageLabels).indexOf(stage) + 1).padStart(2, '0');
        assert.equal(result.current, '#' + stage, details);
        assert.equal(result.counter, '步骤 ' + number + ' / 05', details);
        assert.equal(result.label, number + ' ' + label, details);
        assert.deepEqual(result.sections, ['基础步骤', '高级操作'], details);
        if (stage === 'review') {
          assert.match(result.advanced, /手动补充脱敏.*同时添加.*姓名.*企业.*身份证号/u, details);
          assert.match(result.advanced, /逐条调整.*各自类别分配代称/u, details);
        } else if (stage === 'publish') {
          assert.match(result.basic, /导出/u, details);
          assert.doesNotMatch(result.basic + result.advanced, /粘贴正文|导入产物文件/u, details);
        } else if (stage === 'restore') {
          assert.match(result.basic, /还原|复敏/u, details);
          assert.match(result.basic + result.advanced, /粘贴/u, details);
          assert.match(result.basic + result.advanced, /私有/u, details);
          assert.match(result.basic, /选中.*案件代号/u, details);
          assert.match(result.basic, /选择多个文件（可多选）.*选择产物文件夹/u, details);
          assert.match(result.basic + result.advanced, /匹配提醒/u, details);
        }
        assert.equal(result.basicCount, { import: 3, recognize: 4, review: 5, publish: 3, restore: 4 }[stage], details);
         assert.ok(result.advancedCount >= 2 && result.advancedCount <= 3, details);
         if (stage === 'review') assert.match(result.basic, /对照原文与脱敏稿.*例外.*全部采用建议替换.*无需先逐条处理.*确认脱敏结果/u, details);
         if (stage === 'restore') assert.match(result.basic, /默认.*Word 文档（.docx）.*文本 \/ Markdown/u, details);
        assert.ok(result.fits && result.guideFits && result.responsive && result.aligned, details);
        assert.equal(result.releaseEntry, stage === 'publish', details);
        assert.equal(result.restoreEntry, stage === 'restore', details);
        if (width === 1920 && stage === 'review') assert.ok(result.width >= 1150, details);
        assert.ok(result.guideFont > previousFont, details);
        currentFont = result.guideFont;
      }
      previousFont = currentFont;
      if (width >= 960) {
        const workflow = await window.webContents.executeJavaScript(`(${measureWorkflow})()`);
        const details = JSON.stringify({ width, scale, workflow });
        assert.equal(workflow.viewport, width, details);
        assert.equal(workflow.label, '五步导航', details);
        assert.equal(workflow.count, '5 个步骤', details);
        assert.ok(workflow.titleFont > previousTitleFont, details);
        previousTitleFont = workflow.titleFont;
        assert.deepEqual(workflow.links, [
          ['#import', '01', '添加材料', '导入案件文件'], ['#recognize', '02', '自动解析', '本机离线解析'],
          ['#review', '03', '复核结果', '逐项确认替换'], ['#publish', '04', '导出材料', '受控发布成果'],
          ['#restore', '05', '产物复敏', '还原真实信息'],
        ], details);
        assert.ok(workflow.row && workflow.textFits, details);
      }
      const layout = await window.webContents.executeJavaScript(`(async () => {
        const select = document.querySelector('[data-action="font-scale"]');
        select.value = ${JSON.stringify(scale)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 10));
        const header = document.querySelector('.titlebar');
        const status = header.querySelector('.offline-state');
        const text = document.createRange();
        text.selectNodeContents(status);
        const outer = header.getBoundingClientRect(), capsule = status.getBoundingClientRect();
        const ink = text.getBoundingClientRect();
        const controls = [select, header.querySelector('[data-action="toggle-fullscreen"]'), status];
        return {
          scale: document.querySelector('.app-shell').dataset.font,
          label: status.textContent.trim(),
          visible: controls.every(control => {
            const box = control.getBoundingClientRect();
            return box.width > 0 && box.height > 0 && box.left >= outer.left &&
              box.right <= Math.min(outer.right, innerWidth) - 1 &&
              box.top >= outer.top - 1 && box.bottom <= outer.bottom + 1;
          }),
          fullText: ink.left >= capsule.left - 1 && ink.right <= capsule.right + 1
            && ink.top >= capsule.top - 1 && ink.bottom <= capsule.bottom + 1
        };
      })()`);
      assert.deepEqual(layout, { scale, label: '离线工作模式', visible: true, fullText: true },
        `title bar at ${width}px / ${scale}: ${JSON.stringify(layout)}`);
    }
  }
  for (const empty of [false, true]) {
    if (empty) await window.loadFile(join(directory, 'index.html'), { query: { empty: '1' } });
    const result = await window.webContents.executeJavaScript(`(${checkRestoreNavigation})(${empty})`);
    assert.deepEqual(result, { restoreMounted: false, writes: [] });
  }
  window.destroy();
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
