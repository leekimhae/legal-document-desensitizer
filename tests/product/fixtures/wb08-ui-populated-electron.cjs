const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const directory = process.argv[2];
app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const read = (view, fn, ...args) => view.webContents.executeJavaScript(
  '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
async function until(view, fn, label) {
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const setupError = await read(view, () => window.populatedProbe?.setupError);
    if (setupError) throw Error(setupError);
    if (await read(view, fn)) return;
    await pause(20);
  }
  throw Error('UI wait: ' + label + '; ' + await read(view, () =>
    JSON.stringify({ text: document.body.textContent?.slice(-2200),
      unexpected: window.populatedProbe?.unexpected })));
}
async function click(view, label) {
  await until(view, () => window.populatedProbe?.ready, 'fixture ready');
  const result = await read(view, label => {
    const button = [...document.querySelectorAll('button')].find(item =>
      item.textContent.trim() === label && item.checkVisibility() && !item.disabled);
    if (!button) return { error: 'missing or disabled: ' + label };
    button.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = button.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (!hit || !button.contains(hit)) return { error: 'control obstructed: ' + label };
    button.click();
    return { label, width: r.width, height: r.height };
  }, label);
  assert.equal(result.error, undefined, result.error);
  await pause(65);
  return result;
}
const inspectLayout = () => {
  const main = document.querySelector('.workspace');
  const bounds = element => {
    const r = element.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right,
      width: r.width, height: r.height };
  };
  const chrome = ['.titlebar', '.workflow-rail', '.task-board', '.app-statusbar'];
  const before = chrome.map(selector => bounds(document.querySelector(selector)));
  main.scrollTop = main.scrollHeight;
  const after = chrome.map(selector => bounds(document.querySelector(selector)));
  const footer = main.querySelector(':scope > .stage-navigation.step-footer');
  footer.scrollIntoView({ block: 'center' });
  const footerBounds = bounds(footer), mainBounds = bounds(main);
  return { viewport: { width: innerWidth, height: innerHeight }, main: bounds(main),
    mainOverflow: getComputedStyle(main).overflowY, mainScrollable: main.scrollHeight > main.clientHeight,
    mainScrollTop: main.scrollTop, horizontalOverflow: main.scrollWidth - main.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - innerWidth,
    pageScrollTop: document.scrollingElement.scrollTop,
    chromeStable: before.every((item, index) => Math.abs(item.top - after[index].top) <= 1),
    chromeInside: after.every(item => item.top >= -1 && item.bottom <= innerHeight + 1 && item.height > 0),
    footerReachable: footerBounds.top >= mainBounds.top - 1 && footerBounds.bottom <= mainBounds.bottom + 1,
  };
};
function checkLayout(value, name) {
  assert.equal(value.mainOverflow, 'auto', name + ': workspace owns scrolling');
  assert.equal(value.mainScrollable, true, name + ': long content scrolls');
  assert.ok(value.mainScrollTop > 0, name + ': workspace can reach its end');
  assert.ok(value.main.height >= 120, name + ': useful content area');
  assert.ok(value.horizontalOverflow <= 1 && value.pageOverflow <= 1, name + ': no horizontal clipping');
  assert.equal(value.pageScrollTop, 0, name + ': page does not escape its shell');
  assert.equal(value.chromeStable, true, name + ': navigation remains stable');
  assert.equal(value.chromeInside, true, name + ': navigation remains within viewport');
  assert.equal(value.footerReachable, true, name + ': the in-content step footer is reachable');
}
app.whenReady().then(async () => {
  const { capturePagePng } = await import('../../../tools/portable/journey/capture-page.mjs');
  const view = new BrowserWindow({ show: false, useContentSize: true, width: 1366, height: 768,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  const capture = async path => {
    // Hidden windows can otherwise return a compositor frame from the previous state.
    await read(view, async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await pause(80);
    await writeFile(path, await capturePagePng(view.webContents));
  };
  const report = { scope: 'real-app-populated-mock-ipc-layout-only', scenarios: [], failures: [],
    limitations: ['Synthetic successful IPC, no engine/native acceptance',
      'Actual App advanced final-text, safe-image and authorized access paths',
      'Electron zoom is not Windows system DPI', 'No clean-machine, persistence or publication acceptance'] };
  try {
    for (const [width, height] of [[1366, 768], [960, 640]]) {
      for (const zoom of [1, 1.5]) {
        const name = width + 'x' + height + '-zoom' + zoom;
        view.setContentSize(width, height); view.webContents.setZoomFactor(zoom);
        await view.loadFile(join(directory, 'index.html'), { hash: 'review' });
        await until(view, () => !!document.querySelector('[data-region-plan]')
          && document.querySelector('[data-board-state]')?.textContent === '等待操作', 'review ready');
        await read(view, () => document.querySelector('[data-advanced-review] > summary').click());
        await until(view, () => document.querySelector('[data-advanced-review]')?.open, 'advanced review tools');
        const controls = [];
        controls.push(await click(view, '复核就绪检查'));
        await until(view, () => !!document.querySelector('[data-review-readiness][data-ready=true]'), 'saved witness read');
        assert.equal(await read(view, () => !!document.querySelector('[data-review-confirmation] [data-ready=true]')),
          false, 'reading a saved witness cannot confirm the review now displayed');
        assert.equal(await read(view, () => !!document.querySelector('[data-region-plan] [data-review-readiness][data-ready=true]')),
          true, 'the advanced status remains available');
        controls.push(await click(view, '重算最终遮挡计划'));
        await until(view, () => !!document.querySelector('[data-final-region-plan]'), 'final plan');
        controls.push(await click(view, '生成安全图片'));
        await until(view, () => !!document.querySelector('[data-safe-render] button'), 'render manifest');
        const pageLabel = await read(view, () => document.querySelector('[data-safe-render] button').textContent.trim());
        controls.push(await click(view, pageLabel));
        await until(view, () => {
          const image = document.querySelector('[data-safe-picture]');
          return image?.complete && image.naturalWidth > 0;
        }, 'decoded safe image');
        const image = await read(view, () => {
          const picture = document.querySelector('[data-safe-picture]');
          picture.scrollIntoView({ block: 'start' });
          const overlay = document.querySelector('[data-verified-safe-page] .region-overlay');
          const box = document.querySelector('[data-safe-box]');
          const main = document.querySelector('.workspace').getBoundingClientRect();
          const rect = picture.getBoundingClientRect();
          return { naturalWidth: picture.naturalWidth, naturalHeight: picture.naturalHeight,
            fits: rect.left >= main.left && rect.right <= main.right,
            visibleCenter: rect.top < main.bottom && rect.bottom > main.top,
            geometry: [parseFloat(getComputedStyle(box).left) / overlay.clientWidth,
              parseFloat(getComputedStyle(box).top) / overlay.clientHeight,
              parseFloat(getComputedStyle(box).width) / overlay.clientWidth,
              parseFloat(getComputedStyle(box).height) / overlay.clientHeight],
            source: picture.getAttribute('src').startsWith('data:image/png;base64,') };
        });
        assert.deepEqual([image.naturalWidth, image.naturalHeight], [800, 1000]);
        assert.equal(image.fits && image.visibleCenter && image.source, true, name + ': safe image fits');
        [0.1, 0.12, 0.3, 0.06].forEach((expected, index) =>
          assert.ok(Math.abs(image.geometry[index] - expected) < 0.01, name + ': overlay geometry'));
        await capture(join(directory, name + '-safe-page.png'));
        controls.push(await click(view, '核对当前文本预览'));
        await until(view, () => document.querySelectorAll('[data-review-preview] pre').length === 3, 'preview');
        const preview = await read(view, () => {
          const nodes = [...document.querySelectorAll('[data-review-preview] pre')];
          const last = nodes.at(-1);
          last.scrollIntoView({ block: 'end' });
          const range = document.createRange();
          range.setStart(last.firstChild, last.firstChild.length - 1);
          range.setEnd(last.firstChild, last.firstChild.length);
          const r = range.getBoundingClientRect(), main = document.querySelector('.workspace').getBoundingClientRect();
          return { textsMatch: nodes.every((node, index) => node.textContent === window.populatedProbe.expectedPreview[index]),
            characters: nodes.map(node => node.textContent.length),
            tailReachable: r.top >= main.top - 1 && r.bottom <= main.bottom + 1 };
        });
        assert.equal(preview.textsMatch && preview.tailReachable, true, name + ': complete preview reachable');
        controls.push(await click(view, '确认当前文本预览'));
        await until(view, () => document.querySelector('[data-review-preview] [role=status]')
          ?.textContent.includes('已记录'), 'preview confirmation');
        assert.equal(await read(view, () => !!document.querySelector('[data-review-confirmation] [data-ready=true]')),
          true, 'the explicit confirmation is bound to the review now displayed');
        const reviewLayout = await read(view, inspectLayout);
        checkLayout(reviewLayout, name + ' review');
        await read(view, () => document.querySelector('[data-review-preview] pre').scrollIntoView({ block: 'start' }));
        await capture(join(directory, name + '-review.png'));

        await read(view, () => document.querySelector('.workflow-rail a[href="#publish"]').click());
        await until(view, () => !!document.querySelector('[data-release-panel]')
          && document.querySelector('[data-board-state]')?.textContent === '等待操作', 'publish stage');
        await read(view, () => document.querySelector('[data-release-advanced] > summary').click());
        controls.push(await click(view, '读取发布状态'));
        controls.push(await click(view, '授权读取'));
        controls.push(await click(view, '授权读取当前版本'));
        controls.push(await click(view, '列出已导入材料'));
        await until(view, () => !!document.querySelector('option[value*="/documents/"]'), 'material option');
        await read(view, () => {
          const select = document.querySelector('[data-release-tab="access"] select');
          select.value = select.querySelector('option[value*="/documents/"]').value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        controls.push(await click(view, '读取授权材料'));
        await until(view, () => !!document.querySelector('.release-read-result'), 'authorized text');
        const release = await read(view, () => {
          const body = document.querySelector('.release-read-result');
          const before = document.querySelector('.workspace').scrollTop;
          body.scrollTop = body.scrollHeight;
          const localOnly = document.querySelector('.workspace').scrollTop === before;
          body.scrollIntoView({ block: 'end' });
          return { textMatches: body.textContent === window.populatedProbe.expectedRelease,
            characters: body.textContent.length, overflow: getComputedStyle(body).overflowY,
            localOnly, scrollTop: body.scrollTop,
            atBottom: Math.abs(body.scrollHeight - body.clientHeight - body.scrollTop) <= 1,
            scrollable: body.scrollHeight > body.clientHeight };
        });
        assert.equal(release.textMatches && release.localOnly && release.scrollable && release.atBottom, true,
          name + ': full authorized text scrolls locally');
        assert.equal(release.overflow, 'auto');
        assert.ok(release.scrollTop > 0);
        const releaseLayout = await read(view, inspectLayout);
        checkLayout(releaseLayout, name + ' release');
        await read(view, () => document.querySelector('.release-read-result').scrollIntoView({ block: 'end' }));
        await capture(join(directory, name + '-authorized-read.png'));
        controls.push(await click(view, '撤销授权'));
        await until(view, () => !document.querySelector('.release-read-result'), 'revocation clears body');
        const state = await read(view, () => ({
          unexpected: window.populatedProbe.unexpected,
          calls: window.populatedProbe.calls,
          confirmationDigest: window.populatedProbe.confirmationDigest,
          noGrantControls: ![...document.querySelectorAll('button')].some(button => button.textContent.trim() === '撤销授权'),
        }));
        assert.deepEqual(state.unexpected, []);
        assert.equal(state.noGrantControls, true);
        assert.match(state.confirmationDigest, /^[a-f0-9]{64}$/);
        assert.equal(state.calls.some(call => ['release.publish', 'release.sign', 'recovery.run'].includes(call.action)), false);
        report.scenarios.push({ name, controls, image, preview, reviewLayout, release, releaseLayout, state });
      }
    }
  } catch (error) {
    report.failures.push(String(error.stack || error));
  } finally {
    await writeFile(join(directory, 'populated-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ scenarios: report.scenarios.length, failures: report.failures, directory }));
    view.destroy();
    app.exit(report.failures.length ? 1 : 0);
  }
}).catch(error => { console.error(error); app.exit(1); });
