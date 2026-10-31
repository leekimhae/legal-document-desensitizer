import { a as acceptanceGenerationPath } from "./chunks/acceptance-generation-L98r6wVS.js";
import { app } from "electron";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, readFile, rename } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { v as statusResponseSchema, x as cancelResponseSchema, c as createMainWindow, y as applicationStatus } from "./chunks/window-ktWJl__-.js";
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
const assets = { preloadPath: join(__dirname, "../preload/index.js"), rendererPath: join(__dirname, "../renderer/index.html") };
const sourceFiles = [
  "desktop/shared/ipc-contract.ts",
  "desktop/shared/ipc-client.ts",
  "desktop/shared/sidecar-contract.ts",
  "desktop/electron/ipc/dispatcher.ts",
  "desktop/electron/ipc/register.ts",
  "desktop/electron/ipc/sender.ts",
  "desktop/electron/ipc/sidecar-codec.ts",
  "desktop/electron/preload.ts",
  "desktop/electron/window.ts",
  "desktop/electron/ipc-acceptance.ts",
  "desktop/electron/ipc-acceptance-preload.ts",
  "desktop/electron.vite.config.ts",
  "tools/acceptance/run-ipc-window.mjs",
  "tools/acceptance/ipc-index.js",
  "tools/ipc/export-schemas.mjs",
  "package.json",
  "pnpm-lock.yaml",
  "desktop/electron/acceptance-generation.ts",
  "contracts/acceptance/current-generation.json"
];
async function loaded(window) {
  await new Promise((resolveLoad, rejectLoad) => {
    const cleanup = () => {
      clearTimeout(timer);
      window.webContents.removeListener("did-finish-load", finish);
      window.webContents.removeListener("did-fail-load", fail);
    };
    const finish = () => {
      cleanup();
      resolveLoad();
    };
    const fail = () => {
      cleanup();
      rejectLoad(new Error("IPC acceptance page failed to load"));
    };
    const timer = setTimeout(fail, 1e4);
    window.webContents.once("did-finish-load", finish);
    window.webContents.once("did-fail-load", fail);
  });
}
async function run() {
  const generationRepoRoot = process.env.CASE_REDACTOR_ACCEPTANCE_ROOT;
  if (!generationRepoRoot || resolve(generationRepoRoot) !== root) throw new Error("Acceptance generation source root mismatch");
  artifacts = await acceptanceGenerationPath({ repoRoot: generationRepoRoot, logical: "artifacts/T01.3", mode: "write" });
  await mkdir(artifacts, { recursive: true });
  let behavior = "normal";
  let executing = 0;
  let aborted = 0;
  let calls = 0;
  const provider = async (context) => {
    executing++;
    calls++;
    try {
      if (behavior === "throw") throw new Error("SYNTHETIC_PRIVATE_PATH");
      if (behavior === "invalid") return { secret: "SYNTHETIC_PRIVATE_PATH" };
      if (behavior === "slow") {
        context.signal.addEventListener("abort", () => {
          aborted++;
        }, { once: true });
        await setTimeout$1(500, void 0, { signal: context.signal });
      }
      return applicationStatus(context);
    } finally {
      executing--;
    }
  };
  const windows = [];
  const makeWindow = (preloadPath = assets.preloadPath) => {
    const window2 = createMainWindow({ ...assets, preloadPath, statusProvider: provider, show: false, width: 1366, height: 768, useContentSize: true });
    windows.push(window2);
    return window2;
  };
  const checks = {};
  const window = makeWindow();
  const execute = (script) => window.webContents.executeJavaScript(script, true);
  const status = (id = randomUUID(), timeoutMs = 1e3) => execute(`window.caseRedactor.getStatus(${JSON.stringify({ requestId: id, timeoutMs })})`);
  const cancel = (target) => execute(`window.caseRedactor.cancel(${JSON.stringify({ requestId: randomUUID(), targetRequestId: target })})`);
  try {
    await loaded(window);
    const globals = await execute(`({keys: Object.keys(window.caseRedactor).sort(), processType: typeof process, requireType: typeof require, rawIpc: typeof window.ipcRenderer, testProbe: typeof window.__ipcProbe})`);
    assert.deepEqual(globals, { keys: ["cancel", "getStatus"], processType: "undefined", requireType: "undefined", rawIpc: "undefined", testProbe: "undefined" });
    checks.narrowProductionBridge = true;
    checks.nodeGlobalsUnavailable = true;
    const normal = await status();
    assert.equal(statusResponseSchema.safeParse(normal).success, true);
    assert.deepEqual(normal.result, { application: "case-redactor", ipcVersion: 1, core: "not-connected" });
    checks.statusRoundTrip = true;
    const beforeInvalid = calls;
    const invalid = await execute(`window.caseRedactor.getStatus({requestId: ${JSON.stringify(randomUUID())}, extra: 'SYNTHETIC_PRIVATE_PATH'})`);
    assert.equal(invalid.error.code, "INVALID_REQUEST");
    assert.equal(calls, beforeInvalid);
    checks.preloadRejectsInvalidInput = true;
    const replayId = randomUUID();
    assert.equal((await status(replayId)).ok, true);
    assert.equal((await status(replayId)).error.code, "DUPLICATE_REQUEST");
    checks.replayRejected = true;
    await new Promise((resolveAttempt, rejectAttempt) => {
      const timer = setTimeout(() => rejectAttempt(new Error("Navigation probe did not fire")), 3e3);
      window.webContents.once("will-frame-navigate", () => {
        clearTimeout(timer);
        resolveAttempt();
      });
      void execute(`location.assign(${JSON.stringify(window.webContents.getURL() + "?ipc-navigation=blocked")}); true`).catch(rejectAttempt);
    });
    await setTimeout$1(0);
    assert.equal((await status(replayId)).error.code, "DUPLICATE_REQUEST");
    checks.blockedNavigationPreservesReplayGuard = true;
    behavior = "invalid";
    const invalidResult = await status();
    assert.equal(invalidResult.error.code, "INVALID_RESPONSE");
    behavior = "throw";
    const failedResult = await status();
    assert.equal(failedResult.error.code, "INTERNAL_ERROR");
    assert.doesNotMatch(JSON.stringify([invalidResult, failedResult]), /SYNTHETIC_PRIVATE_PATH|stack/);
    checks.invalidOutputAndExceptionSanitized = true;
    behavior = "slow";
    const target = randomUUID();
    await execute(`window.__pendingStatus = window.caseRedactor.getStatus(${JSON.stringify({ requestId: target, timeoutMs: 1e3 })}); true`);
    await setTimeout$1(30);
    const cancelled = await cancel(target);
    assert.equal(cancelResponseSchema.safeParse(cancelled).success, true);
    assert.equal(cancelled.result.cancelled, true);
    assert.equal((await execute("window.__pendingStatus")).error.code, "CANCELLED");
    assert.equal((await cancel(target)).result.cancelled, false);
    checks.cancellationAndAcknowledgement = true;
    assert.equal((await status(randomUUID(), 30)).error.code, "TIMEOUT");
    checks.mainDeadline = true;
    await setTimeout$1(0);
    assert.equal(executing, 0);
    assert.ok(aborted >= 2);
    checks.abortReachedHandler = true;
    behavior = "normal";
    const other = makeWindow();
    await loaded(other);
    behavior = "slow";
    const isolatedId = randomUUID();
    await execute(`window.__pendingStatus = window.caseRedactor.getStatus(${JSON.stringify({ requestId: isolatedId, timeoutMs: 1e3 })}); true`);
    await setTimeout$1(30);
    const foreignCancel = await other.webContents.executeJavaScript(`window.caseRedactor.cancel(${JSON.stringify({ requestId: randomUUID(), targetRequestId: isolatedId })})`, true);
    assert.equal(foreignCancel.result.cancelled, false);
    await cancel(isolatedId);
    assert.equal((await execute("window.__pendingStatus")).error.code, "CANCELLED");
    other.destroy();
    checks.crossWindowCancellationRejected = true;
    const beforeReload = aborted;
    await execute(`window.__pendingStatus = window.caseRedactor.getStatus(${JSON.stringify({ requestId: randomUUID(), timeoutMs: 1e3 })}); true`);
    await setTimeout$1(30);
    const reloaded = loaded(window);
    window.reload();
    await reloaded;
    assert.ok(aborted > beforeReload);
    behavior = "normal";
    assert.equal((await status()).ok, true);
    checks.reloadCancelsPendingWork = true;
    const probe = makeWindow(join(__dirname, "../preload/ipc-acceptance.js"));
    await loaded(probe);
    const envelope = { protocolVersion: 1, requestId: randomUUID(), method: "app.status", params: {}, timeoutMs: 1e3 };
    const probeRequest = (input) => probe.webContents.executeJavaScript(`window.__ipcProbe.request(${JSON.stringify(input)})`, true);
    for (const [raw, code] of [
      [{ ...envelope, params: { private: "SYNTHETIC_PRIVATE_PATH" } }, "INVALID_REQUEST"],
      [{ ...envelope, protocolVersion: 99 }, "UNSUPPORTED_VERSION"],
      [{ ...envelope, method: "files.read" }, "UNKNOWN_METHOD"]
    ]) {
      const result = await probeRequest(raw);
      assert.equal(result.error.code, code);
      assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_PRIVATE_PATH/);
    }
    checks.mainRejectsRawInvalidRequests = true;
    await probe.loadURL("data:text/html,<p>untrusted synthetic page</p>");
    assert.equal((await probeRequest(envelope)).error.code, "FORBIDDEN");
    checks.untrustedDocumentRejected = true;
    probe.destroy();
    behavior = "slow";
    const doomed = makeWindow();
    await loaded(doomed);
    const beforeDestroy = aborted;
    await doomed.webContents.executeJavaScript(`window.__pendingStatus = window.caseRedactor.getStatus(${JSON.stringify({ requestId: randomUUID(), timeoutMs: 1e3 })}); true`, true);
    await setTimeout$1(30);
    doomed.destroy();
    await setTimeout$1(0);
    assert.ok(aborted > beforeDestroy);
    assert.equal(executing, 0);
    checks.destroyCancelsPendingWork = true;
    behavior = "normal";
    await execute("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const image = await window.webContents.capturePage();
    assert.deepEqual(image.getSize(), { width: 1366, height: 768 });
    const png = image.toPNG();
    await writeFile(join(artifacts, "workbench-1366x768.png"), png);
    const sourceSha256 = Object.fromEntries(await Promise.all(sourceFiles.map(async (path) => [path, createHash("sha256").update(path === "contracts/acceptance/current-generation.json" ? await readFile(join(root, path)) : (await readFile(join(root, path), "utf8")).replace(/\r\n/g, "\n")).digest("hex")])));
    const evidence = {
      schemaVersion: 1,
      task: "T01.3",
      status: "passed",
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      runtime: { electron: process.versions.electron, node: process.versions.node, platform: process.platform, arch: process.arch },
      checks,
      sourceSha256,
      screenshot: { file: "workbench-1366x768.png", width: 1366, height: 768, bytes: png.length, sha256: createHash("sha256").update(png).digest("hex") }
    };
    await writeFile(join(artifacts, "ipc-acceptance.json.tmp"), `${JSON.stringify(evidence, null, 2)}
`, "utf8");
    await rename(join(artifacts, "ipc-acceptance.json.tmp"), join(artifacts, "ipc-acceptance.json"));
    console.log(JSON.stringify(evidence));
  } finally {
    for (const item of windows) if (!item.isDestroyed()) item.destroy();
  }
}
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  app.exit(1);
});
