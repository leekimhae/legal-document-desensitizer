import { a as acceptanceGenerationPath } from "./chunks/acceptance-generation-L98r6wVS.js";
import { app } from "electron";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, writeFile, readFile, rm } from "node:fs/promises";
import { resolve, join, relative, isAbsolute } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { W as WorkspaceStore, u as uuidSchema, X as internalDirectories, c as createMainWindow, m as createWorkspaceController } from "./chunks/window-ktWJl__-.js";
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
  "desktop/electron/workspace/atomic-file.ts",
  "desktop/electron/workspace/layout.ts",
  "desktop/electron/workspace/workspace-store.ts",
  "desktop/electron/workspace/workspace-controller.ts",
  "desktop/electron/workspace/register.ts",
  "desktop/shared/workspace-contract.ts",
  "desktop/shared/workspace-client.ts",
  "desktop/renderer/src/WorkspacePanel.tsx",
  "desktop/renderer/src/App.tsx",
  "desktop/renderer/src/styles.css",
  "desktop/electron/window.ts",
  "desktop/electron/preload.ts",
  "desktop/electron/workspace-acceptance.ts",
  "desktop/electron.vite.config.ts",
  "tools/acceptance/run-workspace-window.mjs",
  "tools/acceptance/workspace-index.js",
  "desktop/electron/workspace/v2-workspace.ts",
  "desktop/shared/activation-contract.ts",
  "desktop/shared/ipc-contract.ts",
  "desktop/electron/acceptance-generation.ts",
  "contracts/acceptance/current-generation.json"
];
const execute = (window, code) => window.webContents.executeJavaScript(code, true);
async function until(window, code) {
  const deadline = Date.now() + 6e3;
  while (Date.now() < deadline) {
    if (await execute(window, code)) return;
    await setTimeout$1(20);
  }
  throw new Error(`Workspace acceptance condition failed: ${code}`);
}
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
async function workspaceDisclosure(window) {
  return execute(window, `(() => {
    const tools=document.querySelector('.workspace-tools'), panel=tools?.querySelector('[data-workspace-state]');
    const summary=panel?.querySelector('.workspace-summary'), rect=panel?.getBoundingClientRect();
    return {open:tools?.open, state:panel?.dataset.workspaceState, panelVisible:!!rect && rect.width>0 && rect.height>0,
      panelRect:rect?{x:rect.x,y:rect.y,width:rect.width,height:rect.height}:null,
      summaryRect:summary?{width:summary.getBoundingClientRect().width,height:summary.getBoundingClientRect().height}:null,
      innerText:summary?.innerText?.slice(0,800)??null, textContent:summary?.textContent?.slice(0,800)??null,
      heading:tools?.querySelector('summary')?.innerText?.slice(0,200)??null};
  })()`);
}
async function ensureWorkspaceToolsVisible(window) {
  await until(window, `!!document.querySelector('.workspace-tools > summary')`);
  if (!await execute(window, `document.querySelector('.workspace-tools')?.open === true`)) {
    await clickVisible(window, ".workspace-tools > summary");
  }
  await until(window, `document.querySelector('.workspace-tools')?.open === true`);
  await paint(window);
  const state = await workspaceDisclosure(window);
  assert.equal(state.open, true, JSON.stringify(state));
  assert.equal(state.panelVisible, true, JSON.stringify(state));
}
async function run() {
  const generationRepoRoot = process.env.CASE_REDACTOR_ACCEPTANCE_ROOT;
  if (!generationRepoRoot || resolve(generationRepoRoot) !== root) throw new Error("Acceptance generation source root mismatch");
  artifacts = await acceptanceGenerationPath({ repoRoot: generationRepoRoot, logical: "artifacts/T02.1", mode: "write" });
  await mkdir(artifacts, { recursive: true });
  const temporary = await mkdtemp(join(root, ".t02.1-smoke-"));
  const child = relative(root, resolve(temporary));
  assert.ok(!isAbsolute(child) && /^\.t02\.1-smoke-[a-zA-Z0-9]+$/.test(child));
  const internal = join(temporary, "合成内部");
  const parent = join(temporary, "合成发布");
  await mkdir(internal);
  await mkdir(parent);
  const store = new WorkspaceStore(internal, "0.1.0");
  let selection;
  const windows = [];
  const makeWindow = () => {
    const window = createMainWindow({
      preloadPath: join(__dirname, "../preload/index.js"),
      rendererPath: join(__dirname, "../renderer/index.html"),
      show: false,
      width: 1366,
      height: 768,
      useContentSize: true,
      workspaceStore: store,
      workspaceController: createWorkspaceController(store, async () => selection)
    });
    windows.push(window);
    return window;
  };
  const ready = async (window) => {
    await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(Error("renderer load timeout")), 8e3);
      window.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        done();
      });
      window.webContents.once("did-fail-load", () => {
        clearTimeout(timer);
        fail(Error("renderer load failed"));
      });
    });
    await until(window, `!!document.querySelector('[data-workspace-state]') && document.querySelector('[data-workspace-state]').dataset.workspaceState !== 'busy'`);
  };
  const click = async (window, action) => {
    await ensureWorkspaceToolsVisible(window);
    await until(window, `!document.querySelector('[data-action="${action}"]').disabled`);
    await clickVisible(window, `[data-action="${action}"]`);
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState !== 'busy'`);
  };
  const checks = {};
  const screenshots = [];
  const capture = async (window, file, width, height) => {
    window.setContentSize(width, height);
    await execute(window, "scrollTo(0,0); new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
    assert.equal(await execute(window, "document.documentElement.scrollWidth > innerWidth"), false);
    const image = await window.webContents.capturePage();
    assert.deepEqual(image.getSize(), { width, height });
    const png = image.toPNG();
    await writeFile(join(artifacts, file), png);
    screenshots.push({ file, width, height, sha256: createHash("sha256").update(png).digest("hex") });
  };
  try {
    const window = makeWindow();
    await ready(window);
    await ensureWorkspaceToolsVisible(window);
    await execute(window, `const input = document.querySelector('#case-label'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '合成案件 A'); input.dispatchEvent(new Event('input', { bubbles: true })); true`);
    await until(window, `!document.querySelector('[data-action="create-workspace"]').disabled`);
    await click(window, "create-workspace");
    assert.deepEqual(await readdir(internal), []);
    checks.cancelCreatesNothing = true;
    selection = parent;
    await click(window, "create-workspace");
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState === 'ready'`);
    await until(window, `document.querySelector('[data-import-state]')?.dataset.importState === 'ready'`);
    const ids = (await readdir(internal)).filter((name) => uuidSchema.safeParse(name).success);
    assert.equal(ids.length, 1);
    const [id] = ids;
    const summary = await store.open(id);
    assert.equal(summary.caseLabel, "合成案件 A");
    assert.equal(summary.storageFormat, "activation-v2");
    assert.deepEqual((await readdir(join(internal, id))).sort(), [...internalDirectories, "storage-format.v2.json"].sort());
    assert.deepEqual((await readdir(join(parent, "02_Agent脱敏材料"))).sort(), ["activation-v2", "publication-format.v2.json", "versions"]);
    checks.createWritesRealTrees = true;
    assert.equal(await execute(window, `Object.keys(window.caseWorkspace).join(',') === 'request' && typeof require === 'undefined' && typeof process === 'undefined'`), true);
    const denied = await execute(window, `window.caseWorkspace.request({protocolVersion:1, requestId:crypto.randomUUID(), action:'create', caseLabel:'B', path:'PRIVATE_PATH'})`);
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, "INVALID_REQUEST");
    checks.narrowBridge = true;
    await ensureWorkspaceToolsVisible(window);
    assert.doesNotMatch(await execute(window, "document.body.innerText"), /合成内部|PRIVATE_PATH|publishRoot/);
    await until(window, `!document.querySelector('[data-action="select-files"]').disabled`);
    try {
      assert.equal(await execute(window, `document.querySelector('.workspace-summary')?.innerText.includes('发布状态：请在“发布给 Agent”查看')`), true);
      assert.equal(await execute(window, `document.body.innerText.includes('工作区已创建')`), true);
      assert.equal(await execute(window, `document.querySelector('.workspace-summary')?.innerText.includes('尚未发布')`), false);
    } catch (cause) {
      throw new Error(`Workspace summary visibility: ${JSON.stringify(await workspaceDisclosure(window))}`, { cause });
    }
    checks.honestBoundaryAndNoInternalPaths = true;
    await capture(window, "workspace-1366x768.png", 1366, 768);
    await execute(window, `location.hash = 'review'; true`);
    await until(window, `!!document.querySelector('[data-panel="review"]') && document.querySelector('nav a[aria-current="step"]')?.getAttribute('href') === '#review'`);
    assert.equal(await execute(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), "ready");
    const loaded = ready(window);
    window.webContents.reload();
    await loaded;
    await until(window, `document.querySelector('[data-workspace-state]').dataset.workspaceState === 'ready'`);
    checks.navigationAndReload = true;
    await click(window, "create-workspace");
    await until(window, `document.querySelector('[data-workspace-error]')?.textContent.includes('WORKSPACE_COLLISION')`);
    assert.deepEqual((await readdir(internal)).filter((name) => uuidSchema.safeParse(name).success), [id]);
    checks.collisionPreservesCase = true;
    await capture(window, "collision-960x640.png", 960, 640);
    window.destroy();
    selection = join(internal, id);
    const reopened = makeWindow();
    await ready(reopened);
    await click(reopened, "open-workspace");
    assert.equal(await execute(reopened, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), "ready");
    checks.reopenFromNewWindow = true;
    await capture(reopened, "workspace-1920x1080.png", 1920, 1080);
    await writeFile(join(internal, id, "00_任务配置/current.json"), "{bad json");
    await click(reopened, "open-workspace");
    await until(reopened, `!!document.querySelector('[data-workspace-error]')`);
    assert.doesNotMatch(await execute(reopened, "document.body.innerText"), /合成内部|stack|bad json/);
    selection = void 0;
    await click(reopened, "open-workspace");
    assert.equal(await execute(reopened, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), "empty");
    checks.corruptionFailsSafely = true;
    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, createHash("sha256").update(file === "contracts/acceptance/current-generation.json" ? await readFile(join(root, file)) : (await readFile(join(root, file), "utf8")).replace(/\r\n/g, "\n")).digest("hex")])));
    await writeFile(join(artifacts, "workspace-acceptance.json"), JSON.stringify({
      schemaVersion: 1,
      task: "T02.1",
      status: "passed",
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      runtime: { electron: process.versions.electron, platform: process.platform },
      storageFormat: summary.storageFormat,
      checks,
      sourceSha256,
      screenshots,
      pickerBoundary: "Native folder picker selection substituted with synthetic paths; production renderer, preload, IPC, controller and filesystem store run unchanged."
    }, null, 2) + "\n");
    console.log(JSON.stringify({ task: "T02.1", status: "passed", checks }));
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    await rm(temporary, { recursive: true, force: true });
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
