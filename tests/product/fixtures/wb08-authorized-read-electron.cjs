const { app, BrowserWindow } = require('electron');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const view = new BrowserWindow({ width: 1366, height: 768, show: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  await view.loadFile(join(process.argv[2], 'index.html'));
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const result = await view.webContents.executeJavaScript('window.wb08ReadResult');
    if (result) {
      await writeFile(join(process.argv[2], 'result.json'), JSON.stringify(result, null, 2));
      if (result.status !== 'passed') throw Error(result.error);
      await writeFile(join(process.argv[2], 'authorized-read.png'), (await view.webContents.capturePage()).toPNG());
      console.log('wb08-authorized-read-passed', result.checks.length);
      app.exit(0); return;
    }
    await new Promise(done => setTimeout(done, 25));
  }
  throw Error('WB08 result not returned');
}).catch(error => { console.error(error); app.exit(1); });
