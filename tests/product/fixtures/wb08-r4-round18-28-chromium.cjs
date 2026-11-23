const { app, BrowserWindow } = require('electron');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');

const directory = process.argv[2];
const { buildSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  app.setAccessibilitySupportEnabled(true);
  const browser = new BrowserWindow({ width: 1050, height: 720, show: false,
    webPreferences: { backgroundThrottling: false } });
  const bundle = buildSync({ bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    loader: { '.css': 'empty' }, stdin: { loader: 'jsx', resolveDir: __dirname, contents: `
      import { useState } from 'react';
      import { createRoot } from 'react-dom/client';
      import { ReleasePanel } from '../../../desktop/renderer/src/ReleasePanel.tsx';
      const id = '12345678-1234-4567-8000-123456789abc';
      const digest = 'f'.repeat(64);
      const binding = { releaseId: id, manifestSha256: digest, safetyReportDigest: digest };
      const calls = [];
      let plan = 0;
      let mappingReady = false;
      const wait = milliseconds => new Promise(done => setTimeout(done, milliseconds));
      const ok = (requestId, result) => ({ protocolVersion: 1, requestId, ok: true, result });
      window.confirm = () => true;
      window.caseActions = { request: async ({ requestId, action }) => {
        calls.push(action);
        if (action === 'review.readiness') return ok(requestId, {
          ready: true, contextDigest: digest, previewDigest: digest, renderDigest: digest, blockers: [],
        });
        await wait(1200);
        if (action === 'vault.status') return ok(requestId, {
          state: mappingReady ? 'ready' : 'missing', resolutionDigest: digest,
        });
        if (action === 'vault.seal') {
          mappingReady = true;
          return ok(requestId, {
            schemaVersion: 1, vaultVersion: 'sensitive-vault-v1', kdfVersion: 'vault-kdf-v1',
            cipherVersion: 'vault-cipher-v1', caseId: id, kind: 'mapping', recordCount: 1,
            valueCount: 1, plaintextBytes: 32, ciphertextBytes: 32, saltBytes: 16, nonceBytes: 12,
            tagBytes: 16, saltSha256: digest, nonceSha256: digest, envelopeSha256: digest,
          });
        }
        throw new Error(action);
      }};
      window.caseRelease = { request: async ({ requestId, action }) => {
        calls.push(action);
        if (action === 'release.plan') {
          plan += 1;
          await wait(plan === 1 ? 21500 : 1200);
          if (plan === 4) return { requestId, ok: false, error: {
            code: 'TEST_REFUSAL', message: 'PRIVATE-SYNTHETIC-ALERT',
          }};
          return ok(requestId, plan === 3
            ? { publishable: false, releaseId: null, planDigest: null, blockers: ['TEST_BLOCKER'] }
            : { publishable: true, releaseId: id, planDigest: digest, blockers: [] });
        }
        await wait(1200);
        switch (action) {
          case 'release.publish': return ok(requestId, { current: binding });
          case 'release.status': return ok(requestId, {
            current: binding, versions: [id], signing: binding, unclaimed: [], issues: [],
          });
          case 'release.sign': return ok(requestId, {
            ...binding, reviewer: 'fixture', signedAt: '2026-11-23T12:00:00Z', recordDigest: digest,
          });
          case 'audit.verify': return ok(requestId, {
            ok: true, claims: { tokens: true, envelope: true, binding: true }, issues: [],
          });
          case 'recovery.warning': return ok(requestId, {
            warningSha256: digest, warningText: '事实一\\n事实二\\n事实三\\n事实四\\n事实五',
            facts: ['one', 'two', 'three', 'four', 'five'], recordCount: 1, valueCount: 1,
          });
          case 'recovery.confirm': return ok(requestId, { grantId: id, warningSha256: digest });
          case 'recovery.run': return ok(requestId, {
            recordCount: 1, valueCount: 1, target: 'synthetic', operationId: id, containerSha256: digest,
          });
          default: throw new Error(action);
        }
      }};
      const workspace = { workspaceId: id };
      function App() {
        const [releaseBusy, setReleaseBusy] = useState(false);
        return <ReleasePanel workspace={workspace} disabled={releaseBusy} onBusyChange={setReleaseBusy} />;
      }
      window.prepare = async () => {
        while (!document.querySelector('input')) await wait(25);
        const reviewer = document.querySelector('input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(reviewer, 'fixture');
        reviewer.dispatchEvent(new Event('input', { bubbles: true }));
      };
      window.result = () => ({ calls, alerts: [...document.querySelectorAll('.release-error')].map(node => node.textContent) });
      createRoot(document.getElementById('root')).render(<App />);
    ` }}).outputFiles[0].text;
  const page = join(directory, 'probe.html');
  writeFileSync(join(directory, 'probe.js'), bundle);
  writeFileSync(join(directory, 'release.css'), readFileSync(join(__dirname, '../../../desktop/renderer/src/release.css')));
  writeFileSync(page, '<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="release.css"><div id="root"></div><script src="probe.js"></script>');
  await browser.loadFile(page);
  browser.showInactive();
  await browser.webContents.executeJavaScript('window.prepare()');
  writeFileSync(join(directory, 'owner.json'), JSON.stringify({ pid: process.pid,
    handle: Number(browser.getNativeWindowHandle().readBigUInt64LE()), chromium: process.versions.chrome }));
  const finish = setInterval(async () => {
    if (!existsSync(join(directory, 'done'))) return;
    clearInterval(finish);
    const calls = await browser.webContents.executeJavaScript('window.result()');
    writeFileSync(join(directory, 'result.json'), JSON.stringify(calls));
    app.exit(0);
  }, 75);
}).catch(error => { console.error(error.message); app.exit(1); });
setTimeout(() => app.exit(2), 125000).unref();
