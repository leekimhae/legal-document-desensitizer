import { app } from "electron";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from "node:fs";
import { mkdir, writeFile, stat, readFile, rm, mkdtemp, chmod, readdir } from "node:fs/promises";
import { resolve, join, relative, isAbsolute } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { C as CaseSessionRegistry, n as nativeCaseChannel, a as nativeSecretPrompt, s as sensitiveCategoryCatalog, b as caseScanReceiptSchema, d as sensitiveResolutionReceiptSchema, S as SALT_FILE_RELATIVE, e as SENSITIVE_VAULT_ENVELOPE_FIELDS, r as readCaseFailureDiagnostics, f as SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST, g as decisionTrailDigest, h as reviewContextDigest, R as REVIEW_SALT_RELATIVE, w as withCaseLock, i as readCaseFailureDiagnosticsDropped, j as readWorkspaceStepRecords, k as readWorkspaceGuardRecords, l as readWorkspaceGuardDropped, W as WorkspaceStore, c as createMainWindow, m as createWorkspaceController, o as canonicalJson } from "./chunks/window-ktWJl__-.js";
import { p as prepareCaseMaterial } from "./chunks/acceptance-material-DlOrjlWm.js";
import "node:url";
import "zod";
import "node:util";
import "node:events";
import "node:perf_hooks";
import __cjs_mod__ from "node:module";
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;
const require2 = __cjs_mod__.createRequire(import.meta.url);
const ACCEPTANCE_LIMITS = {
  /** A DOM read or a hash navigation: it either answers promptly or not at all. */
  rendererCallMs: 3e4,
  /** A product request.  `scan.run` carries its own 180 s engine allowance, so this has
   *  to sit above that - a slow engine must not be reported as a stuck harness. */
  productRequestMs: 24e4,
  /** A frame grab.  The window is never shown (see the comment in `case-acceptance.ts`),
   *  and a `capturePage()` on a window that never painted is the one wait here with no
   *  natural end. */
  captureMs: 1e4
};
const PROGRESS_PREFIX = "[case] ";
const RUNNER_VERDICT_PATTERN = /# tests|"status":"passed"/u;
const stageLine = (stage2) => {
  if (RUNNER_VERDICT_PATTERN.test(stage2))
    throw new Error(`a progress line may not carry the verdict's own words: ${JSON.stringify(stage2)}`);
  if (stage2.includes("\n"))
    throw new Error(`a progress line is one line: ${JSON.stringify(stage2)}`);
  return `${PROGRESS_PREFIX}${stage2}`;
};
function reviewStepEvidenceComplete(frames) {
  const missing = [];
  if (frames.length !== 2) missing.push(`expected the two frames (the page and the table), saw ${frames.length}`);
  for (const frame of frames) {
    const reasons = [];
    if (!(frame.bytes > 0)) reasons.push("the file is empty");
    if (!(frame.width > 200 && frame.height > 200)) reasons.push(`the capture is ${frame.width}x${frame.height}`);
    const state = frame.pageState;
    if (!state) reasons.push("no page state was recorded beside it");
    else {
      if (String(state.hash ?? "") !== "#review") reasons.push(`the page was on ${String(state.hash)}`);
      if (state.reviewPanel !== true) reasons.push("the review panel was not mounted");
      if (state.importPanel === true) reasons.push("the import step was still on the page");
      if (!Array.isArray(state.rows) || state.rows.length === 0) reasons.push("no data rows");
    }
    if (reasons.length) missing.push(`${frame.name}: ${reasons.join(", ")}`);
  }
  return { ok: missing.length === 0, missing };
}
function countAttempts(records, action) {
  const mine = records.filter((row) => row.action === action);
  const ids = [];
  let withoutId = 0;
  for (const row of mine) {
    if (typeof row.requestId === "string" && row.requestId.length > 0) ids.push(row.requestId);
    else withoutId += 1;
  }
  const distinct = [...new Set(ids)];
  return {
    complete: withoutId === 0,
    attempts: withoutId === 0 ? distinct.length : null,
    withoutId,
    requestIds: distinct
  };
}
function diagnosticMark(records) {
  let mark = 0;
  for (const row of records) if (typeof row.seq === "number" && row.seq > mark) mark = row.seq;
  return mark;
}
function countAttemptsSince(records, mark, action) {
  const after = records.filter((row) => typeof row.seq === "number" && row.seq > mark);
  let maxSeq = mark;
  for (const row of after) if (row.seq > maxSeq) maxSeq = row.seq;
  return { ...countAttempts(after, action), mark, maxSeq, gapless: after.length === maxSeq - mark };
}
function countAttemptsByWorkspace(records, phase) {
  const window = records.filter((row) => typeof row.seq === "number" && row.seq > phase.mark);
  let maxSeq = phase.mark;
  for (const row of window) if (row.seq > maxSeq) maxSeq = row.seq;
  const mine = window.filter((row) => row.action === phase.action);
  const withoutId = mine.filter((row) => !(typeof row.requestId === "string" && row.requestId.length > 0)).length;
  const withoutWorkspace = mine.filter((row) => row.workspaceId === null || row.workspaceId === void 0).length;
  const foreign = [...new Set(mine.map((row) => row.workspaceId).filter((id) => typeof id === "string" && id !== phase.workspaceId))];
  const requestIds = [...new Set(mine.filter((row) => row.workspaceId === phase.workspaceId && typeof row.requestId === "string").map((row) => row.requestId))];
  const gapless = window.length === maxSeq - phase.mark;
  return {
    action: phase.action,
    workspaceId: phase.workspaceId,
    mark: phase.mark,
    maxSeq,
    attempts: requestIds.length,
    requestIds,
    withoutId,
    withoutWorkspace,
    foreign,
    gapless,
    complete: withoutId === 0 && withoutWorkspace === 0 && gapless
  };
}
const timeoutError = (ms, label) => new Error(`acceptance stage timed out after ${ms}ms: ${label}`);
const PROMPT_IMAGE = "SecretPrompt.exe";
function parsePromptPids(csv) {
  return String(csv).split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith(`"${PROMPT_IMAGE}",`)).map((line) => line.split(",")[1]?.replaceAll('"', "") ?? "").filter((pid) => /^\d+$/u.test(pid));
}
async function watchForPrompt(read, { deadlineMs = 2e4, intervalMs = 100 } = {}) {
  const started = Date.now();
  for (; ; ) {
    const pids = parsePromptPids(read());
    if (pids.length) return { observed: true, pid: pids[0], waitedMs: Date.now() - started };
    if (Date.now() - started >= deadlineMs) return { observed: false, pid: null, waitedMs: Date.now() - started };
    await new Promise((done) => setTimeout(done, intervalMs));
  }
}
async function withTimeout(work, ms, label) {
  let timer;
  try {
    return await Promise.race([
      work,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(timeoutError(ms, label)), ms);
      })
    ]);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
const root = resolve(__dirname, "../..");
const artifacts = join(root, "artifacts/WB-02");
const python = join(root, ".runtime", "python", "python.exe");
const driver = join(root, "tools", "acceptance", "answer-secret-prompt.py");
const PASSPHRASE = "synthetic-passphrase-not-a-real-one";
const sources = [
  "desktop/electron/case/case-controller.ts",
  "desktop/electron/case/engine-session.ts",
  "desktop/electron/case/register.ts",
  "desktop/electron/case/session-registry.ts",
  "desktop/electron/case/commit-store.ts",
  "desktop/electron/case/passphrase-record.ts",
  "desktop/electron/case/secret-prompt.ts",
  "desktop/electron/window.ts",
  "desktop/electron/preload.ts",
  "desktop/shared/case-contract.ts",
  "desktop/shared/case-client.ts",
  "desktop/electron/case-acceptance.ts",
  "desktop/electron/acceptance-timeout.ts",
  "tools/acceptance/run-case-window.mjs",
  "tools/acceptance/case-index.js",
  "tools/acceptance/answer-secret-prompt.py"
];
const MATERIAL = "张甲 同意向 李乙 支付人民币 100000 元。联系电话 13800000000。\n";
const MATERIAL_B = "王丙 拒绝向 赵丁 支付港币 250000 元。备用电话 13911112222。另有第三人与会，住址另附。\n";
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const digestOf = (value) => sha256(Buffer.from(canonicalJson(value), "utf8"));
const stage = (name) => {
  currentStage = name;
  process.stdout.write(`${stageLine(name)}
`);
};
let currentStage = "(none)";
const sealDiagnostics = {};
const promptProcesses = () => String(spawnSync(
  "tasklist.exe",
  ["/FI", `IMAGENAME eq ${PROMPT_IMAGE}`, "/FO", "CSV", "/NH"],
  { encoding: "utf8", windowsHide: true }
).stdout ?? "");
const execute = (window, code, timeoutMs = ACCEPTANCE_LIMITS.rendererCallMs, label = "renderer call") => withTimeout(window.webContents.executeJavaScript(code, true), timeoutMs, label);
async function until(window, code, timeoutMs = 3e4) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await execute(window, code, void 0, `until ${code.slice(0, 60)}`);
    if (last) return;
    await setTimeout$1(25);
  }
  throw new Error(`case acceptance condition failed: ${code} (last ${JSON.stringify(last)})`);
}
const ask = (window, request) => execute(
  window,
  `window.caseActions.request(${JSON.stringify(request)})`,
  ACCEPTANCE_LIMITS.productRequestMs,
  `ask ${String(request.action ?? "unknown")}`
);
function startDriver(mode, text) {
  const args = [driver, "--mode", mode, "--timeout-ms", "15000"];
  if (text !== void 0) args.push("--text", text);
  const child = spawn(python, args, { windowsHide: true });
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.resume();
  return {
    done: new Promise((accept) => child.on("close", (code) => accept(code ?? 2))),
    report: () => JSON.parse(out.trim() || "{}")
  };
}
async function walk(at) {
  const found = [];
  const visit = async (current) => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const next = join(current, entry.name);
      if (entry.isDirectory()) await visit(next);
      else if (entry.isFile()) {
        try {
          found.push({ path: next, bytes: await readFile(next) });
        } catch {
        }
      }
    }
  };
  await visit(at);
  return found;
}
async function makeCase(label, text) {
  const base = await mkdtemp(join(root, ".wb02-case-window-"));
  const internalRoot = join(base, "internal");
  const publishParent = join(base, "publish");
  await mkdir(internalRoot, { recursive: true });
  await mkdir(publishParent, { recursive: true });
  const store = new WorkspaceStore(internalRoot, "1.0.0");
  const summary = await store.create(publishParent, label);
  const { caseRoot } = await store.importContext(summary.workspaceId);
  const batchId = randomUUID();
  const materialId = randomUUID();
  const bytes = Buffer.from(text, "utf8");
  const materialDir = join(caseRoot, "01_原始材料", batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}.txt`);
  await writeFile(materialPath, bytes);
  await chmod(materialPath, 292);
  const stamp = (/* @__PURE__ */ new Date()).toISOString();
  const receipt = {
    schemaVersion: 1,
    workspaceId: summary.workspaceId,
    batchId,
    sequence: 1,
    importedAt: stamp,
    appVersion: "1.0.0",
    files: [{
      materialId,
      name: "材料.txt",
      bytes: bytes.length,
      sha256: sha256(bytes),
      extension: ".txt",
      importedAt: stamp,
      sourcePath: "C:\\source\\材料.txt",
      selectionRoot: "C:\\source",
      relativeSource: "材料.txt",
      sourceSha256: sha256(bytes),
      mime: "text/plain",
      sourceIdentity: { device: "1", inode: "1", mtimeNs: "1", ctimeNs: "1" }
    }],
    rejected: []
  };
  const importDir = join(caseRoot, "00_任务配置", "imports");
  await mkdir(importDir, { recursive: true });
  await writeFile(join(importDir, `${batchId}.json`), JSON.stringify(receipt));
  return {
    base,
    store,
    workspaceId: summary.workspaceId,
    caseRoot,
    materialId,
    jobRoot: join(caseRoot, "02_解析中间产物")
  };
}
async function prepareMaterial(caseRoot, workspaceId, text) {
  return await prepareCaseMaterial(caseRoot, workspaceId, text, "1.0.0");
}
async function jobCount(at) {
  try {
    return (await readdir(at)).length;
  } catch {
    return 0;
  }
}
async function run() {
  await mkdir(artifacts, { recursive: true });
  stage("0 makeCase");
  const info = await makeCase("窗口验收案件", MATERIAL);
  const child = relative(root, resolve(info.base));
  assert.ok(!isAbsolute(child) && /^\.wb02-case-window-[a-zA-Z0-9]+$/.test(child), `unsafe temporary path ${child}`);
  const session = new CaseSessionRegistry();
  const switched = await session.switchTo(info.workspaceId, {
    prepare: async (next) => {
      await info.store.importContext(next);
    }
  });
  assert.equal(switched.ok, true, `the session refused the case: ${JSON.stringify(switched)}`);
  let spotGate = null;
  let spotHeld = 0;
  const holdNextSnapshot = async () => {
    const gate = spotGate;
    if (gate === null) return;
    spotGate = null;
    spotHeld += 1;
    await gate();
  };
  const channel = nativeCaseChannel(info.store, {
    installRoot: root,
    recoveryRoot: join(info.base, "recovery"),
    scanTimeoutMs: 18e4,
    collectSecret: nativeSecretPrompt,
    faultInjection: { holdSnapshotInLock: holdNextSnapshot }
  }, session);
  const checks = {};
  const readings = {};
  const runId = randomUUID();
  readings.runId = runId;
  readings.buildCaseAcceptance = "out/main/case-acceptance.js";
  try {
    mkdirSync(join(artifacts, "WB-03"), { recursive: true });
    writeFileSync(join(artifacts, "WB-03", "run-start-" + runId + ".json"), JSON.stringify({
      runId,
      at: (/* @__PURE__ */ new Date()).toISOString(),
      sourceSha: process.env.WB02_SOURCE_SHA ?? null,
      profile: process.argv.find((arg) => arg.startsWith("--user-data-dir=")) ?? null,
      argv: process.argv.slice(1),
      switches: {
        disableGpu: process.argv.includes("--disable-gpu"),
        hwAccelDisabled: process.env.WB02_DISABLE_HW_ACCEL === "1"
      },
      modes: {
        reviewStepOnly: process.env.WB02_REVIEW_STEP_ONLY === "1",
        failure: process.env.WB02_REVIEW_FAILURE_ONLY === "1",
        busy: process.env.WB02_REVIEW_BUSY === "1",
        busyStage: process.env.WB02_BUSY_STAGE ?? null,
        ipcOnly: process.env.WB02_IPC_ONLY ?? null,
        switchCases: process.env.WB02_REVIEW_SWITCH === "1"
      }
    }, null, 2) + "\n");
  } catch {
  }
  const windows = [];
  let openTarget = info.caseRoot;
  const makeWindow = () => {
    const window = createMainWindow({
      preloadPath: join(__dirname, "../preload/index.js"),
      rendererPath: join(__dirname, "../renderer/index.html"),
      show: false,
      width: 1024,
      height: 720,
      useContentSize: true,
      workspaceStore: info.store,
      caseChannel: channel,
      // The picker hands `create` a directory that becomes the **publish parent** of the new
      // case: it has to sit outside the store's internal root, and it must not already hold a
      // publication tree.  `info.caseRoot` is neither - it is an existing case root, i.e.
      // inside the internal root - and the store answers that with `WORKSPACE_INVALID`
      // (measured, with the branches separated, in
      // `tests/product/workspace-create-parent.test.mjs`).  The same constant *is* right for
      // `open`, whose directory must have the internal root as its parent - which is why one
      // constant for both kinds survived until the review step started creating through the
      // interface.  Each create gets its own empty parent, so a second create cannot collide.
      workspaceController: createWorkspaceController(info.store, async (kind) => {
        if (kind === "open") return openTarget;
        const parent = join(info.base, "ui-create", randomUUID());
        await mkdir(parent, { recursive: true });
        return parent;
      })
    });
    windows.push(window);
    return window;
  };
  const ready = async (window) => {
    await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(Error("renderer load timeout")), 1e4);
      window.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        done();
      });
      window.webContents.once("did-fail-load", () => {
        clearTimeout(timer);
        fail(Error("renderer load failed"));
      });
    });
    await until(window, `typeof window.caseActions?.request === 'function'
      && typeof require === 'undefined' && typeof process === 'undefined'`);
  };
  const write = (action, extra, workspaceId = info.workspaceId) => ({
    protocolVersion: 1,
    requestId: randomUUID(),
    workspaceId,
    action,
    clientToken: randomUUID(),
    expectedPolicyDigest: void 0,
    ...extra
  });
  const read = (action, workspaceId = info.workspaceId) => ({
    protocolVersion: 1,
    requestId: randomUUID(),
    workspaceId,
    action
  });
  const reviewStepOnly = process.env.WB02_REVIEW_STEP_ONLY === "1";
  const artifactName = reviewStepOnly ? "case-window-review-step.json" : "case-window.json";
  const failureName = reviewStepOnly ? "case-window-review-step-failure.json" : "case-window-failure.json";
  try {
    const ipcOnly = process.env.WB02_IPC_ONLY;
    if (ipcOnly !== void 0) {
      const trace = [];
      const traceStarted = performance.now();
      const tracePath = join(artifacts, "WB-03", "ipc-only-" + ipcOnly + "-" + runId + "-trace.log");
      await mkdir(join(artifacts, "WB-03"), { recursive: true });
      const tracePush = (name, extra = {}) => {
        const entry = {
          seq: trace.length + 1,
          ms: Math.round(performance.now() - traceStarted),
          at: (/* @__PURE__ */ new Date()).toISOString(),
          name,
          ...extra
        };
        trace.push(entry);
        appendFileSync(tracePath, JSON.stringify(entry) + "\n");
      };
      app.on("child-process-gone", (_event, details) => {
        tracePush("child-process-gone", { type: details.type, reason: details.reason, exitCode: details.exitCode });
      });
      const finish = async (status, code, window2) => {
        readings.truncatedTrace = trace;
        if (window2 && !window2.isDestroyed())
          readings.truncatedFinalPage = await execute(
            window2,
            `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              return { readyState: document.readyState, title: document.title, hash: location.hash }; })()`
          );
        await writeFile(join(artifacts, "case-window-ipc-only-" + ipcOnly + ".json"), JSON.stringify({
          schemaVersion: 1,
          task: "WB-02",
          mode: "ipc-only-" + ipcOnly,
          status,
          runId,
          capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
          checks,
          readings
        }, null, 2) + "\n");
        console.log(JSON.stringify({ task: "WB-02", mode: "ipc-only-" + ipcOnly, status }));
        process.exitCode = code;
      };
      const bundleSha = createHash("sha256").update(readFileSync(join(root, "out", "main", "case-acceptance.js"))).digest("hex").slice(0, 16);
      const profileArg = process.argv.find((arg) => arg.startsWith("--user-data-dir=")) ?? "(none)";
      tracePush("run", {
        runId,
        profile: profileArg,
        hwAccelDisabled: process.env.WB02_DISABLE_HW_ACCEL === "1",
        sourceSha: process.env.WB02_SOURCE_SHA ?? null,
        bundleSha,
        entry: process.argv[1],
        tracePath
      });
      console.log("[trace] " + tracePath);
      stage("i1 window through the acceptance wiring");
      tracePush("before-window");
      const window = makeWindow();
      tracePush("window-created", { windowId: window.id, webContentsId: window.webContents.id });
      await ready(window);
      tracePush("loaded", {
        windowId: window.id,
        webContentsId: window.webContents.id,
        url: window.webContents.getURL()
      });
      await execute(
        window,
        `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return { readyState: document.readyState, title: document.title, hash: location.hash,
            panels: Array.from(document.querySelectorAll('[data-panel]')).map((n) => n.getAttribute('data-panel')) }; })()`
      );
      tracePush("page-read");
      if (ipcOnly === "1") {
        stage("i2 stopping after the page read");
        await finish("reached-the-page", 0, window);
        return;
      }
      stage("i3 the section navigation");
      await execute(window, `location.hash = '#workspace'`);
      tracePush("hash-set", { to: "#workspace" });
      await execute(
        window,
        `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return location.hash; })()`
      );
      tracePush("hash-read");
      if (ipcOnly === "2") {
        stage("i4 stopping after the navigation");
        await finish("navigated", 0, window);
        return;
      }
      stage("i5 the create request through the bridge");
      const createRequest2 = {
        protocolVersion: 1,
        requestId: randomUUID(),
        action: "create",
        caseLabel: "窗口验收复核案件"
      };
      tracePush("create-sent", { requestId: createRequest2.requestId });
      const created2 = await execute(
        window,
        `window.caseWorkspace.request(${JSON.stringify(createRequest2)})`
      );
      const created2Id = created2.ok ? created2.workspace?.workspaceId ?? null : null;
      tracePush("create-returned", { ok: created2.ok, workspaceId: created2Id });
      if (!created2.ok || created2Id === null) {
        await finish("create-refused", 1, window);
        return;
      }
      if (ipcOnly !== "3") {
        const { caseRoot: uiCaseRoot2 } = await info.store.importContext(created2Id);
        stage("i6 material for the new workspace (12b)");
        tracePush("12b-start");
        await prepareMaterial(uiCaseRoot2, created2Id, MATERIAL);
        tracePush("12b-done");
        stage("i7 reload so the panel picks it up (12c)");
        tracePush("12c-start");
        const reloaded = ready(window);
        window.webContents.reload();
        await reloaded;
        tracePush("12c-done");
        if (ipcOnly === "5") {
          stage("i8 policy through the case channel (12d)");
          tracePush("12d-start");
          const policyBefore = await ask(window, read("policy.get", created2Id));
          const setPolicy = await ask(window, write("policy.set", {
            expectedPolicyDigest: String(policyBefore.result?.policyDigest ?? ""),
            policy: {
              policyVersion: sensitiveCategoryCatalog.policyVersion,
              enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id)
            }
          }, created2Id));
          tracePush("12d-done", {
            policyGetOk: policyBefore.ok,
            policySetOk: setPolicy.ok,
            policySetCode: setPolicy.ok ? null : setPolicy.error?.code ?? null
          });
        }
      }
      const holdMs = Number(process.env.WB02_HOLD_MS ?? "15000");
      stage("i9 holding the window open for the observation window");
      tracePush("hold-start", { holdMs, windowVisible: window.isVisible() });
      await setTimeout$1(holdMs);
      tracePush("hold-done");
      await finish("held-without-abort", 0, window);
      return;
    }
    if (!reviewStepOnly) {
      const window = makeWindow();
      await ready(window);
      stage("1 policy.catalog");
      const catalogue = await ask(window, { protocolVersion: 1, requestId: randomUUID(), action: "policy.catalog" });
      assert.equal(catalogue.ok, true, `policy.catalog failed: ${JSON.stringify(catalogue.error)}`);
      assert.deepEqual(
        catalogue.result,
        sensitiveCategoryCatalog,
        "the catalogue on the wire is not the catalogue Main holds"
      );
      checks.catalogAnsweredThroughTheRenderer = true;
      stage("2 the other three reads");
      const jobsBefore = await jobCount(info.jobRoot);
      const policy = await ask(window, read("policy.get"));
      assert.equal(policy.ok, true, `policy.get failed: ${JSON.stringify(policy.error)}`);
      const before = await ask(window, read("scan.receipt"));
      assert.equal(before.ok, true);
      assert.equal(before.result?.receipt, null, "a case that has not been scanned reported a receipt");
      assert.equal(before.result?.stale, true, "an unscanned case reported a fresh receipt");
      const unknown = await ask(window, { ...read("task.status"), targetRequestId: randomUUID() });
      assert.equal(unknown.ok, true, "polling a task that does not exist must not be an error");
      assert.equal(unknown.result?.state, "unknown");
      assert.equal(await jobCount(info.jobRoot), jobsBefore, "a read action started an engine job");
      checks.readsStartNoEngine = true;
      stage("3 policy.set");
      const set = await ask(window, write("policy.set", {
        expectedPolicyDigest: String(policy.result?.policyDigest ?? ""),
        policy: {
          policyVersion: sensitiveCategoryCatalog.policyVersion,
          enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id)
        }
      }));
      assert.equal(set.ok, true, `policy.set failed: ${JSON.stringify(set.error)}`);
      const policyFile = join(info.caseRoot, "00_任务配置", "policy.commit.json");
      assert.equal((await stat(policyFile)).isFile(), true, "policy.set reported success without committing");
      checks.policyWriteLandsOnDisk = true;
      stage("4 scan.run");
      const scan = await ask(window, write("scan.run", {
        policyDigest: String(set.result?.policyDigest ?? ""),
        materialIds: [info.materialId],
        timeoutMs: 18e4
      }));
      assert.equal(scan.ok, true, `scan.run failed: ${JSON.stringify(scan.error)}`);
      assert.equal(
        scan.result?.documents?.length,
        1,
        "the scan receipt does not carry the case's one document"
      );
      assert.equal(scan.result?.policyDigest, set.result?.policyDigest);
      assert.ok(await jobCount(info.jobRoot) > jobsBefore, "scan.run reported success without an engine job on disk");
      checks.scanThroughTheRealEngine = true;
      stage("5 reads agree with the commit");
      const after = await ask(window, read("scan.receipt"));
      assert.equal(after.ok, true);
      const stored = after.result?.receipt;
      assert.equal(stored?.documents?.length, 1);
      assert.equal(
        stored?.documents?.[0]?.textSha256,
        (scan.result?.documents)[0]?.textSha256,
        "the receipt read back is not the receipt that was committed"
      );
      const succeeded = await ask(window, {
        ...read("task.status"),
        targetRequestId: String(scan.result?.requestId ?? "")
      });
      checks.readsAgreeWithTheCommit = true;
      readings.scanTaskState = succeeded.result?.state;
      stage("6 resolve.run");
      const { policyDigest: _scannedUnder, ...receiptFields } = scan.result;
      const scanReceiptDigest = digestOf(caseScanReceiptSchema.parse(receiptFields));
      const resolve2 = await ask(window, write("resolve.run", { scanReceiptDigest }));
      assert.equal(resolve2.ok, true, `resolve.run failed: ${JSON.stringify(resolve2.error)}`);
      assert.ok(Array.isArray(resolve2.result?.entities), "the resolution receipt carries no entity list");
      checks.resolveThroughTheRealEngine = true;
      const resolutionReceipt = sensitiveResolutionReceiptSchema.parse(resolve2.result);
      const resolutionDigest = digestOf(resolutionReceipt);
      stage("7a vault.seal cancelled");
      const saltPath = join(info.caseRoot, ...SALT_FILE_RELATIVE.split("/"));
      const cancelDriver = startDriver("cancel");
      const cancelWatch = watchForPrompt(promptProcesses, { deadlineMs: 2e4 });
      cancelWatch.then((watch) => {
        sealDiagnostics.promptCancelled = watch;
      }, () => void 0);
      cancelDriver.done.then(
        (code) => {
          sealDiagnostics.driverCancelled = { ...cancelDriver.report(), exitCode: code };
        },
        () => void 0
      );
      const cancelledSeal = await ask(window, write("vault.seal", { resolutionDigest }));
      await cancelDriver.done;
      const cancelReport = cancelDriver.report();
      readings.sealPromptCancelled = await cancelWatch;
      readings.sealDriverCancelled = cancelReport;
      assert.equal(
        cancelReport.code,
        "CLICKED_CANCEL",
        `the cancel button was never pressed: ${JSON.stringify(cancelReport)}`
      );
      assert.equal(cancelledSeal.ok, false, "a cancelled dialog still produced a seal");
      assert.equal(
        cancelledSeal.error?.code,
        "SENSITIVE_VAULT_KEY_UNAVAILABLE",
        `expected the named key refusal, saw ${cancelledSeal.error?.code}`
      );
      assert.equal(
        existsSync(join(info.caseRoot, "03_实体与映射", "mapping.json")),
        false,
        "a cancelled seal committed a container"
      );
      assert.equal(existsSync(saltPath), false, "a cancelled seal left a passphrase record behind");
      checks.cancelLeavesTheCaseUnsealed = true;
      stage("7b vault.seal answered");
      const answerDriver = startDriver("answer", PASSPHRASE);
      const answerWatch = watchForPrompt(promptProcesses, { deadlineMs: 2e4 });
      answerWatch.then((watch) => {
        sealDiagnostics.promptAnswered = watch;
      }, () => void 0);
      answerDriver.done.then(
        (code) => {
          sealDiagnostics.driverAnswered = { ...answerDriver.report(), exitCode: code };
        },
        () => void 0
      );
      const seal = await ask(window, write("vault.seal", { resolutionDigest }));
      await answerDriver.done;
      const driverReport = answerDriver.report();
      readings.sealPromptAnswered = await answerWatch;
      readings.sealDriverAnswered = driverReport;
      assert.equal(driverReport.ok, true, `the dialog was never answered: ${JSON.stringify(driverReport)}`);
      assert.equal(seal.ok, true, `vault.seal failed: ${JSON.stringify(seal.error)}`);
      const mappingPath = join(info.caseRoot, "03_实体与映射", "mapping.json");
      const container = JSON.parse(await readFile(mappingPath, "utf8"));
      assert.ok(container && typeof container === "object", "the seal committed no container");
      assert.equal(existsSync(saltPath), true, "the seal committed without a passphrase record");
      readings.sealContainerFields = Object.keys(container).sort();
      const envelopeFields = Object.keys(container.payload ?? {}).sort();
      assert.deepEqual(
        envelopeFields,
        [...SENSITIVE_VAULT_ENVELOPE_FIELDS].sort(),
        "the sealed container does not carry exactly the envelope's twelve fields"
      );
      readings.sealEnvelopeFields = envelopeFields;
      readings.sealReceiptFields = Object.keys(seal.result ?? {}).length;
      assert.equal(
        readings.sealReceiptFields,
        16,
        "the seal receipt is not `envelope_receipt`'s own sixteen fields"
      );
      checks.sealOnCollectedPassphrase = true;
      stage("8 passphrase on no disk");
      const haystack = [...await walk(info.caseRoot), ...await walk(join(info.base, "recovery")), ...await walk(artifacts)];
      const needle = Buffer.from(PASSPHRASE, "utf8");
      const leaked = haystack.filter((file) => file.bytes.includes(needle)).map((file) => relative(root, file.path));
      assert.deepEqual(leaked, [], `the passphrase was written to: ${leaked.join(", ")}`);
      checks.passphraseIsOnNoDisk = true;
      stage("9 untrusted sender");
      await window.loadURL("about:blank");
      await until(window, `typeof window.caseActions?.request === 'function'`);
      const untrusted = await ask(window, { protocolVersion: 1, requestId: randomUUID(), action: "policy.catalog" });
      assert.equal(untrusted.ok, false, "a document that is not the trusted one was answered");
      assert.equal(untrusted.error?.code, "FORBIDDEN", `expected FORBIDDEN, saw ${untrusted.error?.code}`);
      assert.equal(untrusted.result, void 0, "a refusal carried a result");
      checks.untrustedSenderRefused = true;
      stage("10 navigation cancels in flight");
      const second = makeWindow();
      await ready(second);
      const receiptBefore = JSON.stringify((await ask(second, read("scan.receipt"))).result?.receipt ?? null);
      const inFlight = randomUUID();
      await execute(second, `window.__inFlight = ${JSON.stringify(inFlight)};
      window.caseActions.request(${JSON.stringify({ ...write("scan.run", {
        policyDigest: String(set.result?.policyDigest ?? ""),
        materialIds: [info.materialId],
        timeoutMs: 18e4
      }), requestId: inFlight })});
      true`);
      const poll = (id) => `(async () => {
      const r = await window.caseActions.request({ protocolVersion: 1, requestId: crypto.randomUUID(),
        workspaceId: ${JSON.stringify(info.workspaceId)}, action: 'task.status', targetRequestId: ${JSON.stringify(id)} });
      return r.ok ? r.result : null;
    })()`;
      await until(second, `${poll(inFlight)}.then((r) => r && r.state === 'running')`, 12e4);
      const reloaded = ready(second);
      second.webContents.reload();
      await reloaded;
      await until(second, `${poll(inFlight)}.then((r) => r && r.state !== 'running' && r.state !== 'queued')`, 18e4);
      const terminal = await ask(second, { ...read("task.status"), targetRequestId: inFlight });
      assert.equal(
        terminal.result?.state,
        "cancelled",
        `the interrupted action ended as ${String(terminal.result?.state)} (code ${String(terminal.result?.code)})`
      );
      assert.equal(terminal.result?.code, "CANCELLED", "the interrupted action does not carry CANCELLED");
      const afterNavigation = await ask(second, read("scan.receipt"));
      assert.equal(
        JSON.stringify(afterNavigation.result?.receipt ?? null),
        receiptBefore,
        "the cancelled action still changed the committed receipt"
      );
      checks.navigationCancelsAndSaysSo = true;
      stage("11 named refusal");
      const stale = await ask(second, write("scan.run", {
        policyDigest: "f".repeat(64),
        materialIds: [info.materialId],
        timeoutMs: 18e4
      }));
      assert.equal(stale.ok, false, "a scan against a stale policy digest was answered");
      assert.equal(stale.error?.code, "SENSITIVE_POLICY_STALE", `expected the named refusal, saw ${stale.error?.code}`);
      assert.ok(stale.error.message && !/INTERNAL/u.test(stale.error.message), "the refusal lost its identity");
      checks.namedRefusalSurvivesTheBridge = true;
    }
    stage("12 review step");
    const reviewDir = join(artifacts, "WB-03");
    await mkdir(reviewDir, { recursive: true });
    const review = makeWindow();
    await ready(review);
    await execute(review, `location.hash = '#workspace'`);
    const createRequest = {
      protocolVersion: 1,
      requestId: randomUUID(),
      action: "create",
      caseLabel: "窗口验收复核案件"
    };
    stage("12a create through the interface");
    const created = await execute(
      review,
      `window.caseWorkspace.request(${JSON.stringify(createRequest)})`
    );
    assert.ok(created.ok, `the interface refused to create a case: ${JSON.stringify(created)}`);
    const uiWorkspaceId = created.workspace?.workspaceId ?? "";
    assert.ok(uiWorkspaceId, "the interface created a case without an id");
    readings.reviewStepWorkspaceId = uiWorkspaceId;
    readings.reviewStepCaseLabel = "窗口验收复核案件";
    stage("12b material for the new workspace");
    const { caseRoot: uiCaseRoot } = await info.store.importContext(uiWorkspaceId);
    const uiMaterialId = await prepareMaterial(uiCaseRoot, uiWorkspaceId, MATERIAL);
    stage("12c reload so the panel picks the workspace up");
    const reviewReloaded = ready(review);
    review.webContents.reload();
    await reviewReloaded;
    const uiPolicy = await ask(review, read("policy.get", uiWorkspaceId));
    assert.equal(uiPolicy.ok, true, `policy.get on the new case failed: ${JSON.stringify(uiPolicy.error)}`);
    stage("12d policy.set");
    const uiSet = await ask(review, write("policy.set", {
      expectedPolicyDigest: String(uiPolicy.result?.policyDigest ?? ""),
      policy: {
        policyVersion: sensitiveCategoryCatalog.policyVersion,
        enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id)
      }
    }, uiWorkspaceId));
    assert.equal(uiSet.ok, true, `policy.set on the new case failed: ${JSON.stringify(uiSet.error)}`);
    stage("12e scan.run (real engine)");
    const scanToken = randomUUID();
    const scanAttempt = () => write("scan.run", {
      policyDigest: String(uiSet.result?.policyDigest ?? ""),
      materialIds: [uiMaterialId],
      timeoutMs: 18e4,
      clientToken: scanToken
    }, uiWorkspaceId);
    let uiScanRequest = scanAttempt();
    const scanAttemptIds = [String(uiScanRequest.requestId)];
    readings.reviewStepScanRequestId = String(uiScanRequest.requestId);
    let uiScan = await ask(review, uiScanRequest);
    let busyRetries = 0;
    while (!uiScan.ok && uiScan.error?.code === "BUSY" && busyRetries < 3) {
      const flushed = await ask(review, read("policy.get", uiWorkspaceId));
      if (!flushed.ok) break;
      busyRetries += 1;
      uiScanRequest = scanAttempt();
      scanAttemptIds.push(String(uiScanRequest.requestId));
      uiScan = await ask(review, uiScanRequest);
    }
    readings.reviewStepScanBusyRetries = busyRetries;
    readings.reviewStepScanAttemptIds = scanAttemptIds;
    assert.equal(uiScan.ok, true, `scan.run on the new case failed: ${JSON.stringify(uiScan.error)}`);
    const { policyDigest: _uiPolicyDigest, ...uiReceiptFields } = uiScan.result;
    stage("12f resolve.run (real engine)");
    const uiResolve = await ask(review, write("resolve.run", {
      scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(uiReceiptFields))
    }, uiWorkspaceId));
    assert.equal(uiResolve.ok, true, `resolve.run on the new case failed: ${JSON.stringify(uiResolve.error)}`);
    checks.reviewStepCaseIsPreparedThroughTheProduct = true;
    const atReview = async () => {
      await execute(review, `location.hash = '#workspace'`);
      await setTimeout$1(50);
      await execute(review, `location.hash = '#review'`);
      await until(review, `document.querySelector('[data-panel="review"]') !== null`, 2e4);
      await until(
        review,
        `!String(document.querySelector('[data-panel="review"]')?.textContent).includes('正在读取')`,
        3e4
      );
      return String(await execute(review, `document.querySelector('[data-panel="review"]').textContent`));
    };
    stage("12g review page");
    const reviewRequestStart = readCaseFailureDiagnostics().length;
    const shown = await atReview();
    assert.equal(
      readCaseFailureDiagnostics().slice(reviewRequestStart).some((event) => event.action === "manual.state"),
      false,
      "opening the review page started a long manual.state job without a user action"
    );
    assert.match(shown, /复核有效性校验尚未完成/, "the review page does not state its viewing limit");
    assert.match(shown, /暂不能据此发布/, "the review page does not state its publication limit");
    stage("12h review.list");
    const expectedRows = await ask(review, { ...read("review.list", uiWorkspaceId) });
    assert.equal(expectedRows.ok, true, `review.list failed: ${JSON.stringify(expectedRows.error)}`);
    const wanted = (expectedRows.result?.rows).map((row) => row.rowId);
    assert.ok(wanted.length > 0, "the prepared case has no rows, so there is nothing to show");
    const rendered = String(await execute(
      review,
      `Array.from(document.querySelectorAll('[data-panel="review"] [data-row]')).map((node) => node.getAttribute('data-row')).join(',')`
    ));
    for (const rowId of wanted)
      assert.ok(
        rendered.split(",").includes(rowId),
        `the page does not show ${rowId}; it shows "${rendered}" (page text: ${shown.slice(0, 200)})`
      );
    checks.reviewStepReadsThroughTheRenderer = true;
    readings.reviewStepRows = rendered;
    const frameSha = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const paint = async () => {
      await execute(
        review,
        `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))))`
      );
      review.webContents.invalidate();
    };
    const pageState = async () => JSON.parse(String(await execute(
      review,
      `JSON.stringify({ hash: location.hash,
        reviewPanel: document.querySelector('[data-panel="review"]') !== null,
        importPanel: document.querySelector('[data-panel="workspace"]') !== null,
        rows: Array.from(document.querySelectorAll('[data-panel="review"] [data-row]')).map((node) => node.getAttribute('data-row')) })`
    )));
    const grab = (name) => withTimeout(
      review.webContents.capturePage(),
      ACCEPTANCE_LIMITS.captureMs,
      `capturePage ${name}`
    );
    const reviewFrames = [];
    const captureReviewPage = async (name) => {
      await execute(review, `location.hash = '#workspace'`);
      await paint();
      const beforeBytes = (await grab(`${name}-before`)).toPNG();
      await atReview();
      await paint();
      const state = await pageState();
      readings[`${name}PageState`] = state;
      readings[`${name}Target`] = {
        windowId: review.id,
        webContentsId: review.webContents.id,
        assertedWebContentsId: review.webContents.id,
        hash: state.hash
      };
      assert.equal(state.reviewPanel, true, `${name}: the review panel is not mounted`);
      assert.equal(state.importPanel, false, `${name}: the import step is still the one on the page`);
      assert.match(String(state.hash), /^#review/u, `${name}: the page is on ${String(state.hash)}, not the review step`);
      assert.ok(state.rows.length > 0, `${name}: the page shows no data rows`);
      await paint();
      const image = await grab(name);
      const bytes = image.toPNG();
      const { width, height } = image.getSize();
      assert.ok(width > 200 && height > 200, `${name}: the capture is ${width}x${height}`);
      const stamp = runId.slice(0, 8);
      const file = join(reviewDir, `${name}-${stamp}.png`);
      await writeFile(file, bytes);
      readings[`${name}Screenshot`] = relative(root, file);
      readings[`${name}FrameSha256`] = frameSha(bytes);
      readings[`${name}DiffersFromBeforeReviewFrame`] = !bytes.equals(beforeBytes);
      readings[`${name}BeforeReviewFrameSha256`] = frameSha(beforeBytes);
      await execute(
        review,
        `document.querySelector('[data-panel="review"] [data-row]')?.scrollIntoView({ block: 'center' })`
      );
      await paint();
      const tableState = await pageState();
      const tableFile = join(reviewDir, `${name}-${stamp}-table.png`);
      const tableImage = await grab(`${name}-table`);
      await writeFile(tableFile, tableImage.toPNG());
      readings[`${name}TableScreenshot`] = relative(root, tableFile);
      readings[`${name}TablePageState`] = tableState;
      for (const [frameName, frameImage, frameState] of [
        [`${name} (page)`, image, state],
        [`${name}-table (table)`, tableImage, tableState]
      ]) {
        const size = frameImage.getSize();
        reviewFrames.push({
          name: frameName,
          bytes: frameImage.toPNG().length,
          width: size.width,
          height: size.height,
          pageState: frameState
        });
      }
      return relative(root, file);
    };
    stage("12i screenshot");
    await captureReviewPage("review-normal");
    const evidence = reviewStepEvidenceComplete(reviewFrames);
    readings.reviewStepFrames = evidence;
    assert.ok(evidence.ok, `the review-step evidence is incomplete: ${evidence.missing.join("; ")}`);
    checks.reviewStepScreenshotCaptured = true;
    if (process.env.WB02_REVIEW_FAILURE_ONLY === "1") {
      const stamp13 = runId.slice(0, 8);
      stage("13a a real decision creates the salt, after a normal read");
      const beforeRead = await atReview();
      assert.doesNotMatch(beforeRead, /（SENSITIVE_/u, "the page was already refusing before anything was written");
      const snapshot0 = await ask(review, { ...read("review.snapshot", uiWorkspaceId) });
      assert.equal(snapshot0.ok, true, "the snapshot did not read: " + JSON.stringify(snapshot0.error));
      const decisionView = snapshot0.result.decision ?? {};
      const records = decisionView.records ?? [];
      let expectedDigest;
      if (records.length === 0) {
        assert.equal(records.length, 0, "the empty-trail constant is only valid for an empty trail");
        expectedDigest = SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST;
      } else expectedDigest = decisionTrailDigest({ records });
      const firstRow = (expectedRows.result?.rows)[0];
      const decided = await ask(review, write("review.decide", {
        kind: "keep",
        rowId: firstRow.rowId,
        actor: "窗口验收",
        expectedDecisionDigest: expectedDigest,
        reviewContextDigest: await reviewContextDigest(snapshot0.result.review)
      }, uiWorkspaceId));
      assert.equal(decided.ok, true, "the decision was refused: " + JSON.stringify(decided.error));
      const saltPath13 = join(uiCaseRoot, ...REVIEW_SALT_RELATIVE.split("/"));
      assert.equal(existsSync(saltPath13), true, "the decision created no review salt at " + REVIEW_SALT_RELATIVE);
      const afterDecision = await atReview();
      assert.doesNotMatch(afterDecision, /（SENSITIVE_/u, "the page refused before the fault was injected");
      const originalSalt = await readFile(saltPath13);
      stage("13b a damaged salt is refused by name, and nothing is drawn as a table");
      await writeFile(saltPath13, "{ damaged");
      try {
        const failureText = await atReview();
        const refusedState = await pageState();
        readings.reviewFailurePageState = { ...refusedState, text: failureText.slice(0, 240) };
        assert.match(
          failureText,
          /（SENSITIVE_DECISION_JOURNAL_TAMPERED）/u,
          "the page did not show the named refusal: " + failureText.slice(0, 240)
        );
        assert.equal(
          refusedState.rows.length,
          0,
          "a refusal drew data rows - leftovers from the previous read, or an empty table"
        );
        await paint();
        const failureFile = join(reviewDir, "review-failure-" + stamp13 + ".png");
        await writeFile(failureFile, (await grab("review-failure")).toPNG());
        readings.reviewFailureScreenshot = relative(root, failureFile);
      } finally {
        await writeFile(saltPath13, originalSalt);
      }
      assert.equal(
        frameSha(await readFile(saltPath13)),
        frameSha(originalSalt),
        "the salt was not restored byte-for-byte"
      );
      stage("13c the page reads again once the salt is restored");
      const recoveredText = await atReview();
      const recovered = await pageState();
      readings.reviewRecoveredPageState = { ...recovered, text: recoveredText.slice(0, 240) };
      assert.doesNotMatch(
        recoveredText,
        /（SENSITIVE_DECISION_JOURNAL_TAMPERED）/u,
        "the refusal is still on the page after the salt was restored"
      );
      assert.ok(recovered.rows.length > 0, "the page did not recover: no rows");
      await paint();
      const recoveredFile = join(reviewDir, "review-recovered-" + stamp13 + ".png");
      await writeFile(recoveredFile, (await grab("review-recovered")).toPNG());
      readings.reviewRecoveredScreenshot = relative(root, recoveredFile);
      checks.reviewFailureShownThenRecovered = true;
      if (process.env.WB02_REVIEW_BUSY === "1") {
        const stamp14 = runId.slice(0, 8);
        const busyPath = process.env.WB02_BUSY_STAGE === "B";
        let releaseLock = () => void 0;
        const released = new Promise((done) => {
          releaseLock = done;
        });
        let lockHeld = () => void 0;
        const held = new Promise((done) => {
          lockHeld = done;
        });
        let holder = Promise.resolve();
        const diagnostics = () => readCaseFailureDiagnostics();
        const attemptsSince = (mark) => countAttemptsSince(diagnostics(), mark, "review.snapshot");
        const busyRefusals = (mark) => diagnostics().filter((row) => typeof row.seq === "number" && row.seq > mark && row.action === "review.snapshot" && row.code === "BUSY");
        const waitForBusyRefusal = async (mark, ms) => {
          const deadline = Date.now() + ms;
          for (; ; ) {
            if (busyRefusals(mark).length >= 1) return attemptsSince(mark);
            if (Date.now() >= deadline) return attemptsSince(mark);
            await setTimeout$1(50);
          }
        };
        const rowsOnPage = async () => (await pageState()).rows;
        const panelText = async () => String(await execute(
          review,
          `String(document.querySelector('[data-panel="review"]').textContent)`
        ));
        const remount = async () => {
          await execute(review, `location.hash = '#workspace'`);
          await execute(review, `location.hash = '#review'`);
        };
        try {
          stage("14 baseline: the page reads with the lock free");
          await atReview();
          assert.ok((await rowsOnPage()).length > 0, "the case has no rows, so busy cannot be told from empty");
          stage("14 hold the real case lock");
          holder = withCaseLock(uiCaseRoot, async () => {
            lockHeld();
            await released;
          });
          await withTimeout(held, 1e4, "the lock holder never reported that it held the lock");
          const mark = diagnosticMark(diagnostics());
          const droppedBefore = readCaseFailureDiagnosticsDropped();
          stage("14 remount the panel so its own read goes out against the lock");
          await remount();
          if (!busyPath) {
            const gotBusy = await waitForBusyRefusal(mark, 2e4);
            const refusals = busyRefusals(mark);
            const droppedA = readCaseFailureDiagnosticsDropped() - droppedBefore;
            assert.equal(
              gotBusy.gapless,
              true,
              "the diagnostics bound evicted records of this phase, so its count cannot be trusted"
            );
            assert.ok(gotBusy.complete, "a record without a request id makes this phase incomplete; the count is not guessed");
            assert.ok(
              refusals.length >= 1,
              "the held lock produced no BUSY refusal, so this phase is not the busy scenario"
            );
            assert.ok(
              (gotBusy.attempts ?? 0) >= 1,
              "no snapshot attempt met the held lock, so branch A has nothing to release"
            );
            releaseLock();
            await until(
              review,
              `(document.querySelectorAll('[data-panel="review"] [data-row]')).length > 0`,
              3e4
            );
            readings.reviewBusyRecoveredWithinRetries = {
              attempts: gotBusy,
              busyRefusalRequestIds: refusals.map((row) => row.requestId),
              droppedInPhase: droppedA,
              rows: await rowsOnPage(),
              text: (await panelText()).slice(0, 160)
            };
            assert.match(
              await panelText(),
              /逐行查看/u,
              "the page never showed data again inside the retry bound"
            );
          } else {
            const exhausted = await until(
              review,
              `String(document.querySelector('[data-panel="review"]')?.textContent ?? '').includes('BUSY')`,
              3e4
            );
            void exhausted;
            const counted = attemptsSince(mark);
            const dropped = readCaseFailureDiagnosticsDropped() - droppedBefore;
            readings.reviewBusyExhausted = {
              complete: counted.complete,
              attempts: counted.attempts,
              withoutId: counted.withoutId,
              requestIds: counted.requestIds,
              mark: counted.mark,
              maxSeq: counted.maxSeq,
              gapless: counted.gapless,
              droppedInPhase: dropped,
              rows: await rowsOnPage(),
              text: (await panelText()).slice(0, 160)
            };
            assert.equal(
              counted.gapless,
              true,
              "the diagnostics bound evicted records of this phase, so its count cannot be trusted"
            );
            assert.equal(
              counted.complete,
              true,
              "a record without a request id makes this phase incomplete; the count is not guessed"
            );
            assert.equal(counted.attempts, 4, "a persistently busy page should cost one first attempt plus three");
            assert.equal(counted.requestIds.length, 4, "each attempt carries its own request id");
            assert.equal(busyRefusals(mark).length, 4, "each of the four attempts must have been refused by name");
            assert.match(await panelText(), /BUSY/u, "the page did not say it was busy");
            assert.equal(
              (await rowsOnPage()).length,
              0,
              "a busy read drew rows: stale data or a normal empty page would both mislead"
            );
            await paint();
            const busyFile = join(reviewDir, "review-busy-" + stamp14 + ".png");
            await writeFile(busyFile, (await grab("review-busy")).toPNG());
            readings.reviewBusyScreenshot = relative(root, busyFile);
          }
        } finally {
          releaseLock();
          await holder.catch(() => void 0);
        }
        stage("14 the page reads again once the lock is free");
        await remount();
        await until(
          review,
          `(document.querySelectorAll('[data-panel="review"] [data-row]')).length > 0`,
          3e4
        );
        readings.reviewBusyRecovered = { rows: await rowsOnPage(), text: (await panelText()).slice(0, 160) };
        assert.match(await panelText(), /逐行查看/u, "the page did not recover after the lock was released");
        await paint();
        const recoveredFile2 = join(reviewDir, "review-busy-recovered-" + stamp14 + ".png");
        await writeFile(recoveredFile2, (await grab("review-busy-recovered")).toPNG());
        readings.reviewBusyRecoveredScreenshot = relative(root, recoveredFile2);
        checks.reviewBusyIsNamedAndNotDrawnAsData = true;
      }
    }
    if (process.env.WB02_REVIEW_SWITCH === "1") {
      const stamp15 = runId.slice(0, 8);
      const YI_LABEL = "切换案件乙";
      const annotations15 = [];
      const reviews = `[data-panel="review"]`;
      const readRows = async () => JSON.parse(String(await execute(
        review,
        `JSON.stringify(Array.from(document.querySelectorAll('${reviews} [data-row]')).map((node) => ({ rowId: node.getAttribute('data-row'), state: node.getAttribute('data-state') })))`
      )));
      const summary = async () => JSON.parse(String(await execute(
        review,
        `JSON.stringify({ label: String(document.querySelector('.workspace-summary strong')?.textContent ?? ''),
          workspaceId: String(document.querySelector('.workspace-summary small')?.textContent ?? '') })`
      )));
      const pageCase = async () => (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/u.exec((await summary()).workspaceId) ?? [""])[0];
      const frame15 = async (name) => {
        await paint();
        const file = join(reviewDir, name + "-" + stamp15 + ".png");
        await writeFile(file, (await grab(name)).toPNG());
        return relative(root, file);
      };
      const clickCreate = async (label) => {
        await execute(review, `(() => {
          const input = document.querySelector('#case-label');
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(label)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          return input.value; })()`);
        await execute(review, `document.querySelector('[data-action="create-workspace"]').click()`);
      };
      const workspacePanelState = async () => JSON.parse(String(await execute(
        review,
        `JSON.stringify({
          panelState: String(document.querySelector('[data-workspace-state]')?.getAttribute('data-workspace-state') ?? ''),
          label: String(document.querySelector('.workspace-summary strong')?.textContent ?? ''),
          error: String(document.querySelector('[data-workspace-error]')?.textContent ?? ''),
          status: Array.from(document.querySelectorAll('.workspace-panel [role="status"]')).map((n) => String(n.textContent)).join(' | ') })`
      )));
      const clickOpen = async (caseRoot) => {
        openTarget = caseRoot;
        await execute(review, `document.querySelector('[data-action="open-workspace"]').click()`);
      };
      const workspaceTrace = async () => JSON.parse(String(await execute(
        review,
        `JSON.stringify(window.__wb02WorkspaceTrace ?? [])`
      )));
      const importTrace = async () => JSON.parse(String(await execute(
        review,
        `JSON.stringify(window.__wb02ImportTrace ?? [])`
      )));
      const workspaceSteps = (requestId) => readWorkspaceStepRecords().filter((row) => row.requestId === requestId);
      const openAndObserve = async (caseRoot, ms) => {
        const before = await workspacePanelState();
        const buttonBefore = String(await execute(
          review,
          `String(document.querySelector('[data-action="open-workspace"]')?.disabled)`
        ));
        const traceBefore = (await workspaceTrace()).length;
        await clickOpen(caseRoot);
        const deadline = Date.now() + ms;
        let entry = null;
        while (Date.now() < deadline) {
          const rows = await workspaceTrace();
          const opened = rows.slice(traceBefore).filter((row) => String(row.action) === "open");
          if (opened.length > 0) {
            entry = opened[opened.length - 1];
            break;
          }
          await setTimeout$1(250);
        }
        if (entry === null) return {
          before,
          buttonBefore,
          sent: false,
          entry: null,
          steps: [],
          trace: await workspaceTrace(),
          after: before
        };
        const requestId = entry.requestId;
        const settleDeadline = Date.now() + ms;
        let sent = entry;
        let steps = workspaceSteps(requestId);
        while (sent.settledAt === null && Date.now() < settleDeadline) {
          await setTimeout$1(250);
          const rows = await workspaceTrace();
          sent = rows.find((row) => String(row.requestId) === requestId) ?? sent;
          steps = workspaceSteps(requestId);
        }
        return {
          before,
          buttonBefore,
          sent: sent.suppressed !== true,
          entry: sent,
          steps,
          // The whole page trace, so the mount `status` request's send/settle times are readable
          // beside the click: a click refused `BUSY` has to be explainable by what else the panel
          // had in flight, and that is only visible if the other request is on the record too.
          trace: await workspaceTrace(),
          after: await workspacePanelState()
        };
      };
      const settleOnCase = async (label, ms = 6e4) => {
        await until(review, `String(document.querySelector('.workspace-summary strong')?.textContent ?? '') === ${JSON.stringify(label)}`, ms);
        return pageCase();
      };
      const openAndRead = async (caseRoot, label) => ({ caseId: await (async () => {
        await clickOpen(caseRoot);
        const id = await settleOnCase(label);
        await atReview();
        return id;
      })(), rows: await readRows(), text: (await execute(
        review,
        `String(document.querySelector('${reviews}').textContent)`
      )).slice(0, 200) });
      stage("15a record a decision on 甲 so the two cases differ in decision state too");
      await atReview();
      const jiaBefore = await ask(review, { ...read("review.snapshot", uiWorkspaceId) });
      assert.equal(jiaBefore.ok, true, "the snapshot of 甲 failed: " + JSON.stringify(jiaBefore.error));
      const jiaView = jiaBefore.result.decision ?? {};
      const jiaEntries = jiaView.entries ?? [];
      assert.ok(jiaEntries.length > 0, "甲 has no rows to switch with");
      if (jiaEntries[0].state === "undecided") {
        const records = jiaView.records ?? [];
        const decided = await ask(review, write("review.decide", {
          kind: "keep",
          rowId: jiaEntries[0].rowId,
          actor: "窗口验收",
          expectedDecisionDigest: records.length === 0 ? SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST : decisionTrailDigest({ records }),
          reviewContextDigest: await reviewContextDigest(jiaBefore.result.review)
        }, uiWorkspaceId));
        assert.equal(decided.ok, true, "the decision on 甲 was refused: " + JSON.stringify(decided.error));
      }
      readings.reviewSwitchJiaRows = await readRows();
      stage("15b create 乙 through the page, with unlike material");
      openTarget = uiCaseRoot;
      await clickCreate(YI_LABEL);
      const yiWorkspaceId = await settleOnCase(YI_LABEL);
      assert.notEqual(yiWorkspaceId, uiWorkspaceId, "the page created a case that is not a new case");
      const { caseRoot: yiCaseRoot } = await info.store.importContext(yiWorkspaceId);
      const yiMaterialId = await prepareMaterial(yiCaseRoot, yiWorkspaceId, MATERIAL_B);
      stage("15c 乙 through the real path (policy.set, scan.run, resolve.run)");
      const yiPolicy = await ask(review, read("policy.get", yiWorkspaceId));
      assert.equal(yiPolicy.ok, true, `policy.get on 乙 failed: ${JSON.stringify(yiPolicy.error)}`);
      const yiSet = await ask(review, write("policy.set", {
        expectedPolicyDigest: String(yiPolicy.result?.policyDigest ?? ""),
        policy: {
          policyVersion: sensitiveCategoryCatalog.policyVersion,
          enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id)
        }
      }, yiWorkspaceId));
      assert.equal(yiSet.ok, true, `policy.set on 乙 failed: ${JSON.stringify(yiSet.error)}`);
      const yiScan = await ask(review, write("scan.run", {
        policyDigest: String(yiSet.result?.policyDigest ?? ""),
        materialIds: [yiMaterialId],
        timeoutMs: 18e4,
        clientToken: randomUUID()
      }, yiWorkspaceId));
      assert.equal(yiScan.ok, true, `scan.run on 乙 failed: ${JSON.stringify(yiScan.error)}`);
      const { policyDigest: _yiPolicyDigest, ...yiReceiptFields } = yiScan.result;
      const yiResolve = await ask(review, write("resolve.run", {
        scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(yiReceiptFields))
      }, yiWorkspaceId));
      assert.equal(yiResolve.ok, true, `resolve.run on 乙 failed: ${JSON.stringify(yiResolve.error)}`);
      stage("15d 甲 → 乙 → 甲, each time through the page, each time by the case we asked for");
      const jia = await openAndRead(uiCaseRoot, "窗口验收复核案件");
      readings.reviewSwitchJia = { caseId: jia.caseId, rows: jia.rows, text: jia.text };
      const jiaShot1 = await frame15("review-switch-jia");
      assert.equal(jia.caseId, uiWorkspaceId, "the page is not on 甲: " + jia.caseId);
      assert.ok(jia.rows.length > 0, "甲 has no rows on the page");
      assert.ok(
        jia.rows.some((row) => row.state === "keep"),
        "甲 lost its decision: " + JSON.stringify(jia.rows)
      );
      const yi = await openAndRead(yiCaseRoot, YI_LABEL);
      readings.reviewSwitchYi = { caseId: yi.caseId, rows: yi.rows, text: yi.text };
      const yiShot = await frame15("review-switch-yi");
      assert.equal(yi.caseId, yiWorkspaceId, "the page is not on 乙: " + yi.caseId);
      assert.ok(yi.rows.length > 0, "乙 has no rows on the page");
      assert.deepEqual(
        [...new Set(yi.rows.map((row) => row.state))],
        ["undecided"],
        "乙 shows a decision that belongs to the other case: " + JSON.stringify(yi.rows)
      );
      const jiaRowIds = new Set(jia.rows.map((row) => row.rowId));
      assert.equal(
        yi.rows.some((row) => jiaRowIds.has(row.rowId)),
        false,
        "the page still draws 甲's rows after switching to 乙: stale content, or no switch"
      );
      const back = await openAndRead(uiCaseRoot, "窗口验收复核案件");
      readings.reviewSwitchBackJia = { caseId: back.caseId, rows: back.rows, text: back.text };
      assert.equal(back.caseId, uiWorkspaceId, "the page is not back on 甲: " + back.caseId);
      assert.deepEqual(back.rows, jia.rows, "甲 does not read the same after 乙: " + JSON.stringify(back.rows));
      assert.ok(back.rows.some((row) => row.state === "keep"), "甲 lost its decision after the round trip");
      stage("15e in flight: hold 甲's read in its lock, leave the review page, open 乙, then release 甲");
      const readingsFor = (workspaceId, mark) => readCaseFailureDiagnostics().filter((row) => typeof row.seq === "number" && row.seq > mark && row.action === "review.snapshot" && row.workspaceId === workspaceId);
      const outstandingOf = (rows) => {
        const kinds = /* @__PURE__ */ new Map();
        for (const row of rows) kinds.set(row.requestId, (kinds.get(row.requestId) ?? /* @__PURE__ */ new Set()).add(row.kind));
        return [...kinds.values()].filter((seen) => !seen.has("answered") && !seen.has("thrown") && !seen.has("out-bound")).length;
      };
      const waitForTerminal = async (workspaceId, mark, ms) => {
        const deadline = Date.now() + ms;
        for (; ; ) {
          const rows = readingsFor(workspaceId, mark);
          const terminal = rows.filter((row) => row.kind !== "received").map((row) => ({ requestId: row.requestId, kind: row.kind, code: row.code }));
          if (terminal.length > 0) return { terminal, outstanding: outstandingOf(rows) };
          if (Date.now() >= deadline) return { terminal, outstanding: outstandingOf(rows), timedOut: true };
          await setTimeout$1(100);
        }
      };
      let releaseSpot = () => void 0;
      const spotMark = diagnosticMark(readCaseFailureDiagnostics());
      spotGate = () => new Promise((done) => {
        releaseSpot = done;
      });
      spotHeld = 0;
      let spotArmed = true;
      try {
        await execute(review, `location.hash = '#workspace'`);
        await setTimeout$1(50);
        await execute(review, `location.hash = '#review'`);
        const armedBy = Date.now() + 3e4;
        while (spotHeld === 0 && Date.now() < armedBy) await setTimeout$1(50);
        assert.equal(spotHeld, 1, "no read of 甲 was held, so nothing was in flight");
        const inFlight = { outstanding: outstandingOf(readingsFor(uiWorkspaceId, spotMark)) };
        readings.reviewSwitchInFlight = inFlight;
        assert.equal(
          inFlight.outstanding,
          1,
          'the held read is not visible as an outstanding request, so "in flight" is not established'
        );
        readings.reviewSwitchSwitchButtonWhileReading = String(await execute(
          review,
          `String(document.querySelector('[data-action="open-workspace"]').disabled)`
        ));
        await execute(review, `location.hash = '#workspace'`);
        await until(review, `document.querySelector('[data-action="open-workspace"]').disabled === false`, 2e4);
        assert.equal(
          outstandingOf(readingsFor(uiWorkspaceId, spotMark)),
          1,
          "the read stopped being outstanding just because the page left the review step"
        );
        const opened = await openAndObserve(yiCaseRoot, 6e4);
        readings.reviewSwitchOpenWhileInFlight = opened;
        const openSteps = opened.steps.map((row) => ({ step: row.step, outcome: row.outcome, code: row.code }));
        readings.reviewSwitchOpenSteps = openSteps;
        readings.reviewSwitchPanelTrace = opened.trace.map((row) => ({
          requestId: row.requestId,
          action: row.action,
          sentAt: row.sentAt,
          settledAt: row.settledAt,
          ok: row.response?.ok ?? null,
          code: row.response?.code ?? null,
          suppressed: row.suppressed
        }));
        const guardRows = readWorkspaceGuardRecords();
        const clickedGuard = guardRows.filter((row) => row.requestId === opened.entry?.requestId);
        const guardRefusal = clickedGuard.find((row) => row.kind === "refused");
        readings.reviewSwitchOpenHolder = guardRefusal ? {
          holderAction: guardRefusal.holderAction,
          holderRequestId: guardRefusal.holderRequestId,
          holderHeldMs: guardRefusal.holderHeldMs,
          code: guardRefusal.code
        } : null;
        readings.reviewSwitchGuardRecords = guardRows.map((row) => ({
          seq: row.seq,
          kind: row.kind,
          action: row.action,
          requestId: row.requestId,
          holderAction: row.holderAction,
          holderRequestId: row.holderRequestId,
          holderHeldMs: row.holderHeldMs,
          code: row.code,
          at: row.at
        }));
        readings.reviewSwitchGuardDropped = readWorkspaceGuardDropped();
        readings.reviewSwitchImportTrace = (await importTrace()).map((row) => ({
          requestId: row.requestId,
          action: row.action,
          sentAt: row.sentAt,
          settledAt: row.settledAt,
          ok: row.response?.ok ?? null,
          code: row.response?.code ?? null,
          suppressed: row.suppressed
        }));
        const holderOnPage = readings.reviewSwitchImportTrace.find((row) => row.requestId === guardRefusal?.holderRequestId);
        readings.reviewSwitchOpenHolderOnPage = guardRefusal?.holderRequestId ? {
          known: holderOnPage !== void 0,
          action: holderOnPage?.action ?? null,
          settledAt: holderOnPage?.settledAt ?? null,
          unsettledAtClick: holderOnPage ? holderOnPage.settledAt === null : null
        } : null;
        if (openSteps.some((row) => row.code === "BUSY")) {
          assert.ok(
            guardRefusal,
            "the switch was refused BUSY but the guard recorded no refusal for it, so the holder is unknowable: " + JSON.stringify(clickedGuard)
          );
          assert.ok(
            guardRefusal.holderRequestId,
            'the guard refusal named no holder, so "which request held it" is still unanswered: ' + JSON.stringify(guardRefusal)
          );
        }
        assert.equal(
          opened.buttonBefore === "false",
          true,
          "the open button was not usable at click time: " + opened.buttonBefore
        );
        assert.equal(
          opened.sent,
          true,
          "the click was swallowed before it became a request, so nothing was asked of Main: " + JSON.stringify(opened.entry)
        );
        const sentEntry = opened.entry;
        assert.ok(sentEntry !== null, "the page recorded no request at all");
        const received = opened.steps.find((row) => row.step === "received");
        assert.ok(received, "Main has no record of this request at all, so it never arrived");
        const refusedStep = opened.steps.find((row) => row.outcome === "refused");
        assert.equal(
          refusedStep,
          void 0,
          `Main refused the switch at ${refusedStep?.step}: ${refusedStep?.code}`
        );
        assert.deepEqual(
          openSteps.map((row) => row.step),
          ["received", "beginDraining", "reclaimAll", "open", "settle", "answered"],
          "the switch did not walk §4.11's sequence: " + JSON.stringify(openSteps)
        );
        assert.equal(
          sentEntry.response?.ok,
          true,
          "the page did not receive a success: " + JSON.stringify(sentEntry.response)
        );
        assert.equal(
          sentEntry.response?.workspaceId,
          yiWorkspaceId,
          "the page received a case that was not 乙: " + JSON.stringify(sentEntry.response)
        );
        assert.equal(
          opened.after.label,
          YI_LABEL,
          "the panel did not draw 乙 after a successful open: " + JSON.stringify(opened.after)
        );
        await settleOnCase(YI_LABEL);
        await atReview();
        const beforeRelease = { caseId: await pageCase(), rows: await readRows() };
        readings.reviewSwitchBeforeRelease = {
          ...beforeRelease,
          outstandingJia: outstandingOf(readingsFor(uiWorkspaceId, spotMark))
        };
        assert.equal(beforeRelease.caseId, yiWorkspaceId, "the page is not on 乙: " + beforeRelease.caseId);
        assert.deepEqual(
          [...new Set(beforeRelease.rows.map((row) => row.state))],
          ["undecided"],
          "乙 shows a decision that belongs to 甲: " + JSON.stringify(beforeRelease.rows)
        );
        assert.equal(
          beforeRelease.rows.some((row) => jiaRowIds.has(row.rowId)),
          false,
          "乙 draws 甲's rows: " + JSON.stringify(beforeRelease.rows)
        );
        const beforeShot = await frame15("review-switch-yi-before-late");
        releaseSpot();
        spotArmed = false;
        const ended = await waitForTerminal(uiWorkspaceId, spotMark, 3e4);
        readings.reviewSwitchLateJiaAnswer = ended;
        assert.equal(
          ended.timedOut,
          void 0,
          'the late read produced no terminal record, so "it ended" is not established: ' + JSON.stringify(ended)
        );
        assert.deepEqual(
          ended.terminal.map((row) => row.code),
          ["FORBIDDEN"],
          "the late answer was not refused by the session epoch: " + JSON.stringify(ended.terminal)
        );
        assert.equal(ended.outstanding, 0, "the request is still outstanding after its terminal record");
        const samples = [];
        for (let index = 0; index < 6; index += 1) {
          samples.push({ caseId: await pageCase(), rows: await readRows() });
          await setTimeout$1(1e3);
        }
        readings.reviewSwitchAfterLateSamples = samples;
        for (const [index, sample] of samples.entries()) {
          assert.equal(sample.caseId, yiWorkspaceId, `sample ${index}: the page left 乙`);
          assert.deepEqual(
            sample.rows,
            beforeRelease.rows,
            `sample ${index}: the page changed after 甲's late answer`
          );
        }
        const afterShot = await frame15("review-switch-after-late");
        const counted = countAttemptsByWorkspace(
          readCaseFailureDiagnostics(),
          { mark: spotMark, action: "review.snapshot", workspaceId: uiWorkspaceId }
        );
        const countedYi = countAttemptsByWorkspace(
          readCaseFailureDiagnostics(),
          { mark: spotMark, action: "review.snapshot", workspaceId: yiWorkspaceId }
        );
        readings.reviewSwitchInFlightCounts = { jia: counted, yi: countedYi };
        assert.equal(counted.complete, true, "the phase cannot be attributed: " + JSON.stringify(counted));
        assert.equal(
          counted.attempts,
          1,
          "甲 was read again after the switch, so its retries did not stop: " + JSON.stringify(counted)
        );
        assert.ok(countedYi.attempts >= 1, "乙 was never read, so this is not the switch it claims");
        annotations15.push({
          jiaShot1,
          yiShot,
          beforeShot,
          afterShot,
          jia: jia.rows.length,
          yi: yi.rows.length
        });
      } finally {
        releaseSpot();
        if (spotArmed) spotGate = null;
      }
      readings.reviewSwitchScreenshots = annotations15;
      checks.reviewSwitchStaysOnTheCurrentCase = true;
    }
    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, sha256(Buffer.from((await readFile(join(root, file), "utf8")).replace(/\r\n/g, "\n"), "utf8"))])));
    await writeFile(join(artifacts, artifactName), JSON.stringify({
      schemaVersion: 1,
      task: "WB-02",
      // **不硬编码** `passed`：状态由这次真的通过的检查聚合而来。一项没通过就是 `failed`，
      // 那样"复核步没有通过"不会被一个写死的 `passed` 盖过去（2026-09-21 用户裁定）。
      mode: reviewStepOnly ? "review-step-only" : "full",
      status: reviewStepOnly ? "partial" : Object.values(checks).every(Boolean) ? "passed" : "failed",
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      caseFailures: readCaseFailureDiagnostics(),
      runtime: {
        electron: process.versions.electron,
        platform: process.platform,
        // Recorded rather than assumed: the switch is passed by
        // tools/acceptance/run-case-window.mjs, and the artifact says whether it
        // actually arrived.  See `case-index.js` for why it is required.
        hardwareAcceleration: !app.commandLine.hasSwitch("disable-gpu")
      },
      checks,
      readings,
      sourceSha256,
      actions: [
        "policy.catalog",
        "policy.get",
        "policy.set",
        "scan.run",
        "scan.receipt",
        "resolve.run",
        "vault.seal",
        "task.status"
      ],
      // 复核步这一节另走一条：页面自己调 `review.snapshot` 与（第 3 项）`review.decide`。
      reviewStepActions: ["review.snapshot", "decisions.state", "review.decide"],
      boundaries: "Renderer -> preload contextBridge -> ipcRenderer.invoke -> contents.ipc.handle (sender check, navigation generation) -> controller.handle -> real runCaseJob -> real SidecarHost.exe + sidecar_worker.py. The native passphrase dialog is driven by tools/acceptance/answer-secret-prompt.py pressing its real controls - automation into the actual EDIT/OK/Cancel controls, with the synthetic passphrase supplied on that driver's command line; collectSecret remains the production collector, so no passphrase is handed to the seal directly. The folder picker is the one substituted seam.",
      hardwareAcceleration: "disabled by `--disable-gpu` (see tools/acceptance/case-index.js); this reading covers the software-rendering condition only and says nothing about default GPU mode"
    }, null, 2) + "\n");
    console.log(JSON.stringify({
      task: "WB-02",
      runId,
      mode: reviewStepOnly ? "review-step-only" : "full",
      status: reviewStepOnly ? "partial" : Object.values(checks).every(Boolean) ? "passed" : "failed",
      checks
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeFile(join(artifacts, failureName), JSON.stringify({
      schemaVersion: 1,
      task: "WB-02",
      status: "failed",
      failedAtStage: currentStage,
      message,
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      sealDiagnostics,
      checks,
      readings,
      caseFailures: readCaseFailureDiagnostics()
    }, null, 2) + "\n").catch(() => void 0);
    throw error;
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    try {
      await rm(info.base, { recursive: true, force: true });
    } catch (error) {
      console.error(`clean-up left ${child}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
