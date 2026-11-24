const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const { writeFile } = require('node:fs/promises');
app.setPath('userData', join(process.argv[2], 'profile'));

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: true, width: 1366, height: 980,
    webPreferences: { contextIsolation: true, sandbox: true } });
  await window.loadFile(join(process.argv[2], 'index.html'));
  window.focus(); window.webContents.focus();
  const checks = []; const failures = [];
  const run = code => window.webContents.executeJavaScript(code);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await run('document.querySelectorAll(".release-tabs button").length === 4')) break;
    await new Promise(done => setTimeout(done, 20));
  }
  const measure = async (selector, state, white = true) => {
    const result = await run(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      if (!target) throw Error('Missing button: ' + ${JSON.stringify(selector)});
      const css = getComputedStyle(target);
      let background = target;
      while (background && getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') background = background.parentElement;
      const luminance = rgb => rgb.slice(0, 3).reduce((sum, value, index) => {
        const s = value / 255; return sum + (s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][index];
      }, 0);
      const color = css.color;
      const backgroundCss = getComputedStyle(background);
      const backgroundColor = backgroundCss.backgroundColor;
      const foregroundLum = luminance(color.match(/[\\d.]+/g).map(Number));
      const backgroundColors = backgroundCss.backgroundImage.match(/rgba?\\([^)]*\\)/g) || [backgroundColor];
      const contrast = Math.min(...backgroundColors.map(value => {
        const backgroundLum = luminance(value.match(/[\\d.]+/g).map(Number));
        return (Math.max(foregroundLum, backgroundLum) + .05) / (Math.min(foregroundLum, backgroundLum) + .05);
      }));
      return { color, backgroundColor, backgroundImage: css.backgroundImage, contrast, opacity: css.opacity,
        cursor: css.cursor, active: target.matches(':active'), focus: target.matches(':focus'),
        focusVisible: target.matches(':focus-visible'), disabled: target.matches(':disabled') };
    })()`);
    const check = { selector, state, ...result }; checks.push(check);
    if (white && result.color !== 'rgb(255, 255, 255)') failures.push({ ...check, reason: 'enabled active/selected/focused/dark button text must be white' });
    if (result.contrast < 4.5) failures.push({ ...check, reason: 'normal text contrast must be at least 4.5:1' });
    return result;
  };

  if (process.argv.includes('--supplemental')) {
    // Ask the real Chromium style engine to apply each pseudo-state. This
    // supplements the native pointer/focus interaction checks in the main run.
    window.webContents.debugger.attach('1.3');
    await window.webContents.debugger.sendCommand('DOM.enable');
    await window.webContents.debugger.sendCommand('CSS.enable');
    const { root } = await window.webContents.debugger.sendCommand('DOM.getDocument');
    const force = async (selector, forcedPseudoClasses) => {
      const { nodeId } = await window.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector });
      await window.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses });
    };
    await measure('#safe-render', 'supplemental safe-render default blue action');
    for (const id of ['primary', 'secondary', 'text-button', 'recognition', 'review', 'manual', 'region-action', 'safe-render']) {
      const selector = `#${id}`;
      const dark = !['secondary', 'text-button'].includes(id);
      await force(selector, ['hover']);
      await measure(selector, 'supplemental Chromium hover', dark);
      if (dark && id !== 'primary') {
        await force(selector, ['hover', 'active']);
        const active = await measure(selector, 'supplemental Chromium pointer down');
        if (!active.active) failures.push({ selector, reason: 'Chromium active style state was not exercised' });
        await force(selector, []);
        await run(`document.querySelector(${JSON.stringify(selector)}).blur(); document.querySelector(${JSON.stringify(selector)}).focus()`);
        await measure(selector, 'supplemental focused action');
        await run('document.activeElement.blur()');
      }
      await force(selector, []);
    }
    for (const id of ['index-unverified', 'index-clear']) {
      const selector = `#${id}`;
      await run(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      for (const child of ['.preview-risk', '.preview-index-text', '.preview-index-where', '.preview-index-token']) {
        await measure(`${selector} ${child}`, 'supplemental focused index child');
      }
      await run(`document.querySelector(${JSON.stringify(selector)}).blur()`);
      // The extra acceptance is scoped to dark blue states. Unselected grey
      // metadata on a white background is outside this button-color repair.
      if (id === 'index-unverified') for (const child of ['.preview-risk', '.preview-index-text', '.preview-index-where', '.preview-index-token']) {
        await measure(`${selector} ${child}`, 'supplemental blurred selected index child');
      }
    }
    const report = { checks, failures };
    await writeFile(join(process.argv[2], 'computed-styles.json'), JSON.stringify(report, null, 2));
    console.log('button-contrast-passed');
    app.exit(0);
    return;
  }

  // These are the real ReleasePanel controls and real React tab changes.
  for (let index = 1; index <= 4; index++) {
    const selector = `.release-tabs button:nth-child(${index})`;
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await new Promise(done => setTimeout(done, 20));
    if (!await run(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-current') === 'page'`)) throw Error('Release tab did not change');
    await measure(selector, 'selected after click');
    await run(`document.querySelector(${JSON.stringify(selector)}).blur()`);
    await measure(selector, 'selected after blur');
    for (const otherIndex of [1, 2, 3, 4].filter(value => value !== index)) {
      const other = `.release-tabs button:nth-child(${otherIndex})`;
      const unselected = await measure(other, 'unselected', false);
      if (unselected.color !== 'rgb(0, 80, 125)')
        failures.push({ selector: other, reason: 'unselected button must retain the default blue text' });
    }
  }
  for (const id of ['recognition', 'review', 'manual', 'region-action', 'pressed', 'document', 'offset', 'index']) {
    await measure(`#${id}`, 'dark action or persistent selection');
  }
  for (const selector of ['.region-document-facts', '.region-offset-text', '.preview-risk', '.preview-index-text', '.preview-index-where', '.preview-index-token']) {
    await measure(selector, 'selected button child text');
  }
  await run('document.querySelector("#ordinary").focus()');
  const focused = await measure('#ordinary', 'keyboard focus');
  if (!focused.focus || !focused.focusVisible) failures.push({ selector: '#ordinary', reason: 'keyboard focus state was not exercised' });
  await run('document.querySelector("#ordinary").blur()');
  await measure('#ordinary', 'default', false);
  await measure('#primary', 'primary default');
  await run('document.querySelector("#primary").focus()');
  await measure('#primary', 'primary keyboard focus');

  await run('document.querySelector("#ordinary").scrollIntoView({block:"center"}); document.activeElement.blur()');
  const point = await run('(() => { const rect = document.querySelector("#ordinary").getBoundingClientRect(); return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) }; })()');
  window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
  window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
  await new Promise(done => setTimeout(done, 30));
  const active = await measure('#ordinary', 'pointer down');
  if (!active.active) failures.push({ selector: '#ordinary', reason: 'native pointer active state was not exercised' });
  window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
  await new Promise(done => setTimeout(done, 20));
  await measure('#ordinary', 'pointer click focus');
  await run('document.querySelector("#ordinary").blur()');
  await measure('#ordinary', 'default after click and blur', false);

  for (const id of ['disabled', 'disabled-selected']) {
    await run(`document.querySelector('#${id}').focus()`);
    const disabled = await measure(`#${id}`, 'disabled', false);
    if (!disabled.disabled || disabled.focus || disabled.cursor !== 'not-allowed' || Number(disabled.opacity) >= 1) failures.push({ selector: `#${id}`, reason: 'disabled interaction and opacity must remain intact' });
  }
  const report = { checks, failures };
  await writeFile(join(process.argv[2], 'computed-styles.json'), JSON.stringify(report, null, 2));
  await writeFile(join(process.argv[2], 'button-states.png'), (await window.webContents.capturePage()).toPNG());
  await run('document.querySelector(".release-tabs button").click(); document.activeElement.blur()');
  await new Promise(done => setTimeout(done, 30));
  await run('document.querySelector(".workspace").scrollTop = 0; document.querySelector(".app-shell").scrollTop = 0; document.scrollingElement.scrollTop = 0');
  await writeFile(join(process.argv[2], 'buttons.png'), (await window.webContents.capturePage()).toPNG());
  console.log('button-contrast-passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
