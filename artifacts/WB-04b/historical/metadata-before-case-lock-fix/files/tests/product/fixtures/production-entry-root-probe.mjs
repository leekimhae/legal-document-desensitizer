import assert from 'node:assert/strict';
import { app, dialog } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const nativeCalls = [];
const originalSpawn = childProcess.spawn;
childProcess.spawn = function (...args) {
  const child = originalSpawn.apply(this, args);
  const executable = String(args[0]);
  if (/PathBroker|SidecarHost|MineruHost/u.test(executable)) {
    const call = { executable, pid: child.pid, errors: [], replies: [] }; nativeCalls.push(call);
    child.on('error', (error) => call.errors.push(error.code));
    if (/PathBroker/u.test(executable)) {
      let pending = '';
      child.stdout.on('data', (bytes) => { pending += bytes;
        let end;
        while ((end = pending.indexOf('\n')) >= 0) {
          try { const reply = JSON.parse(pending.slice(0, end));
            call.replies.push({ ok: reply.ok, code: reply.code }); } catch { /* product owns validation */ }
          pending = pending.slice(end + 1);
        }
      });
    }
  }
  return child;
};
syncBuiltinESMExports();

const root = process.env.WB04A_ENTRY_ROOT, repo = process.env.WB04A_ENTRY_REPO;
let window, loaded = false;
app.on('browser-window-created', (_event, created) => {
  window ??= created; created.webContents.on('did-finish-load', () => { loaded = true; });
});
dialog.showOpenDialog = async (_window, options) => ({ canceled: !String(options?.title).includes('发布父目录'),
  filePaths: String(options?.title).includes('发布父目录') ? [join(root, 'published')] : [] });
app.whenReady().then(async () => {
  await import(pathToFileURL(join(repo, 'out/main/index.js')).href);
  const deadline = Date.now() + 30_000;
  while ((!window || !loaded) && Date.now() < deadline) await delay(50);
  assert.ok(window && loaded);
  const ask = (channel, action, extra = {}) => window.webContents.executeJavaScript(
    `window.${channel}.request(${JSON.stringify({ protocolVersion: 1, requestId: randomUUID(), action, ...extra })})`, true);
  const created = await ask('caseWorkspace', 'create', { caseLabel: 'WB04a 正式入口运行时探针' });
  assert.equal(created.ok, true, JSON.stringify(created.error));
  const answer = await ask('caseRelease', 'release.status', { workspaceId: created.workspace.workspaceId });
  await writeFile(join(root, 'entry-status.json'), JSON.stringify({ created, answer, pid: process.pid,
    entry: join(repo, 'out/main/index.js'),
    userData: app.getPath('userData'), localAppData: process.env.LOCALAPPDATA,
    identity: JSON.parse(await readFile(join(repo, 'package.json'), 'utf8')).name, nativeCalls }, null, 2));
  assert.equal(answer.ok, true, JSON.stringify(answer.error));
  console.log('production-entry-root-passed'); app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
