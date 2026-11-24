const { app, BrowserWindow } = require('electron');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { writeFile } = require('node:fs/promises');
const { release } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');

const [, , directory, mode = 'normal'] = process.argv;
const page = join(directory, 'index.html');
const expectedUrl = pathToFileURL(page).href;
const receipt = {
  electron: process.versions.electron, os: `${process.platform} ${release()}`,
  windowClosed: false, vizErrors: [], attempts: 0, png: null, error: null,
};
const describe = error => ({ name: error.name, message: error.message, stack: error.stack });
const renderFence = `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
  resolve(document.readyState === 'complete' && !!document.querySelector('#root > *')))))`;

app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'electron-profile'));
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  let view;
  let phase = 'load';
  try {
    // Give this fixture its own compositor surface, independent of desktop visibility.
    view = new BrowserWindow({ width: 1366, height: 768, show: false,
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false,
        offscreen: true, backgroundThrottling: false } });
    view.once('closed', () => { receipt.windowClosed = true; });
    const contents = view.webContents;
    const contentsId = contents.id;
    let navigated = false;
    const assertPage = () => {
      if (view.isDestroyed() || contents.isDestroyed() || contents.isCrashed()
          || view.webContents !== contents || contents.id !== contentsId) throw Error('WB08 fixture window changed');
      const url = contents.getURL(), loading = contents.isLoadingMainFrame();
      if (navigated || url !== expectedUrl || loading) {
        throw Error(`WB08 fixture page changed (navigated=${navigated}, loading=${loading}, url=${url})`);
      }
    };
    await view.loadFile(page);
    if (contents.isLoadingMainFrame()) await once(contents, 'did-stop-loading');
    contents.on('did-start-navigation', () => { navigated = true; });
    assertPage();

    phase = 'browser';
    const deadline = Date.now() + 45000;
    let result;
    while (Date.now() < deadline) {
      assertPage();
      result = await contents.executeJavaScript('window.wb08ReadResult');
      if (result) break;
      await delay(25);
    }
    if (!result) throw Error('WB08 result not returned');
    await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2), { flag: 'wx' });
    if (result.status !== 'passed') throw Error(result.error);

    let image;
    let firstVizError;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      phase = 'render-fence';
      assertPage();
      if (!await contents.executeJavaScript(renderFence)) throw Error('WB08 renderer is not ready');
      assertPage();
      phase = 'capture';
      receipt.attempts = attempt;
      try {
        if (mode === 'persistent' || mode === 'transient' && attempt === 1) {
          const failure = Error('UnknownVizError');
          failure.stack += `\n  injected attempt ${attempt}`;
          throw failure;
        }
        image = await contents.capturePage();
        break;
      } catch (error) {
        if (error.message !== 'UnknownVizError') throw error;
        firstVizError ??= error;
        receipt.vizErrors.push(describe(error));
        if (attempt === 3) throw firstVizError;
        await delay(150 * attempt);
      }
    }
    assertPage();

    phase = 'png';
    const png = image.toPNG();
    if (image.isEmpty() || png.length <= 24 || png.readBigUInt64BE(0) !== 0x89504e470d0a1a0an
        || png.toString('ascii', 12, 16) !== 'IHDR') throw Error('WB08 capture did not produce a PNG');
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    if (!width || !height) throw Error('WB08 capture has zero width or height');
    await writeFile(join(directory, 'authorized-read.png'), png, { flag: 'wx' });
    receipt.png = { bytes: png.length, width, height, sha256: createHash('sha256').update(png).digest('hex') };
  } catch (error) {
    receipt.error = { phase, ...describe(error) };
    console.error(error);
  } finally {
    if (view && !view.isDestroyed()) {
      try {
        const closed = once(view, 'closed', { signal: AbortSignal.timeout(2000) });
        view.close();
        await closed;
      } catch (error) {
        receipt.cleanupError = describe(error);
        receipt.error ??= { phase: 'close', ...receipt.cleanupError };
        console.error(error);
        if (!view.isDestroyed()) view.destroy();
      }
    }
    await writeFile(join(directory, 'capture.json'), JSON.stringify(receipt, null, 2), { flag: 'wx' });
  }
  if (receipt.error) {
    app.exit(1);
  } else {
    console.log('wb08-authorized-read-passed');
    app.quit();
  }
}).catch(error => { console.error(error); app.exit(1); });
