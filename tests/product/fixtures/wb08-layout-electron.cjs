const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const { writeFile } = require('node:fs/promises');
const directory = process.argv[2];
// This mock-IPC probe owns its profile and never starts a native sidecar.
app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = (window, source) => window.webContents.executeJavaScript(source);

const probeLayout = stage => {
  const errors = [], check = (condition, message) => { if (!condition) errors.push(message); };
  const shell = document.querySelector('.app-shell');
  const main = document.querySelector('.workspace'), navigation = document.querySelector('.stage-navigation');
  const header = document.querySelector('.titlebar'), rail = document.querySelector('.workflow-rail');
  const row = document.querySelector('.main-row'), board = document.querySelector('.task-board');
  const statusbar = document.querySelector('.app-statusbar');
  const bounds = item => {
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right };
  };
  const visible = item => !!item && item.checkVisibility() && item.getClientRects().length > 0;
  const separate = (first, second) => !!first && !!second
    && (first.right <= second.x + 1 || second.right <= first.x + 1
      || first.bottom <= second.y + 1 || second.bottom <= first.y + 1);
  const initial = { header: bounds(header), rail: bounds(rail), statusbar: bounds(statusbar) };
  check(shell?.classList.contains('soft-cards-shell'), 'formal App uses the soft cards shell');
  check(!!row && main?.parentElement === row && navigation?.parentElement === main && board?.parentElement === row,
    'main row contains the task board and real workspace with its step footer');
  check(visible(board), 'real case task board is visible');
  const projects = board.querySelector('[data-local-project-list]');
  check(projects?.children.length === 24 && projects.querySelector('[data-current="true"]'), 'board lists and highlights local projects');
  check(projects?.querySelectorAll('[data-project-status="in-progress"]').length === 12, 'board shows registry status');
  check(projects && projects.clientHeight > 0 && projects.scrollHeight > projects.clientHeight &&
    getComputedStyle(projects).overflowY === 'auto' && projects.scrollWidth <= projects.clientWidth + 1,
    'local projects scroll independently within the task board');
  check(visible(statusbar), 'bottom application statusbar is visible');
  const links = [...rail.querySelectorAll('a[href^="#"]')];
  const linkBounds = links.map(bounds);
  check(links.length === 5 && links.every(visible), 'all five top workflow steps are reachable');
  check(linkBounds.every((item, index) => item.x >= -1 && item.right <= innerWidth + 1
    && linkBounds.slice(0, index).every(previous => separate(previous, item))),
    'workflow cards fit the viewport without overlapping');
  if (innerWidth >= 960) check(linkBounds.every(item => Math.abs(item.y - linkBounds[0].y) <= 1),
    'all five workflow steps share a horizontal row from 960px up');
  check(links.filter(item => item.getAttribute('aria-current') === 'step').length === 1
    && links.find(item => item.getAttribute('aria-current') === 'step')?.hash === '#' + stage,
    'top steps show the real current stage');
  check(board?.textContent.includes(window.layoutProbe.caseLabel)
    && window.layoutProbe.caseLabel.length > 0, 'task board uses the actual long case label');
  check(board?.textContent.includes(window.layoutProbe.stageLabels[stage]), 'task board shows the actual current step');
  check(!/(?:已导入|待复核|待确认|材料总数)\s*[:：]?\s*\d+/.test(board?.textContent ?? ''),
    'task board does not invent material or review counts');
  const workspaceTools = document.querySelector('.workspace-tools');
  check(!!workspaceTools && !workspaceTools.open, 'opened case has a compact global workspace entry');
  if (workspaceTools) {
    workspaceTools.open = true;
    check(visible(workspaceTools.querySelector('[data-action="open-workspace"]')), 'workspace tools remain reachable');
    workspaceTools.open = false;
  }
  const actualPanelSelectors = { import: '.materials-panel', recognize: '#recognition-title',
    review: '[data-case-review-actions]', publish: '[data-release-panel]', restore: '[data-artifact-restore]' };
  check(!!main.querySelector(actualPanelSelectors[stage]), 'current case mounts the actual business component');
  const panel = main.querySelector(':scope > .import-card, :scope > .review-workbench');
  check([...main.querySelectorAll('.import-card')].every(item => item.clientWidth <= main.clientWidth),
    'all formal modules fit the main area');
  const stress = document.createElement('div'); stress.dataset.layoutStress = '';
  stress.innerHTML = '<button hidden style="display:flex">hidden control</button>';
  const restoreInput = panel.querySelector('[data-restore-input]');
  if (restoreInput) {
    // The restoration editor displays pasted Markdown as text. Stress the
    // real field with long table rows and a user's vertical resize.
    restoreInput.value = ('|【企业1】|' + '合成字段'.repeat(100) + '|\n').repeat(120);
    restoreInput.style.height = (main.clientHeight + 160) + 'px';
  } else {
    stress.insertAdjacentHTML('beforeend', '<table aria-label="合成长表格"><tbody>'
      + Array.from({ length: 60 }, (_, i) => '<tr>' + Array.from({ length: 12 }, (_, j) =>
        '<td>合成字段' + i + '-' + j + '-' + 'abcdef'.repeat(14) + '</td>').join('') + '</tr>').join('')
      + '</tbody></table>');
  }
  panel.append(stress);
  const fullWidthContent = restoreInput ?? panel.querySelector('.intro-grid, .import-card-copy, .review-workbench-heading, .export-heading');
  check(!!fullWidthContent && bounds(fullWidthContent).width >= panel.clientWidth - 70, 'module uses available width');
  check(getComputedStyle(main).overflowY === 'auto' && main.clientHeight > 0, 'main owns a nonzero scroll area');
  check(main.clientHeight >= 120, 'main keeps at least 120 CSS pixels of usable scroll height');
  check(main.scrollHeight > main.clientHeight, 'long material remains scrollable');
  main.scrollTop = main.scrollHeight;
  for (const [name, element] of Object.entries({ header, rail, statusbar })) {
    const before = initial[name], after = bounds(element);
    check(!!before && !!after && Math.abs(after.y - before.y) <= 1, name + ' stays stable while content scrolls');
  }
  navigation.scrollIntoView({ block: 'center' });
  const rectangles = { header: bounds(header), rail: bounds(rail), row: bounds(row), board: bounds(board),
    main: bounds(main), navigation: bounds(navigation), statusbar: bounds(statusbar) };
  for (const [name, item] of Object.entries(rectangles)) {
    check(!!item && item.height > 0 && item.y >= -1 && item.bottom <= innerHeight + 1,
      name + ' stays visible inside the short viewport');
  }
  check(separate(rectangles.header, rectangles.rail) && separate(rectangles.rail, rectangles.row)
    && separate(rectangles.row, rectangles.statusbar), 'header, steps, main row and statusbar do not overlap');
  check(separate(rectangles.board, rectangles.main) && separate(rectangles.board, rectangles.navigation)
    && rectangles.navigation.y >= rectangles.main.y - 1 && rectangles.navigation.bottom <= rectangles.main.bottom + 1,
    'task board remains separate and the footer can be reached in the workspace');
  if (rectangles.board && rectangles.navigation) {
    if (innerWidth >= 960) {
      check(rectangles.board.right <= rectangles.main.x + 1, 'wide viewport places task board alongside content');
    } else {
      check(rectangles.board.bottom <= rectangles.main.y + 1, 'narrow viewport places task board above content');
      check(rectangles.board.width > rectangles.board.height, 'narrow task board uses a horizontal summary');
    }
  }
  check(document.documentElement.scrollWidth <= innerWidth + 1 && main.scrollWidth <= main.clientWidth + 1,
    'no page or main horizontal overflow');
  const hidden = stress.querySelector('[hidden]');
  check(hidden.getClientRects().length === 0, 'hidden controls have no visible box');
  const previousFocus = document.activeElement; hidden.focus();
  check(document.activeElement === previousFocus, 'hidden controls do not take keyboard focus');
  if (restoreInput) {
    check(restoreInput.scrollWidth <= restoreInput.clientWidth + 1 && restoreInput.scrollHeight > restoreInput.clientHeight,
      'long Agent Markdown wraps and scrolls inside the restoration editor');
  } else {
    const table = stress.querySelector('table');
    check(table.clientWidth <= stress.clientWidth + 1 && table.scrollWidth > table.clientWidth, 'wide table scrolls locally');
  }
  const button = [...main.querySelectorAll('button:not([hidden])')].find(item => visible(item) && !item.disabled);
  button.focus();
  check([...main.querySelectorAll('button')].filter(visible).every(item => bounds(item).height >= 36),
    'controls have a 36px target');
  check(parseFloat(getComputedStyle(button).outlineWidth) >= 2, 'keyboard focus has visible outline');
  const headerColor = getComputedStyle(header).backgroundColor.match(/rgba?\(([^)]+)\)/);
  check(!!headerColor && headerColor[1].split(',').slice(0, 3).every(value => Number(value) >= 235),
    'floating titlebar uses a light surface');
  check(parseFloat(getComputedStyle(panel).borderTopLeftRadius) >= 18, 'business cards use soft rounded corners');
  const primary = main.querySelector('.primary-button');
  if (primary) check(['rgb(0, 80, 125)', 'rgb(0, 51, 82)'].includes(getComputedStyle(primary).backgroundColor),
    'actual primary controls use the approved soft card palette');
  check(parseFloat(getComputedStyle(main.querySelector('.heading-copy')).fontSize) >= 12, 'readable supporting text');
  check(window.layoutProbe.writes.length === 0, 'stage navigation has not performed any business writes');
  const data = { cssViewport: { width: innerWidth, height: innerHeight }, ...rectangles, errors };
  if (restoreInput) { restoreInput.value = ''; restoreInput.style.removeProperty('height'); }
  stress.remove(); main.scrollTop = 0; return data;
};

app.whenReady().then(async () => {
  const { capturePagePng } = await import('../../../tools/portable/journey/capture-page.mjs');
  const window = new BrowserWindow({ show: false, useContentSize: true, width: 1366, height: 768,
    webPreferences: { contextIsolation: true, sandbox: true } });
  const failures = [], scenarios = [];
  await window.loadFile(join(directory, 'index.html'));
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(window, '!!document.querySelector(".app-shell") && document.querySelector("[data-workspace-state]")?.dataset.workspaceState === "ready"')) break;
    await pause(20);
  }
  assert.equal(await evaluate(window, '!!document.querySelector(".app-shell")'), true, 'formal App mounted');
  assert.equal(await evaluate(window, '!!document.querySelector(".app-shell.soft-cards-shell")'), true,
    'Demo4 formal App must expose soft-cards-shell before layout verification');
  for (const [width, height, zoom] of [[960, 640], [1366, 768], [1920, 1080]]
    .flatMap(([width, height]) => [1, 1.25, 1.5].map(zoom => [width, height, zoom]))) {
    window.setContentSize(width, height); window.webContents.setZoomFactor(zoom);
    for (const stage of ['import', 'recognize', 'review', 'publish', 'restore']) {
      await evaluate(window, 'location.hash = ' + JSON.stringify(stage) + '; true'); await pause(60);
      const result = await evaluate(window, '(' + probeLayout.toString() + ')(' + JSON.stringify(stage) + ')');
      const name = width + 'x' + height + '-zoom' + zoom + '-' + stage;
      scenarios.push({ name, ...result }); failures.push(...result.errors.map(message => name + ': ' + message));
      await writeFile(join(directory, name + '.png'), await capturePagePng(window.webContents));
    }
  }
  const checks = {};
  const writesBefore = await evaluate(window, 'window.layoutProbe.writes.length');
  for (const stage of ['import', 'recognize', 'review', 'publish', 'restore']) {
    await evaluate(window, 'document.querySelector(".workflow-rail a[href=\\"#' + stage + '\\"]").click(); true');
    await pause(60);
  }
  const navigationWrites = await evaluate(window, 'window.layoutProbe.writes.slice()');
  checks.stepsNavigateWithoutBusinessWrites = writesBefore === 0 && navigationWrites.length === 0;
  const key = async keyCode => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode === 'Enter') window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await pause(30);
  };
  window.webContents.focus();
  await evaluate(window, 'document.querySelector(".workspace-tools > summary").focus(); true');
  await key('Enter');
  checks.keyboardWorkspaceEntry = await evaluate(window, 'document.querySelector(".workspace-tools").open && ["[data-action=create-workspace]","[data-action=open-workspace]",".migration-panel button"].every(selector => document.querySelector(selector)?.checkVisibility())');
  const keyboardReading = await evaluate(window, '({open:document.querySelector(".workspace-tools").open,active:document.activeElement?.tagName})');
  await key('Enter');
  checks.keyboardCollapse = await evaluate(window, '!document.querySelector(".workspace-tools").open');
  await key('Enter');
  await evaluate(window, 'document.querySelector("[data-action=create-workspace]").click(); true'); await pause(30);
  checks.busyWorkspaceFeedback = await evaluate(window, 'document.querySelector(".workspace-tools").open && document.querySelector(".workspace-tools > summary [role=status]")?.textContent.includes("正在处理")');
  checks.taskBoardBusyFeedback = await evaluate(window, 'document.querySelector("[data-board-state]")?.textContent === "处理中"');
  assert.ok(await evaluate(window, '[...document.querySelectorAll("[data-local-project] button")].every(button => button.disabled)'),
    'switch, copy and removal controls are disabled during workspace operations');
  await pause(200);
  checks.failedWorkspaceFeedback = await evaluate(window, 'document.querySelector(".workspace-tools").open && !!document.querySelector("[data-workspace-error]")?.getClientRects().length');
  checks.taskBoardIdleFeedback = await evaluate(window, 'document.querySelector("[data-board-state]")?.textContent === "等待操作"');
  await window.loadFile(join(directory, 'index.html'), { query: { empty: '1' } }); await pause(100);
  checks.emptyWorkspaceEntry = await evaluate(window, 'document.querySelector(".workspace-tools").open && document.querySelector("[data-workspace-state]").dataset.workspaceState === "empty"');
  checks.emptyTaskBoard = await evaluate(window, '!!document.querySelector(".task-board") && /未打开|创建|打开/.test(document.querySelector(".task-board").textContent) && !document.querySelector(".task-board").textContent.includes("合成长案件名称")');
  for (const [name, passed] of Object.entries(checks)) if (!passed) failures.push(name);
  const report = { scope: 'local-electron-mock-ipc-layout-only', design: 'demo4-soft-cards',
    limitations: ['Mock IPC; no engine or native acceptance', 'Electron zoom is not Windows system DPI', 'Not clean-machine acceptance'],
    scenarios, checks, keyboardReading, navigationWrites, failures };
  await writeFile(join(directory, 'layout-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ scenarios: scenarios.length, failures }));
  window.destroy(); app.exit(failures.length ? 1 : 0);
}).catch(error => { console.error(error); app.exit(1); });
