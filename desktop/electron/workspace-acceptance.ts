import { app, type BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createMainWindow } from './window';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import {uuidSchema} from '../shared/ipc-contract.ts';
import {internalDirectories} from './workspace/layout.ts';
import { localPublishMinute } from '../shared/publish-root.ts';

const root = resolve(__dirname, '../..');
const artifacts = join(root, 'artifacts/T02.1');
const sources = ['desktop/electron/workspace/atomic-file.ts', 'desktop/electron/workspace/layout.ts',
  'desktop/electron/workspace/workspace-store.ts', 'desktop/electron/workspace/workspace-controller.ts',
  'desktop/electron/workspace/register.ts', 'desktop/shared/workspace-contract.ts', 'desktop/shared/workspace-client.ts',
  'desktop/renderer/src/WorkspacePanel.tsx', 'desktop/renderer/src/App.tsx', 'desktop/renderer/src/styles.css',
  'desktop/electron/window.ts', 'desktop/electron/preload.ts', 'desktop/electron/workspace-acceptance.ts',
  'desktop/electron.vite.config.ts', 'tools/acceptance/run-workspace-window.mjs', 'tools/acceptance/workspace-index.js',
  'desktop/electron/workspace/v2-workspace.ts','desktop/shared/publish-root.ts','desktop/electron/workspace/publish-root.ts',
  'desktop/shared/activation-contract.ts','desktop/shared/ipc-contract.ts'];
const execute = (window: BrowserWindow, code: string) => window.webContents.executeJavaScript(code, true);
async function until(window: BrowserWindow, code: string): Promise<void> {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) { if (await execute(window, code)) return; await delay(20); }
  throw new Error(`Workspace acceptance condition failed: ${code}`);
}
async function run(): Promise<void> {
  await mkdir(artifacts, { recursive: true });
  const temporary = await mkdtemp(join(root, '.t02.1-smoke-'));
  const child = relative(root, resolve(temporary));
  assert.ok(!isAbsolute(child) && /^\.t02\.1-smoke-[a-zA-Z0-9]+$/.test(child));
  const internal = join(temporary, '合成内部'); const parent = join(temporary, '合成发布');
  await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal, '0.1.0');
  let selection: string | undefined;
  const windows: BrowserWindow[] = [];
  const makeWindow = () => {
    const window = createMainWindow({ preloadPath: join(__dirname, '../preload/index.js'), rendererPath: join(__dirname, '../renderer/index.html'),
      show: false, width: 1366, height: 768, useContentSize: true,
      workspaceStore:store,workspaceController: createWorkspaceController(store, async () => selection) });
    windows.push(window); return window;
  };
  const ready = async (window: BrowserWindow) => {
    await new Promise<void>((done, fail) => { const timer = setTimeout(() => fail(Error('renderer load timeout')), 8000);
      window.webContents.once('did-finish-load', () => { clearTimeout(timer); done(); });
      window.webContents.once('did-fail-load', () => { clearTimeout(timer); fail(Error('renderer load failed')); }); });
    await until(window, `!!document.querySelector('[data-workspace-state]') && document.querySelector('[data-workspace-state]').dataset.workspaceState !== 'busy'`);
  };
  const click = async (window: BrowserWindow, action: string) => {
    await until(window, `!document.querySelector('[data-action="${action}"]').disabled`);
    await execute(window, `document.querySelector('[data-action="${action}"]').click(); true`);
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState !== 'busy'`);
  };
  const checks: Record<string, boolean> = {};
  const screenshots: Array<{ file: string; width: number; height: number; sha256: string }> = [];
  const capture = async (window: BrowserWindow, file: string, width: number, height: number) => {
    window.setContentSize(width, height);
    await execute(window, 'scrollTo(0,0); new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    assert.equal(await execute(window, 'document.documentElement.scrollWidth > innerWidth'), false);
    const image = await window.webContents.capturePage(); assert.deepEqual(image.getSize(), { width, height });
    const png = image.toPNG(); await writeFile(join(artifacts, file), png);
    screenshots.push({ file, width, height, sha256: createHash('sha256').update(png).digest('hex') });
  };
  try {
    const window = makeWindow(); await ready(window);
    await execute(window, `const input = document.querySelector('#case-label'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '合成案件 A'); input.dispatchEvent(new Event('input', { bubbles: true })); true`);
    await until(window, `!document.querySelector('[data-action="create-workspace"]').disabled`);
    await click(window, 'create-workspace');
    assert.deepEqual(await readdir(internal), []); checks.cancelCreatesNothing = true;
    selection = parent;
    await click(window, 'create-workspace');
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState === 'ready'`);
    // The production ImportPanel reads receipts after the workspace opens. Wait
    // for that operation before this harness independently opens the same store.
    await until(window, `document.querySelector('[data-import-state]')?.dataset.importState === 'ready'`);
    const ids=(await readdir(internal)).filter(name=>uuidSchema.safeParse(name).success);assert.equal(ids.length,1);
    const [id] = ids; const summary = await store.open(id);
    assert.equal(summary.caseLabel, '合成案件 A');
    assert.equal(summary.storageFormat,'activation-v2');
    assert.deepEqual((await readdir(join(internal,id))).sort(),[...internalDirectories,'storage-format.v2.json'].sort());
    const publishRoot = (await store.storageContext(id)).publishRoot;
    assert.match(summary.publishRootName ?? '', /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/u);
    assert.equal(publishRoot, join(parent, summary.publishRootName!));
    assert.deepEqual((await readdir(publishRoot)).sort(), ['activation-v2','publication-format.v2.json','versions']);
    checks.createWritesRealTrees = true;
    assert.equal(await execute(window, `Object.keys(window.caseWorkspace).join(',') === 'request' && typeof require === 'undefined' && typeof process === 'undefined'`), true);
    const denied = await execute(window, `window.caseWorkspace.request({protocolVersion:1, requestId:crypto.randomUUID(), action:'create', caseLabel:'B', path:'PRIVATE_PATH'})`);
    assert.equal(denied.ok, false); assert.equal(denied.error.code, 'INVALID_REQUEST'); checks.narrowBridge = true;
    assert.doesNotMatch(await execute(window, 'document.body.innerText'), /合成内部|PRIVATE_PATH|publishRoot/);
    await until(window, `!document.querySelector('[data-action="select-files"]').disabled`);
    assert.equal(await execute(window, `document.querySelector('.workspace-summary strong')?.textContent`), summary.caseLabel);
    assert.equal(await execute(window, `document.querySelector('.workspace-summary span')?.textContent`), `第 ${summary.revision} 版`);
    assert.equal(await execute(window, `document.querySelector('.workspace-summary small')?.title`), id);
    assert.equal(await execute(window, `document.querySelector('.workspace-summary')?.innerText.includes('尚未发布')`), false);
    checks.honestBoundaryAndNoInternalPaths = true;
    await capture(window, 'workspace-1366x768.png', 1366, 768);
    await execute(window, `location.hash = 'review'; true`);
    await until(window, `!!document.querySelector('[data-panel="review"]') && document.querySelector('nav a[aria-current="step"]')?.getAttribute('href') === '#review'`);
    assert.equal(await execute(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), 'ready');
    const loaded = ready(window); window.webContents.reload(); await loaded;
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState === 'ready'`);
    checks.navigationAndReload = true;
    // Keep the collision deterministic even when the UI crosses a minute boundary.
    const now = Date.now();
    for (const time of [now, now + 60_000]) {
      await mkdir(join(parent, localPublishMinute(new Date(time))), { recursive: true });
    }
    await click(window, 'create-workspace');
    await until(window, `document.querySelector('[data-workspace-error]')?.textContent.includes('WORKSPACE_COLLISION')`);
    assert.deepEqual((await readdir(internal)).filter(name=>uuidSchema.safeParse(name).success), [id]); checks.collisionPreservesCase = true;
    await capture(window, 'collision-960x640.png', 960, 640);
    window.destroy();
    await mkdir(join(publishRoot, 'output'));
    await writeFile(join(publishRoot, 'output', 'draft.md'), 'synthetic draft');
    await mkdir(join(publishRoot, '.workbuddy'));
    selection = join(internal, id);
    const reopened = makeWindow(); await ready(reopened);
    await click(reopened, 'open-workspace');
    assert.equal(await execute(reopened, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), 'ready');
    checks.reopenFromNewWindow = true;
    await capture(reopened, 'workspace-1920x1080.png', 1920, 1080);
    await writeFile(join(internal, id, '00_任务配置/current.json'), '{bad json');
    await click(reopened, 'open-workspace');
    await until(reopened, `!!document.querySelector('[data-workspace-error]')`);
    assert.doesNotMatch(await execute(reopened, 'document.body.innerText'), /合成内部|stack|bad json/);
    selection = undefined;
    await click(reopened, 'open-workspace');
    assert.equal(await execute(reopened, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), 'empty');
    checks.corruptionFailsSafely = true;
    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, createHash('sha256').update((await readFile(join(root, file), 'utf8')).replace(/\r\n/g, '\n')).digest('hex')])));
    await writeFile(join(artifacts, 'workspace-acceptance.json'), JSON.stringify({ schemaVersion: 1, task: 'T02.1', status: 'passed',
      capturedAt: new Date().toISOString(), runtime: { electron: process.versions.electron, platform: process.platform },
      storageFormat:summary.storageFormat,checks, sourceSha256, screenshots,
      pickerBoundary: 'Native folder picker selection substituted with synthetic paths; production renderer, preload, IPC, controller and filesystem store run unchanged.' }, null, 2) + '\n');
    console.log(JSON.stringify({ task: 'T02.1', status: 'passed', checks }));
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    await rm(temporary, { recursive: true, force: true });
  }
}
app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.exit(0)).catch((error: unknown) => { console.error(error); app.exit(1); });
