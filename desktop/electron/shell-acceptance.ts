import { app, type BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createMainWindow } from './window';
import { applicationStatus } from './ipc/register.ts';
import type { StatusHandler } from './ipc/dispatcher.ts';
import { IPC_CHANNELS } from '../shared/ipc-contract.ts';

const root = resolve(__dirname, '../..');
const artifacts = process.env.SHELL_EVIDENCE_DIR ?? join(root, 'artifacts/T01.4-five-step');
const sources = [
  'desktop/renderer/src/App.tsx', 'desktop/renderer/src/main.tsx', 'desktop/renderer/src/styles.css',
  'desktop/renderer/src/shell-model.ts', 'desktop/renderer/src/status-task.ts',
  'desktop/renderer/src/StepGuide.tsx', 'desktop/renderer/src/ReleasePanel.tsx',
  'desktop/renderer/src/ArtifactRestorePanel.tsx',
  'desktop/renderer/src/StatusPanel.tsx', 'desktop/renderer/src/ErrorNotice.tsx', 'desktop/renderer/src/ipc.ts',
  'desktop/shared/ipc-client.ts', 'desktop/shared/ipc-contract.ts', 'desktop/electron/window.ts',
  'desktop/electron/shell-acceptance.ts', 'desktop/renderer/src/acceptance/error-boundary.tsx',
  'desktop/renderer/error-boundary-acceptance.html', 'desktop/electron.vite.config.ts',
  'tools/acceptance/run-shell-window.mjs', 'tools/acceptance/shell-index.js', 'package.json', 'pnpm-lock.yaml',
];
const execute = (window: BrowserWindow, script: string) => window.webContents.executeJavaScript(script, true);
async function until(window: BrowserWindow, condition: string, timeout = 3000): Promise<void> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await execute(window, condition)) return;
    await delay(20);
  }
  throw new Error(`Shell condition timed out: ${condition}`);
}
async function loaded(window: BrowserWindow, label = 'workbench'): Promise<void> {
  await new Promise<void>((done, reject) => {
    const cleanup = () => { clearTimeout(timer); window.webContents.off('did-finish-load', finish); window.webContents.off('did-fail-load', fail); };
    const finish = () => { cleanup(); done(); };
    const fail = () => { cleanup(); reject(new Error(`Shell renderer failed to load: ${label}`)); };
    const timer = setTimeout(fail, 8000);
    window.webContents.once('did-finish-load', finish);
    window.webContents.once('did-fail-load', fail);
  });
}
const click = (window: BrowserWindow, selector: string) => execute(window, `document.querySelector(${JSON.stringify(selector)}).click(); true`);
const phase = (window: BrowserWindow, value: string, timeout = 3000) => until(window, `document.querySelector('[data-task-phase]')?.dataset.taskPhase === ${JSON.stringify(value)}`, timeout);
const stages = [
  { id: 'import', panel: '[data-import-state]', actions: '[data-import-state] button', prerequisite: '请先在上方创建或打开工作区' },
  { id: 'recognize', panel: '.recognition-panel', actions: '.recognition-panel button, [data-case-recognition] button', prerequisite: '请先创建或打开工作区' },
  { id: 'review', panel: '[data-panel="review"]', actions: '[data-panel="review"] button, [data-manual-workbench] button, [data-region-plan] button', prerequisite: '请先打开案件' },
  { id: 'publish', panel: '[data-release-panel]', actions: '.release-tab-panel button, .export-heading button, .export-controls button', prerequisite: '请先创建或打开工作区' },
  { id: 'restore', panel: '[data-artifact-restore]', actions: '[data-restore-input], [data-action="restore-text"]', prerequisite: '请先打开这份产物对应的案件' },
] as const;
type StageId = typeof stages[number]['id'];
const route = (window: BrowserWindow, id: StageId) => until(window, `
  document.querySelector('main[data-stage]')?.dataset.stage === ${JSON.stringify(id)} &&
  document.querySelector('.workflow-rail [aria-current="step"]')?.getAttribute('href') === '#${id}' &&
  !!document.querySelector(${JSON.stringify(stages.find(stage => stage.id === id)?.panel)})`);
async function paint(window: BrowserWindow): Promise<void> {
  await execute(window, 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
}

async function run(): Promise<void> {
  await mkdir(artifacts, { recursive: true });
  let behavior: 'normal' | 'slow' | 'invalid' | 'throw' = 'normal';
  let calls = 0;
  let aborted = 0;
  let active = 0;
  const provider: StatusHandler = async (context) => {
    calls++; active++;
    try {
      if (behavior === 'throw') throw new Error('SYNTHETIC_PRIVATE_PATH');
      if (behavior === 'invalid') return { secret: 'SYNTHETIC_PRIVATE_PATH' };
      if (behavior === 'slow') {
        context.signal.addEventListener('abort', () => { aborted++; }, { once: true });
        await delay(10_000, undefined, { signal: context.signal });
      }
      return applicationStatus(context);
    } finally { active--; }
  };
  const windows: BrowserWindow[] = [];
  const makeWindow = (renderer = 'index.html') => {
    const window = createMainWindow({ preloadPath: join(__dirname, '../preload/index.js'),
      rendererPath: join(__dirname, '../renderer', renderer), statusProvider: provider,
      show: false, width: 1366, height: 768, useContentSize: true });
    windows.push(window);
    return window;
  };
  const checks: Record<string, boolean> = {};
  const screenshots: Array<{ file: string; width: number; height: number; bytes: number; sha256: string }> = [];
  async function capture(window: BrowserWindow, file: string, width: number, height: number) {
    await paint(window);
    assert.equal(await execute(window, 'document.documentElement.scrollWidth > innerWidth'), false, `${file}: horizontal overflow`);
    const image = await window.webContents.capturePage();
    assert.deepEqual(image.getSize(), { width, height });
    const png = image.toPNG();
    await writeFile(join(artifacts, file), png);
    screenshots.push({ file, width, height, bytes: png.length, sha256: createHash('sha256').update(png).digest('hex') });
  }
  const window = makeWindow();
  let rendererErrors = 0;
  window.webContents.on('console-message', (details) => { if (details.level === 'error') rendererErrors++; });
  try {
    await loaded(window);
    await phase(window, 'idle');
    assert.equal(window.getTitle(), '材料脱敏助手');
    assert.equal(await execute(window, 'document.querySelector(".brand-lockup strong")?.textContent'), '材料脱敏助手');
    const brandLogo = await readFile(join(root, 'desktop/assets/brand-logo.svg'), 'utf8');
    assert.equal(await execute(window, `
      document.querySelector('.brand-mark > svg')?.isEqualNode(
        new DOMParser().parseFromString(${JSON.stringify(brandLogo)}, 'text/html').body.firstElementChild)
    `), true, 'sidebar renders the canonical brand SVG inline');
    assert.equal(calls, 0, 'no hidden status request on mount');
    window.webContents.focus();
    const key = async (keyCode: string) => {
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode });
      if (keyCode === 'Enter') window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode });
      await paint(window);
    };
    await key('Tab');
    assert.equal(await execute(window, `document.activeElement?.classList.contains('skip-link') && document.activeElement.matches(':focus-visible')`), true);
    await key('Enter');
    assert.equal(await execute(window, `document.activeElement?.id === 'workspace-main' && location.hash === ''`), true);
    const reload = loaded(window); window.reload(); await reload; await phase(window, 'idle');
    window.webContents.focus();
    for (let tabs = 0; tabs < 10 && !(await execute(window, `document.activeElement?.matches('.workflow-rail a[href="#recognize"]')`)); tabs++) await key('Tab');
    assert.equal(await execute(window, `document.activeElement?.matches('.workflow-rail a[href="#recognize"]')`), true);
    await key('Enter');
    await route(window, 'recognize');
    // The stage DOM commits before App's focus effect. Observe that effect
    // within the existing bounded wait rather than racing it from Main.
    try { await until(window, `document.activeElement?.tagName === 'H1'`); }
    catch (cause) {
      const state = await execute(window, `({ hash: location.hash,
        active: document.activeElement?.outerHTML?.slice(0, 300) ?? null,
        heading: document.querySelector('h1')?.outerHTML?.slice(0, 300) ?? null,
        stage: document.querySelector('[data-stage]')?.getAttribute('data-stage') ?? null })`);
      throw new Error(`Heading focus after keyboard navigation: ${JSON.stringify(state)}`, { cause });
    }
    assert.equal(await execute(window, `document.activeElement?.tagName === 'H1'`), true);
    checks.keyboardSkipAndNavigation = true;

    assert.deepEqual(await execute(window, `[...document.querySelectorAll('.workflow-rail nav a')].map(link => link.hash.slice(1))`),
      stages.map(stage => stage.id));
    for (const { id, panel, actions, prerequisite } of stages) {
      await click(window, `.workflow-rail a[href="#${id}"]`);
      await route(window, id);
      assert.equal(await execute(window, `document.querySelectorAll('.workflow-rail [aria-current="step"]').length`), 1);
      assert.ok(await execute(window, `document.querySelector(${JSON.stringify(panel)}).innerText.includes(${JSON.stringify(prerequisite)})`), `${id}: missing prerequisite`);
      const locked = await execute(window, `[...document.querySelectorAll(${JSON.stringify(actions)})].map(action => action.disabled)`);
      if (id !== 'review') assert.ok(locked.length, `${id}: missing action`);
      assert.ok(locked.every((disabled: boolean) => disabled), `${id}: an action was enabled with no open case`);
    }
    assert.equal(await execute(window, `!!document.querySelector('[data-release-panel], [data-action="next-stage"]')`), false);
    await click(window, '[data-action="restore-file-mode"]');
    await until(window, `document.querySelector('[data-action="restore-file"]')?.disabled === true`);
    await click(window, '[data-action="restore-text-mode"]');
    await until(window, `document.querySelector('[data-restore-input]')?.disabled === true`);
    await capture(window, 'restore-1366x768.png', 1366, 768);
    await click(window, '[data-action="previous-stage"]'); await route(window, 'publish');
    assert.equal(await execute(window, `!!document.querySelector('[data-artifact-restore]')`), false);
    await click(window, '[data-action="next-stage"]'); await route(window, 'restore');
    await click(window, '[data-action="previous-stage"]'); await route(window, 'publish');
    checks.fiveStagesAndPrerequisites = true;
    await click(window, '[data-action="previous-stage"]'); await route(window, 'review');
    await execute(window, 'history.back(); true'); await route(window, 'publish');
    await execute(window, 'history.forward(); true'); await route(window, 'review');
    const reloadReview = loaded(window); window.reload(); await reloadReview; await route(window, 'review');
    await phase(window, 'idle');
    checks.historyAndReload = true;
    await execute(window, `location.hash = '#not-a-route'; true`); await route(window, 'import');
    assert.equal(await execute(window, `document.body.innerText.includes('not-a-route')`), false);
    checks.unknownRouteSafe = true;
    await click(window, 'nav a[href="#import"]');
    await execute(window, 'document.activeElement?.blur(); true');
    await capture(window, 'workbench-1366x768.png', 1366, 768);

    await click(window, '[data-status-tools] > summary');
    await click(window, '[data-action="check-status"]'); await phase(window, 'succeeded');
    assert.equal(calls, 1);
    assert.equal(await execute(window, `document.querySelector('[data-task-phase]').innerText.includes('桌面 IPC 连接正常；未执行材料处理。')`), true);
    checks.realStatusSuccess = true;
    behavior = 'slow';
    await click(window, '[data-action="check-status"]'); await phase(window, 'running');
    await click(window, '[data-action="next-stage"]'); await route(window, 'recognize');
    await click(window, '[data-action="next-stage"]'); await route(window, 'review');
    await phase(window, 'running');
    checks.runningPersistsAcrossNavigation = true;
    await capture(window, 'task-running-1366x768.png', 1366, 768);
    await click(window, '[data-action="cancel-check"]'); await phase(window, 'cancelled');
    await delay(50);
    assert.equal(aborted, 1); assert.equal(active, 0);
    checks.cancelReachesMain = true;

    const timeoutStarted = Date.now();
    await click(window, '[data-action="check-status"]'); await phase(window, 'timed-out', 6500);
    assert.ok(Date.now() - timeoutStarted >= 4500);
    await delay(50);
    assert.equal(aborted, 2); assert.equal(active, 0);
    checks.timeoutReachesMain = true;
    await until(window, `document.activeElement?.getAttribute('role') === 'alert'`);
    await click(window, '.error-notice summary');
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), 'TIMEOUT');
    await capture(window, 'error-1366x768.png', 1366, 768);
    window.setContentSize(960, 640); await paint(window);
    await execute(window, `document.querySelector('.error-notice').scrollIntoView({block:'center'}); true`);
    await capture(window, 'error-960x640.png', 960, 640);
    assert.equal(await execute(window, `(() => { const r = document.querySelector('[data-action="retry"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), true);

    // Reach retry with actual keyboard navigation, then keep keyboard control of cancellation.
    for (let tabs = 0; tabs < 8 && !(await execute(window, `document.activeElement?.dataset.action === 'retry'`)); tabs++) await key('Tab');
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), 'retry');
    await key('Enter'); await phase(window, 'running');
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), 'cancel-check', 'retry must transfer focus to cancel');
    await key('Enter'); await phase(window, 'cancelled');
    await delay(50);
    assert.equal(aborted, 3); assert.equal(active, 0);
    behavior = 'normal';
    await click(window, '[data-action="check-status"]'); await phase(window, 'succeeded');
    assert.equal(await execute(window, `document.querySelector('[role="alert"]') === null`), true);
    behavior = 'invalid';
    await click(window, '[data-action="check-status"]'); await phase(window, 'failed');
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), 'INVALID_RESPONSE');
    await click(window, '[data-action="dismiss-error"]');
    await until(window, `document.querySelector('[role="alert"]') === null`);
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), 'check-status');
    checks.dismissRestoresFocus = true;
    behavior = 'throw';
    await click(window, '[data-action="check-status"]'); await phase(window, 'failed');
    await until(window, `document.querySelector('.error-notice code')?.textContent === 'INTERNAL_ERROR'`);
    assert.doesNotMatch(await execute(window, 'document.body.innerText'), /SYNTHETIC_PRIVATE_PATH|stack/);
    behavior = 'normal';
    await click(window, '[data-action="retry"]'); await phase(window, 'succeeded');
    checks.safeErrorAndRetry = true;

    await execute(window, `Object.defineProperty(navigator, 'onLine', {value:false, configurable:true}); dispatchEvent(new Event('offline')); true`);
    await until(window, `document.querySelector('[data-network]')?.dataset.network === 'offline'`);
    await click(window, '[data-action="check-status"]'); await phase(window, 'succeeded');
    await click(window, 'nav a[href="#publish"]'); await route(window, 'publish');
    assert.equal(await execute(window, `document.querySelector('[data-network]').innerText.includes('离线工作模式') && document.querySelector('[data-network]').title.includes('系统网络已断开')`), true);
    await execute(window, `Object.defineProperty(navigator, 'onLine', {value:true, configurable:true}); dispatchEvent(new Event('online')); true`);
    await until(window, `document.querySelector('[data-network]')?.dataset.network === 'online'`);
    await execute(window, `delete navigator.onLine; dispatchEvent(new Event('online')); true`);
    checks.offlineSignalAndLocalOperation = true;
    window.setContentSize(1920, 1080); await paint(window);
    await execute(window, 'scrollTo(0,0); document.activeElement?.blur(); true');
    await capture(window, 'publish-1920x1080.png', 1920, 1080);
    checks.responsiveWindows = true;

    // Remove only this acceptance window's request handler to exercise actual transport rejection.
    window.webContents.ipc.removeHandler(IPC_CHANNELS.request);
    await click(window, '[data-action="check-status"]'); await phase(window, 'failed');
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), 'TRANSPORT_ERROR');
    checks.transportError = true;
    assert.equal(rendererErrors, 0);
    checks.noUnexpectedRendererErrors = true;

    const boundary = makeWindow('error-boundary-acceptance.html');
    let boundaryLeaked = false;
    boundary.webContents.on('console-message', (details) => { if (details.message.includes('SYNTHETIC_PRIVATE_PATH')) boundaryLeaked = true; });
    await loaded(boundary, 'boundary fixture'); await until(boundary, `!!document.querySelector('[data-action="crash"]')`);
    await click(boundary, '[data-action="crash"]');
    await until(boundary, `document.activeElement?.getAttribute('role') === 'alert'`);
    assert.doesNotMatch(await execute(boundary, 'document.body.innerText'), /SYNTHETIC_PRIVATE_PATH|stack/);
    await capture(boundary, 'render-error-1366x768.png', 1366, 768);
    let navigationAttempted = false;
    boundary.webContents.once('will-frame-navigate', () => { navigationAttempted = true; });
    await click(boundary, '[data-action="retry"]');
    await until(boundary, `!!document.querySelector('[data-action="crash"]') && !document.querySelector('[role="alert"]')`);
    assert.equal(navigationAttempted, false, 'recovery must not require navigation permission');
    assert.equal(boundaryLeaked, false, 'render exception must not leak through console');
    checks.renderBoundaryAndRecovery = true;

    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, createHash('sha256').update((await readFile(join(root, file), 'utf8')).replace(/\r\n/g, '\n')).digest('hex')])));
    const evidence = { schemaVersion: 1, task: 'T01.4', status: 'passed', capturedAt: new Date().toISOString(),
      runtime: { electron: process.versions.electron, node: process.versions.node, platform: process.platform, arch: process.arch },
      checks, sourceSha256, screenshots,
      networkTest: 'Renderer navigator.onLine and online/offline events simulated; no OS disconnection or Internet probe.',
      renderBoundaryTest: 'Separate acceptance renderer imports the production ErrorBoundary; no product debug hooks.',
    };
    await writeFile(join(artifacts, 'shell-acceptance.json.tmp'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    await rename(join(artifacts, 'shell-acceptance.json.tmp'), join(artifacts, 'shell-acceptance.json'));
    console.log(JSON.stringify(evidence));
  } finally {
    for (const item of windows) if (!item.isDestroyed()) item.destroy();
  }
}
app.whenReady().then(run).then(() => app.exit(0)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : String(error)); app.exit(1);
});
