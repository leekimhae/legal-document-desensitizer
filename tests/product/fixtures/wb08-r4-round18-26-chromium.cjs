const { app, BrowserWindow } = require('electron');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');

const directory = process.argv[2];
const refusePlan = process.argv[3] === 'refuse';
const { buildSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const input = JSON.parse(readFileSync(join(directory, 'input.json'), 'utf8'));
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  app.setAccessibilitySupportEnabled(true);
  const browser = new BrowserWindow({ width: 760, height: 510, show: false,
    webPreferences: { contextIsolation: true, sandbox: true } });
  const bundle = buildSync({ bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' }, stdin: {
      loader: 'jsx', resolveDir: __dirname, contents: `
        import { createRoot } from 'react-dom/client';
        import { ManualWorkbenchPanel } from '../../../desktop/renderer/src/ManualWorkbenchPanel.tsx';
        const data = ${JSON.stringify(input)};
        const calls = [];
        window.caseActions = { request: async request => {
          const { requestId, action } = request;
          calls.push(action);
          let result;
          if (action === 'manual.state') result = data.initial;
          if (action === 'review.preview') result = data.preview;
          if (action === 'manual.plan' && !${refusePlan} && request.documentId === 'fixture' && request.start === 27 &&
              request.end === 30 && request.categoryId === 'name' && request.scope === 'this-occurrence' &&
              request.token === '【姓名99】') {
            await new Promise(resolve => setTimeout(resolve, 6100));
            result = data.plan;
            setTimeout(() => window.scrollTo(0, 0), 30);
          }
          if (action === 'manual.apply' && request.scopeDigest === data.plan.planDigest &&
              request.start === 27 && request.end === 30 && request.scope === 'this-occurrence') result = data.applied;
          if (action === 'manual.revoke' && request.ruleId === 'rule-000001') result = data.withdrawn;
          return result ? { ok:true, requestId, result } :
            { ok:false, requestId, error:{ code:'PROBE_REFUSAL', message:'合成探针拒绝' } };
        } };
        const wait = test => new Promise(resolve => {
          const timer = setInterval(() => { if (test()) { clearInterval(timer); resolve(); } }, 20);
        });
        const workbench = () => document.querySelector('[data-manual-workbench]');
        window.prepare = async () => {
          await wait(() => document.querySelector('[data-manual-load]'));
          document.querySelector('[data-manual-load]').click();
          await wait(() => workbench().querySelector('textarea'));
          const inputs = workbench().querySelectorAll('input');
          const setInput = (field, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
            field.dispatchEvent(new Event('input', { bubbles:true }));
          };
          setInput(inputs[0], '【姓名99】');
          setInput(inputs[1], 'WB08-final-001');
          const category = workbench().querySelectorAll('select')[1];
          category.value = 'name';
          category.dispatchEvent(new Event('change', { bubbles:true }));
          const field = workbench().querySelector('textarea');
          field.focus({ preventScroll:true });
          field.setSelectionRange(27, 30);
          field.dispatchEvent(new MouseEvent('mouseup', { bubbles:true }));
          await wait(() => workbench().querySelector('[role=status]').textContent === '已选 27–30');
          field.blur();
          const buttons = workbench().querySelectorAll('button');
          window.scrollTo(0, 0);
          return { planEnabled:!buttons[0].disabled, applyEnabled:!buttons[1].disabled };
        };
        window.result = () => ({ calls, withdrawn:!!workbench().querySelector('[data-rule-withdrawn]') });
        createRoot(document.getElementById('root')).render(<>
          <div style={{ height:1100 }}>Synthetic filler above the workbench</div>
          <ManualWorkbenchPanel workspace={{ workspaceId:'fixture-workspace' }} disabled={false} onBusyChange={() => {}} />
        </>);
      `,
    }, loader: { '.css': 'empty' } }).outputFiles[0].text;
  const page = join(directory, 'probe.html');
  writeFileSync(join(directory, 'probe.js'), bundle);
  writeFileSync(join(directory, 'manual.css'), readFileSync(join(__dirname, '../../../desktop/renderer/src/manual.css')));
  writeFileSync(page, '<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="manual.css"><div id="root"></div><script src="probe.js"></script>');
  await browser.loadFile(page);
  browser.show();
  browser.focus();
  const prepared = await browser.webContents.executeJavaScript('window.prepare()');
  writeFileSync(join(directory, 'owner.json'), JSON.stringify({ pid: process.pid, prepared,
    handle: Number(browser.getNativeWindowHandle().readBigUInt64LE()), chromium: process.versions.chrome }));
  const finish = setInterval(async () => {
    if (!existsSync(join(directory, 'done'))) return;
    clearInterval(finish);
    const result = await browser.webContents.executeJavaScript('window.result()');
    writeFileSync(join(directory, 'result.json'), JSON.stringify(result));
    app.exit(0);
  }, 75);
}).catch(error => { console.error(error.message); app.exit(1); });
setTimeout(() => app.exit(2), 35000).unref();
