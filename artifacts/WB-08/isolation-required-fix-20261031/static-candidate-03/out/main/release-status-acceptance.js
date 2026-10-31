import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { resolve, join, dirname, relative } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { app } from "electron";
import { W as WorkspaceStore, N as NativeHostTransport, Q as sidecarMessageSchema, C as CaseSessionRegistry, n as nativeCaseChannel, T as createReleaseController, U as SidecarError, A as nativeReleaseChannel, c as createMainWindow, m as createWorkspaceController } from "./chunks/window-ktWJl__-.js";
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
const repo = resolve(__dirname, "../..");
const workRoot = process.env.WB04A_STATUS_ROOT ?? "";
const runId = process.env.WB04A_STATUS_RUN_ID ?? "";
const phase = process.env.WB04A_STATUS_PHASE ?? "";
const currentId = "5b1f0a34-7c62-4d51-9e83-1a2b3c4d5e6f";
const candidateId = "6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const stage = (name) => {
  activeStage = name;
  process.stdout.write(`[wb04a] ${name}
`);
};
let activeStage = "(none)";
function checkedRoot() {
  const relativeRoot = relative(repo, workRoot).replaceAll("\\", "/");
  assert.ok(workRoot.startsWith(`${repo}\\`) && /^\.wb04a-release-status-[A-Za-z0-9]+$/u.test(relativeRoot), "unsafe acceptance root");
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  assert.ok(["setup", "status", "restart", "fault"].includes(phase));
}
async function execute(window, script, ms = 9e4) {
  return await Promise.race([
    window.webContents.executeJavaScript(script, true),
    setTimeout$1(ms).then(() => {
      throw new Error(`renderer timeout: ${script.slice(0, 80)}`);
    })
  ]);
}
async function until(window, script, ms = 35e3) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await execute(window, script, 1e4)) return;
    await setTimeout$1(50);
  }
  throw new Error(`renderer condition timed out: ${script}`);
}
async function ready(window) {
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error("renderer load timeout")), 2e4);
    window.webContents.once("did-finish-load", () => {
      clearTimeout(timer);
      done();
    });
    window.webContents.once("did-fail-load", () => {
      clearTimeout(timer);
      fail(new Error("renderer load failed"));
    });
  });
  await until(window, `typeof window.caseRelease?.request === 'function'
    && typeof window.caseWorkspace?.request === 'function'
    && typeof require === 'undefined' && typeof process === 'undefined'`);
}
const request = (workspaceId, action = "release.status") => ({
  protocolVersion: 1,
  requestId: randomUUID(),
  workspaceId,
  action
});
const ask = (window, input) => execute(
  window,
  `window.caseRelease.request(${JSON.stringify(input)})`
);
const workspace = (window, input) => execute(
  window,
  `window.caseWorkspace.request(${JSON.stringify(input)})`
);
const workspaceRequest = (action, extra = {}) => ({
  protocolVersion: 1,
  requestId: randomUUID(),
  action,
  ...extra
});
async function treeDigest(parent) {
  const pieces = [];
  async function walk(path) {
    for (const name of (await readdir(path)).sort()) {
      const child = join(path, name);
      const info = await stat(child);
      const key = relative(parent, child).replaceAll("\\", "/");
      if (info.isDirectory()) {
        pieces.push(`d:${key}`);
        await walk(child);
      } else if (info.isFile()) pieces.push(`f:${key}:${sha(await readFile(child))}`);
      else throw new Error(`unexpected fixture entry: ${key}`);
    }
  }
  await walk(parent);
  return sha(Buffer.from(pieces.join("\n"), "utf8"));
}
async function screenshot(window) {
  window.show();
  window.focus();
  await execute(window, `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  const path = join(repo, "artifacts", "WB-04", `release-status-${phase}-${runId}.png`);
  const bytes = (await window.webContents.capturePage()).toPNG();
  assert.ok(bytes.length > 100, "empty window capture");
  await writeFile(path, bytes);
  return {
    path,
    sha256: sha(await readFile(path)),
    windowId: window.id,
    webContentsId: window.webContents.id
  };
}
async function run() {
  checkedRoot();
  const artifactRoot = join(repo, "artifacts", "WB-04");
  await mkdir(artifactRoot, { recursive: true });
  const store = new WorkspaceStore(join(workRoot, "internal"), "1.0.0");
  const savedPath = join(workRoot, "saved.json");
  const saved = phase === "setup" ? null : JSON.parse(await readFile(savedPath, "utf8"));
  const roots = { installRoot: repo, recoveryRoot: join(workRoot, "recovery") };
  const windows = [];
  const diagnostics = [];
  const originalEmit = NativeHostTransport.prototype.emit;
  NativeHostTransport.prototype.emit = function(event, ...args) {
    if (event === "message") {
      const frame = args[0];
      diagnostics.push(`host:${frame?.event ?? frame?.type ?? "unknown"}:${frame?.stage ?? frame?.error?.code ?? ""}`);
      if (frame?.type === "result") {
        const parsed = sidecarMessageSchema.safeParse(frame);
        diagnostics.push(`host:result-schema:${parsed.success ? "valid" : parsed.error.issues.map((issue) => `${issue.path.join(".")}:${issue.code}`).join(",")}`);
        diagnostics.push(`host:result-envelope:${JSON.stringify({
          jobId: frame.jobId,
          caseId: frame.caseId,
          requestId: frame.requestId,
          sequence: frame.sequence,
          result: frame.result
        }).slice(0, 1e3)}`);
      }
    } else if (event === "fault" || event === "close") diagnostics.push(`host:${String(event)}`);
    return originalEmit.call(this, event, ...args);
  };
  let openTarget = saved?.caseRoot ?? "";
  let substituteCleanupFailure = false;
  const makeWindow = () => {
    const session = new CaseSessionRegistry();
    const channel = nativeCaseChannel(store, { ...roots, scanTimeoutMs: 6e4 }, session);
    const release = substituteCleanupFailure ? (() => {
      const controller = createReleaseController({
        store,
        session,
        caseController: channel.controller,
        ...roots,
        statusJob: async () => {
          throw new SidecarError("PATH_RECOVERY");
        }
      });
      session.join(() => controller.cancelActive(), () => controller.reclaim());
      return { session, controller };
    })() : nativeReleaseChannel(store, channel, roots);
    const window = createMainWindow({
      preloadPath: join(__dirname, "../preload/index.js"),
      rendererPath: join(__dirname, "../renderer/index.html"),
      show: true,
      width: 1024,
      height: 720,
      useContentSize: true,
      workspaceStore: store,
      caseChannel: channel,
      releaseChannel: release,
      workspaceController: createWorkspaceController(store, async (kind) => {
        if (kind === "open") return openTarget;
        const parent = join(workRoot, "publish", randomUUID());
        await mkdir(parent, { recursive: true });
        return parent;
      })
    });
    window.webContents.on("console-message", (details) => diagnostics.push(String(details.message).slice(0, 500)));
    window.webContents.on("render-process-gone", (_event, details) => diagnostics.push(`gone:${details.reason}`));
    windows.push(window);
    return window;
  };
  const checks = {};
  const readings = { pid: process.pid };
  try {
    stage(`${phase} trusted window`);
    let window = makeWindow();
    await ready(window);
    checks.trustedWindowCreated = phase === "setup";
    if (phase === "setup") {
      stage("create case through renderer");
      const created = await workspace(window, workspaceRequest("create", { caseLabel: "WB04a 发布状态甲案" }));
      assert.equal(created.ok, true, JSON.stringify(created.error));
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.match(workspaceId, /^[a-f0-9-]{36}$/u);
      const { caseRoot, publishRoot } = await store.importContext(workspaceId);
      assert.ok(existsSync(publishRoot));
      const status = await ask(window, request(workspaceId));
      assert.equal(status.ok, true, JSON.stringify(status.error));
      assert.deepEqual(status.result, { current: null, versions: [], unclaimed: [], issues: [] });
      readings.empty = status.result;
      await writeFile(savedPath, JSON.stringify({ workspaceId, caseRoot, publishRoot }) + "\n");
      checks.workspaceCreatedThroughRenderer = true;
      checks.emptyStatusThroughSidecar = true;
    } else {
      assert.ok(saved);
      stage("open case through renderer");
      const opened = await workspace(window, workspaceRequest("open"));
      assert.equal(opened.ok, true, JSON.stringify(opened.error));
      assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
      const parent = dirname(saved.publishRoot);
      if (phase === "status" || phase === "restart") {
        const before = await treeDigest(parent);
        const status = await ask(window, request(saved.workspaceId));
        assert.equal(status.ok, true, JSON.stringify(status.error));
        const view = status.result ?? {};
        assert.deepEqual(view.current && view.current.releaseId, currentId);
        assert.deepEqual(view.versions, [currentId, candidateId]);
        assert.deepEqual(view.unclaimed, [candidateId]);
        assert.ok(Array.isArray(view.issues));
        assert.ok(!JSON.stringify(status).includes(workRoot), "status exposed a raw path");
        const after = await treeDigest(parent);
        assert.equal(after, before, "status changed release disk state");
        readings.status = view;
        readings.diskSha256 = { before, after };
        if (phase === "status") {
          checks.openedThroughRenderer = true;
          checks.currentAndUnclaimedCoexist = true;
          checks.statusReadPreservesDisk = true;
          readings.screenshot = await screenshot(window);
          checks.windowStatusScreenshot = true;
          stage("switch case and refuse old case");
          const other = await workspace(window, workspaceRequest("create", { caseLabel: "WB04a 发布状态乙案" }));
          assert.equal(other.ok, true, JSON.stringify(other.error));
          assert.notEqual(other.workspace?.workspaceId, saved.workspaceId);
          const stale = await ask(window, request(saved.workspaceId));
          assert.equal(stale.ok, false);
          assert.equal(stale.error?.code, "WORKSPACE_CONFLICT");
          readings.switch = { otherWorkspaceId: other.workspace?.workspaceId, refusal: stale.error?.code };
          checks.switchRefusesOldCase = true;
        } else {
          checks.openedAfterProcessRestart = true;
          checks.statePreserved = true;
          checks.statusReadPreservesDisk = true;
        }
      } else {
        const before = await treeDigest(parent);
        const refusal = await ask(window, request(saved.workspaceId));
        assert.equal(refusal.ok, false);
        assert.equal(refusal.error?.code, "SENSITIVE_PUBLISH_LEDGER_INVALID");
        assert.equal(await treeDigest(parent), before, "invalid ledger was auto-repaired");
        readings.invalidLedger = refusal.error?.code;
        checks.invalidLedgerNamedRefusal = true;
        checks.invalidLedgerNotRepaired = true;
        window.destroy();
        substituteCleanupFailure = true;
        window = makeWindow();
        await ready(window);
        const reopened = await workspace(window, workspaceRequest("open"));
        assert.equal(reopened.ok, true, JSON.stringify(reopened.error));
        stage("inject failed cleanup verdict through trusted release channel");
        const failed = await ask(window, request(saved.workspaceId));
        assert.equal(failed.ok, false);
        assert.equal(failed.error?.code, "PATH_RECOVERY");
        const deniedSwitch = await workspace(window, workspaceRequest(
          "create",
          { caseLabel: "WB04a 不得切换" }
        ));
        assert.equal(deniedSwitch.ok, false);
        assert.equal(deniedSwitch.error?.code, "ISOLATION_REQUIRED");
        const blocked = await ask(window, request(saved.workspaceId));
        assert.equal(blocked.ok, false);
        assert.equal(blocked.error?.code, "WORKSPACE_DRAINING");
        readings.cleanupInjection = {
          status: failed.error?.code,
          switch: deniedSwitch.error?.code,
          blocked: blocked.error?.code
        };
        checks.failedCleanupBlocksSwitch = true;
        checks.blockedStatusRefused = true;
      }
    }
    if (phase !== "setup") delete checks.trustedWindowCreated;
    const verdict = { task: "WB-04a", phase, runId, status: "passed", checks };
    await writeFile(join(artifactRoot, `release-status-${phase}-${runId}.json`), JSON.stringify({
      ...verdict,
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      readings,
      diagnostics,
      boundary: phase === "fault" ? "invalid ledger through real Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; cleanup failure is a controlled Main statusJob injection" : "real Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; folder picker substituted"
    }, null, 2) + "\n");
    console.log(JSON.stringify(verdict));
  } catch (error) {
    await writeFile(join(artifactRoot, `release-status-${phase}-failure-${runId}.json`), JSON.stringify({
      task: "WB-04a",
      phase,
      runId,
      status: "failed",
      stage: activeStage,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
      checks,
      readings,
      diagnostics
    }, null, 2) + "\n").catch(() => void 0);
    throw error;
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
