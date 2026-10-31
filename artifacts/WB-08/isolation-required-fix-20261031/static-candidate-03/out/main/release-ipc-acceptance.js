import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { resolve, join, relative, dirname, isAbsolute } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { app } from "electron";
import { W as WorkspaceStore, C as CaseSessionRegistry, n as nativeCaseChannel, P as PathGrantService, A as nativeReleaseChannel, N as NativeHostTransport, c as createMainWindow, m as createWorkspaceController, s as sensitiveCategoryCatalog, b as caseScanReceiptSchema, p as sensitiveReviewViewSchema, q as sensitiveDecisionViewSchema, h as reviewContextDigest, g as decisionTrailDigest, D as readinessPreviewDigest, E as releasePlanViewSchema, F as releasePublishedSchema, G as accessGrantViewSchema, H as releaseRollbackViewSchema, I as releaseStatusViewSchema, J as accessReadBoundarySchema, K as accessMaterialDisplaySchema, L as accessRevokeViewSchema, r as readCaseFailureDiagnostics, o as canonicalJson } from "./chunks/window-ktWJl__-.js";
import { p as prepareCaseMaterial } from "./chunks/acceptance-material-DlOrjlWm.js";
import { s as stageSealedOcrRoute } from "./chunks/acceptance-ocr-B0nmWKyy.js";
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
const measuredWindowMs = Object.freeze({
  reviewedReadiness: 161005,
  finalPlan: 189893,
  prePublication: 1006040,
  readyPlanGrantObserved: 1025193,
  readyPlanTailObserved: 67133,
  publisherWorker: 6e5,
  publisherAclLease: 9e5
});
const caseWindowBudgetMs = Object.freeze({
  ordinary: 21e4,
  readiness: 3e5,
  finalPlan: 3e5
});
const releaseWindowBudgetMs = Object.freeze({
  planBlocked: 3e5,
  planReady: 13e5,
  publishStale: 3e5,
  publishReady: 19e5,
  rollback: 103e4,
  status: 3e5,
  accessGrant: 3e5,
  accessRead: 3e5,
  accessRevoke: 6e4
});
function releaseBudgetKind(action, scenario = "normal") {
  if (action === "release.plan") return scenario === "blocked" ? "planBlocked" : "planReady";
  if (action === "release.publish") return scenario === "stale" ? "publishStale" : "publishReady";
  if (action === "release.rollback") return "rollback";
  if (action === "release.status") return "status";
  if (action === "access.grant") return "accessGrant";
  if (action === "access.read") return "accessRead";
  if (action === "access.revoke") return "accessRevoke";
  throw new Error(`No WB-04a window budget for ${action}`);
}
const phaseMargin = 3e5;
Object.freeze({
  publish: measuredWindowMs.prePublication + phaseMargin + releaseWindowBudgetMs.planBlocked + releaseWindowBudgetMs.planReady + releaseWindowBudgetMs.publishStale + releaseWindowBudgetMs.publishReady + releaseWindowBudgetMs.status,
  restart: phaseMargin + 2 * releaseWindowBudgetMs.status + caseWindowBudgetMs.readiness + releaseWindowBudgetMs.planReady + releaseWindowBudgetMs.publishReady + releaseWindowBudgetMs.rollback + 4 * releaseWindowBudgetMs.accessGrant + 8 * releaseWindowBudgetMs.accessRead + releaseWindowBudgetMs.accessRevoke,
  missingWitness: phaseMargin + releaseWindowBudgetMs.planBlocked,
  prepare: measuredWindowMs.prePublication + caseWindowBudgetMs.readiness + phaseMargin,
  diagnoseReviewed: phaseMargin + releaseWindowBudgetMs.planBlocked
});
const repo = resolve(__dirname, "../..");
const workRoot = process.env.WB04A_RELEASE_ROOT ?? "";
const runId = process.env.WB04A_RELEASE_RUN_ID ?? "";
const phase = process.env.WB04A_RELEASE_PHASE ?? "";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const digestOf = (value) => sha(Buffer.from(canonicalJson(value), "utf8"));
const started = Date.now();
const stage = (label) => {
  activeStage = label;
  process.stdout.write(`[wb04a-release +${Date.now() - started}ms] ${label}
`);
};
let activeStage = "(none)";
const boundaryTimeline = [];
const caseCallTimeline = [];
function boundaryCode(value, fallback) {
  if (value && typeof value === "object") {
    const candidate = "error" in value && value.error && typeof value.error === "object" && "code" in value.error ? value.error.code : "code" in value ? value.code : null;
    if (typeof candidate === "string" && /^[A-Z][A-Z0-9_]{1,80}$/u.test(candidate))
      return candidate;
    if ("ok" in value && value.ok === true) return "OK";
  }
  return fallback;
}
async function traceBoundary(operation, invoke) {
  const callId = randomUUID();
  const emit = (phase2, code) => {
    const event = {
      callId,
      operation,
      phase: phase2,
      elapsedMs: Date.now() - started,
      ...code ? { code } : {}
    };
    boundaryTimeline.push(event);
    process.stdout.write(`[wb04a-boundary +${event.elapsedMs}ms] ${operation} ${phase2}${code ? ` ${code}` : ""}
`);
  };
  emit("entry");
  try {
    const answer = await invoke();
    emit("exit", boundaryCode(answer, "OK"));
    return answer;
  } catch (error) {
    emit("error", boundaryCode(error, "UNNAMED_ERROR"));
    throw error;
  }
}
function checkedRoot() {
  const rel = relative(repo, workRoot).replaceAll("\\", "/");
  assert.ok(workRoot.startsWith(`${repo}\\`) && !isAbsolute(rel) && /^\.wb04a-release-[A-Za-z0-9]+$/u.test(rel), "unsafe release acceptance root");
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  assert.ok([
    "publish",
    "restart",
    "missing-witness",
    "prepare",
    "diagnose-reviewed",
    "repeat"
  ].includes(phase));
}
async function execute(window, script, ms = 21e4) {
  return await Promise.race([
    window.webContents.executeJavaScript(script, true),
    setTimeout$1(ms).then(() => {
      throw new Error(`renderer timeout: ${script.slice(0, 80)}`);
    })
  ]);
}
async function until(window, script, ms = 6e4) {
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
  await until(window, `typeof window.caseActions?.request === 'function'
    && typeof window.caseRelease?.request === 'function'
    && typeof window.caseWorkspace?.request === 'function'
    && typeof require === 'undefined' && typeof process === 'undefined'`);
}
const request = (workspaceId, action, extra = {}) => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...extra });
const caseAsk = (window, input) => execute(
  window,
  `window.caseActions.request(${JSON.stringify(input)})`,
  input.action === "review.readiness" ? caseWindowBudgetMs.readiness : input.action === "region.final-plan" ? caseWindowBudgetMs.finalPlan : caseWindowBudgetMs.ordinary
);
async function releaseAsk(window, input, scenario = "normal") {
  const budget = releaseWindowBudgetMs[releaseBudgetKind(String(input.action), scenario)];
  const retryable = input.action === "release.plan" || input.action === "release.status";
  for (let attempt = 0; attempt < (retryable ? 4 : 1); attempt += 1) {
    stage(`release request ${String(input.action)} attempt ${attempt + 1}`);
    const request2 = { ...input, requestId: attempt ? randomUUID() : input.requestId };
    const answer = await execute(
      window,
      `window.caseRelease.request(${JSON.stringify(request2)})`,
      budget
    );
    stage(`release answer ${String(input.action)} ${answer.ok ? "ok" : answer.error?.code ?? "unknown"}`);
    if (answer.ok || answer.error?.code !== "BUSY" || !retryable || attempt === 3)
      return answer;
    await setTimeout$1(500 * (attempt + 1));
  }
  throw new Error("unreachable release retry");
}
const workspaceAsk = (window, action, extra = {}) => execute(
  window,
  `window.caseWorkspace.request(${JSON.stringify({
    protocolVersion: 1,
    requestId: randomUUID(),
    action,
    ...extra
  })})`
);
async function caseOk(window, input) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const begin = Date.now() - started;
    stage(`case request ${String(input.action)} attempt ${attempt + 1}`);
    const answer = await caseAsk(window, {
      ...input,
      requestId: attempt ? randomUUID() : input.requestId
    });
    const end = Date.now() - started;
    caseCallTimeline.push({
      action: String(input.action),
      attempt: attempt + 1,
      startedMs: begin,
      completedMs: end,
      code: answer.ok ? "OK" : answer.error?.code ?? "UNNAMED_ERROR"
    });
    stage(`case answer ${String(input.action)} ${answer.ok ? "OK" : answer.error?.code ?? "UNNAMED_ERROR"} ${end - begin}ms`);
    if (answer.ok) return answer.result ?? {};
    if (answer.error?.code !== "BUSY" || attempt === 3)
      assert.fail(`${String(input.action)}: ${JSON.stringify(answer.error)}`);
    await setTimeout$1(500 * (attempt + 1));
  }
  throw new Error("unreachable case retry");
}
async function click(window, selector, ms = 6e4) {
  await until(window, `(() => { const button=document.querySelector(${JSON.stringify(selector)});
    if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
    button.click(); return true; })()`, ms);
}
async function review(window) {
  await execute(window, `location.hash='#workspace'`);
  await setTimeout$1(50);
  await execute(window, `location.hash='#review'`);
  await until(window, `document.querySelector('[data-panel="review"]') !== null`);
  await until(window, `document.querySelector('[data-panel="review"]')?.getAttribute('data-busy') === 'false'`);
}
async function screenshot(window) {
  window.show();
  window.focus();
  await execute(window, `new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  const path = join(repo, "artifacts", "WB-04", `release-${phase}-${runId}.png`);
  const bytes = (await window.webContents.capturePage()).toPNG();
  assert.ok(bytes.length > 100);
  await writeFile(path, bytes);
  return {
    path,
    sha256: sha(await readFile(path)),
    windowId: window.id,
    webContentsId: window.webContents.id
  };
}
async function treeDigest(root) {
  const pieces = [];
  async function walk(path) {
    for (const name of (await readdir(path)).sort()) {
      const child = join(path, name), info = await stat(child);
      const key = relative(root, child).replaceAll("\\", "/");
      if (info.isDirectory()) {
        pieces.push(`d:${key}`);
        await walk(child);
      } else if (info.isFile()) pieces.push(`f:${key}:${sha(await readFile(child))}`);
      else throw new Error(`unexpected publication object: ${key}`);
    }
  }
  await walk(root);
  return sha(Buffer.from(pieces.join("\n"), "utf8"));
}
async function assertNoPlanJobs(caseRoot) {
  const intermediate = join(caseRoot, "02_解析中间产物");
  if (!existsSync(intermediate)) return;
  const jobs = (await readdir(intermediate, { withFileTypes: true })).filter((entry) => entry.isDirectory() && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(entry.name));
  for (const job of jobs) {
    assert.equal(
      existsSync(join(intermediate, job.name, "publish-safe-text")),
      false,
      `release.plan retained its safe text job ${job.name}`
    );
  }
}
async function verifyVersion(root, releaseId, manifestSha256) {
  const pointer = JSON.parse(await readFile(join(root, "current.json"), "utf8"));
  assert.equal(pointer.releaseId, releaseId);
  assert.equal(pointer.manifestSha256, manifestSha256);
  const version = join(root, "versions", releaseId);
  const manifestBytes = await readFile(join(version, "manifest.json"));
  assert.equal(sha(manifestBytes), manifestSha256);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  assert.equal(manifest.releaseId, releaseId);
  assert.ok(manifest.entries.length >= 3);
  const checked = [];
  for (const entry of manifest.entries) {
    assert.ok(/^(?:documents\/[^\\/:*?"<>|\x00-\x1f]+\.md|tables\/[^\\/:*?"<>|\x00-\x1f]+\.json|assets\/[^\\/:*?"<>|\x00-\x1f]+\.png|safety-report\.json|案件材料索引\.md)$/u.test(entry.path));
    const file = join(version, ...entry.path.split("/"));
    const bytes = await readFile(file);
    assert.equal(bytes.length, entry.byteSize);
    assert.equal(sha(bytes), entry.digest);
    checked.push({ path: entry.path, sha256: entry.digest });
  }
  return { pointerSha256: sha(await readFile(join(root, "current.json"))), entries: checked };
}
async function run() {
  checkedRoot();
  const artifactRoot = join(repo, "artifacts", "WB-04");
  await mkdir(artifactRoot, { recursive: true });
  const savedPath = join(workRoot, "saved.json");
  const saved = ["restart", "diagnose-reviewed", "repeat"].includes(phase) ? JSON.parse(await readFile(savedPath, "utf8")) : null;
  const store = new WorkspaceStore(join(workRoot, "internal"), "1.0.0");
  const diagnosticRoot = process.env.WB04A_DIAGNOSTIC_ROOT;
  if (diagnosticRoot) assert.equal(resolve(diagnosticRoot), join(workRoot, "diagnostic-runtime"));
  const roots = { installRoot: diagnosticRoot ?? repo, recoveryRoot: join(workRoot, "recovery") };
  const session = new CaseSessionRegistry();
  const caseChannel = nativeCaseChannel(store, { ...roots, scanTimeoutMs: 6e4 }, session);
  const originalCaseHandle = caseChannel.controller.handle;
  caseChannel.controller.handle = new Proxy(originalCaseHandle, { apply(target, thisArg, args) {
    const action = args[0]?.action;
    return action === "review.readiness" ? traceBoundary(
      "case.handle.review.readiness",
      async () => await Reflect.apply(target, thisArg, args)
    ) : Reflect.apply(target, thisArg, args);
  } });
  const originalSnapshot = caseChannel.controller.withReleasePlanSnapshot;
  caseChannel.controller.withReleasePlanSnapshot = new Proxy(
    originalSnapshot,
    { apply(target, thisArg, args) {
      return traceBoundary(
        "case.withReleasePlanSnapshot",
        async () => await Reflect.apply(target, thisArg, args)
      );
    } }
  );
  for (const method of ["grantPlanner", "applyAcl"]) {
    const original = PathGrantService.prototype[method];
    PathGrantService.prototype[method] = new Proxy(
      original,
      { apply(target, thisArg, args) {
        return traceBoundary(
          `path-grant.${method}`,
          async () => await Reflect.apply(target, thisArg, args)
        );
      } }
    );
  }
  const releaseChannel = nativeReleaseChannel(store, caseChannel, roots);
  const originalReleaseHandle = releaseChannel.controller.handle;
  releaseChannel.controller.handle = new Proxy(
    originalReleaseHandle,
    { apply(target, thisArg, args) {
      return traceBoundary(
        "release.handle",
        async () => await Reflect.apply(target, thisArg, args)
      );
    } }
  );
  const diagnostics = [];
  const diagnosticTimeline = [];
  const jobs = /* @__PURE__ */ new WeakMap();
  const workerFailures = [];
  const originalSend = NativeHostTransport.prototype.send;
  NativeHostTransport.prototype.send = function(raw) {
    const frame = raw;
    if (frame.type === "request" && typeof frame.method === "string") {
      jobs.set(this, { method: frame.method, outputPath: frame.params?.outputPath, jobId: frame.jobId });
      diagnosticTimeline.push({ elapsedMs: Date.now() - started, event: `request:${frame.method}:${frame.jobId}` });
    }
    originalSend.call(this, raw);
  };
  const originalEmit = NativeHostTransport.prototype.emit;
  NativeHostTransport.prototype.emit = function(event, ...args) {
    if (event === "message") {
      const frame = args[0];
      const eventName = `host:${frame?.type ?? "unknown"}:${frame?.result?.operation ?? frame?.error?.code ?? frame?.stage ?? frame?.event ?? ""}`;
      diagnostics.push(eventName);
      diagnosticTimeline.push({ elapsedMs: Date.now() - started, event: eventName });
      if (frame?.type === "error") {
        const job = jobs.get(this);
        let detail = null;
        if (diagnosticRoot && job?.outputPath && relative(workRoot, job.outputPath).replaceAll("\\", "/").match(/^internal\/[a-f0-9-]{36}\/02_解析中间产物\/[a-f0-9-]{36}$/u)) {
          try {
            detail = JSON.parse(readFileSync(join(job.outputPath, "worker-diagnostic.json"), "utf8"));
          } catch {
          }
        }
        workerFailures.push({ ...job, code: frame.error?.code ?? frame.code, detail });
      }
    }
    return originalEmit.call(this, event, ...args);
  };
  const window = createMainWindow({
    preloadPath: join(__dirname, "../preload/index.js"),
    rendererPath: join(__dirname, "../renderer/index.html"),
    show: true,
    width: 1024,
    height: 720,
    useContentSize: true,
    workspaceStore: store,
    caseChannel,
    releaseChannel,
    workspaceController: createWorkspaceController(store, async (kind) => {
      if (kind === "open") return saved?.caseRoot ?? "";
      const parent = join(workRoot, "publish", randomUUID());
      await mkdir(parent, { recursive: true });
      return parent;
    })
  });
  const checks = {};
  const readings = { pid: process.pid };
  try {
    stage(`${phase} trusted window`);
    await ready(window);
    if (phase === "missing-witness") {
      stage("create empty case and request plan without witness");
      const created = await workspaceAsk(window, "create", {
        caseLabel: "WB04a 缺失预览见证探针"
      });
      assert.equal(created.ok, true, JSON.stringify(created.error));
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.match(workspaceId, /^[a-f0-9-]{36}$/u);
      const answer = await releaseAsk(window, request(
        workspaceId,
        "release.plan",
        { expectedPreviewDigest: "0".repeat(64) }
      ), "blocked");
      readings.missingWitness = {
        ok: answer.ok,
        code: answer.error?.code ?? null,
        blockers: answer.ok && Array.isArray(answer.result?.blockers) ? answer.result.blockers : null
      };
      checks.missingWitnessAnswered = true;
      checks.windowScreenshot = true;
      readings.screenshot = await screenshot(window);
    } else if (phase === "publish" || phase === "prepare") {
      const created = await workspaceAsk(window, "create", { caseLabel: "WB04a 合成发布案件" });
      assert.equal(created.ok, true, JSON.stringify(created.error));
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.match(workspaceId, /^[a-f0-9-]{36}$/u);
      const { caseRoot, publishRoot } = await store.importContext(workspaceId);
      checks.workspaceCreatedThroughRenderer = true;
      stage("stage synthetic PDF OCR and settle review");
      const materialId = await prepareCaseMaterial(
        caseRoot,
        workspaceId,
        await readFile(join(repo, "tests/fixtures/T03.4/text-short.pdf")),
        "1.0.0",
        ".pdf"
      );
      await stageSealedOcrRoute(store, workspaceId, caseRoot, materialId);
      const loaded = ready(window);
      window.webContents.reload();
      await loaded;
      const policy = await caseOk(window, request(workspaceId, "policy.get"));
      const updated = await caseOk(window, request(workspaceId, "policy.set", {
        expectedPolicyDigest: String(policy.policyDigest),
        policy: {
          policyVersion: sensitiveCategoryCatalog.policyVersion,
          enabled: sensitiveCategoryCatalog.categories.map((item) => item.id)
        },
        clientToken: randomUUID()
      }));
      const scan = await caseOk(window, request(workspaceId, "scan.run", {
        policyDigest: String(updated.policyDigest),
        materialIds: [materialId],
        timeoutMs: 18e4,
        clientToken: randomUUID()
      }));
      const { policyDigest: _policyDigest, ...scanReceipt } = scan;
      await caseOk(window, request(workspaceId, "resolve.run", {
        scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(scanReceipt)),
        clientToken: randomUUID()
      }));
      await review(window);
      const listed = sensitiveReviewViewSchema.parse(await caseOk(
        window,
        request(workspaceId, "review.list")
      ));
      for (const row of listed.rows) {
        const before = sensitiveDecisionViewSchema.parse(await caseOk(
          window,
          request(workspaceId, "decisions.state")
        ));
        await caseOk(window, request(workspaceId, "review.decide", {
          kind: "confirm",
          rowId: row.rowId,
          actor: "lawyer-1",
          expectedDecisionDigest: decisionTrailDigest(before),
          reviewContextDigest: await reviewContextDigest(listed),
          clientToken: randomUUID()
        }));
      }
      await click(window, "[data-region-plan] .region-actions button:nth-child(2)");
      await until(window, `document.querySelector('[data-final-region-plan]') !== null`, 3e5);
      await click(window, "[data-region-plan] .region-actions button:nth-child(3)");
      await until(window, `document.querySelector('[data-safe-render]') !== null`, 6e5);
      await click(window, "[data-safe-render] button:first-of-type");
      await until(window, `(() => { const image=document.querySelector('[data-safe-picture]');
        return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0; })()`, 3e5);
      const finalPlan = await caseOk(window, request(workspaceId, "region.final-plan"));
      await click(window, "[data-region-plan] .region-actions button:nth-child(4)");
      await until(window, `document.querySelector('[data-review-preview]') !== null`, 3e5);
      const preview = await caseOk(window, request(workspaceId, "review.preview"));
      const previewDigest = await readinessPreviewDigest(
        preview,
        String(finalPlan.contextDigest)
      );
      checks.reviewAndSafePageCompleted = true;
      if (phase === "prepare") {
        const preReadiness = await caseOk(window, request(
          workspaceId,
          "review.readiness",
          { expectedPreviewDigest: previewDigest }
        ));
        readings.preConfirmationReadiness = {
          ready: preReadiness.ready,
          blockers: preReadiness.blockers
        };
        await writeFile(savedPath, JSON.stringify({
          workspaceId,
          caseRoot,
          publishRoot,
          previewDigest
        }) + "\n");
        checks.reviewedCasePrepared = true;
        checks.windowScreenshot = true;
        readings.screenshot = await screenshot(window);
      } else {
        stage("unconfirmed preview blocks release plan");
        const unconfirmed = await releaseAsk(window, request(
          workspaceId,
          "release.plan",
          { expectedPreviewDigest: previewDigest }
        ), "blocked");
        readings.unconfirmedPlan = {
          ok: unconfirmed.ok,
          code: unconfirmed.error?.code ?? null
        };
        assert.equal(unconfirmed.ok, true, JSON.stringify(unconfirmed.error));
        const blocked = releasePlanViewSchema.parse(unconfirmed.result);
        assert.equal(blocked.publishable, false);
        assert.ok(blocked.blockers.includes("PREVIEW_NOT_CONFIRMED"));
        checks.unconfirmedPreviewBlocks = true;
        await click(window, "[data-region-plan] .region-actions button:nth-child(5)");
        await until(window, `document.querySelector('[data-review-preview] p[role="status"]')?.textContent?.includes('已记录') === true`, 3e5);
        checks.lawyerConfirmedPreview = true;
        stage("plan through sealed publisher worker");
        const planned = await releaseAsk(window, request(
          workspaceId,
          "release.plan",
          { expectedPreviewDigest: previewDigest }
        ));
        assert.equal(planned.ok, true, JSON.stringify(planned.error));
        const plan = releasePlanViewSchema.parse(planned.result);
        assert.equal(plan.publishable, true);
        assert.ok(plan.releaseId && plan.planDigest && plan.provenance);
        assert.ok(diagnostics.includes("host:result:plan"));
        checks.planFromSidecar = true;
        await assertNoPlanJobs(caseRoot);
        checks.planJobCleaned = true;
        readings.plan = {
          releaseId: plan.releaseId,
          planDigest: plan.planDigest,
          provenance: plan.provenance,
          previewDigest
        };
        const publishBefore = await treeDigest(dirname(publishRoot));
        const stale = await releaseAsk(window, request(workspaceId, "release.publish", {
          releaseId: plan.releaseId,
          planDigest: "0".repeat(64),
          reviewer: "lawyer-1",
          expectedPreviewDigest: previewDigest,
          clientToken: randomUUID()
        }), "stale");
        assert.equal(stale.ok, false);
        assert.equal(stale.error?.code, "SENSITIVE_RELEASE_PLAN_STALE");
        assert.equal(await treeDigest(dirname(publishRoot)), publishBefore);
        checks.staleDigestZeroWrite = true;
        stage("publish exact current plan");
        const publishIntent = request(workspaceId, "release.publish", {
          releaseId: plan.releaseId,
          planDigest: plan.planDigest,
          reviewer: "lawyer-1",
          expectedPreviewDigest: previewDigest,
          clientToken: randomUUID()
        });
        const published = await releaseAsk(window, publishIntent);
        assert.equal(published.ok, true, JSON.stringify(published.error));
        const result = releasePublishedSchema.parse(published.result);
        assert.equal(result.current.releaseId, plan.releaseId);
        assert.ok(diagnostics.includes("host:result:publish"));
        const verified = await verifyVersion(
          publishRoot,
          result.current.releaseId,
          result.current.manifestSha256
        );
        readings.published = { current: result.current, ...verified };
        checks.publishedThroughSidecar = true;
        const replayGrantAnswer = await releaseAsk(window, request(workspaceId, "access.grant", {
          ttlMs: 84e4,
          clientToken: randomUUID()
        }));
        assert.equal(replayGrantAnswer.ok, true, JSON.stringify(replayGrantAnswer.error));
        const replayGrant = accessGrantViewSchema.parse(replayGrantAnswer.result);
        const afterPublish = await treeDigest(caseRoot);
        const writers = diagnostics.filter((item) => item === "host:result:publish").length;
        const repeated = await releaseAsk(window, { ...publishIntent, requestId: randomUUID() });
        assert.equal(repeated.ok, true, JSON.stringify(repeated.error));
        assert.deepEqual(repeated.result, result);
        assert.equal(await treeDigest(caseRoot), afterPublish);
        assert.equal(diagnostics.filter((item) => item === "host:result:publish").length, writers);
        checks.sameIntentPublicationReplay = true;
        const grantAfterReplay = await releaseAsk(window, request(workspaceId, "access.read", {
          grantId: replayGrant.grantId,
          path: "AGENTS.md"
        }));
        assert.equal(grantAfterReplay.ok, true, JSON.stringify(grantAfterReplay.error));
        checks.publicationReplayPreservesGrant = true;
        checks.windowScreenshot = true;
        readings.screenshot = await screenshot(window);
        await writeFile(savedPath, JSON.stringify({
          workspaceId,
          caseRoot,
          publishRoot,
          previewDigest,
          releaseId: result.current.releaseId,
          manifestSha256: result.current.manifestSha256,
          publishIntent,
          publishedResult: result
        }) + "\n");
        stage("switch case and reject old release request");
        const switched = await workspaceAsk(window, "create", { caseLabel: "WB04a 切案负例" });
        assert.equal(switched.ok, true, JSON.stringify(switched.error));
        assert.notEqual(switched.workspace?.workspaceId, workspaceId);
        const denied = await releaseAsk(window, request(workspaceId, "release.status"));
        assert.equal(denied.ok, false);
        assert.equal(denied.error?.code, "WORKSPACE_CONFLICT");
        checks.caseSwitchRejectsOldCase = true;
        readings.switchRefusal = denied.error?.code;
      }
    } else if (phase === "repeat") {
      assert.ok(saved);
      stage("minimal reopened case: plan and second publication");
      const opened = await workspaceAsk(window, "open");
      assert.equal(opened.ok, true, JSON.stringify(opened.error));
      const planned = await releaseAsk(window, request(
        saved.workspaceId,
        "release.plan",
        { expectedPreviewDigest: saved.previewDigest }
      ));
      assert.equal(planned.ok, true, JSON.stringify(planned.error));
      const plan = releasePlanViewSchema.parse(planned.result);
      assert.equal(plan.publishable, true);
      let priorLease = null;
      let materialPath = "";
      if (process.env.WB04A_REPEAT_AGENT === "1") {
        stage("minimal published material read and active old lease");
        const pointer = JSON.parse(await readFile(join(saved.publishRoot, "current.json"), "utf8"));
        const manifest = JSON.parse(await readFile(join(saved.publishRoot, "versions", pointer.releaseId, "manifest.json"), "utf8"));
        const entry = manifest.entries.find((item) => item.path.startsWith("documents/"));
        assert.ok(entry);
        materialPath = `versions/${pointer.releaseId}/${entry.path}`;
        const firstGrant = await releaseAsk(window, request(
          saved.workspaceId,
          "access.grant",
          { ttlMs: 84e4, clientToken: randomUUID() }
        ));
        assert.equal(firstGrant.ok, true, JSON.stringify(firstGrant.error));
        const firstLease = accessGrantViewSchema.parse(firstGrant.result);
        const material = await releaseAsk(window, request(
          saved.workspaceId,
          "access.read",
          { grantId: firstLease.grantId, path: materialPath }
        ));
        assert.equal(material.ok, true, JSON.stringify(material.error));
        const revoked = await releaseAsk(window, request(
          saved.workspaceId,
          "access.revoke",
          { grantId: firstLease.grantId, clientToken: randomUUID() }
        ));
        assert.equal(revoked.ok, true);
        const prior = await releaseAsk(window, request(
          saved.workspaceId,
          "access.grant",
          { ttlMs: 84e4, clientToken: randomUUID() }
        ));
        assert.equal(prior.ok, true, JSON.stringify(prior.error));
        priorLease = accessGrantViewSchema.parse(prior.result);
        readings.priorLease = { releaseId: priorLease.releaseId, ttlMs: priorLease.ttlMs };
      }
      const answer = await releaseAsk(window, request(saved.workspaceId, "release.publish", {
        releaseId: plan.releaseId,
        planDigest: plan.planDigest,
        reviewer: "lawyer-1",
        expectedPreviewDigest: saved.previewDigest,
        clientToken: randomUUID()
      }));
      readings.secondPublication = answer;
      assert.equal(answer.ok, true, JSON.stringify(answer.error));
      checks.secondPublication = true;
      if (priorLease) {
        const refused = await releaseAsk(window, request(
          saved.workspaceId,
          "access.read",
          { grantId: priorLease.grantId, path: materialPath }
        ));
        assert.equal(refused.ok, false);
        assert.equal(refused.error?.code, "PATH_REVOKED");
        readings.previousLeaseRefusal = refused.error?.code;
      }
      if (process.env.WB04A_REPEAT_ROLLBACK === "1") {
        stage("minimal named historical version rollback");
        const before = (await readdir(join(saved.publishRoot, "versions"))).sort();
        const next = await releaseAsk(window, request(
          saved.workspaceId,
          "access.grant",
          { ttlMs: 84e4, clientToken: randomUUID() }
        ));
        assert.equal(next.ok, true, JSON.stringify(next.error));
        const nextLease = accessGrantViewSchema.parse(next.result);
        const rolled = await releaseAsk(window, request(
          saved.workspaceId,
          "release.rollback",
          { releaseId: saved.releaseId, clientToken: randomUUID() }
        ));
        assert.equal(rolled.ok, true, JSON.stringify(rolled.error));
        const rollback = releaseRollbackViewSchema.parse(rolled.result);
        assert.deepEqual(rollback.current, { releaseId: saved.releaseId, manifestSha256: saved.manifestSha256 });
        assert.deepEqual((await readdir(join(saved.publishRoot, "versions"))).sort(), before);
        const refused = await releaseAsk(window, request(
          saved.workspaceId,
          "access.read",
          { grantId: nextLease.grantId, path: "current.json" }
        ));
        assert.equal(refused.ok, false);
        assert.equal(refused.error?.code, "PATH_REVOKED");
        readings.rollback = rollback;
        readings.rollbackLeaseRefusal = refused.error?.code;
      }
    } else if (phase === "diagnose-reviewed") {
      assert.ok(saved);
      stage("open reviewed case after process restart");
      const opened = await workspaceAsk(window, "open");
      assert.equal(opened.ok, true, JSON.stringify(opened.error));
      assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
      checks.openedReviewedCase = true;
      const answer = await releaseAsk(window, request(
        saved.workspaceId,
        "release.plan",
        { expectedPreviewDigest: saved.previewDigest }
      ), "blocked");
      readings.reviewedMissingWitness = {
        ok: answer.ok,
        code: answer.error?.code ?? null,
        blockers: answer.ok && Array.isArray(answer.result?.blockers) ? answer.result.blockers : null
      };
      checks.reviewedPlanAnswered = true;
      checks.windowScreenshot = true;
      readings.screenshot = await screenshot(window);
    } else {
      assert.ok(saved);
      stage("open published case after process restart");
      const opened = await workspaceAsk(window, "open");
      assert.equal(opened.ok, true, JSON.stringify(opened.error));
      assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
      checks.openedAfterRestart = true;
      assert.ok(saved.publishIntent && saved.publishedResult);
      const beforeReplay = await treeDigest(saved.caseRoot);
      const replayWriters = diagnostics.filter((item) => item === "host:result:publish").length;
      const replayed = await releaseAsk(window, { ...saved.publishIntent, requestId: randomUUID() });
      assert.equal(replayed.ok, true, JSON.stringify(replayed.error));
      assert.deepEqual(replayed.result, saved.publishedResult);
      assert.equal(await treeDigest(saved.caseRoot), beforeReplay);
      assert.equal(diagnostics.filter((item) => item === "host:result:publish").length, replayWriters);
      checks.publicationReplayAfterRestart = true;
      const status = await releaseAsk(window, request(saved.workspaceId, "release.status"));
      assert.equal(status.ok, true, JSON.stringify(status.error));
      const view = releaseStatusViewSchema.parse(status.result);
      assert.equal(view.current?.releaseId, saved.releaseId);
      assert.equal(view.current?.manifestSha256, saved.manifestSha256);
      checks.statusMatchesPointer = true;
      readings.status = view;
      const verified = await verifyVersion(
        saved.publishRoot,
        saved.releaseId,
        saved.manifestSha256
      );
      checks.publishedManifestBytesVerified = true;
      readings.version = verified;
      const readiness = await caseOk(window, request(
        saved.workspaceId,
        "review.readiness",
        { expectedPreviewDigest: saved.previewDigest }
      ));
      assert.equal(readiness.ready, true);
      const planned = await releaseAsk(window, request(
        saved.workspaceId,
        "release.plan",
        { expectedPreviewDigest: saved.previewDigest }
      ));
      assert.equal(planned.ok, true, JSON.stringify(planned.error));
      const renewedPlan = releasePlanViewSchema.parse(planned.result);
      assert.equal(renewedPlan.publishable, true);
      assert.ok(renewedPlan.releaseId && renewedPlan.planDigest);
      checks.confirmationPersists = true;
      await assertNoPlanJobs(saved.caseRoot);
      checks.planJobCleaned = true;
      stage("grant read lease bound to published version");
      const granted = await releaseAsk(window, request(saved.workspaceId, "access.grant", {
        ttlMs: 6e5,
        clientToken: randomUUID()
      }));
      assert.equal(granted.ok, true, JSON.stringify(granted.error));
      const grant = accessGrantViewSchema.parse(granted.result);
      assert.equal(grant.releaseId, saved.releaseId);
      assert.equal(grant.manifestSha256, saved.manifestSha256);
      checks.grantBoundToCurrent = true;
      readings.grant = {
        releaseId: grant.releaseId,
        manifestSha256: grant.manifestSha256,
        ttlMs: grant.ttlMs
      };
      stage("read mutable boundary files through Main");
      for (const name of ["current.json", "AGENTS.md"]) {
        const answer = await releaseAsk(window, request(
          saved.workspaceId,
          "access.read",
          { grantId: grant.grantId, path: name }
        ));
        assert.equal(answer.ok, true, JSON.stringify(answer.error));
        const boundary = accessReadBoundarySchema.parse(answer.result);
        const bytes = await readFile(join(saved.publishRoot, name));
        assert.equal(boundary.path, name);
        assert.equal(boundary.sha256, sha(Buffer.from(boundary.text, "utf8")));
        const diskText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (name === "current.json") {
          assert.deepEqual(JSON.parse(boundary.text), JSON.parse(diskText));
          assert.equal(JSON.parse(boundary.text).releaseId, saved.releaseId);
        } else {
          assert.equal(boundary.text, diskText.replace(/\r\n/gu, "\n"));
        }
      }
      checks.mainReadsBoundaryMarkers = true;
      stage("read one sealed material through AppContainer");
      const document = verified.entries.find((item) => item.path.startsWith("documents/"));
      assert.ok(document, "published manifest has no document for Agent read");
      const materialPath = `versions/${saved.releaseId}/${document.path}`;
      const materialAnswer = await releaseAsk(window, request(
        saved.workspaceId,
        "access.read",
        { grantId: grant.grantId, path: materialPath }
      ));
      assert.equal(materialAnswer.ok, true, JSON.stringify(materialAnswer.error));
      const material = accessMaterialDisplaySchema.parse(materialAnswer.result).material;
      assert.equal(material.path, document.path);
      assert.equal(material.digest, document.sha256);
      assert.equal(
        material.byteSize,
        (await stat(join(saved.publishRoot, ...materialPath.split("/")))).size
      );
      assert.ok(diagnostics.includes("host:result:read-material"));
      checks.materialReadFromAppContainer = true;
      readings.material = {
        path: materialPath,
        digest: material.digest,
        byteSize: material.byteSize
      };
      stage("revoke and reject former lease");
      const revoked = await releaseAsk(window, request(saved.workspaceId, "access.revoke", {
        grantId: grant.grantId,
        clientToken: randomUUID()
      }));
      assert.equal(revoked.ok, true, JSON.stringify(revoked.error));
      assert.equal(accessRevokeViewSchema.parse(revoked.result).revoked, true);
      const afterRevoke = await releaseAsk(window, request(
        saved.workspaceId,
        "access.read",
        { grantId: grant.grantId, path: materialPath }
      ));
      assert.equal(afterRevoke.ok, false);
      assert.equal(afterRevoke.error?.code, "PATH_REVOKED");
      checks.revokedGrantRefused = true;
      stage("publish another version and revoke the former version lease");
      const versionsBefore = (await readdir(join(saved.publishRoot, "versions"))).sort();
      const priorLeaseAnswer = await releaseAsk(window, request(saved.workspaceId, "access.grant", {
        ttlMs: 84e4,
        clientToken: randomUUID()
      }));
      assert.equal(priorLeaseAnswer.ok, true, JSON.stringify(priorLeaseAnswer.error));
      const priorLease = accessGrantViewSchema.parse(priorLeaseAnswer.result);
      const priorLeaseStarted = Date.now();
      assert.equal(priorLease.releaseId, saved.releaseId);
      const publishedAgain = await releaseAsk(window, request(saved.workspaceId, "release.publish", {
        releaseId: renewedPlan.releaseId,
        planDigest: renewedPlan.planDigest,
        reviewer: "lawyer-1",
        expectedPreviewDigest: saved.previewDigest,
        clientToken: randomUUID()
      }));
      assert.equal(publishedAgain.ok, true, JSON.stringify(publishedAgain.error));
      const nextVersion = releasePublishedSchema.parse(publishedAgain.result);
      assert.notEqual(nextVersion.current.releaseId, saved.releaseId);
      await verifyVersion(saved.publishRoot, nextVersion.current.releaseId, nextVersion.current.manifestSha256);
      const refusedAfterPublish = await releaseAsk(window, request(saved.workspaceId, "access.read", {
        grantId: priorLease.grantId,
        path: materialPath
      }));
      assert.equal(refusedAfterPublish.ok, false);
      assert.equal(refusedAfterPublish.error?.code, "PATH_REVOKED");
      const publishLeaseElapsedMs = Date.now() - priorLeaseStarted;
      assert.ok(publishLeaseElapsedMs < priorLease.ttlMs, "expired lease does not prove publication revoked it");
      checks.versionChangeRevokesGrant = true;
      const versionsAfterPublish = (await readdir(join(saved.publishRoot, "versions"))).sort();
      assert.deepEqual(versionsAfterPublish, [...versionsBefore, nextVersion.current.releaseId].sort());
      stage("rollback through the original Main and revoke the second version lease");
      const nextLeaseAnswer = await releaseAsk(window, request(saved.workspaceId, "access.grant", {
        ttlMs: 84e4,
        clientToken: randomUUID()
      }));
      assert.equal(nextLeaseAnswer.ok, true, JSON.stringify(nextLeaseAnswer.error));
      const nextLease = accessGrantViewSchema.parse(nextLeaseAnswer.result);
      const nextLeaseStarted = Date.now();
      assert.equal(nextLease.releaseId, nextVersion.current.releaseId);
      const rollbackIntent = request(saved.workspaceId, "release.rollback", {
        releaseId: saved.releaseId,
        clientToken: randomUUID()
      });
      const rolledBack = await releaseAsk(window, rollbackIntent);
      assert.equal(rolledBack.ok, true, JSON.stringify(rolledBack.error));
      const rollback = releaseRollbackViewSchema.parse(rolledBack.result);
      assert.deepEqual(rollback.current, { releaseId: saved.releaseId, manifestSha256: saved.manifestSha256 });
      assert.equal(rollback.previousReleaseId, nextVersion.current.releaseId);
      assert.ok(diagnostics.includes("host:result:rollback"));
      checks.rollbackThroughSidecar = true;
      const rollbackGrantAnswer = await releaseAsk(window, request(saved.workspaceId, "access.grant", {
        ttlMs: 84e4,
        clientToken: randomUUID()
      }));
      assert.equal(rollbackGrantAnswer.ok, true, JSON.stringify(rollbackGrantAnswer.error));
      const rollbackGrant = accessGrantViewSchema.parse(rollbackGrantAnswer.result);
      const afterRollback = await treeDigest(saved.caseRoot);
      const rollbacks = diagnostics.filter((item) => item === "host:result:rollback").length;
      const rollbackRepeated = await releaseAsk(window, { ...rollbackIntent, requestId: randomUUID() });
      assert.equal(rollbackRepeated.ok, true, JSON.stringify(rollbackRepeated.error));
      assert.deepEqual(rollbackRepeated.result, rollback);
      assert.equal(await treeDigest(saved.caseRoot), afterRollback);
      assert.equal(diagnostics.filter((item) => item === "host:result:rollback").length, rollbacks);
      checks.sameIntentRollbackReplay = true;
      const grantAfterRollbackReplay = await releaseAsk(window, request(saved.workspaceId, "access.read", {
        grantId: rollbackGrant.grantId,
        path: "AGENTS.md"
      }));
      assert.equal(grantAfterRollbackReplay.ok, true, JSON.stringify(grantAfterRollbackReplay.error));
      checks.rollbackReplayPreservesGrant = true;
      const refusedAfterRollback = await releaseAsk(window, request(saved.workspaceId, "access.read", {
        grantId: nextLease.grantId,
        path: `versions/${nextVersion.current.releaseId}/${document.path}`
      }));
      assert.equal(refusedAfterRollback.ok, false);
      assert.equal(refusedAfterRollback.error?.code, "PATH_REVOKED");
      const rollbackLeaseElapsedMs = Date.now() - nextLeaseStarted;
      assert.ok(rollbackLeaseElapsedMs < nextLease.ttlMs, "expired lease does not prove rollback revoked it");
      checks.rollbackRevokesGrant = true;
      const statusAfterRollbackAnswer = await releaseAsk(window, request(saved.workspaceId, "release.status"));
      assert.equal(statusAfterRollbackAnswer.ok, true, JSON.stringify(statusAfterRollbackAnswer.error));
      const statusAfterRollback = releaseStatusViewSchema.parse(statusAfterRollbackAnswer.result);
      assert.deepEqual(statusAfterRollback.current, rollback.current);
      const versionsAfterRollback = (await readdir(join(saved.publishRoot, "versions"))).sort();
      assert.deepEqual(versionsAfterRollback, versionsAfterPublish);
      checks.versionsPreservedAfterRollback = true;
      readings.transitions = {
        published: nextVersion,
        rollback,
        statusAfterRollback,
        refusedAfterPublish: refusedAfterPublish.error?.code,
        refusedAfterRollback: refusedAfterRollback.error?.code,
        publishLeaseElapsedMs,
        rollbackLeaseElapsedMs,
        leaseTtlMs: 84e4,
        versionsBefore,
        versionsAfterPublish,
        versionsAfterRollback
      };
      checks.windowScreenshot = true;
      readings.screenshot = await screenshot(window);
      stage("switch case and reject old active lease");
      const second = await releaseAsk(window, request(saved.workspaceId, "access.grant", {
        ttlMs: 6e5,
        clientToken: randomUUID()
      }));
      assert.equal(second.ok, true, JSON.stringify(second.error));
      const oldGrant = accessGrantViewSchema.parse(second.result);
      const other = await workspaceAsk(window, "create", { caseLabel: "WB04a 授权切案负例" });
      assert.equal(other.ok, true, JSON.stringify(other.error));
      assert.notEqual(other.workspace?.workspaceId, saved.workspaceId);
      const afterSwitch = await releaseAsk(window, request(
        saved.workspaceId,
        "access.read",
        { grantId: oldGrant.grantId, path: materialPath }
      ));
      assert.equal(afterSwitch.ok, false);
      assert.equal(afterSwitch.error?.code, "WORKSPACE_CONFLICT");
      const reopened = await workspaceAsk(window, "open");
      assert.equal(reopened.ok, true, JSON.stringify(reopened.error));
      assert.equal(reopened.workspace?.workspaceId, saved.workspaceId);
      const afterReturn = await releaseAsk(window, request(
        saved.workspaceId,
        "access.read",
        { grantId: oldGrant.grantId, path: materialPath }
      ));
      assert.equal(afterReturn.ok, false);
      assert.equal(afterReturn.error?.code, "PATH_REVOKED");
      checks.caseSwitchRevokesGrant = true;
    }
    const verdict = {
      task: "WB-04a",
      phase,
      runId,
      status: ["missing-witness", "prepare", "diagnose-reviewed", "repeat"].includes(phase) ? "observed" : "passed",
      checks
    };
    await writeFile(join(artifactRoot, `release-${phase}-${runId}.json`), JSON.stringify({
      ...verdict,
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      readings,
      diagnostics,
      diagnosticTimeline,
      boundaryTimeline,
      caseCallTimeline,
      workerFailures,
      boundary: "real Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; synthetic input staged before window journey"
    }, null, 2) + "\n");
    console.log(JSON.stringify(verdict));
  } catch (error) {
    await writeFile(join(artifactRoot, `release-${phase}-failure-${runId}.json`), JSON.stringify({
      task: "WB-04a",
      phase,
      runId,
      status: "failed",
      stage: activeStage,
      elapsedMs: Date.now() - started,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
      checks,
      readings,
      diagnostics,
      diagnosticTimeline,
      boundaryTimeline,
      caseCallTimeline,
      workerFailures,
      caseFailureDiagnostics: readCaseFailureDiagnostics()
    }, null, 2) + "\n").catch(() => void 0);
    throw error;
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
