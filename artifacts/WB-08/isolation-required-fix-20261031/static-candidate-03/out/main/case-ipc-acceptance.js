import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { app } from "electron";
import { W as WorkspaceStore, C as CaseSessionRegistry, n as nativeCaseChannel, j as readWorkspaceStepRecords, r as readCaseFailureDiagnostics, p as sensitiveReviewViewSchema, q as sensitiveDecisionViewSchema, h as reviewContextDigest, g as decisionTrailDigest, t as commitContainerSchema, c as createMainWindow, m as createWorkspaceController, s as sensitiveCategoryCatalog, b as caseScanReceiptSchema, o as canonicalJson } from "./chunks/window-ktWJl__-.js";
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
const root = resolve(__dirname, "../..");
const workRoot = process.env.WB03_ACCEPT_ROOT ?? "";
const runId = process.env.WB03_ACCEPT_RUN_ID ?? "";
const phase = process.env.WB03_ACCEPT_PHASE ?? "";
const TEXT = "此处保密事项需要处理。电话 13800000000。\n";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const digestOf = (value) => sha256(Buffer.from(canonicalJson(value), "utf8"));
const stage = (name) => {
  currentStage = name;
  process.stdout.write(`[wb03] ${name}
`);
};
let currentStage = "(none)";
function acceptRoot() {
  const relative = workRoot.replaceAll("\\", "/").slice(root.replaceAll("\\", "/").length + 1);
  assert.ok(
    workRoot.startsWith(`${root}\\`) && /^\.wb03-case-ipc-[a-zA-Z0-9]+$/u.test(relative),
    "unsafe WB-03 acceptance root"
  );
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  assert.ok([
    "write",
    "restart",
    "verify-revoked",
    "review-ui",
    "review-ui-restart",
    "safe-image",
    "safe-image-restart"
  ].includes(phase));
}
const execute = async (window, script, ms = 21e4) => await Promise.race([
  window.webContents.executeJavaScript(script, true),
  setTimeout$1(ms).then(() => {
    throw new Error(`renderer timeout: ${script.slice(0, 80)}`);
  })
]);
async function until(window, script, ms = 35e3) {
  const deadline = Date.now() + ms;
  let last;
  while (Date.now() < deadline) {
    last = await execute(window, script, 1e4);
    if (last) return;
    await setTimeout$1(35);
  }
  throw new Error(`renderer condition timed out: ${script}; last=${JSON.stringify(last)}`);
}
const request = (workspaceId, action, rest = {}) => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...rest });
const ask = (window, input) => execute(window, `window.caseActions.request(${JSON.stringify(input)})`);
async function ok(window, input) {
  const answer = await ask(window, input);
  assert.equal(answer.ok, true, `${String(input.action)}: ${JSON.stringify(answer.error)}`);
  return answer.result ?? {};
}
async function okWhenIdle(window, input) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const answer = await ask(window, { ...input, requestId: attempt ? randomUUID() : input.requestId });
    if (answer.ok) return answer.result ?? {};
    if (answer.error?.code !== "BUSY" || attempt === 3)
      assert.fail(`${String(input.action)}: ${JSON.stringify(answer.error)}`);
    await setTimeout$1(500 * (attempt + 1));
  }
  throw new Error("unreachable busy retry");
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
    && typeof window.caseWorkspace?.request === 'function'
    && typeof require === 'undefined' && typeof process === 'undefined'`);
}
async function prepared(window, workspaceId, materialId) {
  const policy = await ok(window, request(workspaceId, "policy.get"));
  const updated = await ok(window, request(workspaceId, "policy.set", {
    expectedPolicyDigest: String(policy.policyDigest),
    policy: {
      policyVersion: sensitiveCategoryCatalog.policyVersion,
      enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id)
    },
    clientToken: randomUUID()
  }));
  const scan = await okWhenIdle(window, request(workspaceId, "scan.run", {
    policyDigest: String(updated.policyDigest),
    materialIds: [materialId],
    timeoutMs: 18e4,
    clientToken: randomUUID()
  }));
  const { policyDigest: _policyDigest, ...receipt } = scan;
  await ok(window, request(workspaceId, "resolve.run", {
    scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(receipt)),
    clientToken: randomUUID()
  }));
}
async function atReview(window) {
  await execute(window, `location.hash = '#workspace'`);
  await setTimeout$1(50);
  await execute(window, `location.hash = '#review'`);
  await until(window, `document.querySelector('[data-panel="review"]') !== null`);
  await until(window, `document.querySelector('[data-panel="review"]')?.getAttribute('data-busy') === 'false'`, 45e3);
}
async function click(window, selector) {
  const clicked = await execute(window, `(() => { const node = document.querySelector(${JSON.stringify(selector)});
    if (!(node instanceof HTMLButtonElement) || node.disabled) return false;
    node.click(); return true; })()`);
  assert.equal(clicked, true, `button unavailable: ${selector}`);
}
async function clickWhenEnabled(window, selector, ms = 45e3) {
  await until(window, `(() => { const node = document.querySelector(${JSON.stringify(selector)});
    if (!(node instanceof HTMLButtonElement) || node.disabled) return false;
    node.click(); return true; })()`, ms);
}
async function setInput(window, selector, value) {
  await until(window, `(() => { const field = document.querySelector(${JSON.stringify(selector)});
    if (!(field instanceof HTMLInputElement) || field.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
}
async function setSelect(window, selector, value) {
  await until(window, `(() => { const field = document.querySelector(${JSON.stringify(selector)});
    if (!(field instanceof HTMLSelectElement) || field.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
}
async function captureWindowPng(window) {
  window.show();
  window.focus();
  await execute(window, `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  let bytes = null;
  let last;
  for (let attempt = 0; attempt < 3 && bytes === null; attempt += 1) {
    try {
      bytes = (await window.webContents.capturePage()).toPNG();
    } catch (cause) {
      last = cause;
      await setTimeout$1(300 * (attempt + 1));
    }
  }
  if (!bytes) throw last instanceof Error ? last : new Error("capturePage did not return an image");
  return bytes;
}
async function reviewShot(window, name) {
  await execute(window, `document.querySelector('[data-case-review-actions]')?.scrollIntoView({block:'start'})`);
  const path = join(root, "artifacts", "WB-03", `${name}-${runId.slice(0, 8)}.png`);
  await writeFile(path, await captureWindowPng(window));
  return {
    path,
    sha256: sha256(await readFile(path)),
    windowId: window.id,
    webContentsId: window.webContents.id
  };
}
async function safeShot(window, name, selector) {
  await execute(window, `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center'})`);
  const path = join(root, "artifacts", "WB-03", `${name}-${runId.slice(0, 8)}.png`);
  await writeFile(path, await captureWindowPng(window));
  return {
    path,
    sha256: sha256(await readFile(path)),
    windowId: window.id,
    webContentsId: window.webContents.id
  };
}
async function loadManual(window) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await until(window, `(() => { const button = document.querySelector('[data-manual-load]');
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click(); return true; })()`, 45e3);
    await until(window, `document.querySelector('[data-manual-panel="draft"]') !== null
      || (document.querySelector('[data-manual-load]')?.disabled === false
        && document.querySelector('[data-manual-workbench] .workspace-error') !== null)`, 18e4);
    const state = await execute(window, `({ ready: document.querySelector('[data-manual-panel="draft"]') !== null,
      error: document.querySelector('[data-manual-workbench] .workspace-error')?.textContent ?? '' })`);
    if (state.ready) return attempt;
    if (!state.error.includes("BUSY") || attempt === 4)
      throw new Error(`manual load failed: ${state.error}`);
    await setTimeout$1(500 * attempt);
  }
  throw new Error("unreachable manual load retry");
}
async function revokeManual(window, ruleId) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await until(window, `(() => { const button = document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"] button`)});
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click(); return true; })()`, 45e3);
    await until(window, `document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"][data-rule-in-force="false"]`)}) !== null
      || (document.querySelector('[data-manual-workbench] .workspace-error') !== null
        && document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"] button`)})?.disabled === false)`, 18e4);
    const state = await execute(window, `({ revoked: document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"][data-rule-in-force="false"]`)}) !== null,
      error: document.querySelector('[data-manual-workbench] .workspace-error')?.textContent ?? '' })`);
    if (state.revoked) return attempt;
    if (!state.error.includes("BUSY") || attempt === 4)
      throw new Error(`manual revoke failed: ${state.error}`);
    await setTimeout$1(500 * attempt);
  }
  throw new Error("unreachable manual revoke retry");
}
async function screenshot(window, name) {
  const path = join(root, "artifacts", "WB-03", `${name}-${runId.slice(0, 8)}.png`);
  const target = name === "region-plan" ? "[data-region-plan] tbody" : name === "manual-plan" ? '[data-manual-plan="selection"]' : "[data-manual-rules]";
  const viewport = await execute(window, `(() => { const target = document.querySelector(${JSON.stringify(target)});
    if (!target) return null; target.scrollIntoView({ block: 'center' });
    const rect = target.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: window.innerHeight }; })()`);
  assert.ok(
    viewport && viewport.bottom > 0 && viewport.top < viewport.height,
    `screenshot target outside viewport: ${name}: ${JSON.stringify(viewport)}`
  );
  await setTimeout$1(200);
  const state = await execute(window, `({ hash: location.hash,
    workspace: document.querySelector('.workspace-summary small')?.textContent ?? null,
    manual: document.querySelector('[data-manual-panel]')?.getAttribute('data-manual-panel') ?? null,
    region: document.querySelector('[data-region-plan]') !== null })`);
  assert.equal(state.hash, "#review");
  const bytes = await Promise.race([
    captureWindowPng(window),
    setTimeout$1(2e4).then(() => {
      throw new Error(`capturePage timeout: ${name}`);
    })
  ]);
  await writeFile(path, bytes);
  return {
    path,
    state,
    viewport,
    sha256: sha256(await readFile(path)),
    windowId: window.id,
    webContentsId: window.webContents.id
  };
}
async function run() {
  acceptRoot();
  const artifactRoot = join(root, "artifacts", "WB-03");
  await mkdir(artifactRoot, { recursive: true });
  await mkdir(join(workRoot, "internal"), { recursive: true });
  const store = new WorkspaceStore(join(workRoot, "internal"), "1.0.0");
  const session = new CaseSessionRegistry();
  let releaseSnapshot = null;
  let heldSnapshot = false;
  let heldRequestId = "";
  let holdSnapshot = false;
  const gateTrace = [];
  const channel = nativeCaseChannel(store, {
    installRoot: root,
    recoveryRoot: join(workRoot, "recovery"),
    scanTimeoutMs: 18e4,
    faultInjection: { holdSnapshotInLock: async (requestInLock) => {
      if (!holdSnapshot) return;
      holdSnapshot = false;
      heldSnapshot = true;
      heldRequestId = requestInLock.requestId;
      assert.equal(requestInLock.workspaceId, session.snapshot().workspaceId);
      gateTrace.push({
        step: "entered",
        session: session.snapshot(),
        requestId: heldRequestId,
        at: Date.now()
      });
      await new Promise((done) => {
        releaseSnapshot = done;
      });
      gateTrace.push({ step: "released", session: session.snapshot(), at: Date.now() });
    } }
  }, session);
  const savedPath = join(workRoot, "saved.json");
  const saved = phase === "write" || phase === "review-ui" || phase === "safe-image" ? null : JSON.parse(await readFile(savedPath, "utf8"));
  let openTarget = saved?.caseRoot ?? "";
  const windows = [];
  const rendererDiagnostics = [];
  const makeWindow = () => {
    const window2 = createMainWindow({
      preloadPath: join(__dirname, "../preload/index.js"),
      rendererPath: join(__dirname, "../renderer/index.html"),
      show: true,
      width: 1024,
      height: 720,
      useContentSize: true,
      workspaceStore: store,
      caseChannel: channel,
      workspaceController: createWorkspaceController(store, async (kind) => {
        if (kind === "open") return openTarget;
        const parent = join(workRoot, "publish", randomUUID());
        await mkdir(parent, { recursive: true });
        return parent;
      })
    });
    window2.webContents.on("console-message", (details) => {
      rendererDiagnostics.push(String(details.message).slice(0, 500));
    });
    window2.webContents.on("render-process-gone", (_event, details) => {
      rendererDiagnostics.push(`render-process-gone:${details.reason}`);
    });
    windows.push(window2);
    return window2;
  };
  const checks = {};
  const readings = { runId, phase, pid: process.pid };
  let window = null;
  try {
    stage(`${phase} window`);
    window = makeWindow();
    await ready(window);
    if (phase === "write") {
      stage("create A through renderer");
      const created = await execute(window, `window.caseWorkspace.request(${JSON.stringify({
        protocolVersion: 1,
        requestId: randomUUID(),
        action: "create",
        caseLabel: "WB03 人工选词甲案"
      })})`);
      assert.equal(created.ok, true);
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.ok(workspaceId);
      const { caseRoot } = await store.importContext(workspaceId);
      const materialId = await prepareCaseMaterial(caseRoot, workspaceId, TEXT, "1.0.0");
      checks.workspaceCreatedThroughRenderer = true;
      readings.caseA = { workspaceId, materialId };
      const reloaded = ready(window);
      window.webContents.reload();
      await reloaded;
      stage("scan and resolve A");
      await prepared(window, workspaceId, materialId);
      await atReview(window);
      stage("manual load via button");
      readings.manualLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-workbench] textarea')?.disabled === false`);
      checks.manualLoadedThroughRenderer = true;
      stage("manual select and plan");
      window.focus();
      const geometry = await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
        if (!(field instanceof HTMLTextAreaElement) || field.disabled) return null;
        field.scrollIntoView({ block: 'center' }); field.focus();
        const rect = field.getBoundingClientRect();
        return { x: Math.round(rect.left + Math.min(60, rect.width / 2)),
          y: Math.round(rect.top + Math.min(15, rect.height / 2)) }; })()`);
      assert.ok(geometry, "manual textarea unavailable");
      window.webContents.sendInputEvent({ type: "mouseDown", ...geometry, button: "left", clickCount: 1 });
      const selected = await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
        if (!(field instanceof HTMLTextAreaElement)) return false;
        const start = field.value.indexOf('保密事项'); if (start < 0) return false;
        field.focus(); field.setSelectionRange(start, start + '保密事项'.length); return true; })()`);
      assert.equal(selected, true);
      window.webContents.sendInputEvent({ type: "mouseUp", ...geometry, button: "left", clickCount: 1 });
      await setTimeout$1(250);
      const activeWindow = window;
      const selectionState = () => execute(activeWindow, `({ status: document.querySelector('[data-manual-workbench] p[role="status"]')?.textContent,
        buttons: Array.from(document.querySelectorAll('[data-manual-workbench] button')).map((button) =>
          ({ text: button.textContent, disabled: button.disabled })),
        offsets: (() => { const field = document.querySelector('[data-manual-workbench] textarea');
          return field ? [field.selectionStart, field.selectionEnd, document.activeElement === field, field.disabled] : null; })() })`);
      let selectionUi = await selectionState();
      if (!selectionUi.status?.includes("已选 2–6")) {
        window.webContents.debugger.attach("1.3");
        try {
          await window.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
            type: "mousePressed",
            ...geometry,
            button: "left",
            clickCount: 1
          });
          await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
            field.focus(); field.setSelectionRange(2, 6); })()`);
          await window.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            ...geometry,
            button: "left",
            clickCount: 1
          });
        } finally {
          window.webContents.debugger.detach();
        }
        await setTimeout$1(250);
        selectionUi = await selectionState();
      }
      readings.selectionUi = selectionUi;
      assert.match(
        selectionUi.status ?? "",
        /已选 2–6/u,
        `text selection event did not reach React: ${JSON.stringify(selectionUi)}`
      );
      await until(window, `(() => { const button = document.querySelector('[data-manual-workbench] > div > button:first-child');
        return button instanceof HTMLButtonElement && !button.disabled && button.textContent?.includes('查看影响范围'); })()`);
      await click(window, "[data-manual-workbench] > div > button:first-child");
      await until(window, `document.querySelector('[data-manual-plan="selection"]') !== null`, 18e4);
      const planDigest = await execute(window, `document.querySelector('[data-manual-plan="selection"]')?.getAttribute('data-plan-digest')`);
      assert.match(String(planDigest), /^[a-f0-9]{64}$/u);
      checks.manualPlanShown = true;
      readings.manualPlan = { planDigest, screenshot: await screenshot(window, "manual-plan") };
      stage("manual apply via button");
      await until(window, `(() => { const input = Array.from(document.querySelectorAll('[data-manual-workbench] input'))
        .find((node) => node.parentElement?.textContent?.includes('操作人标识'));
        return input instanceof HTMLInputElement && !input.disabled; })()`);
      const actorSet = await execute(window, `(() => { const field = Array.from(document.querySelectorAll('[data-manual-workbench] input'))
        .find((node) => node.parentElement?.textContent?.includes('操作人标识'));
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'lawyer-1');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(actorSet, true);
      await until(window, `(() => { const button = document.querySelector('[data-manual-workbench] > div > button:nth-child(2)');
        return button instanceof HTMLButtonElement && !button.disabled; })()`);
      await click(window, "[data-manual-workbench] > div > button:nth-child(2)");
      await until(window, `document.querySelector('[data-manual-panel][data-manual-rule-count="1"][data-manual-in-force="1"]') !== null`, 18e4);
      const ruleId = String(await execute(window, `document.querySelector('[data-manual-rule]')?.getAttribute('data-manual-rule')`));
      assert.match(ruleId, /^rule-\d{6}$/u);
      checks.manualApplied = true;
      readings.manual = { ruleId, planDigest, screenshot: await screenshot(window, "manual-applied") };
      stage("hold A review snapshot and prove busy");
      holdSnapshot = true;
      await execute(window, `location.hash = '#workspace'`);
      await setTimeout$1(50);
      await execute(window, `location.hash = '#review'`);
      const deadline = Date.now() + 3e4;
      while (!heldSnapshot && Date.now() < deadline) await setTimeout$1(30);
      assert.equal(heldSnapshot, true, "review snapshot did not hold the case lock");
      assert.ok(heldRequestId, "held review request id missing");
      readings.heldSession = session.snapshot();
      const busy = await ask(window, request(workspaceId, "manual.state"));
      assert.equal(busy.ok, false);
      assert.equal(busy.error?.code, "BUSY");
      checks.busyRefusal = true;
      stage("switch to B while A snapshot is held");
      await execute(window, `location.hash = '#workspace'`);
      await until(window, `document.querySelector('#case-label')?.disabled === false`);
      const caseLabelSet = await execute(window, `(() => { const field = document.querySelector('#case-label');
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'WB03 图片乙案');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(caseLabelSet, true);
      await until(window, `document.querySelector('[data-action="create-workspace"]')?.disabled === false`);
      await click(window, '[data-action="create-workspace"]');
      await until(window, `document.querySelector('.workspace-summary strong')?.textContent === 'WB03 图片乙案'`, 6e4);
      const pdfWorkspaceId = String(await execute(window, `document.querySelector('.workspace-summary small')?.textContent?.match(/[a-f0-9-]{36}/)?.[0]`));
      readings.beforeRelease = { session: session.snapshot(), steps: [...readWorkspaceStepRecords()] };
      releaseSnapshot?.();
      releaseSnapshot = null;
      assert.ok(pdfWorkspaceId && pdfWorkspaceId !== workspaceId);
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(pdfWorkspaceId)})`);
      await until(window, `document.querySelector('[data-manual-panel][data-manual-rule-count="1"]') === null`);
      let terminal = readCaseFailureDiagnostics().find((entry) => entry.requestId === heldRequestId && entry.kind !== "received");
      const cancellationDeadline = Date.now() + 18e4;
      while (!terminal && Date.now() < cancellationDeadline) {
        await setTimeout$1(50);
        terminal = readCaseFailureDiagnostics().find((entry) => entry.requestId === heldRequestId && entry.kind !== "received");
      }
      assert.equal(
        terminal?.code,
        "FORBIDDEN",
        `held A review did not end as FORBIDDEN: ${JSON.stringify(terminal)}`
      );
      checks.switchCancelsInFlight = true;
      readings.switch = {
        from: workspaceId,
        to: pdfWorkspaceId,
        heldRequestId,
        terminal,
        afterReleaseSession: session.snapshot()
      };
      stage("stage sealed PDF OCR for B");
      const { caseRoot: pdfCaseRoot } = await store.importContext(pdfWorkspaceId);
      const pdfMaterialId = await prepareCaseMaterial(
        pdfCaseRoot,
        pdfWorkspaceId,
        await readFile(join(root, "tests/fixtures/T03.4/text-short.pdf")),
        "1.0.0",
        ".pdf"
      );
      const source = await stageSealedOcrRoute(store, pdfWorkspaceId, pdfCaseRoot, pdfMaterialId);
      await writeFile(savedPath, JSON.stringify({
        workspaceId,
        caseRoot,
        materialId,
        ruleId,
        pdfWorkspaceId,
        pdfCaseRoot,
        pdfMaterialId
      }));
      const pdfReloaded = ready(window);
      window.webContents.reload();
      await pdfReloaded;
      stage("scan and resolve B");
      await prepared(window, pdfWorkspaceId, pdfMaterialId);
      await atReview(window);
      stage("region plan via button");
      await click(window, "[data-region-plan] .region-actions button:first-child");
      await until(window, `document.querySelectorAll('[data-region-plan] tbody tr').length > 0`, 18e4);
      const shown = await execute(window, `({ rows: document.querySelectorAll('[data-region-plan] tbody tr').length,
        text: document.querySelector('[data-region-plan]')?.textContent ?? '',
        coordinates: Array.from(document.querySelectorAll('[data-region-plan] tbody tr')).map((row) =>
          row.querySelector('td:last-child')?.textContent?.trim() ?? '') })`);
      assert.ok(shown.rows > 0);
      assert.match(shown.text, /OCR 建议/u);
      const sourceCoordinates = new Set(source.pages.flatMap((page) => page.boxes.map((box) => box.bbox.join(", "))));
      assert.ok(
        shown.coordinates.every((coordinate) => sourceCoordinates.has(coordinate)),
        "displayed coordinate did not come from sealed OCR"
      );
      for (const page of source.pages) {
        assert.ok(shown.text.includes(page.imageSha256.slice(0, 16)), "OCR page digest not shown");
      }
      checks.regionPlanShown = true;
      readings.region = { source, boxes: shown.rows, screenshot: await screenshot(window, "region-plan") };
      stage("stale region render refused");
      const render = await ask(window, request(pdfWorkspaceId, "region.render", {
        planDigest: "0".repeat(64),
        clientToken: randomUUID()
      }));
      assert.equal(render.ok, false);
      assert.equal(render.error?.code, "SENSITIVE_REGION_STALE");
      const images = (await readdir(join(pdfCaseRoot, "05_发布暂存"))).filter((name) => /\.png$/iu.test(name));
      assert.equal(images.length, 0);
      checks.regionRenderBlocked = true;
      readings.regionRender = { code: render.error?.code, temporaryPngCount: images.length };
    } else if (phase === "safe-image") {
      stage("create safe-image case through renderer");
      const created = await execute(window, `window.caseWorkspace.request(${JSON.stringify({
        protocolVersion: 1,
        requestId: randomUUID(),
        action: "create",
        caseLabel: "WB03 安全图片复核案件"
      })})`);
      assert.equal(created.ok, true);
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.ok(workspaceId);
      const { caseRoot } = await store.importContext(workspaceId);
      const materialId = await prepareCaseMaterial(
        caseRoot,
        workspaceId,
        await readFile(join(root, "tests/fixtures/T03.4/text-short.pdf")),
        "1.0.0",
        ".pdf"
      );
      await stageSealedOcrRoute(store, workspaceId, caseRoot, materialId);
      const reloaded = ready(window);
      window.webContents.reload();
      await reloaded;
      await prepared(window, workspaceId, materialId);
      await atReview(window);
      stage("settle lawyer decisions through window IPC");
      const listed = sensitiveReviewViewSchema.parse(await okWhenIdle(
        window,
        request(workspaceId, "review.list")
      ));
      for (const row of listed.rows) {
        const before = sensitiveDecisionViewSchema.parse(await okWhenIdle(
          window,
          request(workspaceId, "decisions.state")
        ));
        await okWhenIdle(window, request(workspaceId, "review.decide", {
          kind: "confirm",
          rowId: row.rowId,
          actor: "刘律师",
          expectedDecisionDigest: decisionTrailDigest(before),
          reviewContextDigest: await reviewContextDigest(listed),
          clientToken: randomUUID()
        }));
      }
      checks.lawyerDecisionsSettled = true;
      stage("final plan through review window");
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(2)");
      await until(window, `document.querySelector('[data-final-region-plan]') !== null
        || document.querySelector('[data-region-plan] .workspace-error') !== null`, 3e5);
      const finalText = String(await execute(
        window,
        `document.querySelector('[data-final-region-plan]')?.textContent ?? ''`
      ));
      assert.match(finalText, /可生成安全衍生页/u);
      checks.finalPlanShown = true;
      readings.safePlan = { screenshot: await safeShot(window, "safe-final-plan", "[data-final-region-plan]") };
      stage("render verified safe page through review window");
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(3)");
      await until(window, `document.querySelector('[data-region-plan] p[role="status"]')?.textContent?.includes('正在核对') === true`, 3e4);
      const busyButtons = await execute(window, `Array.from(document.querySelectorAll('[data-region-plan] .region-actions button'))
        .every((button) => button.disabled)`);
      assert.equal(busyButtons, true);
      checks.renderBusyState = true;
      await until(window, `document.querySelector('[data-safe-render]') !== null
        || document.querySelector('[data-region-plan] .workspace-error') !== null`, 6e5);
      await clickWhenEnabled(window, "[data-safe-render] button:first-of-type");
      await until(window, `document.querySelector('[data-safe-picture]')?.complete === true
        || document.querySelector('[data-region-plan] .workspace-error') !== null`, 3e5);
      const firstSrc = String(await execute(
        window,
        `document.querySelector('[data-safe-picture]')?.getAttribute('src') ?? ''`
      ));
      assert.match(firstSrc, /^data:image\/png;base64,/u);
      const safeSha256 = sha256(Buffer.from(firstSrc.slice("data:image/png;base64,".length), "base64"));
      checks.safePageShown = true;
      readings.safePage = {
        sha256: safeSha256,
        screenshot: await safeShot(window, "safe-page", "[data-verified-safe-page]")
      };
      stage("preview and readiness through review window");
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(4)");
      await until(window, `document.querySelector('[data-review-preview]') !== null
        || document.querySelector('[data-region-plan] .workspace-error') !== null`, 3e5);
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(5)");
      await until(window, `document.querySelector('[data-review-readiness]') !== null
        || document.querySelector('[data-region-plan] .workspace-error') !== null`, 3e5);
      const readinessState = await execute(
        window,
        `document.querySelector('[data-review-readiness]')?.getAttribute('data-ready')`
      );
      assert.equal(readinessState, "true");
      checks.readinessShown = true;
      readings.safeReady = { screenshot: await safeShot(window, "safe-ready", "[data-review-readiness]") };
      const current = commitContainerSchema.parse(JSON.parse(await readFile(join(
        caseRoot,
        "05_发布暂存",
        "regions",
        "current.commit.json"
      ), "utf8")));
      const manifest = current.payload;
      assert.equal(manifest.pages[0].sha256, safeSha256);
      await writeFile(savedPath, JSON.stringify({
        workspaceId,
        caseRoot,
        materialId,
        ruleId: "",
        pdfWorkspaceId: "",
        pdfCaseRoot: "",
        pdfMaterialId: "",
        renderDigest: manifest.renderDigest
      }));
      stage("tampered safe page refuses window read");
      await until(window, `document.querySelector('[data-region-plan] .region-actions button:nth-child(5)')?.disabled === false`, 6e4);
      const pagePath = join(caseRoot, "05_发布暂存", "regions", "pages", `${safeSha256}.png`);
      const original = await readFile(pagePath);
      await writeFile(pagePath, Buffer.from("tampered"));
      try {
        let answer = null;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          answer = await ask(window, request(workspaceId, "region.page", {
            renderDigest: manifest.renderDigest,
            documentId: materialId,
            page: 1
          }));
          if (answer.error?.code !== "BUSY") break;
          await setTimeout$1(750 * (attempt + 1));
        }
        assert.ok(answer);
        assert.equal(answer.ok, false);
        assert.equal(answer.error?.code, "SENSITIVE_REGION_MANIFEST_TAMPERED");
      } finally {
        await writeFile(pagePath, original);
      }
      checks.tamperRefused = true;
      stage("case switch clears rendered page");
      await execute(window, `location.hash = '#workspace'`);
      await until(window, `document.querySelector('#case-label')?.disabled === false`);
      const caseLabelSet = await execute(window, `(() => { const field = document.querySelector('#case-label');
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'WB03 安全图片切案');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(caseLabelSet, true);
      await clickWhenEnabled(window, '[data-action="create-workspace"]');
      await until(window, `document.querySelector('.workspace-summary strong')?.textContent === 'WB03 安全图片切案'`, 6e4);
      const switchedId = String(await execute(
        window,
        `document.querySelector('.workspace-summary small')?.textContent?.match(/[a-f0-9-]{36}/)?.[0] ?? ''`
      ));
      assert.ok(switchedId && switchedId !== workspaceId);
      await atReview(window);
      await until(window, `document.querySelector('[data-region-plan]') !== null`, 6e4);
      await until(window, `document.querySelector('[data-safe-picture]') === null`, 6e4);
      checks.caseSwitchClearsSafePage = true;
    } else if (phase === "safe-image-restart") {
      assert.ok(saved?.renderDigest);
      stage("open safe-image case after restart");
      await clickWhenEnabled(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 6e4);
      await atReview(window);
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(2)");
      await until(window, `document.querySelector('[data-final-region-plan]') !== null`, 3e5);
      await clickWhenEnabled(window, "[data-region-plan] .region-actions button:nth-child(5)");
      await until(window, `document.querySelector('[data-safe-render] button') !== null`, 3e5);
      await clickWhenEnabled(window, "[data-safe-render] button:first-of-type");
      await until(window, `document.querySelector('[data-safe-picture]')?.complete === true`, 3e5);
      const src = String(await execute(
        window,
        `document.querySelector('[data-safe-picture]')?.getAttribute('src') ?? ''`
      ));
      assert.match(src, /^data:image\/png;base64,/u);
      checks.safePageReadAfterRestart = true;
      readings.safeRestart = {
        workspaceId: saved.workspaceId,
        sha256: sha256(Buffer.from(src.slice("data:image/png;base64,".length), "base64")),
        screenshot: await safeShot(window, "safe-restart", "[data-verified-safe-page]")
      };
    } else if (phase === "review-ui") {
      stage("create review UI case");
      const created = await execute(window, `window.caseWorkspace.request(${JSON.stringify({
        protocolVersion: 1,
        requestId: randomUUID(),
        action: "create",
        caseLabel: "WB03 界面复核案件"
      })})`);
      assert.equal(created.ok, true);
      const workspaceId = created.workspace?.workspaceId ?? "";
      assert.ok(workspaceId);
      const { caseRoot } = await store.importContext(workspaceId);
      await prepareCaseMaterial(
        caseRoot,
        workspaceId,
        "被告人张三，身份证号 110101198503050039，电话 13800000000。\n",
        "1.0.0"
      );
      await prepareCaseMaterial(
        caseRoot,
        workspaceId,
        "被害人张三，身份证号为 110101199003070011，电话 13900000000。\n",
        "1.0.0",
        ".txt",
        2
      );
      await prepareCaseMaterial(
        caseRoot,
        workspaceId,
        "另有证人张三到庭陈述。\n",
        "1.0.0",
        ".txt",
        3
      );
      const reloaded = ready(window);
      window.webContents.reload();
      await reloaded;
      readings.uiBootstrap = await execute(window, `({ hash: location.hash,
        app: !!document.querySelector('.app-shell'),
        workspace: document.querySelector('[data-workspace-state]')?.getAttribute('data-workspace-state'),
        body: document.body.textContent?.slice(0, 500) })`);
      await until(window, `document.querySelector('[data-workspace-state="ready"]') !== null`, 6e4);
      await execute(window, `location.hash = '#workspace'`);
      await setTimeout$1(50);
      await execute(window, `location.hash = '#recognize'`);
      try {
        await until(window, `document.querySelector('[data-case-recognition-load]') !== null`, 45e3);
      } catch (cause) {
        readings.recognitionFailure = await execute(window, `({ hash: location.hash,
        app: !!document.querySelector('.app-shell'),
        workspace: document.querySelector('[data-workspace-state]')?.getAttribute('data-workspace-state'),
        text: document.body.textContent?.slice(0, 900) })`);
        throw cause;
      }
      await click(window, "[data-case-recognition-load]");
      await until(window, `document.querySelectorAll('[data-case-recognition] .case-choice input').length === 12`, 6e4);
      const chosen = await execute(window, `(() => { const labels = Array.from(document.querySelectorAll('[data-case-recognition] .case-choice'));
        for (const label of labels) { const input = label.querySelector('input');
          if (input?.checked && !['id_card', 'name', 'phone'].includes(label.getAttribute('data-category-id'))) input.click(); }
        return labels.filter((label) => label.querySelector('input')?.checked).map((label) => label.getAttribute('data-category-id')); })()`);
      readings.selectedCategories = chosen;
      await until(window, `document.querySelector('[data-case-policy-save]')?.disabled === false`);
      await click(window, "[data-case-policy-save]");
      await until(window, `document.querySelector('[data-case-scan-run]')?.disabled === false`, 6e4);
      checks.categoryChoiceThroughWindow = true;
      stage("scan through recognition UI");
      await click(window, "[data-case-scan-run]");
      await until(window, `document.querySelector('[data-scan-state="current"]') !== null
        || document.querySelector('[data-case-recognition] .workspace-error') !== null`, 3e5);
      const scanState = await execute(window, `({ current: !!document.querySelector('[data-scan-state="current"]'),
        text: document.querySelector('[data-case-recognition]')?.textContent?.slice(0, 1200),
        error: document.querySelector('[data-case-recognition] .workspace-error')?.textContent })`);
      assert.equal(scanState.current, true, JSON.stringify(scanState));
      assert.match(scanState.text ?? "", /张三/u);
      assert.match(scanState.text ?? "", /13800000000/u);
      checks.suggestionsShownThroughWindow = true;
      stage("resolve through review UI");
      await atReview(window);
      await clickWhenEnabled(window, "[data-review-actions-load]");
      await clickWhenEnabled(window, "[data-resolve-run]", 6e4);
      await until(window, `document.querySelector('[data-resolution-state]') !== null
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 3e5);
      const initial = await okWhenIdle(window, request(workspaceId, "resolve.receipt"));
      assert.ok(initial.stats.mentionCount >= 7);
      readings.initialConflictCount = initial.stats.conflictCount;
      assert.ok(readings.initialConflictCount, "the two name sources must create a real conflict");
      await until(window, `document.querySelectorAll('[data-case-review-actions] table[aria-label="跨文件实体分组"] input').length === 3`);
      const groups = await execute(window, `Array.from(document.querySelectorAll('[data-case-review-actions] table[aria-label="跨文件实体分组"] tbody tr'))
        .map((row) => ({ current: row.cells[2]?.textContent, label: row.querySelector('input')?.getAttribute('aria-label'),
          group: row.querySelector('input')?.value }))`);
      const identified = groups.find((entry) => entry.current !== "待定");
      const pending = groups.find((entry) => entry.current === "待定");
      assert.ok(identified && pending, `fixture did not expose a pending conflict: ${JSON.stringify(groups)}`);
      await setInput(window, `input[aria-label="${pending.label}"]`, identified.group);
      await clickWhenEnabled(window, "[data-resolve-decide]");
      await until(window, `document.querySelector('[data-resolution-state="resolved"]') !== null
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 3e5);
      const grouped = await okWhenIdle(window, request(workspaceId, "resolve.receipt"));
      assert.equal(grouped.stats.conflictCount, 0);
      checks.conflictDecidedThroughWindow = true;
      stage("decide one row and batch through review UI");
      const actorSet = await execute(window, `(() => { const field = Array.from(document.querySelectorAll('[data-case-review-actions] input'))
        .find((node) => node.parentElement?.textContent?.includes('操作人标识'));
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'lawyer-1');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(actorSet, true);
      await clickWhenEnabled(window, "[data-review-decide]");
      await until(window, `Number(document.querySelector('[data-case-review-actions]')?.getAttribute('data-decision-record-count')) >= 1
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 3e5);
      const decided = await okWhenIdle(window, request(workspaceId, "decisions.state"));
      assert.equal(decided.stats.recordCount, 1);
      checks.singleDecisionThroughWindow = true;
      const phoneSelected = await execute(window, `(() => { const box = Array.from(document.querySelectorAll('[data-case-review-actions] fieldset input'))
        .find((input) => input.parentElement?.textContent?.includes('phone'));
        if (!(box instanceof HTMLInputElement) || box.disabled) return false; box.click(); return true; })()`);
      assert.equal(phoneSelected, true);
      await clickWhenEnabled(window, "[data-batch-plan-button]");
      await until(window, `document.querySelector('[data-batch-plan]') !== null
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 12e4);
      const planned = await execute(window, `document.querySelector('[data-batch-plan]')?.textContent ?? ''`);
      assert.match(String(planned), /计划影响/u);
      await clickWhenEnabled(window, "[data-batch-apply]");
      await until(window, `Number(document.querySelector('[data-case-review-actions]')?.getAttribute('data-decision-record-count')) > 1
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 3e5);
      const applied = await okWhenIdle(window, request(workspaceId, "decisions.state"));
      assert.ok(applied.stats.recordCount > 1);
      checks.batchAppliedThroughWindow = true;
      stage("keep, edit and revoke through review UI");
      const reviewWindow = window;
      const pickRow = async (category) => String(await execute(
        reviewWindow,
        `Array.from(document.querySelectorAll('[data-review-row-select] option'))
          .find((option) => option.textContent?.includes(${JSON.stringify(` · ${category} · `)}))?.value ?? ''`
      ));
      const keptRow = await pickRow("id_card");
      const editedRow = await pickRow("name");
      assert.ok(keptRow && editedRow, "the review rows do not contain the fixture categories");
      let records = applied.stats.recordCount;
      await setSelect(window, "[data-review-row-select]", keptRow);
      await setSelect(window, "[data-review-kind]", "keep");
      await clickWhenEnabled(window, "[data-review-decide]");
      await until(window, `Number(document.querySelector('[data-case-review-actions]')?.getAttribute('data-decision-record-count')) > ${records}
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 12e4);
      const kept = await okWhenIdle(window, request(workspaceId, "decisions.state"));
      assert.equal(kept.entries.find((entry) => entry.rowId === keptRow)?.state, "keep");
      checks.keepDecisionThroughWindow = true;
      records = kept.stats.recordCount;
      await setSelect(window, "[data-review-row-select]", editedRow);
      await setSelect(window, "[data-review-kind]", "edit");
      await setInput(window, "[data-review-edit-token]", "【律师1】");
      await clickWhenEnabled(window, "[data-review-decide]");
      await until(window, `Number(document.querySelector('[data-case-review-actions]')?.getAttribute('data-decision-record-count')) > ${records}
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 12e4);
      const edited = await okWhenIdle(window, request(workspaceId, "decisions.state"));
      assert.equal(edited.entries.find((entry) => entry.rowId === editedRow)?.token, "【律师1】");
      checks.editDecisionThroughWindow = true;
      records = edited.stats.recordCount;
      await setSelect(window, "[data-review-kind]", "revoke");
      await clickWhenEnabled(window, "[data-review-decide]");
      await until(window, `Number(document.querySelector('[data-case-review-actions]')?.getAttribute('data-decision-record-count')) > ${records}
        || document.querySelector('[data-case-review-actions] .workspace-error') !== null`, 12e4);
      const revoked = await okWhenIdle(window, request(workspaceId, "decisions.state"));
      assert.equal(revoked.entries.find((entry) => entry.rowId === editedRow)?.state, "undecided");
      checks.revokeDecisionThroughWindow = true;
      readings.decisionRecordCount = revoked.stats.recordCount;
      await writeFile(savedPath, JSON.stringify({
        workspaceId,
        caseRoot,
        materialId: "",
        ruleId: "",
        pdfWorkspaceId: "",
        pdfCaseRoot: "",
        pdfMaterialId: ""
      }));
      readings.reviewUi = { workspaceId, screenshot: await reviewShot(window, "review-ui-applied") };
      stage("switch case after review writes");
      const switched = await execute(window, `window.caseWorkspace.request(${JSON.stringify({
        protocolVersion: 1,
        requestId: randomUUID(),
        action: "create",
        caseLabel: "WB03 界面隔离乙案"
      })})`);
      assert.equal(switched.ok, true);
      assert.notEqual(switched.workspace?.workspaceId, workspaceId);
      const switchedReload = ready(window);
      window.webContents.reload();
      await switchedReload;
      await until(window, `document.querySelector('[data-workspace-state="ready"]') !== null`, 6e4);
      await atReview(window);
      await clickWhenEnabled(window, "[data-review-actions-load]");
      await until(window, `document.querySelector('[data-case-review-actions]')?.getAttribute('data-scan-read') === 'true'`);
      const switchedUi = await execute(window, `({ oldTextVisible: document.querySelector('[data-case-review-actions]')?.textContent?.includes('张三'),
        oldResolutionVisible: !!document.querySelector('[data-resolution-state]') })`);
      assert.equal(switchedUi.oldTextVisible, false);
      assert.equal(switchedUi.oldResolutionVisible, false);
      checks.caseSwitchClearsReviewUi = true;
      readings.switchedTo = switched.workspace?.workspaceId;
    } else if (phase === "review-ui-restart") {
      assert.ok(saved);
      stage("read decided case in new window process");
      openTarget = saved.caseRoot;
      await clickWhenEnabled(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 4e4);
      await atReview(window);
      await clickWhenEnabled(window, "[data-review-actions-load]");
      await until(window, `document.querySelector('[data-resolution-state="resolved"]') !== null`, 9e4);
      const restored = await okWhenIdle(window, request(saved.workspaceId, "resolve.receipt"));
      const state = await okWhenIdle(window, request(saved.workspaceId, "decisions.state"));
      assert.equal(restored.stats.conflictCount, 0);
      assert.ok(state.stats.recordCount >= 6);
      checks.decisionsReadAfterRestart = true;
      readings.reviewUiRestored = {
        workspaceId: saved.workspaceId,
        screenshot: await reviewShot(window, "review-ui-restarted")
      };
    } else if (phase === "restart") {
      assert.ok(saved);
      stage("open A after process restart");
      await until(window, `document.querySelector('[data-action="open-workspace"]')?.disabled === false`);
      await click(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 4e4);
      checks.openedAfterProcessRestart = true;
      await atReview(window);
      stage("read applied rule after restart");
      readings.restartLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-rule=${JSON.stringify(saved.ruleId)}][data-rule-in-force="true"]') !== null`, 18e4);
      checks.manualStateRestored = true;
      readings.restored = {
        workspaceId: saved.workspaceId,
        ruleId: saved.ruleId,
        screenshot: await screenshot(window, "manual-restored")
      };
      stage("revoke through renderer");
      await until(window, `(() => { const input = Array.from(document.querySelectorAll('[data-manual-workbench] input'))
        .find((node) => node.parentElement?.textContent?.includes('操作人标识'));
        return input instanceof HTMLInputElement && !input.disabled; })()`);
      const revokeActorSet = await execute(window, `(() => { const field = Array.from(document.querySelectorAll('[data-manual-workbench] input'))
        .find((node) => node.parentElement?.textContent?.includes('操作人标识'));
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'lawyer-1');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(revokeActorSet, true);
      readings.revokeAttempts = await revokeManual(window, saved.ruleId);
      checks.manualRevokedThroughRenderer = true;
      readings.revokedInSecondProcess = {
        ruleId: saved.ruleId,
        screenshot: await screenshot(window, "manual-revoked")
      };
    } else {
      assert.ok(saved);
      stage("open A in third process after revocation");
      await until(window, `document.querySelector('[data-action="open-workspace"]')?.disabled === false`);
      await click(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 4e4);
      checks.openedAfterSecondRestart = true;
      await atReview(window);
      stage("read revoked rule in third process");
      readings.verifyLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-rule=${JSON.stringify(saved.ruleId)}][data-rule-in-force="false"]') !== null`, 18e4);
      const active = await execute(window, `document.querySelector('[data-manual-panel]')?.getAttribute('data-manual-in-force')`);
      assert.equal(active, "0");
      checks.revokePersisted = true;
      readings.revoked = {
        workspaceId: saved.workspaceId,
        ruleId: saved.ruleId,
        screenshot: await screenshot(window, "manual-revoked-restarted")
      };
    }
    const verdict = { task: "WB-03", phase, runId, status: "passed", checks };
    await writeFile(join(artifactRoot, `case-ipc-${phase}-${runId}.json`), JSON.stringify({
      ...verdict,
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      readings,
      caseDiagnostics: readCaseFailureDiagnostics(),
      workspaceSteps: readWorkspaceStepRecords(),
      gateTrace,
      boundary: "real Electron Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; native folder picker is the sole substituted input"
    }, null, 2) + "\n");
    console.log(JSON.stringify(verdict));
  } catch (error) {
    releaseSnapshot?.();
    await writeFile(join(artifactRoot, `case-ipc-${phase}-failure-${runId}.json`), JSON.stringify({
      task: "WB-03",
      phase,
      runId,
      status: "failed",
      stage: currentStage,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
      checks,
      readings,
      caseDiagnostics: readCaseFailureDiagnostics(),
      workspaceSteps: readWorkspaceStepRecords(),
      gateTrace,
      rendererDiagnostics
    }, null, 2) + "\n").catch(() => void 0);
    throw error;
  } finally {
    for (const entry of windows) if (!entry.isDestroyed()) entry.destroy();
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
