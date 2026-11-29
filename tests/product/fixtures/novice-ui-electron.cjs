const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
app.disableHardwareAcceleration();
const directory = process.argv[2];
app.setPath('userData', join(directory, 'profile'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let window;
async function evaluate(source) { return window.webContents.executeJavaScript(source); }
async function until(source) {
  for (let attempt = 0; attempt < 100; attempt++) { if (await evaluate(source)) return; await pause(20); }
  throw new Error(`Timed out: ${source}`);
}
app.whenReady().then(async () => {
  window = new BrowserWindow({ show: false, width: 1366, height: 768,
    webPreferences: { contextIsolation: true, sandbox: true } });
  await window.loadFile(join(directory, 'index.html'));
  await until(`document.querySelector('[data-workspace-state]')?.dataset.workspaceState === 'ready'`);
  assert.equal(await evaluate(`document.querySelector('[data-status-tools]').open`), false);
  await evaluate(`location.hash = 'review'; true`);
  await until(`!!document.querySelector('[data-region-plan]') && !document.querySelector('[data-manual-workbench] button')?.disabled`);
  assert.equal(await evaluate(`document.querySelector('[data-manual-tools]').open`), false);
  assert.equal(await evaluate(`document.querySelector('[data-manual-workbench]') !== null`), true, 'manual controller remains mounted');
  assert.equal(await evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent === '确认脱敏结果' && b.checkVisibility())`), true);
  assert.equal(await evaluate(`['重算最终遮挡计划', '核对当前文本预览', '确认当前文本预览', '复核就绪检查'].every(text => [...document.querySelectorAll('[data-advanced-review] button')].find(button => button.textContent === text)?.checkVisibility() === false)`), true);
  assert.equal(await evaluate(`document.querySelector('[data-coordinate-tools]').open`), false);
  await evaluate(`(() => {
    const original = window.caseActions.request;
    window.caseActions.request = async input => { await new Promise(resolve => setTimeout(resolve, 250)); return original(input); };
    document.querySelector('[data-advanced-review]').open = true;
    document.querySelector('[data-manual-tools]').open = true;
    document.querySelector('[data-manual-workbench] button').click();
    return true;
  })()`);
  await pause(50);
  await evaluate(`document.querySelector('[data-manual-tools]').open = false; true`);
  await until(`document.querySelector('[data-manual-tools]').open`);
  await until(`!!document.querySelector('[data-manual-workbench] [role="alert"]')`);
  assert.equal(await evaluate(`document.querySelector('[data-manual-workbench] [role="alert"]').checkVisibility()`), true, 'manual failure stays visible after busy ends');
  await evaluate(`(() => {
    window.caseRedactor.getStatus = async () => { await new Promise(resolve => setTimeout(resolve, 250)); return { ok: false }; };
    document.querySelector('[data-status-tools]').open = true;
    document.querySelector('[data-action="check-status"]').click();
    return true;
  })()`);
  await until(`document.querySelector('[data-action="cancel-check"]') !== null`);
  await evaluate(`document.querySelector('[data-status-tools]').open = false; true`);
  await until(`document.querySelector('[data-status-tools]').open`);
  await until(`document.querySelector('[data-status-tools] [role="alert"]') !== null`);
  assert.equal(await evaluate(`document.querySelector('[data-status-tools] [role="alert"]').checkVisibility()`), true, 'diagnostic failure stays visible');
  await evaluate(`location.hash = 'publish'; true`);
  await until(`document.querySelector('[data-release-version-tools]') !== null`);
  assert.equal(await evaluate(`document.querySelector('[data-release-version-tools]').open`), false);
  assert.equal(await evaluate(`document.querySelector('[data-release-advanced]').open`), false);
  assert.equal(await evaluate(`[...document.querySelectorAll('[data-release-panel] button')].some(
    button => button.textContent === '导出已确认材料' && button.checkVisibility())`), true);
  await evaluate(`document.querySelector('[data-release-advanced] > summary').click(); true`);
  await evaluate(`[...document.querySelectorAll('.release-tabs button')].find(button => button.textContent === '签署').click(); true`);
  await until(`document.querySelector('[data-signature-details]') !== null`);
  assert.equal(await evaluate(`document.querySelector('[data-signature-details]').open`), false);
  assert.equal(await evaluate(`[...document.querySelectorAll('[data-release-tab="sign"] button')].some(button => button.textContent === '签署当前版本' && button.checkVisibility())`), true);
  console.log('novice-disclosure-ui-passed');
  window.destroy(); app.quit();
}).catch(error => { console.error(error); if (window) window.destroy(); app.exit(1); });
