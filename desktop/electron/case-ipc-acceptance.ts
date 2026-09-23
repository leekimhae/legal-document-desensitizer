// WB-03 real-window board. Each phase runs in a separate Electron process.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app, type BrowserWindow } from 'electron';
import { createMainWindow } from './window.ts';
import { nativeCaseChannel, type CaseChannel } from './case/register.ts';
import { prepareCaseMaterial } from './case/acceptance-material.ts';
import { stageSealedOcrRoute } from './case/acceptance-ocr.ts';
import { canonicalJson } from './case/commit-container.ts';
import { readCaseFailureDiagnostics } from './case/case-controller.ts';
import { CaseSessionRegistry } from './case/session-registry.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import { readWorkspaceStepRecords } from './workspace/switch-steps.ts';
import { caseScanReceiptSchema, sensitiveCategoryCatalog } from '../shared/sensitive-contract.ts';

const root = resolve(__dirname, '../..');
const workRoot = process.env.WB03_ACCEPT_ROOT ?? '';
const runId = process.env.WB03_ACCEPT_RUN_ID ?? '';
const phase = process.env.WB03_ACCEPT_PHASE ?? '';
const TEXT = '此处保密事项需要处理。电话 13800000000。\n';
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const digestOf = (value: unknown) => sha256(Buffer.from(canonicalJson(value), 'utf8'));
const stage = (name: string) => { currentStage = name; process.stdout.write(`[wb03] ${name}\n`); };
let currentStage = '(none)';
type Answer = { ok: boolean; result?: Record<string, unknown>; error?: { code: string; message: string } };
type Saved = { workspaceId: string; caseRoot: string; materialId: string; ruleId: string;
  pdfWorkspaceId: string; pdfCaseRoot: string; pdfMaterialId: string };

function acceptRoot(): void {
  const relative = workRoot.replaceAll('\\', '/').slice(root.replaceAll('\\', '/').length + 1);
  assert.ok(workRoot.startsWith(`${root}\\`) && /^\.wb03-case-ipc-[a-zA-Z0-9]+$/u.test(relative),
    'unsafe WB-03 acceptance root');
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  assert.ok(phase === 'write' || phase === 'restart' || phase === 'verify-revoked');
}

const execute = async (window: BrowserWindow, script: string, ms = 210_000): Promise<unknown> =>
  await Promise.race([window.webContents.executeJavaScript(script, true),
    delay(ms).then(() => { throw new Error(`renderer timeout: ${script.slice(0, 80)}`); })]);

async function until(window: BrowserWindow, script: string, ms = 35_000): Promise<void> {
  const deadline = Date.now() + ms;
  let last: unknown;
  while (Date.now() < deadline) {
    last = await execute(window, script, 10_000);
    if (last) return;
    await delay(35);
  }
  throw new Error(`renderer condition timed out: ${script}; last=${JSON.stringify(last)}`);
}

const request = (workspaceId: string, action: string, rest: Record<string, unknown> = {}) =>
  ({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...rest });
const ask = (window: BrowserWindow, input: Record<string, unknown>) =>
  execute(window, `window.caseActions.request(${JSON.stringify(input)})`) as Promise<Answer>;
async function ok(window: BrowserWindow, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const answer = await ask(window, input);
  assert.equal(answer.ok, true, `${String(input.action)}: ${JSON.stringify(answer.error)}`);
  return answer.result ?? {};
}
async function okWhenIdle(window: BrowserWindow, input: Record<string, unknown>) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    // The channel consumes each requestId once, including a BUSY refusal. The
    // clientToken stays fixed so a committed attempt is still idempotent.
    const answer = await ask(window, { ...input, requestId: attempt ? randomUUID() : input.requestId });
    if (answer.ok) return answer.result ?? {};
    if (answer.error?.code !== 'BUSY' || attempt === 3)
      assert.fail(`${String(input.action)}: ${JSON.stringify(answer.error)}`);
    await delay(500 * (attempt + 1));
  }
  throw new Error('unreachable busy retry');
}

async function ready(window: BrowserWindow): Promise<void> {
  await new Promise<void>((done, fail) => {
    const timer = setTimeout(() => fail(new Error('renderer load timeout')), 20_000);
    window.webContents.once('did-finish-load', () => { clearTimeout(timer); done(); });
    window.webContents.once('did-fail-load', () => { clearTimeout(timer); fail(new Error('renderer load failed')); });
  });
  await until(window, `typeof window.caseActions?.request === 'function'
    && typeof window.caseWorkspace?.request === 'function'
    && typeof require === 'undefined' && typeof process === 'undefined'`);
}

async function prepared(window: BrowserWindow, workspaceId: string, materialId: string) {
  const policy = await ok(window, request(workspaceId, 'policy.get'));
  const updated = await ok(window, request(workspaceId, 'policy.set', {
    expectedPolicyDigest: String(policy.policyDigest),
    policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
      enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) },
    clientToken: randomUUID(),
  }));
  const scan = await okWhenIdle(window, request(workspaceId, 'scan.run', {
    policyDigest: String(updated.policyDigest), materialIds: [materialId],
    timeoutMs: 180_000, clientToken: randomUUID(),
  }));
  const { policyDigest: _policyDigest, ...receipt } = scan;
  await ok(window, request(workspaceId, 'resolve.run', {
    scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(receipt)), clientToken: randomUUID(),
  }));
}

async function atReview(window: BrowserWindow): Promise<void> {
  await execute(window, `location.hash = '#workspace'`);
  await delay(50);
  await execute(window, `location.hash = '#review'`);
  await until(window, `document.querySelector('[data-panel="review"]') !== null`);
  await until(window, `document.querySelector('[data-panel="review"]')?.getAttribute('data-busy') === 'false'`, 45_000);
}

async function click(window: BrowserWindow, selector: string): Promise<void> {
  const clicked = await execute(window, `(() => { const node = document.querySelector(${JSON.stringify(selector)});
    if (!(node instanceof HTMLButtonElement) || node.disabled) return false;
    node.click(); return true; })()`);
  assert.equal(clicked, true, `button unavailable: ${selector}`);
}

async function loadManual(window: BrowserWindow): Promise<number> {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await until(window, `(() => { const button = document.querySelector('[data-manual-load]');
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click(); return true; })()`, 45_000);
    await until(window, `document.querySelector('[data-manual-panel="draft"]') !== null
      || (document.querySelector('[data-manual-load]')?.disabled === false
        && document.querySelector('[data-manual-workbench] .workspace-error') !== null)`, 180_000);
    const state = await execute(window, `({ ready: document.querySelector('[data-manual-panel="draft"]') !== null,
      error: document.querySelector('[data-manual-workbench] .workspace-error')?.textContent ?? '' })`) as {
        ready: boolean; error: string };
    if (state.ready) return attempt;
    if (!state.error.includes('BUSY') || attempt === 4)
      throw new Error(`manual load failed: ${state.error}`);
    await delay(500 * attempt);
  }
  throw new Error('unreachable manual load retry');
}

async function revokeManual(window: BrowserWindow, ruleId: string): Promise<number> {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await until(window, `(() => { const button = document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"] button`)});
      if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
      button.click(); return true; })()`, 45_000);
    await until(window, `document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"][data-rule-in-force="false"]`)}) !== null
      || (document.querySelector('[data-manual-workbench] .workspace-error') !== null
        && document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"] button`)})?.disabled === false)`, 180_000);
    const state = await execute(window, `({ revoked: document.querySelector(${JSON.stringify(`[data-manual-rule="${ruleId}"][data-rule-in-force="false"]`)}) !== null,
      error: document.querySelector('[data-manual-workbench] .workspace-error')?.textContent ?? '' })`) as {
        revoked: boolean; error: string };
    if (state.revoked) return attempt;
    if (!state.error.includes('BUSY') || attempt === 4)
      throw new Error(`manual revoke failed: ${state.error}`);
    await delay(500 * attempt);
  }
  throw new Error('unreachable manual revoke retry');
}

async function screenshot(window: BrowserWindow, name: string) {
  const path = join(root, 'artifacts', 'WB-03', `${name}-${runId.slice(0, 8)}.png`);
  const target = name === 'region-plan' ? '[data-region-plan] tbody'
    : name === 'manual-plan' ? '[data-manual-plan="selection"]' : '[data-manual-rules]';
  const viewport = await execute(window, `(() => { const target = document.querySelector(${JSON.stringify(target)});
    if (!target) return null; target.scrollIntoView({ block: 'center' });
    const rect = target.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: window.innerHeight }; })()`);
  assert.ok(viewport && (viewport as { bottom: number }).bottom > 0
    && (viewport as { top: number; height: number }).top < (viewport as { height: number }).height,
  `screenshot target outside viewport: ${name}: ${JSON.stringify(viewport)}`);
  await delay(200);
  const state = await execute(window, `({ hash: location.hash,
    workspace: document.querySelector('.workspace-summary small')?.textContent ?? null,
    manual: document.querySelector('[data-manual-panel]')?.getAttribute('data-manual-panel') ?? null,
    region: document.querySelector('[data-region-plan]') !== null })`);
  assert.equal((state as { hash: string }).hash, '#review');
  const bytes = await Promise.race([window.webContents.capturePage().then((capture) => capture.toPNG()),
    delay(20_000).then(() => { throw new Error(`capturePage timeout: ${name}`); })]);
  await writeFile(path, bytes);
  return { path, state, viewport, sha256: sha256(await readFile(path)), windowId: window.id,
    webContentsId: window.webContents.id };
}

async function run(): Promise<void> {
  acceptRoot();
  const artifactRoot = join(root, 'artifacts', 'WB-03');
  await mkdir(artifactRoot, { recursive: true });
  await mkdir(join(workRoot, 'internal'), { recursive: true });
  const store = new WorkspaceStore(join(workRoot, 'internal'), '1.0.0');
  const session = new CaseSessionRegistry();
  let releaseSnapshot: (() => void) | null = null;
  let heldSnapshot = false;
  let heldRequestId = '';
  let holdSnapshot = false;
  const gateTrace: Array<Record<string, unknown>> = [];
  const channel: CaseChannel = nativeCaseChannel(store, {
    installRoot: root, recoveryRoot: join(workRoot, 'recovery'), scanTimeoutMs: 180_000,
    faultInjection: { holdSnapshotInLock: async (requestInLock) => {
      if (!holdSnapshot) return;
      holdSnapshot = false;
      heldSnapshot = true;
      heldRequestId = requestInLock.requestId;
      assert.equal(requestInLock.workspaceId, session.snapshot().workspaceId);
      gateTrace.push({ step: 'entered', session: session.snapshot(), requestId: heldRequestId,
        at: Date.now() });
      await new Promise<void>((done) => { releaseSnapshot = done; });
      gateTrace.push({ step: 'released', session: session.snapshot(), at: Date.now() });
    } },
  }, session);
  const savedPath = join(workRoot, 'saved.json');
  const saved: Saved | null = phase === 'write' ? null
    : JSON.parse(await readFile(savedPath, 'utf8')) as Saved;
  let openTarget = saved?.caseRoot ?? '';
  const windows: BrowserWindow[] = [];
  const makeWindow = (): BrowserWindow => {
    const window = createMainWindow({
      preloadPath: join(__dirname, '../preload/index.js'),
      rendererPath: join(__dirname, '../renderer/index.html'),
      show: true, width: 1024, height: 720, useContentSize: true,
      workspaceStore: store, caseChannel: channel,
      workspaceController: createWorkspaceController(store, async (kind) => {
        if (kind === 'open') return openTarget;
        const parent = join(workRoot, 'publish', randomUUID());
        await mkdir(parent, { recursive: true });
        return parent;
      }),
    });
    windows.push(window);
    return window;
  };
  const checks: Record<string, boolean> = {};
  const readings: Record<string, unknown> = { runId, phase, pid: process.pid };
  let window: BrowserWindow | null = null;
  try {
    stage(`${phase} window`);
    window = makeWindow();
    await ready(window);
    if (phase === 'write') {
      stage('create A through renderer');
      const created = await execute(window, `window.caseWorkspace.request(${JSON.stringify({
        protocolVersion: 1, requestId: randomUUID(), action: 'create', caseLabel: 'WB03 人工选词甲案',
      })})`) as { ok: boolean; workspace?: { workspaceId: string } };
      assert.equal(created.ok, true);
      const workspaceId = created.workspace?.workspaceId ?? '';
      assert.ok(workspaceId);
      const { caseRoot } = await store.importContext(workspaceId);
      const materialId = await prepareCaseMaterial(caseRoot, workspaceId, TEXT, '1.0.0');
      checks.workspaceCreatedThroughRenderer = true;
      readings.caseA = { workspaceId, materialId };
      const reloaded = ready(window);
      window.webContents.reload();
      await reloaded;
      stage('scan and resolve A');
      await prepared(window, workspaceId, materialId);
      await atReview(window);
      stage('manual load via button');
      readings.manualLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-workbench] textarea')?.disabled === false`);
      checks.manualLoadedThroughRenderer = true;
      stage('manual select and plan');
      window.focus();
      const geometry = await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
        if (!(field instanceof HTMLTextAreaElement) || field.disabled) return null;
        field.scrollIntoView({ block: 'center' }); field.focus();
        const rect = field.getBoundingClientRect();
        return { x: Math.round(rect.left + Math.min(60, rect.width / 2)),
          y: Math.round(rect.top + Math.min(15, rect.height / 2)) }; })()`) as { x: number; y: number } | null;
      assert.ok(geometry, 'manual textarea unavailable');
      window.webContents.sendInputEvent({ type: 'mouseDown', ...geometry, button: 'left', clickCount: 1 });
      const selected = await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
        if (!(field instanceof HTMLTextAreaElement)) return false;
        const start = field.value.indexOf('保密事项'); if (start < 0) return false;
        field.focus(); field.setSelectionRange(start, start + '保密事项'.length); return true; })()`);
      assert.equal(selected, true);
      window.webContents.sendInputEvent({ type: 'mouseUp', ...geometry, button: 'left', clickCount: 1 });
      await delay(250);
      const activeWindow = window;
      const selectionState = () => execute(activeWindow, `({ status: document.querySelector('[data-manual-workbench] p[role="status"]')?.textContent,
        buttons: Array.from(document.querySelectorAll('[data-manual-workbench] button')).map((button) =>
          ({ text: button.textContent, disabled: button.disabled })),
        offsets: (() => { const field = document.querySelector('[data-manual-workbench] textarea');
          return field ? [field.selectionStart, field.selectionEnd, document.activeElement === field, field.disabled] : null; })() })`) as Promise<{ status?: string; offsets?: number[] }>;
      let selectionUi = await selectionState();
      if (!selectionUi.status?.includes('已选 2–6')) {
        // DevTools input is a trusted renderer event, independent of foreground
        // focus when the native acceptance runner has no interactive desktop.
        window.webContents.debugger.attach('1.3');
        try {
          await window.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
            type: 'mousePressed', ...geometry, button: 'left', clickCount: 1,
          });
          await execute(window, `(() => { const field = document.querySelector('[data-manual-workbench] textarea');
            field.focus(); field.setSelectionRange(2, 6); })()`);
          await window.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
            type: 'mouseReleased', ...geometry, button: 'left', clickCount: 1,
          });
        } finally { window.webContents.debugger.detach(); }
        await delay(250);
        selectionUi = await selectionState();
      }
      readings.selectionUi = selectionUi;
      assert.match(selectionUi.status ?? '', /已选 2–6/u,
        `text selection event did not reach React: ${JSON.stringify(selectionUi)}`);
      await until(window, `(() => { const button = document.querySelector('[data-manual-workbench] > div > button:first-child');
        return button instanceof HTMLButtonElement && !button.disabled && button.textContent?.includes('查看影响范围'); })()`);
      await click(window, '[data-manual-workbench] > div > button:first-child');
      await until(window, `document.querySelector('[data-manual-plan="selection"]') !== null`, 180_000);
      const planDigest = await execute(window, `document.querySelector('[data-manual-plan="selection"]')?.getAttribute('data-plan-digest')`);
      assert.match(String(planDigest), /^[a-f0-9]{64}$/u);
      checks.manualPlanShown = true;
      readings.manualPlan = { planDigest, screenshot: await screenshot(window, 'manual-plan') };
      stage('manual apply via button');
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
      await click(window, '[data-manual-workbench] > div > button:nth-child(2)');
      await until(window, `document.querySelector('[data-manual-panel][data-manual-rule-count="1"][data-manual-in-force="1"]') !== null`, 180_000);
      const ruleId = String(await execute(window, `document.querySelector('[data-manual-rule]')?.getAttribute('data-manual-rule')`));
      assert.match(ruleId, /^rule-\d{6}$/u);
      checks.manualApplied = true;
      readings.manual = { ruleId, planDigest, screenshot: await screenshot(window, 'manual-applied') };

      stage('hold A review snapshot and prove busy');
      holdSnapshot = true;
      await execute(window, `location.hash = '#workspace'`);
      await delay(50);
      await execute(window, `location.hash = '#review'`);
      const deadline = Date.now() + 30_000;
      while (!heldSnapshot && Date.now() < deadline) await delay(30);
      assert.equal(heldSnapshot, true, 'review snapshot did not hold the case lock');
      assert.ok(heldRequestId, 'held review request id missing');
      readings.heldSession = session.snapshot();
      const busy = await ask(window, request(workspaceId, 'manual.state'));
      assert.equal(busy.ok, false);
      assert.equal(busy.error?.code, 'BUSY');
      checks.busyRefusal = true;

      stage('switch to B while A snapshot is held');
      await execute(window, `location.hash = '#workspace'`);
      await until(window, `document.querySelector('#case-label')?.disabled === false`);
      const caseLabelSet = await execute(window, `(() => { const field = document.querySelector('#case-label');
        if (!(field instanceof HTMLInputElement)) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'WB03 图片乙案');
        field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      assert.equal(caseLabelSet, true);
      await until(window, `document.querySelector('[data-action="create-workspace"]')?.disabled === false`);
      await click(window, '[data-action="create-workspace"]');
      await until(window, `document.querySelector('.workspace-summary strong')?.textContent === 'WB03 图片乙案'`, 60_000);
      const pdfWorkspaceId = String(await execute(window, `document.querySelector('.workspace-summary small')?.textContent?.match(/[a-f0-9-]{36}/)?.[0]`));
      readings.beforeRelease = { session: session.snapshot(), steps: [...readWorkspaceStepRecords()] };
      (releaseSnapshot as (() => void) | null)?.();
      releaseSnapshot = null;
      assert.ok(pdfWorkspaceId && pdfWorkspaceId !== workspaceId);
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(pdfWorkspaceId)})`);
      await until(window, `document.querySelector('[data-manual-panel][data-manual-rule-count="1"]') === null`);
      let terminal = readCaseFailureDiagnostics().find((entry) => entry.requestId === heldRequestId
        && entry.kind !== 'received');
      const cancellationDeadline = Date.now() + 180_000;
      while (!terminal && Date.now() < cancellationDeadline) {
        await delay(50);
        terminal = readCaseFailureDiagnostics().find((entry) => entry.requestId === heldRequestId
          && entry.kind !== 'received');
      }
      assert.equal(terminal?.code, 'FORBIDDEN',
        `held A review did not end as FORBIDDEN: ${JSON.stringify(terminal)}`);
      checks.switchCancelsInFlight = true;
      readings.switch = { from: workspaceId, to: pdfWorkspaceId, heldRequestId, terminal,
        afterReleaseSession: session.snapshot() };

      stage('stage sealed PDF OCR for B');
      const { caseRoot: pdfCaseRoot } = await store.importContext(pdfWorkspaceId);
      const pdfMaterialId = await prepareCaseMaterial(pdfCaseRoot, pdfWorkspaceId,
        await readFile(join(root, 'tests/fixtures/T03.4/text-short.pdf')), '1.0.0', '.pdf');
      const source = await stageSealedOcrRoute(store, pdfWorkspaceId, pdfCaseRoot, pdfMaterialId);
      await writeFile(savedPath, JSON.stringify({ workspaceId, caseRoot, materialId, ruleId,
        pdfWorkspaceId, pdfCaseRoot, pdfMaterialId } satisfies Saved));
      const pdfReloaded = ready(window);
      window.webContents.reload();
      await pdfReloaded;
      stage('scan and resolve B');
      await prepared(window, pdfWorkspaceId, pdfMaterialId);
      await atReview(window);
      stage('region plan via button');
      await click(window, '[data-region-plan] > button');
      await until(window, `document.querySelectorAll('[data-region-plan] tbody tr').length > 0`, 180_000);
      const shown = await execute(window, `({ rows: document.querySelectorAll('[data-region-plan] tbody tr').length,
        text: document.querySelector('[data-region-plan]')?.textContent ?? '',
        coordinates: Array.from(document.querySelectorAll('[data-region-plan] tbody tr')).map((row) =>
          row.querySelector('td:last-child')?.textContent?.trim() ?? '') })`) as {
          rows: number; text: string; coordinates: string[] };
      assert.ok(shown.rows > 0);
      assert.match(shown.text, /图片仍不可发布/u);
      const sourceCoordinates = new Set(source.pages.flatMap((page) => page.boxes.map((box) => box.bbox.join(', '))));
      assert.ok(shown.coordinates.every((coordinate) => sourceCoordinates.has(coordinate)),
        'displayed coordinate did not come from sealed OCR');
      for (const page of source.pages) {
        assert.ok(shown.text.includes(page.imageSha256.slice(0, 16)), 'OCR page digest not shown');
      }
      checks.regionPlanShown = true;
      readings.region = { source, boxes: shown.rows, screenshot: await screenshot(window, 'region-plan') };
      stage('region render refused');
      const render = await ask(window, request(pdfWorkspaceId, 'region.render', {
        planDigest: '0'.repeat(64), clientToken: randomUUID(),
      }));
      assert.equal(render.ok, false);
      assert.equal(render.error?.code, 'SENSITIVE_REGION_EXPORT_UNAVAILABLE');
      const images = (await readdir(join(pdfCaseRoot, '05_发布暂存'))).filter((name) => /\.png$/iu.test(name));
      assert.equal(images.length, 0);
      checks.regionRenderBlocked = true;
      readings.regionRender = { code: render.error?.code, temporaryPngCount: images.length };
    } else if (phase === 'restart') {
      assert.ok(saved);
      stage('open A after process restart');
      await until(window, `document.querySelector('[data-action="open-workspace"]')?.disabled === false`);
      await click(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 40_000);
      checks.openedAfterProcessRestart = true;
      await atReview(window);
      stage('read applied rule after restart');
      readings.restartLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-rule=${JSON.stringify(saved.ruleId)}][data-rule-in-force="true"]') !== null`, 180_000);
      checks.manualStateRestored = true;
      readings.restored = { workspaceId: saved.workspaceId, ruleId: saved.ruleId,
        screenshot: await screenshot(window, 'manual-restored') };
      stage('revoke through renderer');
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
      readings.revokedInSecondProcess = { ruleId: saved.ruleId,
        screenshot: await screenshot(window, 'manual-revoked') };
    } else {
      assert.ok(saved);
      stage('open A in third process after revocation');
      await until(window, `document.querySelector('[data-action="open-workspace"]')?.disabled === false`);
      await click(window, '[data-action="open-workspace"]');
      await until(window, `document.querySelector('.workspace-summary small')?.textContent?.includes(${JSON.stringify(saved.workspaceId)})`, 40_000);
      checks.openedAfterSecondRestart = true;
      await atReview(window);
      stage('read revoked rule in third process');
      readings.verifyLoadAttempts = await loadManual(window);
      await until(window, `document.querySelector('[data-manual-rule=${JSON.stringify(saved.ruleId)}][data-rule-in-force="false"]') !== null`, 180_000);
      const active = await execute(window, `document.querySelector('[data-manual-panel]')?.getAttribute('data-manual-in-force')`);
      assert.equal(active, '0');
      checks.revokePersisted = true;
      readings.revoked = { workspaceId: saved.workspaceId, ruleId: saved.ruleId,
        screenshot: await screenshot(window, 'manual-revoked-restarted') };
    }
    const verdict = { task: 'WB-03', phase, runId, status: 'passed', checks };
    await writeFile(join(artifactRoot, `case-ipc-${phase}-${runId}.json`), JSON.stringify({
      ...verdict, capturedAt: new Date().toISOString(), readings,
      caseDiagnostics: readCaseFailureDiagnostics(), workspaceSteps: readWorkspaceStepRecords(), gateTrace,
      boundary: 'real Electron Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; '
        + 'native folder picker is the sole substituted input',
    }, null, 2) + '\n');
    console.log(JSON.stringify(verdict));
  } catch (error) {
     (releaseSnapshot as (() => void) | null)?.();
    await writeFile(join(artifactRoot, `case-ipc-${phase}-failure-${runId}.json`), JSON.stringify({
      task: 'WB-03', phase, runId, status: 'failed', stage: currentStage,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
      checks, readings, caseDiagnostics: readCaseFailureDiagnostics(), workspaceSteps: readWorkspaceStepRecords(), gateTrace,
    }, null, 2) + '\n').catch(() => undefined);
    throw error;
  } finally {
    for (const entry of windows) if (!entry.isDestroyed()) entry.destroy();
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.exit(0)).catch((error: unknown) => {
  console.error(error); app.exit(1);
});
