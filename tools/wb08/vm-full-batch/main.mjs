// This entry observes only this fixed candidate's import/parse phase.
// Importing the old journey main would immediately run a different OCR journey.
import assert from 'node:assert/strict';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { readFile, readdir, mkdir, stat, lstat, realpath, open, writeFile } from 'node:fs/promises';
import { appendFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, dirname, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { SCOPE, IDENTITY, HELPERS, OWN_FILES, MATERIALS, UUID, sha256, samePath, cleanLaunchEnvironment, scanReservationPaths, PRODUCTION_RUNTIME_DIRECTORIES, validateProductionAppIdentity, boundedErrorDetails,
  assertPackageIdentity, validateRunManifest, validateHostBudgetReceipt, validateCandidateOcrPolicy, validateWorkspaceEntries, validateTokenProof, validateR4Prerequisites, captureTokenProbe, parseTokenProbeCapture, validateProductionPreloadObservation, validateProductionBridgeShape, PREREQUISITES, batchTerminal, dialogAnswer, safeObservation, scopeGates, parseJsonDocument, controlReadinessScript } from './policy.mjs';
import { runImportParsePhase } from './flow.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const clockStart = process.hrtime.bigint();
const clock = () => ({ utc: new Date().toISOString(), monotonicMs: Number(process.hrtime.bigint() - clockStart) / 1e6 });
let manifest, reservationPaths, runDir, eventsPath, summaryPath, window, loaded = false, currentOrigin = null, plan = null;
let controlScript, capturePagePng, observerFailed = false, phaseSettled = false, closing = false, haltRequested = false;
let productionBootLoaded = false;
let state = { task: SCOPE.task, status: 'NOT_STARTED', gates: scopeGates(), lifecycle: [], cases: [], arrangedChoosers: [], controls: [] };
const observations = [], ownedWorkspaces = new Set(), restores = [];
function record(event, data = {}) {
  if (!eventsPath) return;
  try { appendFileSync(eventsPath, JSON.stringify({ ...clock(), event, ...data }) + '\n', 'utf8'); }
  catch { observerFailed = true; }
}
function persist() {
  if (!summaryPath) return;
  const temporary = summaryPath + '.tmp';
  writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', 'utf8');
  renameSync(temporary, summaryPath);
}
function errorCode(error) {
  const value = error?.message ?? error?.code ?? 'DRIVER_FAILED';
  return String(value).split('\n')[0].slice(0, 1000);
}
function argumentsOf(argv) {
  const flags = argv.slice(2);
  assert.equal(flags.length, 4, 'MANIFEST_AND_SHA_ARGUMENTS_REQUIRED');
  const at = flags.indexOf('--wb08-run-manifest'), hashAt = flags.indexOf('--wb08-run-sha256');
  assert.ok(at >= 0 && hashAt >= 0 && at % 2 === 0 && hashAt % 2 === 0, 'EXACT_DRIVER_ARGUMENTS');
  assert.match(flags[hashAt + 1] ?? '', /^[a-f0-9]{64}$/u, 'RUN_MANIFEST_SHA_REQUIRED');
  return { path: flags[at + 1], digest: flags[hashAt + 1] };
}
async function verifiedFile(path, digest) {
  const bytes = await readFile(path);
  assert.equal(sha256(bytes), digest, 'FILE_DRIFT: ' + path);
  return bytes;
}
async function emptyOrMissing(path) {
  try { return (await readdir(path)).length === 0; } catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}
function internalRoot() {
  assert.ok(samePath(process.env.LOCALAPPDATA, win32.join(SCOPE.userProfile, 'AppData', 'Local')), 'CURRENT_PROFILE_LOCALAPPDATA');
  return join(process.env.LOCALAPPDATA, 'CaseRedactor', 'workspaces');
}
async function freshness(group) {
  const root = internalRoot();
  let entries = [];
  try { entries = await readdir(root); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (entries.length > 0) assert.ok(samePath(await realpath(root), root), 'WORKSPACE_ROOT_REPARSE_DRIFT');
  const snapshot = [];
  for (const name of entries) {
    const path = join(root, name), info = await lstat(path);
    const entry = { name, directory: info.isDirectory(), reparse: info.isSymbolicLink() || !samePath(await realpath(path), path) };
    if (!productionBootLoaded && entry.directory && !entry.reparse && PRODUCTION_RUNTIME_DIRECTORIES.includes(name)) {
      entry.immediateChildren = (await readdir(path)).length;
    }
    snapshot.push(entry);
  }
  validateWorkspaceEntries(snapshot, [...ownedWorkspaces], productionBootLoaded);
  assert.ok(await emptyOrMissing(SCOPE.groups[group].publishParent), 'PREEXISTING_CASE_PUBLISH_PARENT');
}
async function tokenProof() {
  const nonce = randomUUID();
  const source = await readFile(join(here, 'token-proof.ps1'), 'utf8');
  const capture = await captureTokenProbe({ source, targetPid: process.pid, nonce, evidencePrefix: join(runDir, 'token-probe') });
  state.tokenProbe = capture.evidence; record('token-probe-captured', capture.evidence); persist();
  return validateTokenProof(parseTokenProbeCapture(capture), process.pid, nonce);
}
async function prepare() {
  assert.equal(process.platform, 'win32', 'WINDOWS_ONLY');
  assert.ok(process.versions.electron, 'PACKAGED_ELECTRON_REQUIRED');
  assert.ok(samePath(process.execPath, win32.join(SCOPE.softwareRoot, 'runtime', 'electron', 'electron.exe')), 'FIXED_ELECTRON_BINARY');
  const input = argumentsOf(process.argv);
  const raw = await verifiedFile(input.path, input.digest);
  manifest = validateRunManifest(parseJsonDocument(raw));
  reservationPaths = scanReservationPaths(manifest);
  await mkdir(SCOPE.evidenceRoot, { recursive: true });
  runDir = join(SCOPE.evidenceRoot, manifest.runId);
  await mkdir(runDir);
  eventsPath = join(runDir, 'events.jsonl'); summaryPath = join(runDir, 'result.json');
  state = { ...state, runId: manifest.runId, pid: process.pid, runManifestSha256: input.digest, status: 'SOURCE_AND_ENVIRONMENT_CHECKS_RUNNING' };
  record('run-manifest-bound'); persist();
  for (const key of Object.keys(process.env)) if (!(key in cleanLaunchEnvironment(process.env))) delete process.env[key];
  for (const name of OWN_FILES) await verifiedFile(join(here, name), manifest.driverFiles[name]);
  for (const [name, digest] of Object.entries(HELPERS)) await verifiedFile(fileURLToPath(new URL(name, import.meta.url)), digest);
  assert.ok(samePath(await realpath(SCOPE.softwareRoot), SCOPE.softwareRoot), 'SOFTWARE_ROOT_REPARSE_DRIFT');
  const packageRaw = await verifiedFile(join(SCOPE.softwareRoot, 'package.json'), SCOPE.candidatePackageSha256);
  assertPackageIdentity(parseJsonDocument(packageRaw));
  const portable = parseJsonDocument(await verifiedFile(join(SCOPE.softwareRoot, '便携清单.json'), SCOPE.softwareManifestSha256));
  const ocrPolicyEntry = portable.entries.find(row => row.path === 'references/mineru/ocr-policy.json');
  assert.ok(ocrPolicyEntry, 'CANDIDATE_OCR_POLICY_PIN_REQUIRED');
  assert.equal(ocrPolicyEntry.sha256, SCOPE.ocrPolicySha256, 'R4_OCR_POLICY_PIN');
  const mineruHostEntry = portable.entries.find(row => row.path === 'out/native/MineruHost.exe');
  assert.equal(mineruHostEntry?.sha256, SCOPE.mineruHostSha256, 'R4_NATIVE_HOST_MANIFEST_PIN');
  await verifiedFile(join(SCOPE.softwareRoot, 'out/native/MineruHost.exe'), SCOPE.mineruHostSha256);
  state.ocrPolicyAdmission = validateCandidateOcrPolicy(parseJsonDocument(await verifiedFile(join(SCOPE.softwareRoot, ocrPolicyEntry.path), ocrPolicyEntry.sha256)));
  state.ocrPolicyAdmission.policySha256 = ocrPolicyEntry.sha256;
  record('candidate-ocr-source-admission-verified', state.ocrPolicyAdmission); persist();
  const hostBudgetReceipt = validateHostBudgetReceipt(parseJsonDocument(await verifiedFile(manifest.hostBudgetReceiptPath, manifest.hostBudgetReceiptSha256)), manifest);
  state.hostBudgetReceipt = { path: manifest.hostBudgetReceiptPath, sha256: manifest.hostBudgetReceiptSha256,
    runId: hostBudgetReceipt.runId, candidateZipSha256: hostBudgetReceipt.candidateZipSha256, scanSha256: hostBudgetReceipt.scanSha256,
    consumedBeforeLaunch: true, guestCopyHashVerified: true, onlineHostLedgerStateVerified: false };
  record('host-consumed-budget-copy-verified', state.hostBudgetReceipt); persist();
  const productEntries = portable.entries.filter(row => /^(?:out\/main\/|out\/preload\/|out\/renderer\/)/u.test(row.path));
  assert.ok(productEntries.some(row => row.path === 'out/main/index.js') && productEntries.some(row => row.path === 'out/preload/index.js') &&
    productEntries.some(row => row.path === 'out/renderer/index.html'), 'PRODUCTION_ENTRY_CLOSURE');
  for (const [path, expected] of Object.entries({ 'out/main/index.js': SCOPE.productionMainSha256, 'out/preload/index.js': SCOPE.productionPreloadSha256 })) {
    assert.equal(productEntries.find(row => row.path === path)?.sha256, expected, 'FIXED_PRODUCTION_ASSET_PIN_' + path);
  }
  for (const item of productEntries) await verifiedFile(join(SCOPE.softwareRoot, item.path), item.sha256);
  for (const inputFile of MATERIALS) {
    const path = join(SCOPE.bundleRoot, inputFile.relativePath);
    assert.equal((await stat(path)).size, inputFile.bytes, 'INPUT_SIZE_DRIFT');
    await verifiedFile(path, inputFile.sha256);
  }
  const prerequisites = {};
  for (const [name, pin] of Object.entries(PREREQUISITES)) prerequisites[name] = parseJsonDocument(await verifiedFile(pin.path, pin.sha256));
  state.r4PrerequisiteAdmission = validateR4Prerequisites(prerequisites.selfcheck, prerequisites.native, prerequisites.nativeWorker, prerequisites.nativeWrapper);
  record('r4-actual-prerequisites-verified', state.r4PrerequisiteAdmission); persist();
  const networkBytes = await verifiedFile(manifest.prerequisites.network.path, manifest.prerequisites.network.sha256);
  parseJsonDocument(networkBytes);
  assert.equal(existsSync(reservationPaths.positive), false, 'ONCE_MARKER_ALREADY_EXISTS');
  assert.equal(existsSync(reservationPaths.negative), false, 'NEGATIVE_MARKER_ALREADY_EXISTS');
  await freshness('positive'); await freshness('negative');
  const token = await tokenProof();
  state = { ...state, runId: manifest.runId, pid: process.pid, runManifestSha256: input.digest, candidateZipSha256: SCOPE.candidateZipSha256,
    sourceCommit: SCOPE.sourceCommit, nativeSourceCommit: SCOPE.nativeSourceCommit, token, started: clock(), candidateManifestSha256: SCOPE.softwareManifestSha256,
    prerequisites: { ...PREREQUISITES, network: { ...manifest.prerequisites.network, group: SCOPE.networkGroup, declaredByRunManifest: true, offlineAcceptance: false } },
    packageIdentity: IDENTITY, reservationPaths,
    ...(manifest.attemptLimit === 5 ? { attemptLimit: manifest.attemptLimit, attemptNumber: manifest.attemptNumber } : {}),
    freshnessPolicy: 'Before production only documented plain empty runtime directories; after startup only documented plain runtime directories and own UUIDs; V2 manifests are not decrypted.',
    arrangedIdentity: true, status: 'PREPARED_FOR_IMPORT_PARSE' };
  record('preparation-complete'); persist();
  ({ controlScript } = await import('../../portable/journey/ui-controls.mjs'));
  ({ capturePagePng } = await import('../../portable/journey/capture-page.mjs'));
}
function observe(row) {
  try {
    const value = safeObservation(row, clock());
    if (value.channel === 'caseWorkspace') observations.push(value);
    record('ipc', value);
  } catch { observerFailed = true; }
}
async function waitFor(fn, budgetMs, stage) {
  const end = process.hrtime.bigint() + BigInt(budgetMs) * 1_000_000n;
  while (process.hrtime.bigint() < end) {
    if (haltRequested || closing) throw new Error('DRIVER_ALREADY_STOPPING');
    if (observerFailed) throw new Error('EVIDENCE_OBSERVER_FAILED');
    const value = await fn(); if (value) return value;
    await delay(100);
  }
  throw new Error('OBSERVATION_DEADLINE: ' + stage);
}
async function evaluate(script) {
  assert.ok(window && !window.isDestroyed(), 'PRODUCT_WINDOW_CLOSED');
  return window.webContents.executeJavaScript(script, true);
}
async function control(id, kind, selector, options = {}) {
  assert.equal(haltRequested || closing, false, 'NO_CONTROL_AFTER_STOP');
  const visible = await waitFor(() => evaluate(controlReadinessScript(selector)), manifest.deadlines.actionMs, 'control-ready-' + id);
  assert.equal(visible, true, 'VISIBLE_ENABLED_DOM_CONTROL: ' + id);
  const result = await evaluate(controlScript({ kind, selector, ...options }));
  assert.ok(result, 'DELIVERED_DOM_CONTROL: ' + id);
  state.controls.push({ ...clock(), group: currentOrigin?.group, id, kind, selector, result });
  record('dom-control', state.controls.at(-1));
}
async function navigate(group, stage) {
  currentOrigin = { group, step: 'navigate-' + stage, kind: 'delivered-dom' };
  await control('navigate-' + stage, 'navigate', 'aside.workflow-rail a[href="#' + stage + '"]');
  await waitFor(() => evaluate('location.hash===' + JSON.stringify('#' + stage)), manifest.deadlines.actionMs, 'stage-' + stage);
}
async function screenshot(group, stage) {
  const bytes = await capturePagePng(window.webContents);
  const path = join(runDir, group + '-' + stage + '.png');
  await writeFile(path, bytes, { flag: 'wx' });
  record('page-capture', { group, stage, path, sha256: sha256(bytes), nativeChooserVerified: false });
}
async function domRequest(group, action, perform) {
  const after = observations.length;
  currentOrigin = { group, step: action, kind: 'delivered-dom' };
  await perform();
  const row = await waitFor(() => observations.slice(after).find(item => item.request.action === action), manifest.deadlines.actionMs, action);
  assert.equal(row.response.requestId, row.request.requestId, 'REAL_IPC_CORRELATION');
  return row;
}
function assertSingleStart(workspaceId) {
  const starts = observations.filter(row => row.request.action === 'route-batch' && row.request.workspaceId === workspaceId);
  assert.equal(starts.length, 1, 'ONE_REAL_BATCH_START_PER_CASE');
}
async function readRoutes(group, workspaceId) {
  currentOrigin = { group, step: 'list-routes-after-terminal', kind: 'qa-read-only-public-bridge' };
  const request = { protocolVersion: 1, requestId: randomUUID(), action: 'list-routes' };
  const result = await evaluate('window.caseWorkspace.request(' + JSON.stringify(request) + ')');
  assert.equal(result.requestId, request.requestId, 'READONLY_ROUTES_CORRELATION');
  assert.equal(result.ok, true, 'READONLY_ROUTES_FAILED');
  assert.equal(result.workspace?.workspaceId, workspaceId, 'READONLY_ROUTES_WORKSPACE');
  return result.routes ?? [];
}
async function reserve(group, value) {
  const path = reservationPaths[group];
  const evidence = { ...value, ...(manifest.attemptLimit === 5 ? { attemptLimit: manifest.attemptLimit, attemptNumber: manifest.attemptNumber } : {}) };
  const file = await open(path, 'wx');
  try { await file.writeFile(JSON.stringify({ ...evidence, ...clock() }, null, 2) + '\n', 'utf8'); await file.sync(); }
  finally { await file.close(); }
  record('attempt-reserved-before-parse-click', { group, path, ...evidence });
}
function port() {
  return {
    assertFresh: group => freshness(group),
    async create(group, scope) {
      await mkdir(scope.publishParent, { recursive: true });
      await navigate(group, 'import');
      if (!await evaluate('document.querySelector("details.workspace-tools")?.open===true')) await control('open-workspace-tools', 'click', 'details.workspace-tools > summary');
      await waitFor(() => evaluate('document.querySelector("#case-label")?.getClientRects().length>0'), manifest.deadlines.actionMs, 'workspace-tools-open');
      await control('case-label', 'input', '#case-label', { value: scope.label });
      plan = { kind: 'create', group, paths: [scope.publishParent] };
      const result = await domRequest(group, 'create', () => control('create-workspace', 'click', '[data-action="create-workspace"]'));
      assert.equal(plan.used, true, 'EXPECTED_CREATE_CHOOSER_USED');
      if (result.response.ok) {
        const id = result.response.workspace?.workspaceId;
        assert.match(id ?? '', UUID, 'ACTUAL_NEW_WORKSPACE');
        ownedWorkspaces.add(id); state.cases.push({ group, workspace: result.response.workspace, publishParent: scope.publishParent });
      }
      persist(); return result.response;
    },
    async import(group) {
      plan = { kind: 'files', group, paths: MATERIALS.filter(row => row.group === group).map(row => join(SCOPE.bundleRoot, row.relativePath)) };
      await waitFor(() => evaluate('!!document.querySelector("[data-action=\\"select-files\\"]")&&!document.querySelector("[data-action=\\"select-files\\"]").disabled'), manifest.deadlines.actionMs, 'import-ready');
      const row = await domRequest(group, 'import-files', () => control('select-files', 'click', '[data-action="select-files"]'));
      assert.equal(plan.used, true, 'EXPECTED_IMPORT_CHOOSER_USED'); return row.response;
    },
    reserve,
    async start(group, workspaceId) {
      assert.ok(existsSync(reservationPaths[group]), 'MARKER_REQUIRED_BEFORE_CLICK');
      await navigate(group, 'recognize');
      await waitFor(() => evaluate('!!document.querySelector("[data-action=\\"parse-pending\\"]")&&!document.querySelector("[data-action=\\"parse-pending\\"]").disabled'), manifest.deadlines.actionMs, 'parse-ready');
      const row = await domRequest(group, 'route-batch', () => control('parse-pending-once', 'click', '[data-action="parse-pending"]'));
      assertSingleStart(workspaceId); return { request: row.request, response: row.response };
    },
    async observe(group, initial) {
      currentOrigin = { group, step: 'observe-production-monitor', kind: 'production-monitor' };
      const pageReturn = { group, batchId: initial.batchId, pageReturnCovered: false,
        reason: batchTerminal(initial) ? 'BATCH_ALREADY_TERMINAL' : 'NOT_EXERCISED_TO_AVOID_CANCELLING_ACTIVE_BATCH' };
      state.pageReturnObservations = [...(state.pageReturnObservations ?? []), pageReturn];
      record('page-return-not-exercised', pageReturn); persist();
      if (!batchTerminal(initial)) await screenshot(group, 'running');
      const terminal = await waitFor(() => {
        const row = observations.findLast(item => item.response.parsingBatch?.batchId === initial.batchId && batchTerminal(item.response.parsingBatch));
        return row?.response.parsingBatch ?? (batchTerminal(initial) ? initial : null);
      }, manifest.deadlines[group + 'BatchMs'], group + '-batch-natural-terminal');
      assertSingleStart(initial.workspaceId);
      return terminal;
    },
    readRoutes, capture: screenshot,
    async record(outcome) { state.outcomes = [...(state.outcomes ?? []), outcome]; record('case-outcome', outcome); persist(); },
  };
}
function closeNormally(reason) {
  if (closing) return;
  closing = true; state.shutdown = { requested: clock(), reason, mode: 'window.close-and-production-app.quit', forcedExit: false };
  record('normal-window-close-requested', { reason }); persist();
  for (const item of BrowserWindow.getAllWindows()) item.close();
  if (BrowserWindow.getAllWindows().length === 0) app.quit();
  const timer = setTimeout(() => {
    state.shutdown.deadlineExceeded = true; state.status = 'SHUTDOWN_NOT_OBSERVED';
    record('shutdown-observation-deadline-exceeded'); persist();
    // Deliberately no app.exit/process.exit: caller must retain this failed lifecycle.
  }, manifest?.deadlines.shutdownMs ?? 30_000);
  timer.unref();
}
async function boot() {
  const { observeIpcRegistrations } = await import('../../portable/journey/ui-ipc-observer.mjs');
  const origin = () => ({ ...currentOrigin, requestObserved: clock() });
  restores.push(observeIpcRegistrations(ipcMain, { origin, record: observe }));
  app.on('browser-window-created', (_event, created) => {
    restores.push(observeIpcRegistrations(created.webContents.ipc, { origin, record: observe }));
    assert.equal(window, undefined, 'ONE_PRODUCTION_WINDOW');
    window = created;
    created.webContents.once('did-finish-load', () => { loaded = true; record('production-renderer-loaded', { url: created.webContents.getURL() }); });
    created.once('closed', () => { state.lifecycle.push({ event: 'window-closed', ...clock() }); record('window-closed'); persist(); });
    created.webContents.on('render-process-gone', (_e, detail) => { state.rendererGone = detail; record('renderer-process-gone', detail); });
  });
  dialog.showOpenDialog = async (...args) => {
    const options = args.at(-1);
    let result;
    try { result = dialogAnswer(plan, options); }
    catch (error) {
      const evidence = { ...clock(), group: plan?.group, arranged: false, nativeUiVerified: false,
        title: options?.title ?? null, properties: options?.properties ?? null, error: errorCode(error) };
      state.arrangedChoosers.push(evidence); record('unarranged-chooser-rejected', evidence); persist(); throw error;
    }
    plan.used = true;
    const evidence = { ...clock(), group: plan.group, ...result };
    state.arrangedChoosers.push(evidence); record('arranged-native-chooser-answer', evidence); persist();
    return result.answer;
  };
  await import(pathToFileURL(join(SCOPE.softwareRoot, 'out', 'main', 'index.js')).href);
  await waitFor(() => window && loaded, manifest.deadlines.startupMs, 'production-window');
  productionBootLoaded = true;
  for (const restore of restores) restore();
  assert.ok(samePath(fileURLToPath(window.webContents.getURL().split('#')[0]), join(SCOPE.softwareRoot, 'out', 'renderer', 'index.html')), 'PRODUCTION_RENDERER_PATH');
  const preloadObservation = { electronVersion: process.versions.electron,
    getterAvailable: typeof window.webContents._getPreloadScript === 'function', getterError: null, preloadScript: null,
    legacyPreferences: window.webContents.getLastWebPreferences() };
  try { if (preloadObservation.getterAvailable) preloadObservation.preloadScript = window.webContents._getPreloadScript(); }
  catch (error) { preloadObservation.getterError = errorCode(error); }
  state.renderer = { url: window.webContents.getURL(), preloadObservation };
  record('production-preload-observed', preloadObservation); persist();
  const preload = validateProductionPreloadObservation(preloadObservation, join(SCOPE.softwareRoot, 'out', 'preload', 'index.js'));
  await verifiedFile(preload.filePath, SCOPE.productionPreloadSha256);
  state.renderer.preload = preload.filePath; state.renderer.preloadProofMethod = preload.method;
  state.renderer.bridgeShape = await evaluate(`Object.fromEntries(['caseRedactor','caseWorkspace','caseActions','caseRelease'].map(name => [name, {type: typeof window[name], keys: Object.keys(window[name] ?? {}).sort(), methods: Object.fromEntries(Object.keys(window[name] ?? {}).sort().map(key => [key, typeof window[name][key]]))}]))`);
  record('production-preload-bridge-observed', state.renderer.bridgeShape); persist();
  validateProductionBridgeShape(state.renderer.bridgeShape);
  state.appIdentity = { name: app.getName(), version: app.getVersion() };
  record('production-app-identity-observed', state.appIdentity); persist();
  validateProductionAppIdentity(state.appIdentity);
  state.status = 'IMPORT_PARSE_RUNNING'; persist();
  const outcome = await runImportParsePhase(manifest, port());
  state = { ...state, ...outcome }; phaseSettled = true; persist();
  closeNormally('phase-observed');
}
app.on('before-quit', () => { state.lifecycle.push({ event: 'before-quit', ...clock() }); record('before-quit'); try { persist(); } catch { /* Keep production quit unchanged. */ } });
app.on('will-quit', () => { state.lifecycle.push({ event: 'will-quit', ...clock() }); record('will-quit'); try { persist(); } catch { /* Process event will record if possible. */ } });
process.once('exit', code => {
  state.processExit = { code, ...clock(), phaseSettled, closingRequested: closing, observed: true };
  record('process-exit', state.processExit); try { persist(); } catch { /* Parent must treat missing evidence as failure. */ }
});
async function fail(error) {
  haltRequested = true;
  state.status = 'IMPORT_PARSE_FAILED_REVIEW_REQUIRED'; state.failure = { code: errorCode(error), details: boundedErrorDetails(error), ...clock() };
  if (error.outcomes) state.outcomes = error.outcomes;
  phaseSettled = true; record('phase-failed', state.failure);
  try { persist(); } catch { console.error('WB08_VM_BATCH_EVIDENCE_WRITE_FAILED'); }
  if (window && !window.isDestroyed()) { try { await screenshot(currentOrigin?.group ?? 'driver', 'failure'); } catch { /* Preserve primary failure. */ } }
  closeNormally('phase-failed');
}
process.on('unhandledRejection', error => { void fail(error); });
process.on('uncaughtException', error => { void fail(error); });
try {
  await prepare();
  app.whenReady().then(boot).catch(fail);
} catch (error) {
  console.error('WB08_VM_BATCH_PREPARATION_FAILED: ' + errorCode(error));
  state.failure = { code: errorCode(error), details: boundedErrorDetails(error), ...clock() };
  state.status = 'PREPARATION_FAILED_NO_BUSINESS';
  try { persist(); } catch { /* stdout and parent process result remain independent evidence. */ }
  app.whenReady().then(() => closeNormally('preparation-failed'));
}
