import { a as acceptanceGenerationPath } from "./chunks/acceptance-generation-L98r6wVS.js";
import { app } from "electron";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile, symlink, readdir, readFile, rmdir, chmod, rm } from "node:fs/promises";
import { resolve, join, relative, isAbsolute } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { W as WorkspaceStore, u as uuidSchema, c as createMainWindow, m as createWorkspaceController } from "./chunks/window-ktWJl__-.js";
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
  "desktop/electron/import/source-path.ts",
  "desktop/electron/import/source-copy.ts",
  "desktop/electron/import/file-kind.ts",
  "desktop/electron/import/collect-sources.ts",
  "desktop/electron/import/import-store.ts",
  "desktop/shared/import-contract.ts",
  "desktop/electron/workspace/atomic-file.ts",
  "desktop/electron/workspace/layout.ts",
  "desktop/electron/workspace/workspace-store.ts",
  "desktop/electron/workspace/workspace-controller.ts",
  "desktop/electron/workspace/register.ts",
  "desktop/shared/workspace-contract.ts",
  "desktop/shared/workspace-client.ts",
  "desktop/renderer/src/WorkspacePanel.tsx",
  "desktop/renderer/src/ImportPanel.tsx",
  "desktop/renderer/src/App.tsx",
  "desktop/renderer/src/styles.css",
  "desktop/electron/preload.ts",
  "desktop/electron/window.ts",
  "desktop/electron/import-acceptance.ts",
  "desktop/electron.vite.config.ts",
  "tools/acceptance/run-import-window.mjs",
  "tools/acceptance/import-index.js",
  "contracts/ipc/import-receipt-v1.json",
  "contracts/ipc/workspace-request-v1.json",
  "contracts/ipc/workspace-response-v1.json",
  "desktop/electron/workspace/v2-workspace.ts",
  "desktop/shared/activation-contract.ts",
  "desktop/shared/ipc-contract.ts",
  "desktop/electron/acceptance-generation.ts",
  "contracts/acceptance/current-generation.json"
];
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const execute = (window, code) => window.webContents.executeJavaScript(code, true);
async function until(window, code) {
  const deadline = Date.now() + 8e3;
  while (Date.now() < deadline) {
    if (await execute(window, code)) return;
    await setTimeout$1(20);
  }
  const state = await execute(window, `(() => { const notice = document.querySelector('[data-import-notice]'); return JSON.stringify({
    text: (document.body.innerText || '').slice(0, 600), notice: notice ? notice.textContent.slice(0, 200) : null,
    state: document.querySelector('[data-import-state]')?.dataset.importState ?? null }) })()`);
  throw new Error(`Import acceptance condition failed: ${code} :: ${state}`);
}
async function loaded(window) {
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
  await until(window, `document.querySelector('[data-workspace-state]')?.dataset.workspaceState === 'empty'`);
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
  const acceptanceStartedAt = performance.now();
  function checkpoint(stage) {
    console.log(JSON.stringify({ task: "T02.2", event: "acceptance-checkpoint", stage, elapsedMs: Math.round(performance.now() - acceptanceStartedAt) }));
  }
  const generationRepoRoot = process.env.CASE_REDACTOR_ACCEPTANCE_ROOT;
  if (!generationRepoRoot || resolve(generationRepoRoot) !== root) throw new Error("Acceptance generation source root mismatch");
  artifacts = await acceptanceGenerationPath({ repoRoot: generationRepoRoot, logical: "artifacts/T02.2", mode: "write" });
  await mkdir(artifacts, { recursive: true });
  const temporary = await mkdtemp(join(root, ".t02.2-smoke-"));
  const child = relative(root, resolve(temporary));
  assert.ok(!isAbsolute(child) && /^\.t02\.2-smoke-[a-zA-Z0-9]+$/.test(child));
  const internal = join(temporary, "内部");
  const parent = join(temporary, "发布");
  const source = join(temporary, "来源");
  await mkdir(internal);
  await mkdir(parent);
  await mkdir(source);
  const file = join(source, "合成合同.txt");
  const original = Buffer.from("验收合成材料：本记录不包含真实案件信息。");
  await writeFile(file, original);
  const folder = join(source, "批量");
  await mkdir(folder);
  await writeFile(join(folder, "合成合同.txt"), "合成材料：同名文件内容不同。");
  await writeFile(join(folder, "伪造.pdf"), "not a pdf");
  await writeFile(join(folder, "程序.exe"), "MZ");
  const outside = join(temporary, "禁止越界");
  await mkdir(outside);
  await writeFile(join(outside, "outside.txt"), "outside synthetic");
  await symlink(outside, join(folder, "链接目录"), "junction");
  const store = new WorkspaceStore(internal, "0.1.0");
  let selection = parent;
  let materials;
  const pickerKinds = [];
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
      workspaceController: createWorkspaceController(store, async () => selection, async (kind) => {
        pickerKinds.push(kind);
        return materials;
      })
    });
    windows.push(window);
    return window;
  };
  const click = async (window, action) => {
    if (action === "create-workspace" || action === "open-workspace") await ensureWorkspaceToolsVisible(window);
    await until(window, `!document.querySelector('[data-action="${action}"]').disabled`);
    await clickVisible(window, `[data-action="${action}"]`);
  };
  const count = (window, n) => until(window, `document.querySelector('[data-import-state]').dataset.importState === 'ready' && document.querySelectorAll('[data-material-id]').length === ${n}`);
  const checks = {};
  const screenshots = [];
  const capture = async (window, file2, width, height) => {
    window.setContentSize(width, height);
    await execute(window, `document.querySelector('.materials-panel').scrollIntoView({block:'start'}); new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
    assert.equal(await execute(window, "document.documentElement.scrollWidth > innerWidth"), false);
    const image = await window.webContents.capturePage();
    assert.deepEqual(image.getSize(), { width, height });
    const bytes = image.toPNG();
    await writeFile(join(artifacts, file2), bytes);
    screenshots.push({ file: file2, width, height, sha256: hash(bytes) });
  };
  try {
    const window = makeWindow();
    await loaded(window);
    assert.equal(await execute(window, `document.querySelector('[data-action="select-files"]').disabled`), true);
    const denied = await execute(window, `window.caseWorkspace.request({protocolVersion:1, requestId:crypto.randomUUID(), action:'import-files', paths:['PRIVATE_SOURCE']})`);
    assert.equal(denied.error.code, "INVALID_REQUEST");
    assert.equal(pickerKinds.length, 0);
    checks.narrowImportBridge = true;
    checkpoint("narrowImportBridge");
    await ensureWorkspaceToolsVisible(window);
    await execute(window, `const input = document.querySelector('#case-label'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'合成导入验收'); input.dispatchEvent(new Event('input',{bubbles:true})); true`);
    await until(window, `!document.querySelector('[data-action="create-workspace"]').disabled`);
    await click(window, "create-workspace");
    await until(window, `!document.querySelector('[data-action="select-files"]').disabled`);
    materials = [file];
    await execute(window, `document.querySelector('[data-action="select-files"]').scrollIntoView({block:'center'}); true`);
    await paint(window);
    const keyboardTarget = await execute(window, `(() => {
      const button=document.querySelector('[data-action="select-files"]'), rect=button?.getBoundingClientRect();
      return {disabled:button?.disabled, visible:!!rect && rect.width>0 && rect.height>0 && rect.top>=0 && rect.bottom<=innerHeight};
    })()`);
    assert.equal(keyboardTarget.visible, true, JSON.stringify(keyboardTarget));
    await execute(window, `document.querySelector('[data-action="select-files"]').focus(); true`);
    window.webContents.focus();
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
    window.webContents.sendInputEvent({ type: "char", keyCode: "\r" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
    await count(window, 1);
    assert.equal(pickerKinds[0], "files");
    checks.keyboardFileImport = true;
    checkpoint("keyboardFileImport");
    const ids = (await readdir(internal)).filter((name) => uuidSchema.safeParse(name).success);
    assert.equal(ids.length, 1);
    const [id] = ids;
    const storageFormat = await store.storageFormat(id);
    assert.equal(storageFormat, "activation-v2");
    const caseRoot = join(internal, id);
    const receiptDir = join(caseRoot, "00_任务配置/imports");
    const [receiptFile] = await readdir(receiptDir);
    const receipt = JSON.parse(await readFile(join(receiptDir, receiptFile), "utf8"));
    const record = receipt.files[0];
    assert.equal(record.sourcePath, file);
    assert.equal(record.sourceSha256, hash(original));
    assert.equal(record.sha256, hash(original));
    const copy = join(caseRoot, "01_原始材料", receipt.batchId, `${record.materialId}.txt`);
    assert.deepEqual(await readFile(file), original);
    assert.deepEqual(await readFile(copy), original);
    await assert.rejects(writeFile(copy, "must fail"));
    checks.originalUnchangedAndReadonlyCopy = true;
    checkpoint("originalUnchangedAndReadonlyCopy");
    checks.sha256SourceReceipt = true;
    checkpoint("sha256SourceReceipt");
    if (!await execute(window, `document.querySelector('.material-list details')?.open === true`)) {
      await clickVisible(window, ".material-list details > summary");
    }
    await until(window, `document.querySelector('.material-list details')?.open === true`);
    assert.equal(await execute(window, `document.querySelector('.material-list code').textContent`), hash(original));
    assert.doesNotMatch(await execute(window, "document.body.innerText"), /sourcePath|PRIVATE_SOURCE|禁止越界|本记录不包含真实案件信息/);
    await capture(window, "import-1366x768.png", 1366, 768);
    materials = void 0;
    await click(window, "select-files");
    await until(window, `document.querySelector('[data-import-notice]')?.textContent.includes('已取消')`);
    assert.equal((await readdir(receiptDir)).length, 1);
    checks.cancelPreservesRecords = true;
    checkpoint("cancelPreservesRecords");
    materials = [folder];
    await click(window, "select-folder");
    await count(window, 2);
    assert.equal(pickerKinds.at(-1), "folder");
    assert.equal(await execute(window, `document.querySelectorAll('.import-rejections li').length`), 3);
    assert.equal(await execute(window, `document.querySelector('.import-rejections').textContent.includes('IMPORT_LINK')`), true);
    assert.equal(new Set(await execute(window, `[...document.querySelectorAll('[data-material-id]')].map(el=>el.dataset.materialId)`)).size, 2);
    checks.folderRejectsLinksAndDisguisedFiles = true;
    checkpoint("folderRejectsLinksAndDisguisedFiles");
    checks.sameNamesPreserved = true;
    checkpoint("sameNamesPreserved");
    await capture(window, "rejections-960x640.png", 960, 640);
    materials = [source + "/sub/../合成合同.txt"];
    await click(window, "select-files");
    await until(window, `document.querySelector('.import-rejections')?.textContent.includes('IMPORT_PATH')`);
    await count(window, 2);
    checks.traversalRejected = true;
    checkpoint("traversalRejected");
    assert.deepEqual((await readdir(join(parent, "02_Agent脱敏材料"))).sort(), ["activation-v2", "publication-format.v2.json", "versions"]);
    assert.deepEqual(await readdir(join(parent, "02_Agent脱敏材料/versions")), []);
    checks.publishAreaEmpty = true;
    checkpoint("publishAreaEmpty");
    window.destroy();
    selection = caseRoot;
    const reopened = makeWindow();
    await loaded(reopened);
    await click(reopened, "open-workspace");
    await count(reopened, 2);
    checks.reopenRestoresVerifiedRecords = true;
    checkpoint("reopenRestoresVerifiedRecords");
    await execute(reopened, `location.hash='review'; true`);
    await until(reopened, `!!document.querySelector('[data-panel="review"]')`);
    await execute(reopened, `location.hash='publish'; true`);
    await until(reopened, `!!document.querySelector('[data-release-panel]') && document.querySelector('nav a[aria-current="step"]')?.getAttribute('href')==='#publish'`);
    assert.equal(await execute(reopened, `[...document.querySelectorAll('[data-release-tab="publish"] button')].find(button=>button.textContent.includes('发布当前计划'))?.disabled === true`), true);
    await execute(reopened, `location.hash='import'; true`);
    await count(reopened, 2);
    await capture(reopened, "reopened-1920x1080.png", 1920, 1080);
    checks.laterStagesUnavailable = true;
    checkpoint("laterStagesUnavailable");
    const lock = join(caseRoot, "00_任务配置/.import-lock");
    await mkdir(lock);
    await click(reopened, "open-workspace");
    await until(reopened, `document.querySelector('[data-import-error]')?.textContent.includes('BUSY')`);
    assert.equal(await execute(reopened, `document.querySelector('[data-workspace-state]').dataset.workspaceState`), "ready");
    assert.equal(await execute(reopened, `document.querySelector('[data-action="select-files"]').disabled`), true);
    await rmdir(lock);
    await click(reopened, "refresh-imports");
    await count(reopened, 2);
    assert.equal(await execute(reopened, `document.querySelector('[data-import-error]')`), null);
    checks.busyWorkspaceCanRetry = true;
    checkpoint("busyWorkspaceCanRetry");
    await chmod(copy, 384);
    await writeFile(copy, "tampered");
    await click(reopened, "open-workspace");
    await until(reopened, `!!document.querySelector('[data-import-error]') && document.querySelector('[data-import-state]').dataset.importState==='empty'`);
    assert.equal(await execute(reopened, `document.querySelectorAll('[data-material-id]').length`), 0);
    assert.equal(await execute(reopened, `document.querySelector('[data-action="select-files"]').disabled`), true);
    checks.tamperedCopyInvalidatesWorkspace = true;
    checkpoint("tamperedCopyInvalidatesWorkspace");
    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file2) => [file2, hash(file2 === "contracts/acceptance/current-generation.json" ? await readFile(join(root, file2)) : (await readFile(join(root, file2), "utf8")).replace(/\r\n/g, "\n"))])));
    await writeFile(join(artifacts, "import-acceptance.json"), JSON.stringify({
      schemaVersion: 1,
      task: "T02.2",
      status: "passed",
      storageFormat,
      runId: process.env.T022_ACCEPTANCE_RUN_ID,
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      runtime: { electron: process.versions.electron, platform: process.platform },
      checks,
      sourceSha256,
      screenshots,
      boundary: "Native picker responses substituted with synthetic paths. Production renderer/preload/IPC/import store, actual Windows filesystem and keyboard events exercised. No original case documents, OS ACL authorization, document parsing or crash recovery tested."
    }, null, 2) + "\n");
    console.log(JSON.stringify({ task: "T02.2", status: "passed", checks }));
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
