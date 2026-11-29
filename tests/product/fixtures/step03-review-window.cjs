const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const profile = process.argv[2];
const [caseChannel, workspaceChannel] = JSON.parse(process.env.STEP03_CHANNELS);
app.setPath('userData', profile);
app.disableHardwareAcceleration();
const pending = new Map();
process.on('message', ({ id, answer, error }) => {
  const request = pending.get(id);
  pending.delete(id);
  if (error) request.reject(Error(error));
  else request.done(answer);
});
app.whenReady().then(async () => {
  const view = new BrowserWindow({ width: 1440, height: 980, show: false, useContentSize: true,
    webPreferences: { preload: resolve('out/preload/index.js'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, backgroundThrottling: false } });
  for (const channel of [caseChannel, workspaceChannel]) ipcMain.handle(channel, async (event, input) => {
    assert.equal(event.sender, view.webContents);
    return new Promise((done, reject) => {
      pending.set(input.requestId, { done, reject });
      process.send({ channel, input });
    });
  });
  await view.loadFile(resolve('out/renderer/index.html'), { hash: 'review' });
  const read = expression => view.webContents.executeJavaScript(expression);
  async function wait(expression, timeout = 420_000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await read(expression)) return;
      const error = await read("document.querySelector('.workspace [role=alert]')?.textContent");
      assert.ok(!error, error);
      await new Promise(done => setTimeout(done, 100));
    }
    throw Error('Timed out waiting for ' + expression);
  }
  const click = async selector => {
    await wait(`document.querySelector(${JSON.stringify(selector)})?.disabled === false`);
    await read(`document.querySelector(${JSON.stringify(selector)}).click()`);
  };
  const papers = (side, state) => `[data-review-paper=${side}] button[data-state=${state}]`;
  const selectPhone = value => read(`[...document.querySelectorAll('[data-review-paper=source] button')].find(b => b.textContent === ${JSON.stringify(value)}).click()`);
  const count = (side, state, value) => `[...document.querySelectorAll(${JSON.stringify(papers(side, state))})].filter(b => b.textContent === ${JSON.stringify(value)}).length`;
  await click('[data-resolve-run]');
  await wait("document.querySelectorAll('.comparison-documents button').length === 4");
  assert.equal(await read("document.querySelector('[data-advanced-review]').open"), false);
  const names = await read("[...document.querySelectorAll('.comparison-documents button')].map(x => x.textContent)");
  assert.ok(names.includes('TXT保留段.txt'));
  await read("[...document.querySelectorAll('.comparison-documents button')].find(x => x.textContent === 'TXT保留段.txt').click()");
  await wait("document.querySelector('[data-review-paper=source]')?.textContent.includes('TXT保留段')");
  const columns = await read("[...document.querySelectorAll('[data-review-paper]')].map(x => ({ left: x.getBoundingClientRect().left, top: x.getBoundingClientRect().top, width: x.clientWidth }))");
  assert.equal(columns[0].top, columns[1].top);
  assert.ok(columns[0].left < columns[1].left && columns.every(box => box.width > 320));
  await selectPhone('13900139000');
  await click('.comparison-decisions button:nth-child(2)');
  await wait("document.querySelector('[data-review-paper=draft] button[data-state=keep]')?.textContent === '13900139000'");
  await selectPhone('13600136000');
  await wait("document.querySelector('[data-review-choice]')?.textContent.includes('全案共 3 处，将同步处理')", 5_000);
  const scope = '[data-review-choice] input[data-review-sync]';
  assert.equal(await read(`document.querySelector(${JSON.stringify(scope)}).checked`), true);
  await click('.comparison-decisions button:nth-child(1)');
  await wait(count('source', 'confirm', '13600136000') + ' === 2');
  await wait("document.querySelector('[data-case-review-actions]')?.textContent.includes('已同步处理全案 3 处，本次更新 3 处。')");
  await click(scope);
  await click('.comparison-decisions button:nth-child(2)');
  await wait(count('draft', 'keep', '13600136000') + ' === 1');
  assert.equal(await read(count('source', 'confirm', '13600136000')), 1);
  await click(scope);
  // Re-applying keep on an already kept occurrence also updates its siblings.
  await click('.comparison-decisions button:nth-child(2)');
  await wait(count('draft', 'keep', '13600136000') + ' === 2');
  await wait("document.querySelector('[data-case-review-actions]')?.textContent.includes('已同步处理全案 3 处，本次更新 2 处。')");
  await read("[...document.querySelectorAll('.comparison-documents button')].find(x => x.textContent === 'HTML保留段.html').click()");
  await wait("document.querySelector('[data-review-paper=source]')?.textContent.includes('HTML保留段')");
  await wait(count('draft', 'keep', '13600136000') + ' === 1');
  await selectPhone('13600136000');
  // Give Chromium keyboard focus without activating a window on the user's desktop.
  const keyboard = view.webContents.debugger;
  keyboard.attach('1.3');
  await keyboard.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  const key = async (key, windowsVirtualKeyCode) => {
    await keyboard.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key,
      windowsVirtualKeyCode, text: key === 'Enter' ? '\r' : '' });
    await keyboard.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode });
  };
  await read("document.querySelector('.comparison-alias summary').focus()");
  await key('Enter', 13);
  await wait("document.querySelector('.comparison-alias')?.open", 5_000);
  await key('Tab', 9);
  await wait("document.activeElement === document.querySelector('.comparison-alias input')", 5_000);
  await read('document.activeElement.select()');
  await keyboard.sendCommand('Input.insertText', { text: '【联系电话99】' });
  await wait("document.querySelector('.comparison-alias button')?.disabled === false", 5_000);
  await key('Enter', 13);
  keyboard.detach();
  await wait("document.querySelector('[data-review-paper=draft] button[data-state=edit]')?.textContent === '【联系电话99】'");
  await read("[...document.querySelectorAll('.comparison-documents button')].find(x => x.textContent === 'TXT保留段.txt').click()");
  await wait("document.querySelector('[data-review-paper=source]')?.textContent.includes('TXT保留段')");
  await wait(count('draft', 'edit', '【联系电话99】') + ' === 2');
  await click('[data-review-actions-load]');
  await wait("document.querySelector('[data-case-review-actions]')?.dataset.busy === 'false'");
  assert.equal(await read(count('draft', 'edit', '【联系电话99】')), 2);
  await click('[data-review-accept-all]');
  await wait("document.querySelector('[data-review-accept-all]')?.disabled && document.querySelector('.review-progress')?.textContent.includes('待复核 0 处')");
  assert.equal(await read("document.querySelector('[data-review-paper=draft] button[data-state=keep]').textContent"), '13900139000');
  await read("[...document.querySelectorAll('.comparison-documents button')].find(x => x.textContent === 'DOCX保留段.docx').click()");
  await wait("!!document.querySelector('[data-review-paper=draft] button[data-state=confirm]')");
  assert.ok(await read("document.querySelector('[data-review-paper=draft]').textContent.includes('【')"));
  assert.ok(!(await read("document.querySelector('[data-review-paper=draft]').textContent.includes('13800138000')")));
  const confirm = "document.querySelector('[data-review-confirmation] button')";
  await wait(confirm + '?.disabled === false');
  await read(confirm + '.click()');
  await wait("!!document.querySelector('[data-review-confirmation] [data-review-readiness]')", 1_800_000);
  const status = await read("document.querySelector('[data-review-confirmation] [data-review-readiness]').dataset.ready");
  assert.equal(status, 'true', await read("document.querySelector('[data-review-confirmation] [data-review-readiness]').textContent"));
  view.destroy();
  app.exit(0);
}).catch(error => { console.error(error.message); app.exit(1); });
