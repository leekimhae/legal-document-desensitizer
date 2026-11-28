const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const directory = process.argv[2];
app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, useContentSize: true });
  await window.loadFile(join(directory, 'index.html'));
  for (const width of [1920, 1366, 700]) {
    window.setContentSize(width, 800);
    const result = await window.webContents.executeJavaScript(`(async () => {
      location.hash = 'review';
      for (let i = 0; i < 100 && !document.querySelector('[data-manual-tools]'); i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      await new Promise(requestAnimationFrame);
      const main = document.querySelector('.workspace');
      const boxes = ['.workspace-heading', '.workspace-tools', '.import-card', '.advanced-tools', '.step-footer']
        .map(selector => {
          const { left, right, width } = main.querySelector(':scope > ' + selector).getBoundingClientRect();
          return { left, right, width };
        });
      return { boxes, fits: main.scrollWidth <= main.clientWidth + 1 };
    })()`);
    assert.ok(result.fits);
    for (const box of result.boxes) {
      assert.ok(Math.abs(box.left - result.boxes[0].left) <= 1, JSON.stringify({ width, box, result }));
      assert.ok(Math.abs(box.right - result.boxes[0].right) <= 1, JSON.stringify({ width, box, result }));
    }
    if (width === 1920) assert.equal(result.boxes[0].width, 1080);
  }
  window.destroy();
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
