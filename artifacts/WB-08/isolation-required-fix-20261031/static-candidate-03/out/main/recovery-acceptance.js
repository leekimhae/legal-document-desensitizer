import { app } from "electron";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { resolve, relative, isAbsolute, join } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { W as WorkspaceStore, B as withStartupRecovery, m as createWorkspaceController, c as createMainWindow } from "./chunks/window-ktWJl__-.js";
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
const root = resolve(__dirname, "../.."), temporary = process.env.T025_ACCEPTANCE_ROOT ?? "";
const rel = relative(root, resolve(temporary));
assert.ok(!isAbsolute(rel) && /^\.t02\.5-smoke-[a-zA-Z0-9]+$/.test(rel));
const artifacts = join(root, "artifacts/T02.5");
async function run() {
  await mkdir(artifacts, { recursive: true });
  const internal = join(temporary, "internal"), [id] = await readdir(internal);
  const store = new WorkspaceStore(internal, "0.1.0"), caseRoot = join(internal, id);
  const controller = withStartupRecovery(store, createWorkspaceController(store, async () => caseRoot));
  const window = createMainWindow({ preloadPath: join(__dirname, "../preload/index.js"), rendererPath: join(__dirname, "../renderer/index.html"), show: false, useContentSize: true, width: 1366, height: 768, workspaceController: controller });
  const execute = (code) => window.webContents.executeJavaScript(code, true);
  const until = async (code) => {
    const end = Date.now() + 1e4;
    while (Date.now() < end) {
      if (await execute(code)) return;
      await setTimeout$1(20);
    }
    throw Error("Recovery UI condition timed out");
  };
  const screenshots = [];
  const capture = async (window2, file) => {
    await execute(`scrollTo(0,0);new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))`);
    assert.equal(await execute("document.documentElement.scrollWidth>innerWidth"), false);
    const image = await window2.webContents.capturePage(), png = image.toPNG(), { width, height } = image.getSize();
    await writeFile(join(artifacts, file), png);
    screenshots.push({ file, width, height, sha256: createHash("sha256").update(png).digest("hex") });
  };
  try {
    await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(Error("Load timeout")), 1e4);
      window.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        done();
      });
    });
    await until(`document.querySelector('[data-workspace-state]')?.dataset.workspaceState==='empty'`);
    await execute(`document.querySelector('[data-action="open-workspace"]').focus();true`);
    window.webContents.focus();
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
    window.webContents.sendInputEvent({ type: "char", keyCode: "\r" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
    await until(`document.querySelectorAll('[data-material-id]').length===1 && document.querySelector('[data-import-state]')?.dataset.importState==='ready'`);
    assert.equal((await readdir(join(caseRoot, "01_原始材料"))).length, 1);
    assert.deepEqual(await readdir(join(caseRoot, "04_审计与恢复")), []);
    assert.deepEqual(await readdir(join(temporary, "publish")), ["02_Agent脱敏材料"]);
    assert.deepEqual(await readdir(join(temporary, "publish/02_Agent脱敏材料/versions")), []);
    assert.doesNotMatch(await execute("document.body.innerText"), /sourcePath|publishRoot|SYNTHETIC_PRIVATE/);
    await capture(window, "recovered-1366x768.png");
    await writeFile(join(caseRoot, "04_审计与恢复/.transaction.json"), "SYNTHETIC_PRIVATE invalid journal");
    await execute(`document.querySelector('[data-action="open-workspace"]').click();true`);
    await until(`document.querySelector('[data-workspace-error]')?.textContent.includes('WORKSPACE_RECOVERY')`);
    assert.equal(await execute(`document.querySelector('[data-workspace-state]').dataset.workspaceState`), "empty");
    assert.equal(await execute(`document.querySelector('[data-action="select-files"]').disabled`), true);
    assert.doesNotMatch(await execute("document.body.innerText"), /SYNTHETIC_PRIVATE|sourcePath|\.t02\.5-smoke/);
    await capture(window, "recovery-blocked-1366x768.png");
    await writeFile(join(artifacts, "recovery-window.json"), JSON.stringify({ schemaVersion: 1, task: "T02.5", status: "passed", capturedAt: (/* @__PURE__ */ new Date()).toISOString(), checks: { startupRecoversBeforeRequests: true, keyboardReopenRestoresCommittedMaterial: true, uncommittedBatchRemoved: true, noHalfPublication: true, corruptionBlocksProcessing: true, noPrivateErrorData: true }, screenshots }, null, 2) + "\n");
  } finally {
    window.destroy();
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
