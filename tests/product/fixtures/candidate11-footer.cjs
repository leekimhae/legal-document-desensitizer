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
      const boxes = ['.workspace-heading', '.workspace-tools', '.review-workbench', '.step-footer']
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
    if (width === 1920) assert.equal(result.boxes[0].width, 1280);
    for (const scale of ['standard', 'large', 'largest']) {
      const layout = await window.webContents.executeJavaScript(`(async () => {
        const select = document.querySelector('[data-action="font-scale"]');
        select.value = ${JSON.stringify(scale)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(requestAnimationFrame);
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
  window.destroy();
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
