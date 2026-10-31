import { a as acceptanceGenerationPath } from "./chunks/acceptance-generation-L98r6wVS.js";
import { app } from "electron";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { V as IPC_CHANNELS, c as createMainWindow, y as applicationStatus } from "./chunks/window-ktWJl__-.js";
import "node:fs";
import "node:url";
import "zod";
import "node:child_process";
import "node:util";
import "node:events";
import "node:perf_hooks";
import __cjs_mod__ from "node:module";
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;
const require2 = __cjs_mod__.createRequire(import.meta.url);
const root = resolve(__dirname, "../..");
let artifacts;
const sources = [
  "desktop/renderer/src/App.tsx",
  "desktop/renderer/src/main.tsx",
  "desktop/renderer/src/styles.css",
  "desktop/renderer/src/shell-model.ts",
  "desktop/renderer/src/status-task.ts",
  "desktop/renderer/src/StatusPanel.tsx",
  "desktop/renderer/src/ErrorNotice.tsx",
  "desktop/renderer/src/ipc.ts",
  "desktop/shared/ipc-client.ts",
  "desktop/shared/ipc-contract.ts",
  "desktop/electron/window.ts",
  "desktop/electron/shell-acceptance.ts",
  "desktop/renderer/src/acceptance/error-boundary.tsx",
  "desktop/renderer/error-boundary-acceptance.html",
  "desktop/electron.vite.config.ts",
  "tools/acceptance/run-shell-window.mjs",
  "tools/acceptance/shell-index.js",
  "package.json",
  "pnpm-lock.yaml",
  "desktop/electron/acceptance-generation.ts",
  "contracts/acceptance/current-generation.json"
];
const execute = (window, script) => window.webContents.executeJavaScript(script, true);
async function until(window, condition, timeout = 3e3) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await execute(window, condition)) return;
    await setTimeout$1(20);
  }
  throw new Error(`Shell condition timed out: ${condition}`);
}
async function loaded(window, label = "workbench") {
  await new Promise((done, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      window.webContents.off("did-finish-load", finish);
      window.webContents.off("did-fail-load", fail);
    };
    const finish = () => {
      cleanup();
      done();
    };
    const fail = () => {
      cleanup();
      reject(new Error(`Shell renderer failed to load: ${label}`));
    };
    const timer = setTimeout(fail, 8e3);
    window.webContents.once("did-finish-load", finish);
    window.webContents.once("did-fail-load", fail);
  });
}
const click = (window, selector) => execute(window, `document.querySelector(${JSON.stringify(selector)}).click(); true`);
const phase = (window, value, timeout = 3e3) => until(window, `document.querySelector('[data-task-phase]')?.dataset.taskPhase === ${JSON.stringify(value)}`, timeout);
const route = (window, id) => until(window, id === "review" ? `!!document.querySelector('[data-panel="review"]') && document.querySelector('nav a[aria-current="step"]')?.getAttribute('href') === '#review'` : id === "publish" ? `!!document.querySelector('[data-release-panel]') && document.querySelector('nav a[aria-current="step"]')?.getAttribute('href') === '#publish'` : `document.querySelector('[data-stage]')?.dataset.stage === ${JSON.stringify(id)}`);
async function paint(window) {
  await execute(window, "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
}
async function clickVisible(window, selector) {
  await execute(window, `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center'}); true`);
  await paint(window);
  const point = await execute(window, `(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return {visible:false, reason:'missing'};
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
    const hit = document.elementFromPoint(x, y);
    return {visible:rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
      && x >= 0 && x < innerWidth && y >= 0 && y < innerHeight && !!hit && element.contains(hit), x, y};
  })()`);
  assert.equal(point.visible, true, `Visible control ${selector}: ${JSON.stringify(point)}`);
  window.webContents.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, x: point.x, y: point.y });
  window.webContents.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, x: point.x, y: point.y });
  await paint(window);
}
async function run() {
  const generationRepoRoot = process.env.CASE_REDACTOR_ACCEPTANCE_ROOT;
  if (!generationRepoRoot || resolve(generationRepoRoot) !== root) throw new Error("Acceptance generation source root mismatch");
  artifacts = await acceptanceGenerationPath({ repoRoot: generationRepoRoot, logical: "artifacts/T01.4", mode: "write" });
  await mkdir(artifacts, { recursive: true });
  let behavior = "normal";
  let calls = 0;
  let aborted = 0;
  let active = 0;
  const provider = async (context) => {
    calls++;
    active++;
    try {
      if (behavior === "throw") throw new Error("SYNTHETIC_PRIVATE_PATH");
      if (behavior === "invalid") return { secret: "SYNTHETIC_PRIVATE_PATH" };
      if (behavior === "slow") {
        context.signal.addEventListener("abort", () => {
          aborted++;
        }, { once: true });
        await setTimeout$1(1e4, void 0, { signal: context.signal });
      }
      return applicationStatus(context);
    } finally {
      active--;
    }
  };
  const windows = [];
  const makeWindow = (renderer = "index.html") => {
    const window2 = createMainWindow({
      preloadPath: join(__dirname, "../preload/index.js"),
      rendererPath: join(__dirname, "../renderer", renderer),
      statusProvider: provider,
      show: false,
      width: 1366,
      height: 768,
      useContentSize: true
    });
    windows.push(window2);
    return window2;
  };
  const checks = {};
  const screenshots = [];
  async function capture(window2, file, width, height) {
    await paint(window2);
    assert.equal(await execute(window2, "document.documentElement.scrollWidth > innerWidth"), false, `${file}: horizontal overflow`);
    const image = await window2.webContents.capturePage();
    assert.deepEqual(image.getSize(), { width, height });
    const png = image.toPNG();
    await writeFile(join(artifacts, file), png);
    screenshots.push({ file, width, height, bytes: png.length, sha256: createHash("sha256").update(png).digest("hex") });
  }
  const window = makeWindow();
  let rendererErrors = 0;
  window.webContents.on("console-message", (details) => {
    if (details.level === "error") rendererErrors++;
  });
  try {
    await loaded(window);
    await phase(window, "idle");
    assert.equal(calls, 0, "no hidden status request on mount");
    window.webContents.focus();
    const key = async (keyCode) => {
      window.webContents.sendInputEvent({ type: "keyDown", keyCode });
      if (keyCode === "Enter") window.webContents.sendInputEvent({ type: "char", keyCode: "\r" });
      window.webContents.sendInputEvent({ type: "keyUp", keyCode });
      await paint(window);
    };
    await key("Tab");
    assert.equal(await execute(window, `document.activeElement?.classList.contains('skip-link') && document.activeElement.matches(':focus-visible')`), true);
    await key("Enter");
    assert.equal(await execute(window, `document.activeElement?.id === 'workspace-main' && location.hash === ''`), true);
    const reload = loaded(window);
    window.reload();
    await reload;
    await phase(window, "idle");
    window.webContents.focus();
    await key("Tab");
    await key("Tab");
    await key("Tab");
    await key("Enter");
    await route(window, "recognize");
    try {
      await until(window, `document.activeElement?.tagName === 'H1'`);
    } catch (cause) {
      const state = await execute(window, `({ hash: location.hash,
        active: document.activeElement?.outerHTML?.slice(0, 300) ?? null,
        heading: document.querySelector('h1')?.outerHTML?.slice(0, 300) ?? null,
        stage: document.querySelector('[data-stage]')?.getAttribute('data-stage') ?? null })`);
      throw new Error(`Heading focus after keyboard navigation: ${JSON.stringify(state)}`, { cause });
    }
    assert.equal(await execute(window, `document.activeElement?.tagName === 'H1'`), true);
    checks.keyboardSkipAndNavigation = true;
    const prerequisites = {
      import: "请先创建或打开工作区",
      recognize: "请先创建或打开工作区",
      review: "尚未打开案件，本页没有可读取的内容",
      publish: "请先创建或打开工作区"
    };
    for (const id of ["import", "recognize", "review", "publish"]) {
      await click(window, `nav a[href="#${id}"]`);
      await route(window, id);
      const stage = await execute(window, `(() => {
        const current = document.querySelectorAll('nav a[aria-current="step"]');
        if (current.length !== 1 || current[0].getAttribute('href') !== '#${id}') return 'navigation';
        const card = document.querySelector('${id}' === 'review' ? '[data-panel="review"]'
          : '${id}' === 'publish' ? '[data-release-panel]' : '[data-stage="${id}"]');
        if (!card) return 'stage-card';
        const actions = '${id}' === 'review'
          ? document.querySelectorAll('[data-panel="review"] button, [data-manual-workbench] button, [data-region-plan] button')
          : '${id}' === 'publish' ? card.querySelectorAll('.release-tab-panel button')
          : card.querySelectorAll('button');
        if ([...actions].some((button) => !button.disabled)) return 'unlocked-action';
        const tagged = document.querySelector('#stage-prerequisite');
        const statement = ['recognize', 'review', 'publish'].includes('${id}') ? card.textContent ?? '' : tagged?.textContent ?? '';
        return statement.includes('${prerequisites[id]}') ? 'ok' : 'prerequisite';
      })()`);
      assert.equal(stage, "ok", `stage ${id} must be current, state its unmet prerequisite and expose no unlocked action`);
    }
    checks.fourStagesAndPrerequisites = true;
    await click(window, '[data-action="previous-stage"]');
    await route(window, "review");
    await execute(window, "history.back(); true");
    await route(window, "publish");
    await execute(window, "history.forward(); true");
    await route(window, "review");
    const reloadReview = loaded(window);
    window.reload();
    await reloadReview;
    await route(window, "review");
    await phase(window, "idle");
    checks.historyAndReload = true;
    await execute(window, `location.hash = '#not-a-route'; true`);
    await route(window, "import");
    assert.equal(await execute(window, `document.body.innerText.includes('not-a-route')`), false);
    checks.unknownRouteSafe = true;
    await click(window, 'nav a[href="#import"]');
    await execute(window, "document.activeElement?.blur(); true");
    await capture(window, "workbench-1366x768.png", 1366, 768);
    if (!await execute(window, `document.querySelector('[data-status-tools]')?.open === true`)) {
      await clickVisible(window, "[data-status-tools] summary");
    }
    await until(window, `document.querySelector('[data-status-tools]')?.open === true`);
    await clickVisible(window, '[data-action="check-status"]');
    await phase(window, "succeeded");
    assert.equal(calls, 1);
    const statusReading = await execute(window, `(() => {
      const tools = document.querySelector('[data-status-tools]'), runtime = tools?.querySelector('[data-core-state]');
      const rect = runtime?.getBoundingClientRect();
      return {open:tools?.open, phase:tools?.querySelector('[data-task-phase]')?.dataset.taskPhase,
        summary:tools?.querySelector('summary')?.innerText, core:runtime?.getAttribute('data-core-state'),
        runtime:runtime?.innerText, visibleRuntime:!!rect && rect.width > 0 && rect.height > 0
          && rect.top >= 0 && rect.bottom <= innerHeight,
        description:tools?.querySelector('.task-copy > p')?.innerText};
    })()`);
    assert.equal(statusReading.open, true, JSON.stringify(statusReading));
    assert.equal(statusReading.core, "not-connected", JSON.stringify(statusReading));
    assert.equal(statusReading.visibleRuntime, true, JSON.stringify(statusReading));
    assert.equal(await execute(window, `document.body.innerText.includes('桌面 IPC 连接正常') && document.body.innerText.includes('核心运行时：尚未连接')`), true, JSON.stringify(statusReading));
    checks.realStatusSuccess = true;
    behavior = "slow";
    await click(window, '[data-action="check-status"]');
    await phase(window, "running");
    await click(window, '[data-action="next-stage"]');
    await route(window, "recognize");
    await click(window, '[data-action="next-stage"]');
    await route(window, "review");
    await phase(window, "running");
    checks.runningPersistsAcrossNavigation = true;
    await capture(window, "task-running-1366x768.png", 1366, 768);
    await click(window, '[data-action="cancel-check"]');
    await phase(window, "cancelled");
    await setTimeout$1(50);
    assert.equal(aborted, 1);
    assert.equal(active, 0);
    checks.cancelReachesMain = true;
    const timeoutStarted = Date.now();
    await click(window, '[data-action="check-status"]');
    await phase(window, "timed-out", 6500);
    assert.ok(Date.now() - timeoutStarted >= 4500);
    await setTimeout$1(50);
    assert.equal(aborted, 2);
    assert.equal(active, 0);
    checks.timeoutReachesMain = true;
    await until(window, `document.activeElement?.getAttribute('role') === 'alert'`);
    await click(window, ".error-notice summary");
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), "TIMEOUT");
    await capture(window, "error-1366x768.png", 1366, 768);
    window.setContentSize(960, 640);
    await paint(window);
    await execute(window, `document.querySelector('.error-notice').scrollIntoView({block:'center'}); true`);
    await capture(window, "error-960x640.png", 960, 640);
    assert.equal(await execute(window, `(() => { const r = document.querySelector('[data-action="retry"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), true);
    for (let tabs = 0; tabs < 8 && !await execute(window, `document.activeElement?.dataset.action === 'retry'`); tabs++) await key("Tab");
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), "retry");
    await key("Enter");
    await phase(window, "running");
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), "cancel-check", "retry must transfer focus to cancel");
    await key("Enter");
    await phase(window, "cancelled");
    await setTimeout$1(50);
    assert.equal(aborted, 3);
    assert.equal(active, 0);
    behavior = "normal";
    await click(window, '[data-action="check-status"]');
    await phase(window, "succeeded");
    assert.equal(await execute(window, `document.querySelector('[role="alert"]') === null`), true);
    behavior = "invalid";
    await click(window, '[data-action="check-status"]');
    await phase(window, "failed");
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), "INVALID_RESPONSE");
    await click(window, '[data-action="dismiss-error"]');
    await until(window, `document.querySelector('[role="alert"]') === null`);
    assert.equal(await execute(window, `document.activeElement?.dataset.action`), "check-status");
    checks.dismissRestoresFocus = true;
    behavior = "throw";
    await click(window, '[data-action="check-status"]');
    await phase(window, "failed");
    await until(window, `document.querySelector('.error-notice code')?.textContent === 'INTERNAL_ERROR'`);
    assert.doesNotMatch(await execute(window, "document.body.innerText"), /SYNTHETIC_PRIVATE_PATH|stack/);
    behavior = "normal";
    await click(window, '[data-action="retry"]');
    await phase(window, "succeeded");
    checks.safeErrorAndRetry = true;
    await execute(window, `Object.defineProperty(navigator, 'onLine', {value:false, configurable:true}); dispatchEvent(new Event('offline')); true`);
    await until(window, `document.querySelector('[data-network]')?.dataset.network === 'offline'`);
    await click(window, '[data-action="check-status"]');
    await phase(window, "succeeded");
    await click(window, 'nav a[href="#publish"]');
    await route(window, "publish");
    assert.equal(await execute(window, `document.body.innerText.includes('离线工作模式') && document.body.innerText.includes('系统网络已断开')`), true);
    await execute(window, `Object.defineProperty(navigator, 'onLine', {value:true, configurable:true}); dispatchEvent(new Event('online')); true`);
    await until(window, `document.querySelector('[data-network]')?.dataset.network === 'online'`);
    await execute(window, `delete navigator.onLine; dispatchEvent(new Event('online')); true`);
    checks.offlineSignalAndLocalOperation = true;
    window.setContentSize(1920, 1080);
    await paint(window);
    await execute(window, "scrollTo(0,0); document.activeElement?.blur(); true");
    await capture(window, "publish-1920x1080.png", 1920, 1080);
    checks.responsiveWindows = true;
    window.webContents.ipc.removeHandler(IPC_CHANNELS.request);
    await click(window, '[data-action="check-status"]');
    await phase(window, "failed");
    assert.equal(await execute(window, `document.querySelector('.error-notice code').textContent`), "TRANSPORT_ERROR");
    checks.transportError = true;
    assert.equal(rendererErrors, 0);
    checks.noUnexpectedRendererErrors = true;
    const boundary = makeWindow("error-boundary-acceptance.html");
    let boundaryLeaked = false;
    boundary.webContents.on("console-message", (details) => {
      if (details.message.includes("SYNTHETIC_PRIVATE_PATH")) boundaryLeaked = true;
    });
    await loaded(boundary, "boundary fixture");
    await until(boundary, `!!document.querySelector('[data-action="crash"]')`);
    await click(boundary, '[data-action="crash"]');
    await until(boundary, `document.activeElement?.getAttribute('role') === 'alert'`);
    assert.doesNotMatch(await execute(boundary, "document.body.innerText"), /SYNTHETIC_PRIVATE_PATH|stack/);
    await capture(boundary, "render-error-1366x768.png", 1366, 768);
    let navigationAttempted = false;
    boundary.webContents.once("will-frame-navigate", () => {
      navigationAttempted = true;
    });
    await click(boundary, '[data-action="retry"]');
    await until(boundary, `!!document.querySelector('[data-action="crash"]') && !document.querySelector('[role="alert"]')`);
    assert.equal(navigationAttempted, false, "recovery must not require navigation permission");
    assert.equal(boundaryLeaked, false, "render exception must not leak through console");
    checks.renderBoundaryAndRecovery = true;
    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, createHash("sha256").update(file === "contracts/acceptance/current-generation.json" ? await readFile(join(root, file)) : (await readFile(join(root, file), "utf8")).replace(/\r\n/g, "\n")).digest("hex")])));
    const evidence = {
      schemaVersion: 1,
      task: "T01.4",
      status: "passed",
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      runtime: { electron: process.versions.electron, node: process.versions.node, platform: process.platform, arch: process.arch },
      checks,
      sourceSha256,
      screenshots,
      networkTest: "Renderer navigator.onLine and online/offline events simulated; no OS disconnection or Internet probe.",
      renderBoundaryTest: "Separate acceptance renderer imports the production ErrorBoundary; no product debug hooks."
    };
    await writeFile(join(artifacts, "shell-acceptance.json.tmp"), `${JSON.stringify(evidence, null, 2)}
`, "utf8");
    await rename(join(artifacts, "shell-acceptance.json.tmp"), join(artifacts, "shell-acceptance.json"));
    console.log(JSON.stringify(evidence));
  } finally {
    for (const item of windows) if (!item.isDestroyed()) item.destroy();
  }
}
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  app.exit(1);
});
