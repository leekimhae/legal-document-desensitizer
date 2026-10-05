// WB-02, the window layer.  The eight wired case actions, driven from a real
// renderer through the real preload bridge and the real IPC handlers.
//
// Why this file exists.  `case-controller-chain.test.mjs` calls
// `controller.handle(...)` directly, and that is a legitimate layer - it proves
// the controller's own decisions.  It is not evidence about the window, and the
// difference is not academic: the sender check, the navigation generation and the
// case's own IPC surface all live *between* the renderer and `handle`, and none of
// them is exercised by a direct call.  The task book asks for the eight actions
// over the real path, so this is that path:
//
//   renderer  ->  window.caseActions.request   (preload, contextBridge)
//             ->  ipcRenderer.invoke           ->  contents.ipc.handle (sender check)
//             ->  controller.handle            ->  real runCaseJob
//             ->  real SidecarHost.exe + real sidecar_worker.py
//
// What is real: the production window options, preload, IPC registration and
// controller; the real engine and its AppContainer grants; and - for the seal -
// the real native passphrase dialog, driven by
// `tools/acceptance/answer-secret-prompt.py` pressing its actual buttons.
//
// What is not: the native folder picker, whose selection is substituted with a
// synthetic path exactly as the T02.1 harness does.  No case-channel action reads
// it, and the case is opened by the session before the window exists.
//
// How the passphrase reaches the seal, spelled out because the difference is easy
// to blur.  `collectSecret` is `nativeSecretPrompt` - the production collector - so
// nothing hands the seal a passphrase directly: the bytes it derives its key from
// are the bytes that travelled through `SecretPrompt.exe` and its fd-3 frame.
// What fills the dialog, though, is *automation*: the driver writes a synthetic
// string into the real EDIT control and posts `WM_COMMAND`/`BN_CLICKED` to the
// real parent - the same Windows message path a person's click takes, with a robot
// at the keyboard.  So this measures "the collection chain delivers what the
// control received, and a cancellation is a cancellation", and it does **not**
// measure "a human typed it".  The synthetic string is in this file; saying "the
// passphrase never touches the test code" would be false.  A harness that replaced
// the collector would assert something weaker still: that the seal works when a
// passphrase is handed to it.

import { app, type BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {appendFileSync,  existsSync , readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createMainWindow } from './window';
import { nativeSecretPrompt } from './case/secret-prompt.ts';
import { prepareCaseMaterial } from './case/acceptance-material.ts';
import { withCaseLock } from './case/commit-store.ts';
import { readCaseFailureDiagnostics, readCaseFailureDiagnosticsDropped } from './case/case-controller.ts';
import { SALT_FILE_RELATIVE } from './case/passphrase-record.ts';
import { REVIEW_SALT_RELATIVE } from './case/review-salt.ts';
import { CaseSessionRegistry } from './case/session-registry.ts';
import { nativeCaseChannel } from './case/register.ts';
import { canonicalJson } from './case/commit-container.ts';
import { decisionTrailDigest, SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST } from '../shared/decision-contract.ts';
import { reviewContextDigest } from '../shared/review-context.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import { readWorkspaceStepRecords, readWorkspaceGuardRecords, readWorkspaceGuardDropped }
  from './workspace/switch-steps.ts';
import { sensitiveCategoryCatalog, caseScanReceiptSchema, sensitiveResolutionReceiptSchema,
  SENSITIVE_VAULT_ENVELOPE_FIELDS } from '../shared/sensitive-contract.ts';
import type { WorkspaceResponse } from '../shared/workspace-contract.ts';
import { ACCEPTANCE_LIMITS, PROMPT_IMAGE, countAttemptsByWorkspace, countAttemptsSince, diagnosticMark,
  reviewStepEvidenceComplete, stageLine, watchForPrompt, withTimeout,
  type MarkerAttempts, type ReviewFrameEvidence } from './acceptance-timeout.ts';

const root = resolve(__dirname, '../..');
const artifacts = join(root, 'artifacts/WB-02');
const python = join(root, '.runtime', 'python', 'python.exe');
const driver = join(root, 'tools', 'acceptance', 'answer-secret-prompt.py');

/** A synthetic string, not a passphrase anyone uses.  The driver writes it into
 *  the dialog's real EDIT control, and it is also the string whose absence from
 *  disk is checked below - both readings are about these same bytes. */
const PASSPHRASE = 'synthetic-passphrase-not-a-real-one';

const sources = ['desktop/electron/case/case-controller.ts', 'desktop/electron/case/engine-session.ts',
  'desktop/electron/case/register.ts', 'desktop/electron/case/session-registry.ts',
  'desktop/electron/case/commit-store.ts', 'desktop/electron/case/passphrase-record.ts',
  'desktop/electron/case/secret-prompt.ts', 'desktop/electron/window.ts',
  'desktop/electron/preload.ts', 'desktop/shared/case-contract.ts', 'desktop/shared/case-client.ts',
  'desktop/electron/case-acceptance.ts', 'desktop/electron/acceptance-timeout.ts',
  'tools/acceptance/run-case-window.mjs',
  'tools/acceptance/case-index.js', 'tools/acceptance/answer-secret-prompt.py'];

const MATERIAL = '张甲 同意向 李乙 支付人民币 100000 元。联系电话 13800000000。\n';
// The second case's material, deliberately unlike the first: a different payer, a different
// amount, a different number, and a length that differs too - so "the rows on the page" and "the
// case the page is on" cannot agree by accident.  A switch scenario whose two cases looked alike
// would pass on a page that never switched at all.
const MATERIAL_B = '王丙 拒绝向 赵丁 支付港币 250000 元。备用电话 13911112222。'
  + '另有第三人与会，住址另附。\n';

const sha256 = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
/** The controller's own canonicalisation: `canonicalJson` *is* `canonicalDecision`,
 *  so a digest computed here is the digest the controller computes.  A second
 *  canonical form would make the staleness checks disagree with themselves. */
const digestOf = (value: unknown) => sha256(Buffer.from(canonicalJson(value), 'utf8'));

/** One line per stage, written **as the stage begins** rather than at the end.  The
 *  runner keeps the child's whole output and reports it when its own limit kills the
 *  child, so these lines are what turns "produced no verdict" into "it stopped in
 *  section 7a".  The format and the limits live in `acceptance-timeout.ts`, where the
 *  property that a progress line can never be read as the verdict is enforced. */
const stage = (name: string): void => { currentStage = name; process.stdout.write(`${stageLine(name)}\n`); };

/** WB-03.  What the run reached, and the three moments stages 7a and 7b can be stopped
 *  between.  Both live at module scope because the failure path has to be able to read
 *  them: the artifact is written at the *end* of a run, so the 2026-09-22 run that sat in
 *  `vault.seal` for 240 s left no artifact, no stage, and no statement about whether the
 *  passphrase prompt's process had even appeared.  A point-cast showed the cancel path
 *  answering in ~0.5 s in both a plain process and Electron main, so these readings are
 *  what the next failure has to carry. */
let currentStage = '(none)';
const sealDiagnostics: Record<string, unknown> = {};

/** The prompt's own process list, as `tasklist` prints it.  A function so the watch can
 *  poll without the caller rebuilding the filter each time. */
const promptProcesses = (): string => String(spawnSync('tasklist.exe',
  ['/FI', `IMAGENAME eq ${PROMPT_IMAGE}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout ?? '');

const execute = (window: BrowserWindow, code: string, timeoutMs = ACCEPTANCE_LIMITS.rendererCallMs,
  label = 'renderer call') =>
  withTimeout(window.webContents.executeJavaScript(code, true), timeoutMs, label);

async function until(window: BrowserWindow, code: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown = null;
  while (Date.now() < deadline) {
    last = await execute(window, code, undefined, `until ${code.slice(0, 60)}`);
    if (last) return;
    await delay(25);
  }
  throw new Error(`case acceptance condition failed: ${code} (last ${JSON.stringify(last)})`);
}

type Answer = { ok: boolean; result?: Record<string, unknown>; error?: { code: string; message: string } };
/** Ask the case channel the way the renderer does.  The bridge is the renderer's
 *  own, so a refusal it produces is a reading and not an artefact of this file.  The
 *  limit is the product's, not the DOM's: `scan.run` carries its own 180 s engine
 *  allowance, and reporting a slow engine as a stuck harness would be the same mistake
 *  in a new place. */
const ask = (window: BrowserWindow, request: Record<string, unknown>) =>
  execute(window, `window.caseActions.request(${JSON.stringify(request)})`,
    ACCEPTANCE_LIMITS.productRequestMs, `ask ${String(request.action ?? 'unknown')}`) as Promise<Answer>;

/** Start the answering driver.  It polls for the dialog, so it is started before
 *  the request that opens one. */
function startDriver(mode: string, text?: string) {
  const args = [driver, '--mode', mode, '--timeout-ms', '15000'];
  if (text !== undefined) args.push('--text', text);
  const child = spawn(python, args, { windowsHide: true });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => { out += chunk; });
  child.stderr.resume();
  return { done: new Promise<number>((accept) => child.on('close', (code) => accept(code ?? 2))),
    report: (): Record<string, unknown> => JSON.parse(out.trim() || '{}') };
}

/** Every readable file under `at`.  Used for the two readings that are about the
 *  disk rather than about a response: whether an engine job ran, and whether the
 *  passphrase is anywhere it should not be. */
async function walk(at: string): Promise<Array<{ path: string; bytes: Buffer }>> {
  const found: Array<{ path: string; bytes: Buffer }> = [];
  const visit = async (current: string) => {
    let entries;
    try { entries = await readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const next = join(current, entry.name);
      if (entry.isDirectory()) await visit(next);
      else if (entry.isFile()) {
        try { found.push({ path: next, bytes: await readFile(next) }); } catch { /* unreadable is not a leak */ }
      }
    }
  };
  await visit(at);
  return found;
}

/** Assemble a case on disk in the layout the store makes, with one imported
 *  plain-text material.  Mirrors the fixture in `case-controller-chain.test.mjs`:
 *  the receipt's `bytes` and `sha256` are verified against the file on every read,
 *  so they have to be the real readings of the real file. */
async function makeCase(label: string, text: string) {
  const base = await mkdtemp(join(root, '.wb02-case-window-'));
  const internalRoot = join(base, 'internal');
  const publishParent = join(base, 'publish');
  await mkdir(internalRoot, { recursive: true });
  await mkdir(publishParent, { recursive: true });
  const store = new WorkspaceStore(internalRoot, '1.0.0');
  const summary = await store.create(publishParent, label);
  const { caseRoot } = await store.importContext(summary.workspaceId);

  const batchId = randomUUID();
  const materialId = randomUUID();
  const bytes = Buffer.from(text, 'utf8');
  const materialDir = join(caseRoot, '01_原始材料', batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}.txt`);
  await writeFile(materialPath, bytes);
  // The imported copy is read-only once promoted, and `verifyStoredFile` refuses a
  // stored file that is still writable.
  await chmod(materialPath, 0o444);
  const stamp = new Date().toISOString();
  const receipt = {
    schemaVersion: 1, workspaceId: summary.workspaceId, batchId, sequence: 1,
    importedAt: stamp, appVersion: '1.0.0',
    files: [{ materialId, name: '材料.txt', bytes: bytes.length, sha256: sha256(bytes),
      extension: '.txt', importedAt: stamp, sourcePath: 'C:\\source\\材料.txt',
      selectionRoot: 'C:\\source', relativeSource: '材料.txt', sourceSha256: sha256(bytes),
      mime: 'text/plain', sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' } }],
    rejected: [],
  };
  const importDir = join(caseRoot, '00_任务配置', 'imports');
  await mkdir(importDir, { recursive: true });
  await writeFile(join(importDir, `${batchId}.json`), JSON.stringify(receipt));
  return { base, store, workspaceId: summary.workspaceId, caseRoot, materialId,
    jobRoot: join(caseRoot, '02_解析中间产物') };
}

/** 材料的准备只有一份实现：`case/acceptance-material.ts` 里的 `prepareCaseMaterial`。
 *  验收台与任何定点探针都走它，免得两处夹具悄悄分叉（2026-09-22 的教训）。 */
async function prepareMaterial(caseRoot: string, workspaceId: string, text: string): Promise<string> {
  return await prepareCaseMaterial(caseRoot, workspaceId, text, '1.0.0');
}

/** Count the engine's job directories.  A read action that quietly started an
 *  engine would leave one behind, and no response body would say so. */
async function jobCount(at: string): Promise<number> {
  try { return (await readdir(at)).length; } catch { return 0; }
}

async function run(): Promise<void> {
  await mkdir(artifacts, { recursive: true });
  stage('0 makeCase');
  const info = await makeCase('窗口验收案件', MATERIAL);
  const child = relative(root, resolve(info.base));
  assert.ok(!isAbsolute(child) && /^\.wb02-case-window-[a-zA-Z0-9]+$/.test(child), `unsafe temporary path ${child}`);

  // The session has to be *moved* onto the case, not merely constructed:
  // `handle` refuses an envelope whose `workspaceId` is not the live one, and the
  // switch is the only door that sets it.  Going through the real state machine
  // means the eight actions below are answered under the same permission gate the
  // app uses rather than under a bypass.
  const session = new CaseSessionRegistry();
  const switched = await session.switchTo(info.workspaceId, {
    prepare: async (next) => { await info.store.importContext(next); },
  });
  assert.equal(switched.ok, true, `the session refused the case: ${JSON.stringify(switched)}`);

  // `installRoot` is the repository root because `NativeHostTransport` resolves the
  // host as `<installRoot>/out/native/SidecarHost.exe`.  The recovery root is
  // thrown away with the temporary directory.  `collectSecret` is the production
  // collector, so nothing here hands the seal a passphrase.
  // The product's own ordering seam, used as a one-shot latch: it stops the **next** `review.snapshot`
  // with the case lock already held, and nothing else.  It is the same `faultInjection.holdSnapshotInLock`
  // that `case-review-snapshot.test.mjs` drives - not a second seam, so there is one answer to "how a
  // read is held" rather than two.  Unarmed in production: the value below is `null` until a scenario
  // sets it, and the read that follows the hold is the real one.
  let spotGate: (() => Promise<void>) | null = null;
  let spotHeld = 0;
  const holdNextSnapshot = async (): Promise<void> => {
    const gate = spotGate;
    if (gate === null) return;
    spotGate = null;
    spotHeld += 1;
    await gate();
  };
  const channel = nativeCaseChannel(info.store, {
    installRoot: root, recoveryRoot: join(info.base, 'recovery'), scanTimeoutMs: 180_000,
    collectSecret: nativeSecretPrompt,
    faultInjection: { holdSnapshotInLock: holdNextSnapshot },
  }, session);

  const checks: Record<string, boolean> = {};
  const readings: Record<string, unknown> = {};
  // One run, one id: the artifact, both frames and the case they belong to are tied together by
  // it, so a reader can never mistake a previous run's picture for this one's.
  const runId = randomUUID();
  readings.runId = runId;
  readings.buildCaseAcceptance = 'out/main/case-acceptance.js';
  // A run states who it is **before** it does anything.  An aborted run writes no artifact at the
  // end, and then its log could only be attributed by timestamps or by whatever was written last -
  // this file is the run's own name, written first.  A run that cannot write it still runs.
  try {
    mkdirSync(join(artifacts, 'WB-03'), { recursive: true });
    writeFileSync(join(artifacts, 'WB-03', 'run-start-' + runId + '.json'), JSON.stringify({
      runId, at: new Date().toISOString(), sourceSha: process.env.WB02_SOURCE_SHA ?? null,
      profile: process.argv.find((arg) => arg.startsWith('--user-data-dir=')) ?? null,
      argv: process.argv.slice(1),
      switches: { disableGpu: process.argv.includes('--disable-gpu'),
        hwAccelDisabled: process.env.WB02_DISABLE_HW_ACCEL === '1' },
      modes: { reviewStepOnly: process.env.WB02_REVIEW_STEP_ONLY === '1',
        failure: process.env.WB02_REVIEW_FAILURE_ONLY === '1', busy: process.env.WB02_REVIEW_BUSY === '1',
        busyStage: process.env.WB02_BUSY_STAGE ?? null, ipcOnly: process.env.WB02_IPC_ONLY ?? null,
        switchCases: process.env.WB02_REVIEW_SWITCH === '1' },
    }, null, 2) + '\n');
  } catch { /* the run continues without its own name */ }
  const windows: BrowserWindow[] = [];

  // The folder picker is the one substituted seam.  Which directory it hands back is the only
  // thing a request needs in order to be steered at a particular case; the panel's own buttons,
  // the bridge, the sender check, the controller and the session move are all the product's.
  // Sections 1-11 open the case the board started on, and the switch scenario repoints this at
  // the case it means to open - so "which case" is decided by the scenario and "how" is not.
  let openTarget: string = info.caseRoot;
  const makeWindow = (): BrowserWindow => {
    const window = createMainWindow({
      preloadPath: join(__dirname, '../preload/index.js'),
      rendererPath: join(__dirname, '../renderer/index.html'),
      show: false, width: 1024, height: 720, useContentSize: true,
      workspaceStore: info.store, caseChannel: channel,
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
        if (kind === 'open') return openTarget;
        const parent = join(info.base, 'ui-create', randomUUID());
        await mkdir(parent, { recursive: true });
        return parent;
      }),
    });
    windows.push(window);
    return window;
  };

  const ready = async (window: BrowserWindow) => {
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(Error('renderer load timeout')), 10_000);
      window.webContents.once('did-finish-load', () => { clearTimeout(timer); done(); });
      window.webContents.once('did-fail-load', () => { clearTimeout(timer); fail(Error('renderer load failed')); });
    });
    // The bridge is the renderer's only door.  Without it every reading below
    // would be "the request was refused" for the wrong reason, and the narrowing
    // check says the page cannot reach past it.
    await until(window, `typeof window.caseActions?.request === 'function'
      && typeof require === 'undefined' && typeof process === 'undefined'`);
  };

  // The envelope carries the case the request is *about*.  It used to be the case this board
  // opened at startup, written into the helper - which is right for sections 1 to 11 and
  // wrong for the review step, whose case is created later and moved onto the session by the
  // interface's own create.  A request naming the earlier case while the session is on the
  // later one is answered `WORKSPACE_CONFLICT`, a code whose message ("清单版本已变化") sends
  // the reader after a version that never changed.  See
  // `tests/product/case-session-envelope.test.mjs` for both halves of that rule.
  const write = (action: string, extra: Record<string, unknown>,
    workspaceId: string = info.workspaceId): Record<string, unknown> => ({
    protocolVersion: 1, requestId: randomUUID(), workspaceId,
    action, clientToken: randomUUID(), expectedPolicyDigest: undefined, ...extra,
  });
  const read = (action: string, workspaceId: string = info.workspaceId): Record<string, unknown> => ({
    protocolVersion: 1, requestId: randomUUID(), workspaceId, action,
  });

  // WB-03.  A partial mode, for locating a failure in the review step without paying for
  // sections 1 to 11 first (they take minutes of real engine work).  It keeps every real
  // thing the section needs - the interface's own create, the material fixture, both IPC
  // paths - and it writes its own artifact, whose verdict is `partial` rather than `passed`,
  // so a partial run can never be read as a full acceptance.
  const reviewStepOnly = process.env.WB02_REVIEW_STEP_ONLY === '1';
  const artifactName = reviewStepOnly ? 'case-window-review-step.json' : 'case-window.json';
  const failureName = reviewStepOnly ? 'case-window-review-step-failure.json' : 'case-window-failure.json';

  try {
    // WB-03.  A truncation taken from this entry rather than from a fresh probe: the case, the
    // store, the channel, the session, the window security and every IPC install are the real
    // ones, and the run stops as soon as the page has loaded and answered.  No engine runs and
    // nothing is captured, so a failure here is about the wiring and nothing else.
    // A truncation taken from this entry, in the order the review section actually does things -
    // read off the source rather than assumed.  Between the section's first line and 12a the
    // section also creates its artifact directory and navigates the page to `#workspace`; the
    // truncated runs before this one did neither, so those steps are in the ladder too.
    //
    // `WB02_IPC_ONLY=1`: window + load + read the page.
    // `WB02_IPC_ONLY=2`: + the `#workspace` navigation.
    // `WB02_IPC_ONLY=3`: + the create request through the bridge.
    // Every event carries the ids it happened on, so a run that dies says where it got to.
    const ipcOnly = process.env.WB02_IPC_ONLY;
    if (ipcOnly !== undefined) {
      // Ordered, monotonic, and written as it happens: the stage lines and Chromium's own
      // messages go to different streams and interleave unpredictably, so an event that is only
      // kept in memory until the end is not evidence about order.  `seq` and `ms` are the order;
      // the file is appended per event so a run that dies leaves what it got to.
      const trace: Array<Record<string, unknown>> = [];
      const traceStarted = performance.now();
      const tracePath = join(artifacts, 'WB-03', 'ipc-only-' + ipcOnly + '-' + runId + '-trace.log');
      await mkdir(join(artifacts, 'WB-03'), { recursive: true });
      const tracePush = (name: string, extra: Record<string, unknown> = {}) => {
        const entry = { seq: trace.length + 1, ms: Math.round(performance.now() - traceStarted),
          at: new Date().toISOString(), name, ...extra };
        trace.push(entry);
        appendFileSync(tracePath, JSON.stringify(entry) + '\n');
      };
      // Async events are recorded too, so "nothing was observed" is not the same as "nothing was
      // asked for".
      app.on('child-process-gone', (_event, details) => {
        tracePush('child-process-gone', { type: details.type, reason: details.reason, exitCode: details.exitCode });
      });
      const finish = async (status: string, code: number, window?: Electron.BrowserWindow) => {
        readings.truncatedTrace = trace;
        if (window && !window.isDestroyed())
          readings.truncatedFinalPage = await execute(window,
            `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              return { readyState: document.readyState, title: document.title, hash: location.hash }; })()`);
        await writeFile(join(artifacts, 'case-window-ipc-only-' + ipcOnly + '.json'), JSON.stringify({
          schemaVersion: 1, task: 'WB-02', mode: 'ipc-only-' + ipcOnly, status, runId,
          capturedAt: new Date().toISOString(), checks, readings,
        }, null, 2) + '\n');
        console.log(JSON.stringify({ task: 'WB-02', mode: 'ipc-only-' + ipcOnly, status }));
        process.exitCode = code;
      };
      const bundleSha = createHash('sha256')
        .update(readFileSync(join(root, 'out', 'main', 'case-acceptance.js'))).digest('hex').slice(0, 16);
      const profileArg = process.argv.find((arg) => arg.startsWith('--user-data-dir=')) ?? '(none)';
      tracePush('run', { runId, profile: profileArg, hwAccelDisabled: process.env.WB02_DISABLE_HW_ACCEL === '1',
        sourceSha: process.env.WB02_SOURCE_SHA ?? null, bundleSha, entry: process.argv[1], tracePath });
      console.log('[trace] ' + tracePath);
      stage('i1 window through the acceptance wiring');
      tracePush('before-window');
      const window = makeWindow();
      tracePush('window-created', { windowId: window.id, webContentsId: window.webContents.id });
      await ready(window);
      tracePush('loaded', { windowId: window.id, webContentsId: window.webContents.id,
        url: window.webContents.getURL() });
      await execute(window,
        `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return { readyState: document.readyState, title: document.title, hash: location.hash,
            panels: Array.from(document.querySelectorAll('[data-panel]')).map((n) => n.getAttribute('data-panel')) }; })()`);
      tracePush('page-read');
      if (ipcOnly === '1') { stage('i2 stopping after the page read'); await finish('reached-the-page', 0, window); return; }

      stage('i3 the section navigation');
      await execute(window, `location.hash = '#workspace'`);
      tracePush('hash-set', { to: '#workspace' });
      await execute(window,
        `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return location.hash; })()`);
      tracePush('hash-read');
      if (ipcOnly === '2') { stage('i4 stopping after the navigation'); await finish('navigated', 0, window); return; }

      stage('i5 the create request through the bridge');
      const createRequest2 = { protocolVersion: 1, requestId: randomUUID(), action: 'create',
        caseLabel: '窗口验收复核案件' };
      tracePush('create-sent', { requestId: createRequest2.requestId });
      const created2 = await execute(window,
        `window.caseWorkspace.request(${JSON.stringify(createRequest2)})`) as WorkspaceResponse;
      const created2Id = created2.ok ? (created2.workspace?.workspaceId ?? null) : null;
      tracePush('create-returned', { ok: created2.ok, workspaceId: created2Id });
      if (!created2.ok || created2Id === null) {
        await finish('create-refused', 1, window);
        return;
      }

      // From here the ladder stops being a truncation and becomes a control: the same entry, the
      // same args, the same build, and the section's own steps added back in their original order,
      // each with a start and a finish in the trace.
      if (ipcOnly !== '3') {
        const { caseRoot: uiCaseRoot2 } = await info.store.importContext(created2Id);
        stage('i6 material for the new workspace (12b)');
        tracePush('12b-start');
        await prepareMaterial(uiCaseRoot2, created2Id, MATERIAL);
        tracePush('12b-done');

        stage('i7 reload so the panel picks it up (12c)');
        tracePush('12c-start');
        const reloaded = ready(window);
        window.webContents.reload();
        await reloaded;
        tracePush('12c-done');

        if (ipcOnly === '5') {
          stage('i8 policy through the case channel (12d)');
          tracePush('12d-start');
          const policyBefore = await ask(window, read('policy.get', created2Id));
          const setPolicy = await ask(window, write('policy.set', {
            expectedPolicyDigest: String(policyBefore.result?.policyDigest ?? ''),
            policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
              enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) },
          }, created2Id));
          tracePush('12d-done', { policyGetOk: policyBefore.ok, policySetOk: setPolicy.ok,
            policySetCode: setPolicy.ok ? null : (setPolicy.error?.code ?? null) });
        }
      }

      // The observation window: the window stays alive and async events keep being recorded, so a
      // failure that only appears after the steps - rather than during them - has somewhere to
      // appear.
      const holdMs = Number(process.env.WB02_HOLD_MS ?? '15000');
      stage('i9 holding the window open for the observation window');
      tracePush('hold-start', { holdMs, windowVisible: window.isVisible() });
      await delay(holdMs);
      tracePush('hold-done');
      await finish('held-without-abort', 0, window);
      return;
    }
    if (!reviewStepOnly) {
    const window = makeWindow();
    await ready(window);

    stage('1 policy.catalog');
    // ---- 1. policy.catalog, a pure-Main read -------------------------------
    // The wire result *is* the catalogue: the controller answers with the object
    // itself and `caseResultSchema` accepts it against
    // `sensitiveCategoryCatalogSchema`.  Comparing only the ids would pass on a
    // catalogue whose labels or priorities had rotted, which is half of what the
    // renderer draws from this answer.
    const catalogue = await ask(window, { protocolVersion: 1, requestId: randomUUID(), action: 'policy.catalog' });
    assert.equal(catalogue.ok, true, `policy.catalog failed: ${JSON.stringify(catalogue.error)}`);
    assert.deepEqual(catalogue.result, sensitiveCategoryCatalog,
      'the catalogue on the wire is not the catalogue Main holds');
    checks.catalogAnsweredThroughTheRenderer = true;

    stage('2 the other three reads');
    // ---- 2. the other three reads, and the absence of an engine job ---------
    const jobsBefore = await jobCount(info.jobRoot);
    const policy = await ask(window, read('policy.get'));
    assert.equal(policy.ok, true, `policy.get failed: ${JSON.stringify(policy.error)}`);
    const before = await ask(window, read('scan.receipt'));
    assert.equal(before.ok, true);
    assert.equal(before.result?.receipt, null, 'a case that has not been scanned reported a receipt');
    // Nothing has been committed, so there is no policy binding to compare the
    // (absent) receipt against and `handleScanReceipt` answers `stale: true`.
    // `false` here would mean "this case's scan is current", which no case can
    // say before it has been scanned.
    assert.equal(before.result?.stale, true, 'an unscanned case reported a fresh receipt');
    // A `task.status` for an id nothing has seen: a placeholder, not an error.
    const unknown = await ask(window, { ...read('task.status'), targetRequestId: randomUUID() });
    assert.equal(unknown.ok, true, 'polling a task that does not exist must not be an error');
    assert.equal(unknown.result?.state, 'unknown');
    assert.equal(await jobCount(info.jobRoot), jobsBefore, 'a read action started an engine job');
    checks.readsStartNoEngine = true;

    stage('3 policy.set');
    // ---- 3. policy.set, the Main-only write --------------------------------
    const set = await ask(window, write('policy.set', {
      expectedPolicyDigest: String(policy.result?.policyDigest ?? ''),
      policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
        enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) },
    }));
    assert.equal(set.ok, true, `policy.set failed: ${JSON.stringify(set.error)}`);
    const policyFile = join(info.caseRoot, '00_任务配置', 'policy.commit.json');
    assert.equal((await stat(policyFile)).isFile(), true, 'policy.set reported success without committing');
    checks.policyWriteLandsOnDisk = true;

    stage('4 scan.run');
    // ---- 4. scan.run, through the real engine ------------------------------
    const scan = await ask(window, write('scan.run', {
      policyDigest: String(set.result?.policyDigest ?? ''),
      materialIds: [info.materialId], timeoutMs: 180_000,
    }));
    assert.equal(scan.ok, true, `scan.run failed: ${JSON.stringify(scan.error)}`);
    // The wire result is the receipt's fields spread beside `policyDigest`, which
    // is what makes the first response usable as the ledger's `resultPayload`
    // verbatim.  Reading it as `{receipt: ...}` would find nothing and pass.
    assert.equal((scan.result?.documents as unknown[])?.length, 1,
      'the scan receipt does not carry the case\'s one document');
    assert.equal(scan.result?.policyDigest, set.result?.policyDigest);
    assert.ok(await jobCount(info.jobRoot) > jobsBefore, 'scan.run reported success without an engine job on disk');
    checks.scanThroughTheRealEngine = true;

    stage('5 reads agree with the commit');
    // ---- 5. scan.receipt and task.status agree with the commit -------------
    const after = await ask(window, read('scan.receipt'));
    assert.equal(after.ok, true);
    const stored = after.result?.receipt as { documents?: Array<{ textSha256?: string }> } | null;
    assert.equal(stored?.documents?.length, 1);
    assert.equal(stored?.documents?.[0]?.textSha256,
      (scan.result?.documents as Array<{ textSha256?: string }>)[0]?.textSha256,
      'the receipt read back is not the receipt that was committed');
    const succeeded = await ask(window, { ...read('task.status'),
      targetRequestId: String(scan.result?.requestId ?? '') });
    checks.readsAgreeWithTheCommit = true;
    readings.scanTaskState = succeeded.result?.state;

    stage('6 resolve.run');
    // ---- 6. resolve.run, through the real engine ---------------------------
    // `scan.run`'s container payload *is* the receipt, and the resolve gate
    // compares the digest of exactly that shape, so the digest is taken from the
    // receipt rather than from the wire result that also carries `policyDigest`.
    const { policyDigest: _scannedUnder, ...receiptFields } = scan.result as Record<string, unknown>;
    const scanReceiptDigest = digestOf(caseScanReceiptSchema.parse(receiptFields));
    const resolve = await ask(window, write('resolve.run', { scanReceiptDigest }));
    assert.equal(resolve.ok, true, `resolve.run failed: ${JSON.stringify(resolve.error)}`);
    assert.ok(Array.isArray(resolve.result?.entities), 'the resolution receipt carries no entity list');
    checks.resolveThroughTheRealEngine = true;

    // The resolve's own receipt is what `vault.seal` binds to, and both attempts
    // below name the same digest: the cancel must not consume it.
    const resolutionReceipt = sensitiveResolutionReceiptSchema.parse(resolve.result);
    const resolutionDigest = digestOf(resolutionReceipt);

    stage('7a vault.seal cancelled');
    // ---- 7a. vault.seal with the dialog cancelled --------------------------
    // Cancelling is the other half of "the passphrase comes from the dialog", and
    // it is measured first so that the success below is a *second* attempt on the
    // same case: a cancel that left a salt record behind, or that burned the
    // action's identity, would make the success fail for the wrong reason.
    //
    // Both halves drive the real Win32 control - `answer` presses 确定, `cancel`
    // presses 取消 - and the assertions are about what Main did with each.
    const saltPath = join(info.caseRoot, ...SALT_FILE_RELATIVE.split('/'));
    const cancelDriver = startDriver('cancel');
    const cancelWatch = watchForPrompt(promptProcesses, { deadlineMs: 20_000 });
    // Recorded as they happen rather than after the request.  The request is the thing that
    // can time out, and waiting to read these until it returns is how the 2026-09-22 run
    // lost both readings: 240 s of silence that could not say whether the prompt had
    // appeared at all, nor what the driver had seen.
    cancelWatch.then((watch) => { sealDiagnostics.promptCancelled = watch; }, () => undefined);
    cancelDriver.done.then((code) => { sealDiagnostics.driverCancelled = { ...cancelDriver.report(), exitCode: code }; },
      () => undefined);
    const cancelledSeal = await ask(window, write('vault.seal', { resolutionDigest }));
    await cancelDriver.done;
    const cancelReport = cancelDriver.report();
    readings.sealPromptCancelled = await cancelWatch;
    readings.sealDriverCancelled = cancelReport;
    assert.equal(cancelReport.code, 'CLICKED_CANCEL',
      `the cancel button was never pressed: ${JSON.stringify(cancelReport)}`);
    assert.equal(cancelledSeal.ok, false, 'a cancelled dialog still produced a seal');
    // `handleVaultSeal`: "no collector is wired" and "the lawyer cancelled" are the
    // same refusal from the caller's side, and both are named.
    assert.equal(cancelledSeal.error?.code, 'SENSITIVE_VAULT_KEY_UNAVAILABLE',
      `expected the named key refusal, saw ${cancelledSeal.error?.code}`);
    // The salt record is written *after* a passphrase exists, so a cancel must not
    // have created one - and the mapping must not exist either.
    assert.equal(existsSync(join(info.caseRoot, '03_实体与映射', 'mapping.json')), false,
      'a cancelled seal committed a container');
    assert.equal(existsSync(saltPath), false, 'a cancelled seal left a passphrase record behind');
    checks.cancelLeavesTheCaseUnsealed = true;

    stage('7b vault.seal answered');
    // ---- 7b. the same action, answered ------------------------------------
    // The dialog is driven from another process again, this time pressing 确定.
    // This is the point of the action: the key is derived from bytes that went
    // through the production collector, not from a value handed to it.
    const answerDriver = startDriver('answer', PASSPHRASE);
    const answerWatch = watchForPrompt(promptProcesses, { deadlineMs: 20_000 });
    answerWatch.then((watch) => { sealDiagnostics.promptAnswered = watch; }, () => undefined);
    answerDriver.done.then((code) => { sealDiagnostics.driverAnswered = { ...answerDriver.report(), exitCode: code }; },
      () => undefined);
    const seal = await ask(window, write('vault.seal', { resolutionDigest }));
    await answerDriver.done;
    const driverReport = answerDriver.report();
    readings.sealPromptAnswered = await answerWatch;
    readings.sealDriverAnswered = driverReport;
    assert.equal(driverReport.ok, true, `the dialog was never answered: ${JSON.stringify(driverReport)}`);
    assert.equal(seal.ok, true, `vault.seal failed: ${JSON.stringify(seal.error)}`);
    const mappingPath = join(info.caseRoot, '03_实体与映射', 'mapping.json');
    const container = JSON.parse(await readFile(mappingPath, 'utf8')) as { cargo?: unknown; payload?: unknown };
    assert.ok(container && typeof container === 'object', 'the seal committed no container');
    assert.equal(existsSync(saltPath), true, 'the seal committed without a passphrase record');
    readings.sealContainerFields = Object.keys(container).sort();
    // The container's `payload` is the sealed envelope, and §3.4.2.1's "the twelve
    // inner fields are untouched" is a statement about *this* object.  The names
    // are taken from the product's own list - `SENSITIVE_VAULT_ENVELOPE_FIELDS`,
    // which the checked-in pin is compared against - rather than retyped here, so
    // this cannot become a second copy that drifts.
    const envelopeFields = Object.keys((container as { payload?: Record<string, unknown> }).payload ?? {}).sort();
    assert.deepEqual(envelopeFields, [...SENSITIVE_VAULT_ENVELOPE_FIELDS].sort(),
      'the sealed container does not carry exactly the envelope\'s twelve fields');
    readings.sealEnvelopeFields = envelopeFields;
    // The receipt that travelled on the wire is the one the container carries:
    // 16 fields, and the wire answer added none.
    readings.sealReceiptFields = Object.keys(seal.result ?? {}).length;
    assert.equal(readings.sealReceiptFields, 16,
      'the seal receipt is not `envelope_receipt`\'s own sixteen fields');
    checks.sealOnCollectedPassphrase = true;

    stage('8 passphrase on no disk');
    // ---- 8. the passphrase is on no disk -----------------------------------
    const haystack = [...await walk(info.caseRoot), ...await walk(join(info.base, 'recovery')), ...await walk(artifacts)];
    const needle = Buffer.from(PASSPHRASE, 'utf8');
    const leaked = haystack.filter((file) => file.bytes.includes(needle))
      .map((file) => relative(root, file.path));
    assert.deepEqual(leaked, [], `the passphrase was written to: ${leaked.join(', ')}`);
    checks.passphraseIsOnNoDisk = true;

    stage('9 untrusted sender');
    // ---- 9. an untrusted sender is refused ---------------------------------
    // `about:blank` is not the trusted document, so the sender check refuses
    // before the controller is reached.  Navigating away is the only way to make
    // the frame report a url that is not the trusted one.
    await window.loadURL('about:blank');
    // The preload runs on the new document too, so the bridge exists and the
    // refusal is the channel's rather than "there was no bridge".
    await until(window, `typeof window.caseActions?.request === 'function'`);
    const untrusted = await ask(window, { protocolVersion: 1, requestId: randomUUID(), action: 'policy.catalog' });
    assert.equal(untrusted.ok, false, 'a document that is not the trusted one was answered');
    assert.equal(untrusted.error?.code, 'FORBIDDEN', `expected FORBIDDEN, saw ${untrusted.error?.code}`);
    assert.equal(untrusted.result, undefined, 'a refusal carried a result');
    checks.untrustedSenderRefused = true;

    stage('10 navigation cancels in flight');
    // ---- 10. navigating away cancels the action in flight ------------------
    // A fresh window: the generation was invalidated by the navigation above and
    // this measurement needs an untorn page.
    const second = makeWindow();
    await ready(second);
    const receiptBefore = JSON.stringify((await ask(second, read('scan.receipt'))).result?.receipt ?? null);
    const inFlight = randomUUID();
    // Started and deliberately not awaited: the page is about to be destroyed, so
    // its promise can never be read, and `task.status` is what survives.
    await execute(second, `window.__inFlight = ${JSON.stringify(inFlight)};
      window.caseActions.request(${JSON.stringify({ ...write('scan.run', {
    policyDigest: String(set.result?.policyDigest ?? ''),
    materialIds: [info.materialId], timeoutMs: 180_000 }), requestId: inFlight })});
      true`);
    // The gate is deterministic: wait until Main says the job is running, then
    // navigate.  Reloading on a timer would make the outcome a race whose result
    // says nothing about whether the cancel path works.
    const poll = (id: string) => `(async () => {
      const r = await window.caseActions.request({ protocolVersion: 1, requestId: crypto.randomUUID(),
        workspaceId: ${JSON.stringify(info.workspaceId)}, action: 'task.status', targetRequestId: ${JSON.stringify(id)} });
      return r.ok ? r.result : null;
    })()`;
    await until(second, `${poll(inFlight)}.then((r) => r && r.state === 'running')`, 120_000);
    // The listener is registered before the reload, not after: `reload()` starts a
    // navigation that can finish before the next line runs, and a `did-finish-load`
    // that arrives with nobody listening leaves `ready` waiting for a second one
    // that never comes.  The T02.1 harness orders these the same way.
    const reloaded = ready(second);
    second.webContents.reload();
    await reloaded;
    await until(second, `${poll(inFlight)}.then((r) => r && r.state !== 'running' && r.state !== 'queued')`, 180_000);
    const terminal = await ask(second, { ...read('task.status'), targetRequestId: inFlight });
    // The design's criterion, verbatim: the record's terminal state is `cancelled`
    // and not `succeeded`.  A navigation is a cancellation, so the action must not
    // have been allowed to finish and report success.
    assert.equal(terminal.result?.state, 'cancelled',
      `the interrupted action ended as ${String(terminal.result?.state)} (code ${String(terminal.result?.code)})`);
    assert.equal(terminal.result?.code, 'CANCELLED', 'the interrupted action does not carry CANCELLED');
    const afterNavigation = await ask(second, read('scan.receipt'));
    assert.equal(JSON.stringify(afterNavigation.result?.receipt ?? null), receiptBefore,
      'the cancelled action still changed the committed receipt');
    checks.navigationCancelsAndSaysSo = true;

    stage('11 named refusal');
    // ---- 11. the refusal keeps its own name across the bridge --------------
    // A named refusal, not an `INTERNAL_ERROR`: a scan assembled against a policy
    // digest that no longer matches is refused by the controller, and the point is
    // that the name survives the IPC boundary intact.
    const stale = await ask(second, write('scan.run', { policyDigest: 'f'.repeat(64),
      materialIds: [info.materialId], timeoutMs: 180_000 }));
    assert.equal(stale.ok, false, 'a scan against a stale policy digest was answered');
    assert.equal(stale.error?.code, 'SENSITIVE_POLICY_STALE', `expected the named refusal, saw ${stale.error?.code}`);
    assert.ok(stale.error.message && !/INTERNAL/u.test(stale.error.message), 'the refusal lost its identity');
    checks.namedRefusalSurvivesTheBridge = true;
    }

    stage('12 review step');
    // ---- 12. WB-03 的复核步：真实界面创建 → 同一工作区准备材料 → 真实处理路径 → 真快照 ----
    // 这一段用**真实应用页面**：真窗口、真 preload 桥、真 IPC、真控制器、真引擎。
    // 关键事实：渲染层的工作区通道**只由它自己的 `create`** 变 active（契约里没有 `open`），
    // 所以案件必须**经界面创建**，否则面板读不到案件、`review.snapshot` 根本不会发出。
    const reviewDir = join(artifacts, 'WB-03');
    await mkdir(reviewDir, { recursive: true });
    const review = makeWindow();
    await ready(review);
    // **不**把它显示出来：台子跑在 `--disable-gpu` 下，多一个可见窗口会把 GPU 进程压死
    //（`GPU process isn't usable. Goodbye.`，见 case-index.js 的说明），那是台子的环境问题。
    // 页面文字取 `textContent`（不依赖布局），截图用 `capturePage()`（对未显示的窗口同样抓真实渲染）。
    await execute(review, `location.hash = '#workspace'`);

    const createRequest = { protocolVersion: 1, requestId: randomUUID(), action: 'create',
      caseLabel: '窗口验收复核案件' };
    stage('12a create through the interface');
    // The workspace bridge answers with `workspace`, not with `result` - the two bridges in
    // this app do not share an envelope, and reading the wrong field would have failed the
    // very next assertion (an empty id) as if the product had created a case without one.
    const created = await execute(review,
      `window.caseWorkspace.request(${JSON.stringify(createRequest)})`) as WorkspaceResponse;
    assert.ok(created.ok, `the interface refused to create a case: ${JSON.stringify(created)}`);
    const uiWorkspaceId = created.workspace?.workspaceId ?? '';
    assert.ok(uiWorkspaceId, 'the interface created a case without an id');
    readings.reviewStepWorkspaceId = uiWorkspaceId;
    readings.reviewStepCaseLabel = '窗口验收复核案件';

    // 材料对**同一个 workspaceId** 准备（同一个 store）。
    stage('12b material for the new workspace');
    const { caseRoot: uiCaseRoot } = await info.store.importContext(uiWorkspaceId);
    const uiMaterialId = await prepareMaterial(uiCaseRoot, uiWorkspaceId, MATERIAL);

    // 重载窗口：工作区面板挂载时会取 `status`，此时通道已 active，页面才拿得到案件。
    stage('12c reload so the panel picks the workspace up');
    const reviewReloaded = ready(review);
    review.webContents.reload();
    await reviewReloaded;

    // 真实处理路径，全部经**同一个桥**，scan 与 resolve 走真引擎。
    // 信封里的 `workspaceId` 必须是**这个**新案件：12a 的界面 create 已经把会话搬到它上面
    //（`installWorkspaceIpc` 的 `session.settle`），仍写启动时那个案件就会被判
    // `WORKSPACE_CONFLICT`——而那条消息说的是"清单版本已变化"，指向一个从未变过的东西。
    const uiPolicy = await ask(review, read('policy.get', uiWorkspaceId));
    assert.equal(uiPolicy.ok, true, `policy.get on the new case failed: ${JSON.stringify(uiPolicy.error)}`);
    stage('12d policy.set');
    const uiSet = await ask(review, write('policy.set', {
      expectedPolicyDigest: String(uiPolicy.result?.policyDigest ?? ''),
      policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
        enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) },
    }, uiWorkspaceId));
    assert.equal(uiSet.ok, true, `policy.set on the new case failed: ${JSON.stringify(uiSet.error)}`);
    stage('12e scan.run (real engine)');
    // The request's own id, recorded before it is sent: every diagnostic the three layers
    // produce is keyed by it, so the failing request can be followed rather than guessed at.
    // Each attempt is its own request.  Re-using the id of a refused attempt is answered
    // `RESOURCE_LIMIT` - the channel treats a repeated id as a replay - which is correct of
    // the product and was wrong of the first version of this retry, measured on 2026-09-22.
    // One logical write, several transmissions: the *request id* is new each time (a repeated
    // id is answered `RESOURCE_LIMIT` - the channel treats it as a replay), while the
    // `clientToken` and the payload stay fixed, which is what the idempotency rules are
    // written against.  A retry therefore cannot look like a second, different write.
    const scanToken = randomUUID();
    const scanAttempt = () => write('scan.run', {
      policyDigest: String(uiSet.result?.policyDigest ?? ''), materialIds: [uiMaterialId],
      timeoutMs: 180_000, clientToken: scanToken,
    }, uiWorkspaceId);
    let uiScanRequest = scanAttempt();
    const scanAttemptIds: string[] = [String(uiScanRequest.requestId)];
    readings.reviewStepScanRequestId = String(uiScanRequest.requestId);
    // A busy workspace is the product telling the caller to come back - its mutex refuses
    // rather than queues - so it is retried on that named answer and nothing else.  The
    // signal that the contention is over is a real read answering, not a waiting period:
    // `policy.get` takes the same locks, so when it answers the locks are free.
    let uiScan = await ask(review, uiScanRequest);
    let busyRetries = 0;
    while (!uiScan.ok && uiScan.error?.code === 'BUSY' && busyRetries < 3) {
      const flushed = await ask(review, read('policy.get', uiWorkspaceId));
      if (!flushed.ok) break;
      busyRetries += 1;
      uiScanRequest = scanAttempt();
      scanAttemptIds.push(String(uiScanRequest.requestId));
      uiScan = await ask(review, uiScanRequest);
    }
    readings.reviewStepScanBusyRetries = busyRetries;
    readings.reviewStepScanAttemptIds = scanAttemptIds;
    assert.equal(uiScan.ok, true, `scan.run on the new case failed: ${JSON.stringify(uiScan.error)}`);
    const { policyDigest: _uiPolicyDigest, ...uiReceiptFields } = uiScan.result as Record<string, unknown>;
    stage('12f resolve.run (real engine)');
    const uiResolve = await ask(review, write('resolve.run', {
      scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(uiReceiptFields)),
    }, uiWorkspaceId));
    assert.equal(uiResolve.ok, true, `resolve.run on the new case failed: ${JSON.stringify(uiResolve.error)}`);
    checks.reviewStepCaseIsPreparedThroughTheProduct = true;

    // 复核页：切走再回来，让它重新挂载并真的发出 `review.snapshot`。
    const atReview = async () => {
      await execute(review, `location.hash = '#workspace'`);
      await delay(50);
      await execute(review, `location.hash = '#review'`);
      await until(review, `document.querySelector('[data-panel="review"]') !== null`, 20_000);
      await until(review,
        `!String(document.querySelector('[data-panel="review"]')?.textContent).includes('正在读取')`, 30_000);
      return String(await execute(review, `document.querySelector('[data-panel="review"]').textContent`));
    };
    stage('12g review page');
    const reviewRequestStart = readCaseFailureDiagnostics().length;
    const shown = await atReview();
    assert.equal(readCaseFailureDiagnostics().slice(reviewRequestStart)
      .some((event) => event.action === 'manual.state'), false,
    'opening the review page started a long manual.state job without a user action');
    assert.match(shown, /复核有效性校验尚未完成/, 'the review page does not state its viewing limit');
    assert.match(shown, /暂不能据此发布/, 'the review page does not state its publication limit');
    // 页面必须出现**该案件自己的**行：行号只有快照答得回来。
    stage('12h review.list');
    const expectedRows = await ask(review, { ...read('review.list', uiWorkspaceId) });
    assert.equal(expectedRows.ok, true, `review.list failed: ${JSON.stringify(expectedRows.error)}`);
    const wanted = (expectedRows.result?.rows as Array<{ rowId: string }>).map((row) => row.rowId);
    assert.ok(wanted.length > 0, 'the prepared case has no rows, so there is nothing to show');
    const rendered = String(await execute(review,
      `Array.from(document.querySelectorAll('[data-panel="review"] [data-row]')).map((node) => node.getAttribute('data-row')).join(',')`));
    for (const rowId of wanted)
      assert.ok(rendered.split(',').includes(rowId),
        `the page does not show ${rowId}; it shows "${rendered}" (page text: ${shown.slice(0, 200)})`);
    checks.reviewStepReadsThroughTheRenderer = true;
    readings.reviewStepRows = rendered;

    // 截图：抓**同一个** webContents，并且只在**页面确已处于复核步**时抓。
    //
    // 旧实现抓一帧、再挑"像素更多"的那一帧存盘；上一次运行里，存下来的那一张显示的是导入材料
    // 步（**本次观察**，未再定位隐藏窗口为何交出旧帧，故不推广为一般结论）。像素多少与"截到的
    // 是不是目标页"无关。现在以**页面状态**为准：① 绘制回合后再抓；② 抓之前回读 hash／复核面板
    // 在／导入面板不在／有数据行；③ 记录窗口与 webContents 的 id，证明断言与截图看的是同一个
    // 对象；④ 与"复核步之前、同一窗口"的一帧比较，**仅作辅助**（它只说明画面变了，不证明画面
    // 就是目标页）。②③ 任一不成立 → 本场景**失败**。
    const frameSha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
    const paint = async (): Promise<void> => {
      await execute(review,
        `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))))`);
      review.webContents.invalidate();
    };
    const pageState = async (): Promise<Record<string, unknown>> => JSON.parse(String(await execute(review,
      `JSON.stringify({ hash: location.hash,
        reviewPanel: document.querySelector('[data-panel="review"]') !== null,
        importPanel: document.querySelector('[data-panel="workspace"]') !== null,
        rows: Array.from(document.querySelectorAll('[data-panel="review"] [data-row]')).map((node) => node.getAttribute('data-row')) })`)));
    const grab = (name: string) => withTimeout(review.webContents.capturePage(),
      ACCEPTANCE_LIMITS.captureMs, `capturePage ${name}`);

    const reviewFrames: ReviewFrameEvidence[] = [];
    const captureReviewPage = async (name: string) => {
      // 同一窗口、复核步之前的那一帧：用来判"这次抓到的到底是不是新的一帧"。
      await execute(review, `location.hash = '#workspace'`);
      await paint();
      const beforeBytes = (await grab(`${name}-before`)).toPNG();
      await atReview();

      await paint();
      const state = await pageState();
      readings[`${name}PageState`] = state;
      readings[`${name}Target`] = { windowId: review.id, webContentsId: review.webContents.id,
        assertedWebContentsId: review.webContents.id, hash: state.hash };
      assert.equal(state.reviewPanel, true, `${name}: the review panel is not mounted`);
      assert.equal(state.importPanel, false, `${name}: the import step is still the one on the page`);
      assert.match(String(state.hash), /^#review/u, `${name}: the page is on ${String(state.hash)}, not the review step`);
      assert.ok((state.rows as string[]).length > 0, `${name}: the page shows no data rows`);

      await paint();
      const image = await grab(name);
      const bytes = image.toPNG();
      const { width, height } = image.getSize();
      assert.ok(width > 200 && height > 200, `${name}: the capture is ${width}x${height}`);
      // Bound to this run: a fixed name would be overwritten by the next run and then read
      // against an older report.  The short form keeps the path readable; the artifact and
      // the recorded hash are what tie the picture to the run.
      const stamp = runId.slice(0, 8);
      const file = join(reviewDir, `${name}-${stamp}.png`);
      await writeFile(file, bytes);
      readings[`${name}Screenshot`] = relative(root, file);
      readings[`${name}FrameSha256`] = frameSha(bytes);
      // Auxiliary only: it says the picture changed, not which page it is.  ② and ③ above are
      // what carry the claim.
      readings[`${name}DiffersFromBeforeReviewFrame`] = !bytes.equals(beforeBytes);
      readings[`${name}BeforeReviewFrameSha256`] = frameSha(beforeBytes);

      // Second frame, scrolled to the data table: the header and this case's own row, which
      // do not have to fit above the fold.  The product's layout is not touched for this -
      // the page is scrolled, and the scroll position is recorded with the frame.
      await execute(review,
        `document.querySelector('[data-panel="review"] [data-row]')?.scrollIntoView({ block: 'center' })`);
      await paint();
      const tableState = await pageState();
      const tableFile = join(reviewDir, `${name}-${stamp}-table.png`);
      const tableImage = await grab(`${name}-table`);
      await writeFile(tableFile, tableImage.toPNG());
      readings[`${name}TableScreenshot`] = relative(root, tableFile);
      readings[`${name}TablePageState`] = tableState;

      // Both frames' own measurements, so the gate below judges the pictures rather than the
      // fact that the code that writes them was reached.
      for (const [frameName, frameImage, frameState] of [
        [`${name} (page)`, image, state] as const,
        [`${name}-table (table)`, tableImage, tableState] as const,
      ]) {
        const size = frameImage.getSize();
        reviewFrames.push({ name: frameName, bytes: frameImage.toPNG().length,
          width: size.width, height: size.height, pageState: frameState as ReviewFrameEvidence['pageState'] });
      }
      return relative(root, file);
    };
    stage('12i screenshot');
    await captureReviewPage('review-normal');
    const evidence = reviewStepEvidenceComplete(reviewFrames);
    readings.reviewStepFrames = evidence;
    // A scenario with one frame, an empty frame or a frame of the wrong page does not pass: it
    // throws here, the check below stays unset, the run writes a failure artifact and exits
    // non-zero.
    assert.ok(evidence.ok, `the review-step evidence is incomplete: ${evidence.missing.join('; ')}`);
    checks.reviewStepScreenshotCaptured = true;

    // ---- 13. 失败场景：合成案件的一条记录被损毁后，页面必须显示具名拒绝 ----
    // 顺序按用户口径：先在**故障前**做一次正常读取；再由一次**真实决定**创建复核盐与日记
    // （仅限合成案件，不开放产品界面）；断言写入成功、盐文件存在、快照可读之后才注入故障；
    // 注入前保存**原字节**，finally 写回（盐与已有日记绑定，不能删）；还原后比对字节，再验恢复。
    if (process.env.WB02_REVIEW_FAILURE_ONLY === '1') {
      const stamp13 = runId.slice(0, 8);
      stage('13a a real decision creates the salt, after a normal read');
      const beforeRead = await atReview();
      assert.doesNotMatch(beforeRead, /（SENSITIVE_/u, 'the page was already refusing before anything was written');
      const snapshot0 = await ask(review, { ...read('review.snapshot', uiWorkspaceId) });
      assert.equal(snapshot0.ok, true, 'the snapshot did not read: ' + JSON.stringify(snapshot0.error));
      const decisionView = ((snapshot0.result as { decision?: { records?: Array<{ digest: string }> } }).decision) ?? {};
      const records = decisionView.records ?? [];
      let expectedDigest: string;
      if (records.length === 0) {
        // The empty-trail constant is only correct for an empty trail, so that is asserted here
        // rather than assumed.
        assert.equal(records.length, 0, 'the empty-trail constant is only valid for an empty trail');
        expectedDigest = SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST;
      } else expectedDigest = decisionTrailDigest({ records });
      const firstRow = (expectedRows.result?.rows as Array<{ rowId: string }>)[0];
      const decided = await ask(review, write('review.decide', { kind: 'keep', rowId: firstRow.rowId,
        actor: '窗口验收', expectedDecisionDigest: expectedDigest,
        reviewContextDigest: await reviewContextDigest((snapshot0.result as {
          review: Parameters<typeof reviewContextDigest>[0] }).review) }, uiWorkspaceId));
      assert.equal(decided.ok, true, 'the decision was refused: ' + JSON.stringify(decided.error));
      const saltPath13 = join(uiCaseRoot, ...REVIEW_SALT_RELATIVE.split('/'));
      assert.equal(existsSync(saltPath13), true, 'the decision created no review salt at ' + REVIEW_SALT_RELATIVE);
      const afterDecision = await atReview();
      assert.doesNotMatch(afterDecision, /（SENSITIVE_/u, 'the page refused before the fault was injected');
      const originalSalt = await readFile(saltPath13);

      stage('13b a damaged salt is refused by name, and nothing is drawn as a table');
      await writeFile(saltPath13, '{ damaged');
      try {
        const failureText = await atReview();
        const refusedState = await pageState();
        readings.reviewFailurePageState = { ...refusedState, text: failureText.slice(0, 240) };
        assert.match(failureText, /（SENSITIVE_DECISION_JOURNAL_TAMPERED）/u,
          'the page did not show the named refusal: ' + failureText.slice(0, 240));
        assert.equal((refusedState.rows as string[]).length, 0,
          'a refusal drew data rows - leftovers from the previous read, or an empty table');
        await paint();
        const failureFile = join(reviewDir, 'review-failure-' + stamp13 + '.png');
        await writeFile(failureFile, (await grab('review-failure')).toPNG());
        readings.reviewFailureScreenshot = relative(root, failureFile);
      } finally {
        // Restored to the bytes that were valid before the injection; the salt is bound to an
        // existing journal, so deleting it is not a way to undo anything.
        await writeFile(saltPath13, originalSalt);
      }
      assert.equal(frameSha(await readFile(saltPath13)), frameSha(originalSalt),
        'the salt was not restored byte-for-byte');

      stage('13c the page reads again once the salt is restored');
      const recoveredText = await atReview();
      const recovered = await pageState();
      readings.reviewRecoveredPageState = { ...recovered, text: recoveredText.slice(0, 240) };
      assert.doesNotMatch(recoveredText, /（SENSITIVE_DECISION_JOURNAL_TAMPERED）/u,
        'the refusal is still on the page after the salt was restored');
      assert.ok((recovered.rows as string[]).length > 0, 'the page did not recover: no rows');
      await paint();
      const recoveredFile = join(reviewDir, 'review-recovered-' + stamp13 + '.png');
      await writeFile(recoveredFile, (await grab('review-recovered')).toPNG());
      readings.reviewRecoveredScreenshot = relative(root, recoveredFile);
      checks.reviewFailureShownThenRecovered = true;

    // ---- 14. 确定性忙碌：真锁 ＋ 页面真实的 review.snapshot ----------------------------
    // 两条路径分开做，因为它们的结论不同：
    //   A 重试上限内恢复：真持锁 → 台子观测到页面**至少一次** snapshot 被以 BUSY 拒绝 → 用明确
    //     信号释放 → 断言页面**自己的重试**拿到数据（不靠人去重新点，也不靠重挂载）。
    //   B 重试耗尽：持续持锁 → 断言**恰好 1 + REVIEW_BUSY_RETRIES 次**请求、requestId 各异、
    //     页面明确显示 BUSY 且无行；释放后经**页面可用路径**（重挂载）再读，才断言恢复。
    // 计数按 requestId 去重（received/answered 是同一请求的两条记录）。相位起点取**诊断通道的
    // 单调 `seq`**，不取缓冲长度，完整性取"起点之后序号无缺口"——两条都由 2026-09-22 的实测
    // 纠正：缓冲到 32 上限后 `slice(长度)` 恒空（页面明明收到了四次 BUSY 却读到 0 次），而缓冲
    // 满时每次写入都会推高全局 dropped（本相位的记录一条没丢也会被误判）。锁在 finally 释放，
    // 持锁那一支被 await 收齐。
    if (process.env.WB02_REVIEW_BUSY === '1') {
      const stamp14 = runId.slice(0, 8);
      const busyPath = process.env.WB02_BUSY_STAGE === 'B';
      let releaseLock: () => void = () => undefined;
      const released = new Promise<void>((done) => { releaseLock = done; });
      let lockHeld: () => void = () => undefined;
      const held = new Promise<void>((done) => { lockHeld = done; });
      let holder: Promise<unknown> = Promise.resolve();
      const diagnostics = () => readCaseFailureDiagnostics();
      const attemptsSince = (mark: number) => countAttemptsSince(diagnostics(), mark, 'review.snapshot');
      // A 分支要的是"页面**已经被以 BUSY 拒过一次**就释放"，而不是"页面把 BUSY 画出来"。后者只在
      // `readReview` 把 1 + REVIEW_BUSY_RETRIES 次都用完之后才发生，等到那时页面已经放弃，
      // 释放也换不回数据了。等的是通道自己的记录，而且等的是**具名 BUSY 那条**：请求进入时先落
      // `received`，拒绝是稍后的 `thrown`，只在 `received` 上返回会读到"还没有拒绝"（2026-09-22
      // 本轮实测：先按 `received` 返回，`busyRefusals` 为空，断言报成"持锁没有产生 BUSY"）。
      // 以 BUSY 具名拒绝过本相位的记录，逐条给出 requestId：A 的结论是"页面确实被拒过"，
      // 只数"有请求"是不够的——一次别的失败也会让页面停止读取。
      const busyRefusals = (mark: number) => diagnostics()
        .filter((row) => typeof row.seq === 'number' && row.seq > mark && row.action === 'review.snapshot'
          && row.code === 'BUSY');
      const waitForBusyRefusal = async (mark: number, ms: number): Promise<MarkerAttempts> => {
        const deadline = Date.now() + ms;
        for (;;) {
          if (busyRefusals(mark).length >= 1) return attemptsSince(mark);
          if (Date.now() >= deadline) return attemptsSince(mark);
          await delay(50);
        }
      };

      const rowsOnPage = async (): Promise<string[]> => (await pageState()).rows as string[];
      const panelText = async (): Promise<string> => String(await execute(review,
        `String(document.querySelector('[data-panel="review"]').textContent)`));
      const remount = async (): Promise<void> => {
        await execute(review, `location.hash = '#workspace'`);
        await execute(review, `location.hash = '#review'`);
      };

      try {
        stage('14 baseline: the page reads with the lock free');
        await atReview();
        assert.ok((await rowsOnPage()).length > 0, 'the case has no rows, so busy cannot be told from empty');

        stage('14 hold the real case lock');
        holder = withCaseLock(uiCaseRoot, async () => { lockHeld(); await released; });
        await withTimeout(held, 10_000, 'the lock holder never reported that it held the lock');
        const mark = diagnosticMark(diagnostics());
        const droppedBefore = readCaseFailureDiagnosticsDropped();

        stage('14 remount the panel so its own read goes out against the lock');
        await remount();

        if (!busyPath) {
          // A：台子记录到**一次** BUSY 拒绝就释放，然后看页面是否靠自己重试拿到数据。
          const gotBusy = await waitForBusyRefusal(mark, 20_000);
          const refusals = busyRefusals(mark);
          const droppedA = readCaseFailureDiagnosticsDropped() - droppedBefore;
          assert.equal(gotBusy.gapless, true,
            'the diagnostics bound evicted records of this phase, so its count cannot be trusted');
          assert.ok(gotBusy.complete, 'a record without a request id makes this phase incomplete; the count is not guessed');
          assert.ok(refusals.length >= 1,
            'the held lock produced no BUSY refusal, so this phase is not the busy scenario');
          assert.ok((gotBusy.attempts ?? 0) >= 1,
            'no snapshot attempt met the held lock, so branch A has nothing to release');
          releaseLock();
          await until(review,
            `(document.querySelectorAll('[data-panel="review"] [data-row]')).length > 0`, 30_000);
          readings.reviewBusyRecoveredWithinRetries = { attempts: gotBusy,
            busyRefusalRequestIds: refusals.map((row) => row.requestId), droppedInPhase: droppedA,
            rows: await rowsOnPage(), text: (await panelText()).slice(0, 160) };
          assert.match(await panelText(), /逐行查看/u,
            'the page never showed data again inside the retry bound');
        } else {
          // B：持锁到耗尽，断言恰好四次请求、id 各异、页面明确显示忙碌且没有行。
          const exhausted = await until(review,
            `String(document.querySelector('[data-panel="review"]')?.textContent ?? '').includes('BUSY')`, 30_000);
          void exhausted;
          const counted = attemptsSince(mark);
          const dropped = readCaseFailureDiagnosticsDropped() - droppedBefore;
          readings.reviewBusyExhausted = { complete: counted.complete, attempts: counted.attempts,
            withoutId: counted.withoutId, requestIds: counted.requestIds, mark: counted.mark,
            maxSeq: counted.maxSeq, gapless: counted.gapless, droppedInPhase: dropped,
            rows: await rowsOnPage(), text: (await panelText()).slice(0, 160) };
          assert.equal(counted.gapless, true,
            'the diagnostics bound evicted records of this phase, so its count cannot be trusted');
          assert.equal(counted.complete, true,
            'a record without a request id makes this phase incomplete; the count is not guessed');
          assert.equal(counted.attempts, 4, 'a persistently busy page should cost one first attempt plus three');
          assert.equal(counted.requestIds.length, 4, 'each attempt carries its own request id');
          assert.equal(busyRefusals(mark).length, 4, 'each of the four attempts must have been refused by name');
          assert.match(await panelText(), /BUSY/u, 'the page did not say it was busy');
          assert.equal((await rowsOnPage()).length, 0,
            'a busy read drew rows: stale data or a normal empty page would both mislead');
          await paint();
          const busyFile = join(reviewDir, 'review-busy-' + stamp14 + '.png');
          await writeFile(busyFile, (await grab('review-busy')).toPNG());
          readings.reviewBusyScreenshot = relative(root, busyFile);
        }
      } finally {
        releaseLock();
        await holder.catch(() => undefined);
      }

      stage('14 the page reads again once the lock is free');
      await remount();
      await until(review,
        `(document.querySelectorAll('[data-panel="review"] [data-row]')).length > 0`, 30_000);
      readings.reviewBusyRecovered = { rows: await rowsOnPage(), text: (await panelText()).slice(0, 160) };
      assert.match(await panelText(), /逐行查看/u, 'the page did not recover after the lock was released');
      await paint();
      const recoveredFile = join(reviewDir, 'review-busy-recovered-' + stamp14 + '.png');
      await writeFile(recoveredFile, (await grab('review-busy-recovered')).toPNG());
      readings.reviewBusyRecoveredScreenshot = relative(root, recoveredFile);
      checks.reviewBusyIsNamedAndNotDrawnAsData = true;
    }
    }

    // ---- 15. 真实页面切换案件：甲 → 乙 → 甲，以及一次在途读取 ------------------------------
    // 切换**只经产品已有的路径**：面板自己的「创建工作区／打开已有工作区」按钮 → preload 桥 →
    // 发送方校验 → 工作区控制器 → 会话搬家。台子只决定**目录选择接缝返回哪个目录**（那一处本来
    // 就是被替换的接缝），不直接搬会话、不替页面写状态——面板的 React 状态必须自己跟着变，
    // 复核面板必须自己用**新案件**的 workspaceId 重新读取。
    // 归属：诊断记录带 `workspaceId`（本轮的改动），相位由台子的 `seq` 水位线划；计数一律
    // `countAttemptsByWorkspace`——按 workspaceId＋requestId＋相位，缺字段或序号有缺口一律判
    // **证据不完整**，不猜。
    if (process.env.WB02_REVIEW_SWITCH === '1') {
      const stamp15 = runId.slice(0, 8);
      const YI_LABEL = '切换案件乙';
      const annotations15: Record<string, unknown>[] = [];
      const reviews = `[data-panel="review"]`;
      const readRows = async (): Promise<Array<{ rowId: string; state: string }>> => JSON.parse(String(await execute(
        review, `JSON.stringify(Array.from(document.querySelectorAll('${reviews} [data-row]')).map((node) => ({ rowId: node.getAttribute('data-row'), state: node.getAttribute('data-state') })))`)));
      const summary = async (): Promise<{ label: string; workspaceId: string }> => JSON.parse(String(await execute(
        review, `JSON.stringify({ label: String(document.querySelector('.workspace-summary strong')?.textContent ?? ''),
          workspaceId: String(document.querySelector('.workspace-summary small')?.textContent ?? '') })`)));
      const pageCase = async (): Promise<string> =>
        (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/u.exec((await summary()).workspaceId) ?? [''])[0];
      const frame15 = async (name: string): Promise<string> => {
        await paint();
        const file = join(reviewDir, name + '-' + stamp15 + '.png');
        await writeFile(file, (await grab(name)).toPNG());
        return relative(root, file);
      };
      // 面板自己那条 create 路径：填代号（走 React 的原生 setter，否则 state 不会变）再点按钮。
      const clickCreate = async (label: string): Promise<void> => {
        await execute(review, `(() => {
          const input = document.querySelector('#case-label');
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(label)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          return input.value; })()`);
        await execute(review, `document.querySelector('[data-action="create-workspace"]').click()`);
      };
      // 面板自己那条 open 路径：接缝交回哪个目录，就打开哪个案件。
      // 交回**实际应答与等待点**：面板区域的读数是产品自己写上去的（错误码/文案、面板状态、
      // 是否被取消），所以"打开被拒绝/还在等"不是台子猜的，而是页面自己的话。失败时把这些
      // 读数带回错误消息，产物里就能看到产品实际说了什么。
      const workspacePanelState = async (): Promise<Record<string, string>> => JSON.parse(String(await execute(
        review, `JSON.stringify({
          panelState: String(document.querySelector('[data-workspace-state]')?.getAttribute('data-workspace-state') ?? ''),
          label: String(document.querySelector('.workspace-summary strong')?.textContent ?? ''),
          error: String(document.querySelector('[data-workspace-error]')?.textContent ?? ''),
          status: Array.from(document.querySelectorAll('.workspace-panel [role="status"]')).map((n) => String(n.textContent)).join(' | ') })`)));
      const clickOpen = async (caseRoot: string): Promise<void> => {
        openTarget = caseRoot;
        await execute(review, `document.querySelector('[data-action="open-workspace"]').click()`);
      };
      /** The page's own trace of what it sent, plus the raw answer the bridge handed back.
       *  Read **by requestId**, so "Main received it" and "the page sent it" are one value. */
      const workspaceTrace = async (): Promise<Array<Record<string, unknown>>> => JSON.parse(String(await execute(
        review, `JSON.stringify(window.__wb02WorkspaceTrace ?? [])`)));
      /** The import panel's own record.  Mounted on `#workspace` - the route 15e clicks from - and it
       *  takes the same single-flight guard, so the switch's `BUSY` has to be readable against these
       *  requests too.  Without this, a `list-imports` holding the guard is invisible from the page. */
      const importTrace = async (): Promise<Array<Record<string, unknown>>> => JSON.parse(String(await execute(
        review, `JSON.stringify(window.__wb02ImportTrace ?? [])`)));
      /** Main's own step-by-step record of the switch, read from the process this board runs in. */
      const workspaceSteps = (requestId: string) => readWorkspaceStepRecords()
        .filter((row) => row.requestId === requestId);
      /** The page's answer, as the three readings this scenario asserts on.  Named so the shape is
       *  visible rather than nested in the entry. */
      interface SentEntry {
        requestId: string; action: 'create' | 'open' | 'status'; suppressed: boolean;
        sentAt: number; settledAt: number | null;
        response: { ok: boolean; code: string | null; workspaceId: string | null;
          caseLabel: string | null; cancelled: boolean | null } | null;
      }
      interface OpenObservation {
        before: Record<string, string>; buttonBefore: string; sent: boolean;
        entry: SentEntry | null; steps: ReturnType<typeof workspaceSteps>;
        trace: SentEntry[];
        after: Record<string, string>;
      }
      /** Point the panel's open at a case and capture the whole round trip: the button's state at
       *  click time, whether a request really left the page, Main's receipt and its four steps, and
       *  the answer the page got back.  **Never** inferred from "乙 was not read". */
      const openAndObserve = async (caseRoot: string, ms: number): Promise<OpenObservation> => {
        const before = await workspacePanelState();
        const buttonBefore = String(await execute(review,
          `String(document.querySelector('[data-action="open-workspace"]')?.disabled)`));
        const traceBefore = (await workspaceTrace()).length;
        await clickOpen(caseRoot);
        // The click's own record is written synchronously by `run`, so one settle is enough; the
        // wait below is only for its `settledAt` (the response), and the trace's length is the
        // signal rather than a fixed sleep.  Selected by `action === 'open'` rather than "the last
        // one": the panel also traces its mount `status`, so "last" could name the wrong request.
        const deadline = Date.now() + ms;
        let entry: SentEntry | null = null;
        while (Date.now() < deadline) {
          const rows = await workspaceTrace();
          const opened = rows.slice(traceBefore).filter((row) => String(row.action) === 'open');
          if (opened.length > 0) { entry = opened[opened.length - 1] as unknown as SentEntry; break; }
          await delay(250);
        }
        if (entry === null) return { before, buttonBefore, sent: false, entry: null, steps: [],
          trace: (await workspaceTrace()) as unknown as SentEntry[], after: before };
        const requestId = entry.requestId;
        // Bounded: the response arrives in the same entry (`settledAt` is set in `finally`), but a
        // promise that never settles must name itself rather than hang the board.
        const settleDeadline = Date.now() + ms;
        let sent = entry;
        let steps = workspaceSteps(requestId);
        while (sent.settledAt === null && Date.now() < settleDeadline) {
          await delay(250);
          const rows = await workspaceTrace();
          sent = (rows.find((row) => String(row.requestId) === requestId) ?? sent) as unknown as SentEntry;
          steps = workspaceSteps(requestId);
        }
        return { before, buttonBefore, sent: sent.suppressed !== true, entry: sent, steps,
          // The whole page trace, so the mount `status` request's send/settle times are readable
          // beside the click: a click refused `BUSY` has to be explainable by what else the panel
          // had in flight, and that is only visible if the other request is on the record too.
          trace: (await workspaceTrace()) as unknown as SentEntry[],
          after: await workspacePanelState() };
      };
      const settleOnCase = async (label: string, ms = 60_000): Promise<string> => {
        await until(review, `String(document.querySelector('.workspace-summary strong')?.textContent ?? '') === ${JSON.stringify(label)}`, ms);
        return pageCase();
      };
      // 打开某个案件、让复核面板用**它**重读、并交回它实际画出来的行与决定状态。
      const openAndRead = async (caseRoot: string, label: string) =>
        ({ caseId: await (async () => { await clickOpen(caseRoot); const id = await settleOnCase(label);
          await atReview(); return id; })(), rows: await readRows(), text: (await execute(review,
          `String(document.querySelector('${reviews}').textContent)`)).slice(0, 200) });

      stage('15a record a decision on 甲 so the two cases differ in decision state too');
      await atReview();
      const jiaBefore = await ask(review, { ...read('review.snapshot', uiWorkspaceId) });
      assert.equal(jiaBefore.ok, true, 'the snapshot of 甲 failed: ' + JSON.stringify(jiaBefore.error));
      const jiaView = (jiaBefore.result as { decision?: { records?: Array<{ digest: string }>; entries?: Array<{ rowId: string; state: string }> } }).decision ?? {};
      const jiaEntries = jiaView.entries ?? [];
      assert.ok(jiaEntries.length > 0, '甲 has no rows to switch with');
      if (jiaEntries[0].state === 'undecided') {
        const records = jiaView.records ?? [];
        const decided = await ask(review, write('review.decide', { kind: 'keep', rowId: jiaEntries[0].rowId,
          actor: '窗口验收', expectedDecisionDigest: records.length === 0
            ? SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST : decisionTrailDigest({ records }),
          reviewContextDigest: await reviewContextDigest((jiaBefore.result as {
            review: Parameters<typeof reviewContextDigest>[0] }).review) }, uiWorkspaceId));
        assert.equal(decided.ok, true, 'the decision on 甲 was refused: ' + JSON.stringify(decided.error));
      }
      readings.reviewSwitchJiaRows = await readRows();

      stage('15b create 乙 through the page, with unlike material');
      openTarget = uiCaseRoot;
      await clickCreate(YI_LABEL);
      const yiWorkspaceId = await settleOnCase(YI_LABEL);
      assert.notEqual(yiWorkspaceId, uiWorkspaceId, 'the page created a case that is not a new case');
      const { caseRoot: yiCaseRoot } = await info.store.importContext(yiWorkspaceId);
      const yiMaterialId = await prepareMaterial(yiCaseRoot, yiWorkspaceId, MATERIAL_B);
      stage('15c 乙 through the real path (policy.set, scan.run, resolve.run)');
      const yiPolicy = await ask(review, read('policy.get', yiWorkspaceId));
      assert.equal(yiPolicy.ok, true, `policy.get on 乙 failed: ${JSON.stringify(yiPolicy.error)}`);
      const yiSet = await ask(review, write('policy.set', {
        expectedPolicyDigest: String(yiPolicy.result?.policyDigest ?? ''),
        policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
          enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) },
      }, yiWorkspaceId));
      assert.equal(yiSet.ok, true, `policy.set on 乙 failed: ${JSON.stringify(yiSet.error)}`);
      const yiScan = await ask(review, write('scan.run', {
        policyDigest: String(yiSet.result?.policyDigest ?? ''), materialIds: [yiMaterialId],
        timeoutMs: 180_000, clientToken: randomUUID(),
      }, yiWorkspaceId));
      assert.equal(yiScan.ok, true, `scan.run on 乙 failed: ${JSON.stringify(yiScan.error)}`);
      const { policyDigest: _yiPolicyDigest, ...yiReceiptFields } = yiScan.result as Record<string, unknown>;
      const yiResolve = await ask(review, write('resolve.run', {
        scanReceiptDigest: digestOf(caseScanReceiptSchema.parse(yiReceiptFields)),
      }, yiWorkspaceId));
      assert.equal(yiResolve.ok, true, `resolve.run on 乙 failed: ${JSON.stringify(yiResolve.error)}`);

      stage('15d 甲 → 乙 → 甲, each time through the page, each time by the case we asked for');
      const jia = await openAndRead(uiCaseRoot, '窗口验收复核案件');
      readings.reviewSwitchJia = { caseId: jia.caseId, rows: jia.rows, text: jia.text };
      const jiaShot1 = await frame15('review-switch-jia');
      assert.equal(jia.caseId, uiWorkspaceId, 'the page is not on 甲: ' + jia.caseId);
      assert.ok(jia.rows.length > 0, '甲 has no rows on the page');
      assert.ok(jia.rows.some((row) => row.state === 'keep'),
        '甲 lost its decision: ' + JSON.stringify(jia.rows));

      const yi = await openAndRead(yiCaseRoot, YI_LABEL);
      readings.reviewSwitchYi = { caseId: yi.caseId, rows: yi.rows, text: yi.text };
      const yiShot = await frame15('review-switch-yi');
      assert.equal(yi.caseId, yiWorkspaceId, 'the page is not on 乙: ' + yi.caseId);
      assert.ok(yi.rows.length > 0, '乙 has no rows on the page');
      assert.deepEqual([...new Set(yi.rows.map((row) => row.state))], ['undecided'],
        '乙 shows a decision that belongs to the other case: ' + JSON.stringify(yi.rows));
      const jiaRowIds = new Set(jia.rows.map((row) => row.rowId));
      assert.equal(yi.rows.some((row) => jiaRowIds.has(row.rowId)), false,
        'the page still draws 甲\'s rows after switching to 乙: stale content, or no switch');

      const back = await openAndRead(uiCaseRoot, '窗口验收复核案件');
      readings.reviewSwitchBackJia = { caseId: back.caseId, rows: back.rows, text: back.text };
      assert.equal(back.caseId, uiWorkspaceId, 'the page is not back on 甲: ' + back.caseId);
      assert.deepEqual(back.rows, jia.rows, '甲 does not read the same after 乙: ' + JSON.stringify(back.rows));
      assert.ok(back.rows.some((row) => row.state === 'keep'), '甲 lost its decision after the round trip');

      stage('15e in flight: hold 甲\'s read in its lock, leave the review page, open 乙, then release 甲');
      // 同步顺序（与"非窗口测量"一致：`case-switch-while-reading.test.mjs` 已测得**打开乙在甲持锁时
      // 可以完成**，且被切换跨过的那次读取以 `FORBIDDEN` 结束）：
      //   ① 甲的真实 snapshot 进锁并暂停 → ② 经**正常导航**离开复核页 → ③ 经**工作区按钮**打开乙
      //   → ④ 验证乙的案件身份与页面 → ⑤ 放行甲 → ⑥ 验证乙未被迟到结果覆盖、且不再发出甲的重试。
      // 不绕过按钮、不直调会话。所有等待有上限；`finally` 放行并收齐请求。
      const readingsFor = (workspaceId: string, mark: number) => readCaseFailureDiagnostics()
        .filter((row) => typeof row.seq === 'number' && row.seq > mark && row.action === 'review.snapshot'
          && row.workspaceId === workspaceId);
      /** 已收到、还没有终态记录的请求数——"在途"是**读出来的**，不是从接缝的名字推断的。 */
      const outstandingOf = (rows: Array<{ requestId: string; kind: string }>): number => {
        const kinds = new Map<string, Set<string>>();
        for (const row of rows) kinds.set(row.requestId, (kinds.get(row.requestId) ?? new Set()).add(row.kind));
        return [...kinds.values()]
          .filter((seen) => !seen.has('answered') && !seen.has('thrown') && !seen.has('out-bound')).length;
      };
      /** 等"甲那次请求已经结束"的**明确信号**：出现终态记录，并交回它的码。 */
      const waitForTerminal = async (workspaceId: string, mark: number, ms: number) => {
        const deadline = Date.now() + ms;
        for (;;) {
          const rows = readingsFor(workspaceId, mark);
          const terminal = rows.filter((row) => row.kind !== 'received')
            .map((row) => ({ requestId: row.requestId, kind: row.kind, code: row.code }));
          if (terminal.length > 0) return { terminal, outstanding: outstandingOf(rows) };
          if (Date.now() >= deadline) return { terminal, outstanding: outstandingOf(rows), timedOut: true };
          await delay(100);
        }
      };
      let releaseSpot: () => void = () => undefined;
      const spotMark = diagnosticMark(readCaseFailureDiagnostics());
      spotGate = () => new Promise<void>((done) => { releaseSpot = done; });
      spotHeld = 0;
      let spotArmed = true;
      try {
        // ① 进锁并暂停
        await execute(review, `location.hash = '#workspace'`);
        await delay(50);
        await execute(review, `location.hash = '#review'`);
        const armedBy = Date.now() + 30_000;
        while (spotHeld === 0 && Date.now() < armedBy) await delay(50);
        assert.equal(spotHeld, 1, 'no read of 甲 was held, so nothing was in flight');
        const inFlight = { outstanding: outstandingOf(readingsFor(uiWorkspaceId, spotMark)) };
        readings.reviewSwitchInFlight = inFlight;
        assert.equal(inFlight.outstanding, 1,
          'the held read is not visible as an outstanding request, so "in flight" is not established');
        readings.reviewSwitchSwitchButtonWhileReading = String(await execute(review,
          `String(document.querySelector('[data-action="open-workspace"]').disabled)`));
        // ② 正常导航离开复核页；那次读取仍在 Main 里挂着
        await execute(review, `location.hash = '#workspace'`);
        await until(review, `document.querySelector('[data-action="open-workspace"]').disabled === false`, 20_000);
        assert.equal(outstandingOf(readingsFor(uiWorkspaceId, spotMark)), 1,
          'the read stopped being outstanding just because the page left the review step');
        // ③ 经工作区按钮打开乙（不绕过按钮、不直调会话）——**四组观察点一起读**：
        //   ① 点击时按钮可用性、前端是否真的发出请求；② Main 是否收到、四步各自的开始/完成/拒绝；
        //   ③ Main 的最终应答、前端收到的应答；④ React 当前 workspaceId 与页面显示的案件身份。
        //   归属：全部按**同一个 requestId**（前端自造、Main 的记录也用它）。
        //   **不从"乙没有 snapshot"倒推 open 失败**：那是案件通道的记录，与工作区通道是两条路。
        const opened = await openAndObserve(yiCaseRoot, 60_000);
        readings.reviewSwitchOpenWhileInFlight = opened;
        const openSteps = opened.steps.map((row) => ({ step: row.step, outcome: row.outcome, code: row.code }));
        readings.reviewSwitchOpenSteps = openSteps;
        // Every request the panel had on the wire, with its send/settle times - so a `BUSY` refusal
        // of the click can be read against whatever else was still in flight.
        readings.reviewSwitchPanelTrace = opened.trace.map((row) => ({ requestId: row.requestId,
          action: row.action, sentAt: row.sentAt, settledAt: row.settledAt,
          ok: row.response?.ok ?? null, code: row.response?.code ?? null, suppressed: row.suppressed }));
        // Who was inside the controller's single-flight guard when the click was refused.  Read from
        // the guard's own variable at the refusal, scoped to the click's requestId: the holder is the
        // *other* request, so it cannot be read out of the refused request's own step sequence, and
        // it must not be inferred from whichever panel happens to be mounted.
        //
        // Every record, not just the one line: the `held`/`released` pairs around the refusal are
        // what show whether the guard was already busy *before* the click - an instant refusal with
        // no `held` in between is a different reading from a slow one.
        const guardRows = readWorkspaceGuardRecords();
        const clickedGuard = guardRows.filter((row) => row.requestId === opened.entry?.requestId);
        const guardRefusal = clickedGuard.find((row) => row.kind === 'refused');
        readings.reviewSwitchOpenHolder = guardRefusal
          ? { holderAction: guardRefusal.holderAction, holderRequestId: guardRefusal.holderRequestId,
              holderHeldMs: guardRefusal.holderHeldMs, code: guardRefusal.code }
          : null;
        readings.reviewSwitchGuardRecords = guardRows.map((row) => ({ seq: row.seq, kind: row.kind,
          action: row.action, requestId: row.requestId, holderAction: row.holderAction,
          holderRequestId: row.holderRequestId, holderHeldMs: row.holderHeldMs, code: row.code,
          at: row.at }));
        readings.reviewSwitchGuardDropped = readWorkspaceGuardDropped();
        // The import panel's own wire, read beside the guard record: the guard names the holder's
        // requestId, and this is where that id can be matched to what the page was doing.  Its
        // settle times are read too, so "still in flight at click time" is a reading rather than a
        // guess from the action's name.
        readings.reviewSwitchImportTrace = (await importTrace()).map((row) => ({
          requestId: row.requestId, action: row.action, sentAt: row.sentAt, settledAt: row.settledAt,
          ok: (row.response as { ok?: boolean } | null)?.ok ?? null,
          code: (row.response as { code?: string | null } | null)?.code ?? null,
          suppressed: row.suppressed }));
        // Bind the guard's holder to the page's own wire.  The guard says *which request* held it;
        // this says whether that request is one the page can name, and whether it was still unsettled
        // at the click.  A holder this board can attribute to a component is a reading; a holder id
        // that appears on no page trace is a different reading, and is recorded as such rather than
        // being rounded to a component.
        const holderOnPage = (readings.reviewSwitchImportTrace as Array<{ requestId: string;
          action: string; settledAt: number | null }>)
          .find((row) => row.requestId === guardRefusal?.holderRequestId);
        readings.reviewSwitchOpenHolderOnPage = guardRefusal?.holderRequestId
          ? { known: holderOnPage !== undefined, action: holderOnPage?.action ?? null,
              settledAt: holderOnPage?.settledAt ?? null,
              unsettledAtClick: holderOnPage ? holderOnPage.settledAt === null : null }
          : null;
        // A `BUSY` this board cannot attribute is a failed reading, not a passing one: the whole
        // point of adding the record was that "refused BUSY" stops being the end of the answer.
        if (openSteps.some((row) => row.code === 'BUSY')) {
          assert.ok(guardRefusal,
            'the switch was refused BUSY but the guard recorded no refusal for it, so the holder is '
            + 'unknowable: ' + JSON.stringify(clickedGuard));
          assert.ok(guardRefusal.holderRequestId,
            'the guard refusal named no holder, so "which request held it" is still unanswered: '
            + JSON.stringify(guardRefusal));
        }
        // **按首个缺失或失败的环节定位**——先排除最前面那一环，再往下走。
        assert.equal(opened.buttonBefore === 'false', true,
          'the open button was not usable at click time: ' + opened.buttonBefore);
        assert.equal(opened.sent, true,
          'the click was swallowed before it became a request, so nothing was asked of Main: '
          + JSON.stringify(opened.entry));
        // `sent` being true is exactly `entry !== null`; named so the assertions below read the
        // answer rather than re-testing for absence at every line.
        const sentEntry = opened.entry;
        assert.ok(sentEntry !== null, 'the page recorded no request at all');
        const received = opened.steps.find((row) => row.step === 'received');
        assert.ok(received, 'Main has no record of this request at all, so it never arrived');
        const refusedStep = opened.steps.find((row) => row.outcome === 'refused');
        assert.equal(refusedStep, undefined,
          `Main refused the switch at ${refusedStep?.step}: ${refusedStep?.code}`);
        assert.deepEqual(openSteps.map((row) => row.step),
          ['received', 'beginDraining', 'reclaimAll', 'open', 'settle', 'answered'],
          'the switch did not walk §4.11\'s sequence: ' + JSON.stringify(openSteps));
        assert.equal(sentEntry.response?.ok, true,
          'the page did not receive a success: ' + JSON.stringify(sentEntry.response));
        assert.equal(sentEntry.response?.workspaceId, yiWorkspaceId,
          'the page received a case that was not 乙: ' + JSON.stringify(sentEntry.response));
        assert.equal(opened.after.label, YI_LABEL,
          'the panel did not draw 乙 after a successful open: ' + JSON.stringify(opened.after));
        await settleOnCase(YI_LABEL);
        // ④ 乙的案件身份与页面
        await atReview();
        const beforeRelease = { caseId: await pageCase(), rows: await readRows() };
        readings.reviewSwitchBeforeRelease = { ...beforeRelease,
          outstandingJia: outstandingOf(readingsFor(uiWorkspaceId, spotMark)) };
        assert.equal(beforeRelease.caseId, yiWorkspaceId, 'the page is not on 乙: ' + beforeRelease.caseId);
        assert.deepEqual([...new Set(beforeRelease.rows.map((row) => row.state))], ['undecided'],
          '乙 shows a decision that belongs to 甲: ' + JSON.stringify(beforeRelease.rows));
        assert.equal(beforeRelease.rows.some((row) => jiaRowIds.has(row.rowId)), false,
          '乙 draws 甲\'s rows: ' + JSON.stringify(beforeRelease.rows));
        const beforeShot = await frame15('review-switch-yi-before-late');
        // ⑤ 放行甲，等终态记录
        releaseSpot();
        spotArmed = false;
        const ended = await waitForTerminal(uiWorkspaceId, spotMark, 30_000);
        readings.reviewSwitchLateJiaAnswer = ended;
        assert.equal(ended.timedOut, undefined,
          'the late read produced no terminal record, so "it ended" is not established: ' + JSON.stringify(ended));
        assert.deepEqual(ended.terminal.map((row) => row.code), ['FORBIDDEN'],
          'the late answer was not refused by the session epoch: ' + JSON.stringify(ended.terminal));
        assert.equal(ended.outstanding, 0, 'the request is still outstanding after its terminal record');
        // ⑥ 迟到结果落地之后：**多次采样**（不是放行后立刻截一张图）
        const samples: Array<{ caseId: string; rows: unknown }> = [];
        for (let index = 0; index < 6; index += 1) {
          samples.push({ caseId: await pageCase(), rows: await readRows() });
          await delay(1_000);
        }
        readings.reviewSwitchAfterLateSamples = samples;
        for (const [index, sample] of samples.entries()) {
          assert.equal(sample.caseId, yiWorkspaceId, `sample ${index}: the page left 乙`);
          assert.deepEqual(sample.rows, beforeRelease.rows,
            `sample ${index}: the page changed after 甲's late answer`);
        }
        const afterShot = await frame15('review-switch-after-late');
        const counted = countAttemptsByWorkspace(readCaseFailureDiagnostics(),
          { mark: spotMark, action: 'review.snapshot', workspaceId: uiWorkspaceId });
        const countedYi = countAttemptsByWorkspace(readCaseFailureDiagnostics(),
          { mark: spotMark, action: 'review.snapshot', workspaceId: yiWorkspaceId });
        readings.reviewSwitchInFlightCounts = { jia: counted, yi: countedYi };
        assert.equal(counted.complete, true, 'the phase cannot be attributed: ' + JSON.stringify(counted));
        assert.equal(counted.attempts, 1,
          '甲 was read again after the switch, so its retries did not stop: ' + JSON.stringify(counted));
        assert.ok(countedYi.attempts >= 1, '乙 was never read, so this is not the switch it claims');
        annotations15.push({ jiaShot1, yiShot, beforeShot, afterShot,
          jia: jia.rows.length, yi: yi.rows.length });
      } finally { releaseSpot(); if (spotArmed) spotGate = null; }
      readings.reviewSwitchScreenshots = annotations15;
      checks.reviewSwitchStaysOnTheCurrentCase = true;
    }

    const sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) =>
      [file, sha256(Buffer.from((await readFile(join(root, file), 'utf8')).replace(/\r\n/g, '\n'), 'utf8'))])));

    await writeFile(join(artifacts, artifactName), JSON.stringify({
      schemaVersion: 1, task: 'WB-02',
      // **不硬编码** `passed`：状态由这次真的通过的检查聚合而来。一项没通过就是 `failed`，
      // 那样"复核步没有通过"不会被一个写死的 `passed` 盖过去（2026-09-21 用户裁定）。
      mode: reviewStepOnly ? 'review-step-only' : 'full',
      status: reviewStepOnly ? 'partial' : (Object.values(checks).every(Boolean) ? 'passed' : 'failed'),
      capturedAt: new Date().toISOString(),
      caseFailures: readCaseFailureDiagnostics(),
      runtime: { electron: process.versions.electron, platform: process.platform,
        // Recorded rather than assumed: the switch is passed by
        // tools/acceptance/run-case-window.mjs, and the artifact says whether it
        // actually arrived.  See `case-index.js` for why it is required.
        hardwareAcceleration: !app.commandLine.hasSwitch('disable-gpu') },
      checks, readings, sourceSha256,
      actions: ['policy.catalog', 'policy.get', 'policy.set', 'scan.run', 'scan.receipt',
        'resolve.run', 'vault.seal', 'task.status'],
      // 复核步这一节另走一条：页面自己调 `review.snapshot` 与（第 3 项）`review.decide`。
      reviewStepActions: ['review.snapshot', 'decisions.state', 'review.decide'],
      boundaries: 'Renderer -> preload contextBridge -> ipcRenderer.invoke -> contents.ipc.handle '
        + '(sender check, navigation generation) -> controller.handle -> real runCaseJob -> real '
        + 'SidecarHost.exe + sidecar_worker.py. The native passphrase dialog is driven by '
        + 'tools/acceptance/answer-secret-prompt.py pressing its real controls - automation into '
        + 'the actual EDIT/OK/Cancel controls, with the synthetic passphrase supplied on that '
        + 'driver\'s command line; collectSecret remains the production collector, so no passphrase '
        + 'is handed to the seal directly. The folder picker is the one substituted seam.',
      hardwareAcceleration: 'disabled by `--disable-gpu` (see tools/acceptance/case-index.js); this '
        + 'reading covers the software-rendering condition only and says nothing about default GPU mode',
    }, null, 2) + '\n');
    // The verdict line carries this run's own `runId`, so the runner can hold it against the artifact
    // the same run wrote: a verdict and an artifact from different runs must not be able to pass as one
    // reading.  The id is the board's (`randomUUID`, written into `readings.runId` above), not the
    // runner's, and this line stays the last thing printed when the run finishes.
    console.log(JSON.stringify({ task: 'WB-02', runId, mode: reviewStepOnly ? 'review-step-only' : 'full',
      status: reviewStepOnly ? 'partial' : (Object.values(checks).every(Boolean) ? 'passed' : 'failed'), checks }));
  } catch (error) {
    // A failed run used to leave nothing behind: the artifact is written at the end, so a run
    // stopped at stage 7a produced no file at all - and "no artifact" reads the same as "the
    // run never started".  The failure now gets its own file, carrying the stage it reached,
    // the error verbatim, and whatever the seal's three moments had already reported.  A
    // write that fails is swallowed rather than thrown: turning an error into a *different*
    // error is the one outcome this harness exists to prevent.
    const message = error instanceof Error ? error.message : String(error);
    await writeFile(join(artifacts, failureName), JSON.stringify({
      schemaVersion: 1, task: 'WB-02', status: 'failed', failedAtStage: currentStage, message,
      capturedAt: new Date().toISOString(), sealDiagnostics, checks, readings,
      caseFailures: readCaseFailureDiagnostics(),
    }, null, 2) + '\n').catch(() => undefined);
    throw error;
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    // Reported, not thrown.  The tree under `info.base` holds the engine's own job
    // directories - a scan, a resolve and a seal leave well over the host's
    // bulk-delete threshold - so in a restricted environment this removal is
    // refused, and a `throw` here would replace whatever the run actually
    // concluded with a housekeeping error.  That is the failure mode this whole
    // harness exists to avoid: a reading replaced by a differently-shaped one.
    // The path is already pinned by the pattern check above, so the worst outcome
    // is a `.gitignore`d directory left behind.
    try { await rm(info.base, { recursive: true, force: true }); }
    catch (error) {
      console.error(`clean-up left ${child}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.exit(0)).catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});
