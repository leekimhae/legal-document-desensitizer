const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const { writeFile } = require('node:fs/promises');
const directory = process.argv[2];
// Keep this layout-only probe independent of the host's GPU/remote-desktop state.
app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = (window, source) => window.webContents.executeJavaScript(source);

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, useContentSize: true, width: 1366, height: 768,
    webPreferences: { contextIsolation: true, sandbox: true } });
  const failures = [], scenarios = [];
  await window.loadFile(join(directory, 'index.html'));
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(window, '!!document.querySelector(".app-shell") && document.querySelector("[data-workspace-state]")?.dataset.workspaceState === "ready"')) break;
    await pause(20);
  }
  assert.equal(await evaluate(window, '!!document.querySelector(".app-shell")'), true, 'formal App mounted');
  for (const [width, height, zoom] of [[960, 640], [1366, 768], [1920, 1080]]
    .flatMap(([width, height]) => [1, 1.25, 1.5].map(zoom => [width, height, zoom]))) {
    window.setContentSize(width, height);
    window.webContents.setZoomFactor(zoom);
    for (const stage of ['import', 'recognize', 'review', 'publish']) {
      await evaluate(window, `location.hash = ${JSON.stringify(stage)}; true`);
      await pause(60);
      const result = await evaluate(window, `(() => {
        const errors = [], check = (condition, message) => { if (!condition) errors.push(message); };
        const main = document.querySelector('.workspace'), footer = document.querySelector('.stage-navigation');
        const header = document.querySelector('.titlebar'), rail = document.querySelector('.workflow-rail');
        const bounds = item => { const r = item.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, bottom:r.bottom, right:r.right }; };
        const initial = { header: bounds(header), rail: bounds(rail), footer: bounds(footer) };
        const workspaceTools = document.querySelector('.workspace-tools');
        check(!!workspaceTools && !workspaceTools.open, 'opened case has a compact global workspace entry');
        if (workspaceTools) {
          workspaceTools.open = true;
          check(workspaceTools.querySelector('[data-action="open-workspace"]').getClientRects().length > 0, 'workspace tools remain reachable');
          workspaceTools.open = false;
        }
        const panel = main.querySelector('.import-card');
        check([...main.querySelectorAll('.import-card')].every(item => item.clientWidth <= main.clientWidth), 'all formal modules fit the main area');
        const stress = document.createElement('div'); stress.dataset.layoutStress = '';
        stress.innerHTML = '<button hidden style="display:flex">hidden control</button><table aria-label="合成长表格"><tbody>' +
          Array.from({length: 60}, (_, i) => '<tr>' + Array.from({length:12}, (_, j) => '<td>合成字段' + i + '-' + j + '-' + 'abcdef'.repeat(14) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
        panel.append(stress);
        const heading = panel.querySelector('.import-card-copy');
        check(bounds(heading).width >= bounds(panel).width - 70, 'module uses available width');
        check(getComputedStyle(main).overflowY === 'auto', 'main owns vertical scrolling');
        check(main.scrollHeight > main.clientHeight, 'long material remains scrollable');
        main.scrollTop = main.scrollHeight;
        check(bounds(header).y === initial.header.y && bounds(rail).y === initial.rail.y && bounds(footer).y === initial.footer.y, 'navigation stable while content scrolls');
        check(bounds(footer).bottom <= innerHeight + 1 && bounds(footer).y >= 0, 'bottom navigation visible');
        check(bounds(main).bottom <= bounds(footer).y + 1, 'footer reserves content space');
        check(document.documentElement.scrollWidth <= innerWidth + 1 && main.scrollWidth <= main.clientWidth + 1, 'no page or main horizontal overflow');
        check(stress.querySelector('[hidden]').getClientRects().length === 0, 'hidden controls have no visible box');
        const table = stress.querySelector('table');
        check(table.clientWidth <= stress.clientWidth + 1 && table.scrollWidth > table.clientWidth, 'wide table scrolls locally');
        const button = [...main.querySelectorAll('button:not([hidden])')].find(item => item.checkVisibility() && !item.disabled); button.focus();
        check([...main.querySelectorAll('button')].filter(item => item.checkVisibility()).every(item => bounds(item).height >= 36), 'controls have a 36px target');
        check(parseFloat(getComputedStyle(button).outlineWidth) >= 2, 'keyboard focus has visible outline');
        check(getComputedStyle(header).backgroundColor === 'rgb(0, 52, 82)', 'approved blue titlebar');
        check(main.querySelector('.runtime-status').textContent === '核心运行时：可在状态检查中查看', 'runtime label directs users to an actual status check');
        check(getComputedStyle(panel.querySelector('.card-kicker')).color === 'rgb(0, 52, 82)', 'approved blue module labels');
        check(parseFloat(getComputedStyle(main.querySelector('.heading-copy')).fontSize) >= 12, 'readable supporting text');
        const data = { cssViewport: {width: innerWidth,height: innerHeight}, main: bounds(main), footer: bounds(footer), errors };
        stress.remove(); main.scrollTop = 0; return data;
      })()`);
      const name = `${width}x${height}-zoom${zoom}-${stage}`;
      scenarios.push({ name, ...result });
      failures.push(...result.errors.map(message => `${name}: ${message}`));
      await writeFile(join(directory, `${name}.png`), (await window.webContents.capturePage()).toPNG());
    }
  }
  const checks = {};
  const key = async keyCode => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode === 'Enter') window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await pause(30);
  };
  window.webContents.focus();
  await evaluate(window, 'document.querySelector(".workspace-tools > summary").focus(); true');
  await key('Enter');
  checks.keyboardWorkspaceEntry = await evaluate(window, `document.querySelector('.workspace-tools').open &&
    ['[data-action="create-workspace"]','[data-action="open-workspace"]','.migration-panel button'].every(selector => document.querySelector(selector)?.checkVisibility())`);
  const keyboardReading = await evaluate(window, `({open:document.querySelector('.workspace-tools').open,
    active:document.activeElement?.tagName, controls:['[data-action="create-workspace"]','[data-action="open-workspace"]','.migration-panel button'].map(selector=>({selector,visible:document.querySelector(selector)?.getClientRects().length}))})`);
  await key('Enter');
  checks.keyboardCollapse = await evaluate(window, '!document.querySelector(".workspace-tools").open');
  await key('Enter');
  await evaluate(window, 'document.querySelector("[data-action=create-workspace]").click(); true');
  await pause(30);
  checks.busyWorkspaceFeedback = await evaluate(window, 'document.querySelector(".workspace-tools").open && document.querySelector(".workspace-tools > summary [role=status]")?.textContent.includes("正在处理")');
  await pause(200);
  checks.failedWorkspaceFeedback = await evaluate(window, 'document.querySelector(".workspace-tools").open && !!document.querySelector("[data-workspace-error]")?.getClientRects().length');
  await window.loadFile(join(directory, 'index.html'), { query: { empty: '1' } });
  await pause(100);
  checks.emptyWorkspaceEntry = await evaluate(window, 'document.querySelector(".workspace-tools").open && document.querySelector("[data-workspace-state]").dataset.workspaceState === "empty"');
  for (const [name, passed] of Object.entries(checks)) if (!passed) failures.push(name);
  const report = { scope: 'local-electron-mock-ipc-layout-only',
    limitations: ['Mock IPC; no engine or native acceptance', 'Electron zoom is not Windows system DPI', 'Not clean-machine acceptance'],
    scenarios, checks, keyboardReading, failures };
  await writeFile(join(directory, 'layout-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ scenarios: scenarios.length, failures }));
  window.destroy(); app.exit(failures.length ? 1 : 0);
}).catch(error => { console.error(error); app.exit(1); });
