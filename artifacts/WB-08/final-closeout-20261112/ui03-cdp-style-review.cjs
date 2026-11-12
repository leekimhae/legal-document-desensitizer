// Independent UI03 review probe. Synthetic IPC and CDP pseudo states only.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { app, BrowserWindow } = require('electron');
const root = process.argv[2];
const sourceRun = join(root, 'out/wb08-ui-populated-test/run-s7tWPq');
const reportPath = join(__dirname, 'ui03-cdp-style-report.json');
const report = { scope: 'real-App-mock-IPC-original-R2-CSS-in-place-fix-CDP-pseudo-states',
  limitations: ['Not a real mouse hover or Windows DPI test', 'No business, native, persistence or package acceptance'],
  sourceRun, checks: [], failures: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const read = (view, fn, ...args) => view.webContents.executeJavaScript(
  '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function contrast(foreground, background) {
  const luminance = color => {
    const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    assert.ok(match, 'opaque RGB ' + color);
    return match.slice(1).map(Number).map(value => value / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  };
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
const inspect = () => ({
  buttons: [...document.querySelectorAll('.release-tabs button')].map(button => {
    const css = getComputedStyle(button);
    return { label: button.textContent.trim(), current: button.getAttribute('aria-current'),
      color: css.color, background: css.backgroundColor, hover: button.matches(':hover'),
      focus: button.matches(':focus'), focusVisible: button.matches(':focus-visible'),
      outlineStyle: css.outlineStyle, outlineWidth: css.outlineWidth,
      visible: button.checkVisibility() };
  }),
  panels: [...document.querySelectorAll('[data-release-tab]')].filter(panel => panel.checkVisibility())
    .map(panel => panel.getAttribute('data-release-tab')),
});
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  let view;
  try {
    const profile = await fs.mkdtemp(join(tmpdir(), 'wb08-ui03-cdp-review-'));
    app.setPath('userData', profile);
    const original = await fs.readFile(join(__dirname, 'index-DBCRBZm5.css.original.css'));
    assert.equal(original.length, 57122);
    assert.equal(sha256(original), 'a296310af249752539b21d5c40d2f147266e24e03935d439df5c75f097102b38');
    const release = await fs.readFile(join(root, 'desktop/renderer/src/release.css'), 'utf8');
    const originalCss = original.toString('utf8');
    const selectedStart = originalCss.indexOf('.release-tabs button[aria-current="page"]');
    const selectedEnd = originalCss.indexOf('}', selectedStart) + 1;
    assert.ok(selectedStart >= 0 && selectedEnd > selectedStart);
    const fixes = release.split(/\r?\n/).filter(line => line.startsWith('.release-panel .release-tabs button'));
    assert.equal(fixes.length, 2);
    // Change only the original selected rule, at its original place before the later theme.
    const fixedCss = originalCss.slice(0, selectedStart) + fixes.join('\n') + originalCss.slice(selectedEnd);
    report.bindings = { originalCssSha256: sha256(original), originalCssBytes: original.length,
      releaseCssSha256: sha256(Buffer.from(release)), selectedStart,
      laterSoftStart: originalCss.indexOf('.soft-cards-shell .workspace button '),
      transformedCssSha256: sha256(Buffer.from(fixedCss)), fixes };
    view = new BrowserWindow({ show: false, useContentSize: true, width: 1366, height: 768,
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    await view.loadFile(join(sourceRun, 'index.html'), { hash: 'publish', query: { scenario: 'independent-ui03-review' } });
    const deadline = Date.now() + 10000;
    while (!(await read(view, () => !!window.populatedProbe?.ready && !!document.querySelector('.release-tabs')))) {
      assert.ok(Date.now() < deadline, 'real App release tabs ready');
      await pause(20);
    }
    await read(view, css => {
      for (const sheet of document.querySelectorAll('link[rel="stylesheet"],style')) sheet.remove();
      const style = document.createElement('style'); style.id = 'review-styles'; style.textContent = css;
      document.head.append(style);
    }, originalCss);
    const red = await read(view, inspect);
    const redSelected = red.buttons.find(button => button.current === 'page');
    redSelected.contrast = contrast(redSelected.color, redSelected.background);
    assert.ok(redSelected.contrast < 4.5, 'original R2 CSS reproduces UI03');
    report.originalRed = red;
    await read(view, css => { document.getElementById('review-styles').textContent = css; }, fixedCss);
    await pause(30);
    const callsBefore = await read(view, () => window.populatedProbe.calls);
    const cdp = view.webContents.debugger;
    cdp.attach('1.3');
    await cdp.sendCommand('DOM.enable');
    await cdp.sendCommand('CSS.enable');
    const order = ['publish', 'sign', 'access', 'recover'];
    for (const [width, height] of [[1366, 768], [960, 640]]) {
      for (const zoom of [1, 1.5]) {
        view.setContentSize(width, height); view.webContents.setZoomFactor(zoom);
        for (let selected = 0; selected < 4; selected++) {
          await read(view, index => { document.querySelectorAll('.release-tabs button')[index].click();
            document.activeElement?.blur?.(); }, selected);
          await pause(20);
          const { root: documentRoot } = await cdp.sendCommand('DOM.getDocument');
          const cases = [{ target: null, states: [] }];
          for (let target = 0; target < 4; target++) {
            for (const states of [['hover'], ['focus'], ['focus', 'focus-visible'], ['hover', 'focus', 'focus-visible']]) {
              cases.push({ target, states });
            }
          }
          for (const { target, states } of cases) {
            let nodeId;
            if (target !== null) {
              ({ nodeId } = await cdp.sendCommand('DOM.querySelector', { nodeId: documentRoot.nodeId,
                selector: '.release-tabs button:nth-child(' + (target + 1) + ')' }));
              await cdp.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states });
            }
            const snapshot = await read(view, inspect);
            assert.equal(snapshot.buttons.length, 4);
            assert.deepEqual(snapshot.panels, [order[selected]]);
            for (const [index, button] of snapshot.buttons.entries()) {
              button.contrast = contrast(button.color, button.background);
              assert.ok(button.visible && button.contrast >= 4.5, 'visible/readable ' + button.label);
              assert.equal(button.current === 'page', index === selected);
              assert.equal(button.color, index === selected ? 'rgb(255, 255, 255)' : 'rgb(0, 80, 125)');
              assert.equal(button.background, index === selected ? 'rgb(0, 52, 82)' : 'rgb(255, 255, 255)');
            }
            if (target !== null) {
              const button = snapshot.buttons[target];
              assert.equal(button.hover, states.includes('hover'));
              assert.equal(button.focus, states.includes('focus'));
              assert.equal(button.focusVisible, states.includes('focus-visible'));
              if (states.includes('focus-visible')) assert.equal(button.outlineStyle, 'solid');
              await cdp.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
            }
            report.checks.push({ width, height, zoom, selected: order[selected], target, states, ...snapshot });
          }
        }
      }
    }
    const callsAfter = await read(view, () => window.populatedProbe.calls);
    assert.deepEqual(callsAfter, callsBefore, 'UI tab switching/forced pseudo states do not invoke IPC');
    report.summary = { snapshots: report.checks.length, buttonSamples: report.checks.length * 4,
      minContrast: Math.min(...report.checks.flatMap(check => check.buttons.map(button => button.contrast))),
      unexpected: await read(view, () => window.populatedProbe.unexpected), ipcUnchanged: true };
    cdp.detach();
    report.exitCode = 0;
  } catch (error) { report.exitCode = 1; report.failures.push(error.stack); }
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  if (view) view.destroy();
  console.log(JSON.stringify({ reportPath, exitCode: report.exitCode, summary: report.summary, failures: report.failures }));
  app.exit(report.exitCode);
}).catch(error => { console.error(error); app.exit(1); });
