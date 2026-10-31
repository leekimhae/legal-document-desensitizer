import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { app } from "electron";
import { W as WorkspaceStore, n as nativeCaseChannel, a as nativeSecretPrompt, A as nativeReleaseChannel, N as NativeHostTransport, c as createMainWindow, m as createWorkspaceController } from "./chunks/window-ktWJl__-.js";
import "zod";
import "node:child_process";
import "node:util";
import "node:events";
import "node:perf_hooks";
import __cjs_mod__ from "node:module";
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;
const require2 = __cjs_mod__.createRequire(import.meta.url);
const repo = resolve(__dirname, "../.."), root = process.env.WB04A_RELEASE_ROOT ?? "", runId = process.env.WB04A_RELEASE_RUN_ID ?? "";
const phase = process.env.WB04B_PHASE ?? "", artifactRoot = join(repo, "artifacts/WB-04b");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function run() {
  assert.match(relative(repo, root).replaceAll("\\", "/"), /^\.wb04a-release-[A-Za-z0-9]+$/u);
  assert.ok(["prepare", "actions", "restart", "fault"].includes(phase));
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  const { sensitiveActions } = await import(pathToFileURL(join(repo, "tools/acceptance/release-sensitive-controls.mjs")).href);
  const { controlScript } = await import(pathToFileURL(join(repo, "tools/portable/journey/ui-controls.mjs")).href);
  const { replyBudgetMs } = await import(pathToFileURL(join(repo, "tools/acceptance/release-sensitive-budget.mjs")).href);
  const saved = JSON.parse(await readFile(join(root, "saved.json"), "utf8"));
  const store = new WorkspaceStore(join(root, "internal"), "1.0.0");
  const options = { installRoot: repo, recoveryRoot: join(root, "recovery"), scanTimeoutMs: 6e4, collectSecret: nativeSecretPrompt };
  const cases = nativeCaseChannel(store, options), release = nativeReleaseChannel(store, cases, options);
  const workspaceController = createWorkspaceController(store, async (kind) => {
    if (kind === "open") return saved.caseRoot;
    const parent = join(root, "publish", randomUUID());
    await mkdir(parent, { recursive: true });
    return parent;
  });
  const timeline = [], checks = [], observations = [], native = [];
  let origin = "", window;
  for (const controller of [cases.controller, release.controller, workspaceController]) {
    const original = controller.handle;
    controller.handle = new Proxy(original, { apply: async (target, thisArg, args) => {
      const context = origin, input = args[0];
      const response2 = await Reflect.apply(target, thisArg, args);
      observations.push({ origin: context, input, response: response2 });
      return response2;
    } });
  }
  const originalEmit = NativeHostTransport.prototype.emit;
  NativeHostTransport.prototype.emit = function(event, ...args) {
    if (event === "message") {
      const f = args[0];
      const row = {
        at: (/* @__PURE__ */ new Date()).toISOString(),
        type: f?.type,
        event: f?.event,
        state: f?.state,
        stage: f?.stage,
        jobId: f?.jobId,
        pid: f?.pid,
        exitCode: f?.exitCode,
        treeReaped: f?.treeReaped,
        runtimeAclRemoved: f?.runtimeAclRemoved,
        profileDeleted: f?.profileDeleted
      };
      native.push(row);
      if (f?.type === "host" || f?.type === "recovery.state") console.log("[wb04b-native] " + JSON.stringify(row));
    }
    return originalEmit.call(this, event, ...args);
  };
  window = createMainWindow({
    preloadPath: join(__dirname, "../preload/index.js"),
    rendererPath: join(__dirname, "../renderer/index.html"),
    show: true,
    width: 1200,
    height: 850,
    useContentSize: true,
    workspaceStore: store,
    caseChannel: cases,
    releaseChannel: release,
    workspaceController
  });
  const evaluate = (script) => window.webContents.executeJavaScript(script, true);
  const until = async (body, ms = 18e4) => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      const result = await body();
      if (result) return result;
      await setTimeout(100);
    }
    throw Error(`window deadline ${origin}`);
  };
  const stage = async (name, body) => {
    timeline.push({ seq: timeline.length + 1, stage: name, event: "started", pid: process.pid, at: (/* @__PURE__ */ new Date()).toISOString() });
    console.log(`[wb04b] ${phase}/${name} started`);
    const result = await body();
    checks.push(name);
    timeline.push({ seq: timeline.length + 1, stage: name, event: "completed", pid: process.pid, at: (/* @__PURE__ */ new Date()).toISOString() });
    console.log(`[wb04b] ${phase}/${name} completed`);
    return result;
  };
  const ask = async (channel, action, fields = {}, allowFailure = false) => {
    origin = `probe-${action}`;
    const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId: saved.workspaceId, action, ...fields };
    const reply = await evaluate(`window.${channel}.request(${JSON.stringify(input)})`);
    if (!allowFailure) assert.equal(reply.ok, true, JSON.stringify(reply.error));
    return allowFailure ? reply : reply.result;
  };
  const click = async (id, selector, label, index) => {
    origin = id;
    if (index !== void 0) return await evaluate(`document.querySelectorAll('[data-release-tab="recover"] input[type="checkbox"]')[${index}].click()`);
    return await until(() => evaluate(controlScript({ kind: "click", selector, label })));
  };
  const response = async (id, action) => {
    const row = await until(async () => observations.slice().reverse().find((r) => r.origin === id && r.input.action === action), replyBudgetMs(action));
    assert.equal(row.response.ok, true, JSON.stringify(row.response.error));
    return row.response;
  };
  let data = {};
  try {
    await until(() => evaluate(`typeof window.caseRelease?.request==='function'&&typeof window.caseWorkspace?.request==='function'`), 3e4);
    await stage(phase === "prepare" ? "published-input" : "open", async () => {
      await click("open-workspace", '[data-action="open-workspace"]', "打开已有工作区");
      const observed = await until(async () => observations.slice().reverse().find((row) => row.origin === "open-workspace" && row.input.action === "open"), 3e4);
      const opened = observed.response;
      assert.equal(opened.ok, true);
      assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
      await until(() => evaluate(`document.querySelector('.workspace-summary')?.textContent.includes(${JSON.stringify(saved.workspaceId)})`), 3e4);
      console.log(`[wb04b] ${phase}/workspace opened through actual button`);
      await evaluate(`location.hash='#publish'`);
      await until(() => evaluate(`document.querySelector('[data-release-panel]')!==null`));
      await click("open-status", '[data-release-tab="publish"] button', "读取发布状态");
      const current = (await response("open-status", "release.status")).result;
      assert.ok(current);
      if (phase === "prepare") {
        assert.equal(current.current.releaseId, saved.releaseId);
        assert.equal(current.current.manifestSha256, saved.manifestSha256);
        const directory = join(saved.publishRoot, "versions", saved.releaseId), raw = await readFile(join(directory, "manifest.json"));
        assert.equal(sha(raw), saved.manifestSha256);
        const manifest = JSON.parse(raw.toString("utf8"));
        assert.ok(manifest.entries.length > 0);
        for (const entry of manifest.entries) {
          const path = resolve(directory, entry.path), rel = relative(directory, path);
          assert.ok(rel && !rel.startsWith(".."));
          const bytes = await readFile(path);
          assert.equal(sha(bytes), entry.digest);
          assert.equal(bytes.length, entry.byteSize);
        }
      }
    });
    if (phase === "prepare") {
      data = { initialReleaseId: saved.releaseId, initialManifestSha256: saved.manifestSha256 };
    } else if (phase === "actions") {
      data = await sensitiveActions({
        repo,
        caseRoot: saved.caseRoot,
        stage,
        click,
        response,
        ask,
        token: randomUUID,
        assertDisabled: async (selector, label) => until(() => evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(node=>node.textContent?.trim()===${JSON.stringify(label)}&&node.disabled)`)),
        input: async (id, selector, value) => {
          origin = id;
          return until(() => evaluate(controlScript({ kind: "input", selector, value })));
        },
        assertNoPrivate: async (values) => {
          const visible = await evaluate(`document.querySelector('[data-release-panel]').textContent`);
          const sample2 = JSON.stringify(observations.filter((row) => row.input.action.startsWith("release.") || row.input.action.startsWith("recovery.") || row.input.action.startsWith("audit."))) + visible;
          for (const value of values) assert.equal(sample2.includes(value), false, "recovered plaintext on release surface");
        },
        requestFor: (id, action) => observations.slice().reverse().find((r) => r.origin === id && r.input.action === action)?.input
      });
      await writeFile(join(root, "sensitive-saved.json"), JSON.stringify(data) + "\n");
    } else {
      data = JSON.parse(await readFile(join(root, "sensitive-saved.json"), "utf8"));
      if (phase === "restart") {
        await stage("persisted-signature", async () => {
          const raw = await readFile(join(saved.caseRoot, "04_审计与恢复/release-signatures.jsonl"));
          assert.equal(sha(raw), data.signatureSha256);
          assert.equal(sha(await readFile(join(saved.caseRoot, "04_审计与恢复/recovered-mapping.json"))), data.recoveredSha256);
          const status = await ask("caseRelease", "release.status");
          assert.equal(status.current.releaseId, data.signed.releaseId);
        });
        await stage("old-grant", async () => {
          const denied = await ask("caseRelease", "recovery.run", { grantId: data.grant.grantId, clientToken: randomUUID() }, true);
          assert.equal(denied.ok, false);
          assert.equal(denied.error.code, "SENSITIVE_RECOVERY_GRANT_UNKNOWN");
          const replay = await ask("caseRelease", "recovery.run", { grantId: data.runIntent.grantId, clientToken: data.runIntent.clientToken });
          assert.deepEqual(replay, data.recovered);
        });
        await stage("audit-read", async () => {
          const result = await ask("caseRelease", "audit.read", { limit: 1 });
          assert.equal(result.entries.length, 1);
          assert.equal(result.truncated, result.total > 1);
        });
      } else {
        const status = await ask("caseRelease", "release.status");
        const sign = { ...status.signing, reviewer: "lawyer-qa-001", clientToken: randomUUID() };
        await stage("duplicate-sign", async () => {
          const denied = await ask("caseRelease", "release.sign", sign, true);
          assert.equal(denied.ok, false);
          assert.equal(denied.error.code, "SENSITIVE_SIGN_ALREADY_SIGNED");
        });
        await stage("bad-manifest", async () => {
          const denied = await ask("caseRelease", "release.sign", { ...sign, manifestSha256: "0".repeat(64), clientToken: randomUUID() }, true);
          assert.equal(denied.ok, false);
        });
        await stage("bad-audit", async () => {
          const path = join(saved.caseRoot, "04_审计与恢复/audit-log.jsonl"), before = await readFile(path);
          try {
            await writeFile(path, before.subarray(0, before.length - 1));
            const denied = await ask("caseRelease", "audit.read", {}, true);
            assert.equal(denied.ok, false);
            assert.equal(denied.error.code, "SENSITIVE_AUDIT_INPUT_INVALID");
            assert.equal(sha(await readFile(path)), sha(before.subarray(0, before.length - 1)));
          } finally {
            await writeFile(path, before);
          }
          assert.equal(sha(await readFile(path)), sha(before));
        });
        await stage("navigation-cancel", async () => {
          await ask("caseRelease", "recovery.warning");
          const challenge = await ask("caseRelease", "recovery.warning");
          const grant = await ask("caseRelease", "recovery.confirm", { warningSha256: challenge.warningSha256, warningText: challenge.warningText, actor: "lawyer-qa-001" });
          const jobId = native.slice().reverse().find((row) => row.type === "recovery.state" && row.stage === "confirmed")?.jobId;
          assert.ok(jobId);
          await evaluate(`location.hash='#import'`);
          await until(async () => native.some((row) => row.type === "host" && row.event === "cleaned" && row.jobId === jobId), 18e4);
          await evaluate(`location.hash='#publish'`);
          await click("returned-status", '[data-release-tab="publish"] button', "读取发布状态");
          await response("returned-status", "release.status");
          const denied = await ask("caseRelease", "recovery.run", { grantId: grant.grantId, clientToken: randomUUID() }, true);
          assert.equal(denied.ok, false);
          assert.equal(denied.error.code, "SENSITIVE_RECOVERY_GRANT_UNKNOWN");
        });
        await stage("cancel-switch", async () => {
          const warning = await ask("caseRelease", "recovery.warning");
          assert.equal(warning.facts.length, 5);
          const grant = await ask("caseRelease", "recovery.confirm", { warningSha256: warning.warningSha256, warningText: warning.warningText, actor: "lawyer-qa-001" });
          const switched = await evaluate(`window.caseWorkspace.request({protocolVersion:1,requestId:${JSON.stringify(randomUUID())},action:'create',caseLabel:'WB04b 切案合成反例'})`);
          assert.equal(switched.ok, true);
          const denied = await ask("caseRelease", "recovery.run", { grantId: grant.grantId, clientToken: randomUUID() }, true);
          assert.equal(denied.ok, false);
          assert.equal(denied.error.code, "WORKSPACE_CONFLICT");
        });
      }
    }
    cases.controller.cancelActive();
    release.controller.cancelActive();
    await release.controller.reclaim();
    await cases.controller.reclaim();
    await setTimeout(100);
    const picture = (await window.webContents.capturePage()).toPNG(), pictureName = `sensitive-${phase}-${runId}.png`;
    await writeFile(join(artifactRoot, pictureName), picture);
    const verdict = {
      task: "WB-04b",
      runId,
      phase,
      pid: process.pid,
      manifestSha256: process.env.WB04B_MANIFEST_SHA,
      status: "passed",
      checks,
      timeline,
      screenshot: { path: pictureName, sha256: sha(picture), windowId: window.id, webContentsId: window.webContents.id },
      native,
      readings: { signatureSha256: data.signatureSha256, recoveredSha256: data.recoveredSha256, claims: data.verification?.claims }
    };
    const sample = JSON.stringify({ observations, dom: await evaluate("document.body.textContent") });
    assert.equal(sample.includes("wb04b-window-synthetic-secret"), false);
    await writeFile(join(artifactRoot, `sensitive-${phase}-${runId}.json`), JSON.stringify(verdict, null, 2) + "\n");
    console.log(JSON.stringify(verdict));
  } catch (error) {
    await writeFile(join(artifactRoot, `sensitive-${phase}-failure-${runId}.json`), JSON.stringify({
      task: "WB-04b",
      runId,
      phase,
      status: "failed",
      pid: process.pid,
      checks,
      timeline,
      native,
      error: String(error)
    }, null, 2) + "\n");
    throw error;
  } finally {
    cases.controller.cancelActive();
    release.controller.cancelActive();
    await release.controller.reclaim();
    await cases.controller.reclaim();
    if (!window.isDestroyed()) window.destroy();
    NativeHostTransport.prototype.emit = originalEmit;
  }
}
app.on("window-all-closed", () => {
});
app.whenReady().then(run).then(() => app.exit(0)).catch((error) => {
  console.error(error);
  app.exit(1);
});
