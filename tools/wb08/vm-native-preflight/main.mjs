// QA-only: no Electron Main/renderer import and no worker request.
import assert from 'node:assert/strict';
import { readFile, lstat, realpath, mkdir, open, unlink, readdir } from 'node:fs/promises';
import { appendFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SCOPE, CANDIDATE_PIN_AUDIT, OWN_FILES, DEADLINES, UUID, sha256, parseJson, assertCandidatePinAudit, validateQaManifest, validateCliArguments, validateDeploymentPaths, selectCandidatePins, validateTokenProof, scratchPaths } from './policy.mjs';
import { runNativeLifecycle } from './lifecycle.mjs';

const execute = promisify(execFile), here = dirname(fileURLToPath(import.meta.url));
const samePath = (a, b) => win32.resolve(a).toLowerCase() === win32.resolve(b).toLowerCase();
const safeCode = error => String(error?.message ?? 'PREFLIGHT_FAILED').split('\n')[0].slice(0, 300);
async function verified(path, digest, bytes) {
  await plainPath(path, false);
  const value = await readFile(path);
  assert.equal(sha256(value), digest, 'FILE_SHA_DRIFT');
  if (bytes !== undefined) assert.equal(value.length, bytes, 'FILE_LENGTH_DRIFT');
  return value;
}
async function plainPath(path, directory) {
  assert.ok(win32.isAbsolute(path), 'ABSOLUTE_PATH_REQUIRED');
  const absolute = win32.resolve(path), root = win32.parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(win32.sep).filter(Boolean)) {
    current = win32.join(current, part);
    const info = await lstat(current);
    assert.ok(!info.isSymbolicLink() && samePath(await realpath(current), current), 'REPARSE_PATH_REJECTED');
    if (!samePath(current, absolute) || directory) assert.ok(info.isDirectory(), 'PLAIN_DIRECTORY_REQUIRED');
    else assert.ok(info.isFile(), 'PLAIN_FILE_REQUIRED');
  }
}
function psPath() { return join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'); }
export async function captureTokenProbe({ source, targetPid, nonce, evidencePrefix }) {
  assert.ok(Number.isSafeInteger(targetPid) && targetPid > 0, 'TOKEN_PID'); assert.match(nonce, UUID, 'TOKEN_NONCE');
  assert.ok(win32.isAbsolute(evidencePrefix), 'TOKEN_EVIDENCE_ABSOLUTE_PATH');
  const evidence = { recordPath: evidencePrefix + '.json', stdout: { path: evidencePrefix + '.stdout.bin' }, stderr: { path: evidencePrefix + '.stderr.bin' } };
  const handles = [];
  try {
    // Reserve all evidence names before querying. An existing run is never
    // silently reused, and failures retain their original bytes.
    for (const path of [evidence.stdout.path, evidence.stderr.path, evidence.recordPath]) handles.push(await open(path, 'wx'));
    const command = '& {' + source + '} -TargetPid ' + targetPid + " -Nonce '" + nonce + "'";
    let stdout = Buffer.alloc(0), stderr = Buffer.alloc(0), exitCode = null, signal = null, errorCode = null, killed = false;
    try {
      const result = await execute(psPath(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
        { windowsHide: true, timeout: 30_000, maxBuffer: 1_048_576, encoding: 'buffer' });
      stdout = result.stdout; stderr = result.stderr; exitCode = 0;
    } catch (error) {
      stdout = error.stdout ?? stdout; stderr = error.stderr ?? stderr;
      exitCode = typeof error.code === 'number' ? error.code : null;
      errorCode = typeof error.code === 'string' ? error.code : null;
      signal = error.signal ?? null; killed = !!error.killed;
    }
    for (const [index, name, bytes] of [[0, 'stdout', stdout], [1, 'stderr', stderr]]) {
      assert.ok(Buffer.isBuffer(bytes), 'TOKEN_RAW_BUFFER_REQUIRED');
      await handles[index].writeFile(bytes); await handles[index].sync();
      Object.assign(evidence[name], { bytes: bytes.length, sha256: sha256(bytes) });
    }
    const metadata = { schemaVersion: 1, targetPid, nonce, capturedAt: new Date().toISOString(), exitCode, signal, errorCode, killed,
      maxBufferBytes: 1_048_576, stdout: evidence.stdout, stderr: evidence.stderr };
    await handles[2].writeFile(JSON.stringify(metadata, null, 2) + '\n', 'utf8'); await handles[2].sync();
    return { stdout, stderr, exitCode, signal, errorCode, killed, evidence: { ...evidence, exitCode, signal, errorCode, killed } };
  } finally { await Promise.all(handles.map(handle => handle.close())); }
}
export function parseTokenProbeCapture(capture) {
  assert.equal(capture.exitCode, 0, 'TOKEN_PROBE_EXIT');
  assert.ok(!capture.signal && !capture.errorCode && !capture.killed, 'TOKEN_PROBE_PROCESS_ERROR');
  assert.equal(capture.stderr.length, 0, 'TOKEN_PROBE_STDERR');
  return parseJson(new TextDecoder('utf-8', { fatal: true }).decode(capture.stdout));
}
async function queryToken(runId, onCapture) {
  const nonce = randomUUID(), source = await readFile(join(here, 'token-proof.ps1'), 'utf8');
  const results = win32.join(SCOPE.guestRoot, 'results'); await plainPath(results, true);
  const capture = await captureTokenProbe({ source, targetPid: process.pid, nonce,
    evidencePrefix: win32.join(results, 'native-preflight-r4-' + runId + '.token-probe') });
  onCapture(capture.evidence);
  return validateTokenProof(parseTokenProbeCapture(capture), process.pid, nonce);
}
async function nativeHostCount() {
  // Process names/counts only; no command lines or user environment are read.
  const command = "@(@(Get-Process -Name MineruHost,SidecarHost -ErrorAction SilentlyContinue)).Count";
  const result = await execute(psPath(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
    { windowsHide: true, timeout: 15_000, maxBuffer: 4096, encoding: 'utf8' });
  assert.equal(result.stderr.trim(), '', 'NATIVE_HOST_INVENTORY_STDERR');
  const text = result.stdout.trim(); assert.match(text, /^\d+$/u, 'NATIVE_HOST_INVENTORY'); return Number(text);
}
export async function runPreflight(argv = process.argv.slice(2)) {
  let paths, lock, ownsLock = false, evidenceReady = false, outcome;
  const state = { schemaVersion: 1, task: SCOPE.task, scope: 'NATIVE_ISOLATION_PREFLIGHT_ONLY', status: 'NOT_STARTED',
    candidateScope: SCOPE.name,
    completeCandidate: SCOPE.completeCandidate, noModelOnly: SCOPE.noModelOnly,
    candidatePinAudit: CANDIDATE_PIN_AUDIT,
    pid: process.pid, startedAt: new Date().toISOString(), gates: { businessPassed: false, ocrPassed: false,
      offlineAccepted: false, functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false } };
  const persist = () => {
    if (!evidenceReady) return;
    const target = join(paths.evidenceRoot, 'native-preflight.json');
    writeFileSync(target + '.tmp', JSON.stringify(state, null, 2) + '\n', 'utf8'); renameSync(target + '.tmp', target);
  };
  try {
    assert.equal(process.platform, 'win32', 'WINDOWS_ONLY');
    assertCandidatePinAudit();
    const input = validateCliArguments(argv), raw = await readFile(input.path);
    assert.equal(sha256(raw), input.sha256, 'QA_MANIFEST_SHA');
    const manifest = validateQaManifest(parseJson(raw));
    validateDeploymentPaths(here, input.path, manifest.runId);
    for (const name of OWN_FILES) await verified(join(here, name), manifest.files[name]);
    state.runId = manifest.runId; state.qaManifestSha256 = input.sha256; state.sourceCommit = manifest.sourceCommit; state.reviewAttested = true;
    assert.ok(process.versions.electron, 'PACKAGED_ELECTRON_NODE_MODE_REQUIRED');
    assert.ok(samePath(process.execPath, win32.join(SCOPE.softwareRoot, 'runtime', 'electron', 'electron.exe')), 'FIXED_CANDIDATE_ELECTRON_REQUIRED');
    const manifestBytes = await verified(win32.join(SCOPE.softwareRoot, '便携清单.json'), SCOPE.softwareManifestSha256);
    const portable = parseJson(manifestBytes), pins = selectCandidatePins(portable);
    for (const pin of pins) await verified(win32.join(SCOPE.softwareRoot, pin.path), pin.sha256, pin.bytes);
    const electronPin = portable.entries.filter(row => row.path === 'runtime/electron/electron.exe');
    assert.equal(electronPin.length, 1, 'CANDIDATE_ELECTRON_PIN');
    await verified(process.execPath, electronPin[0].sha256, electronPin[0].bytes);
    state.candidate = { installRoot: SCOPE.softwareRoot, softwareManifestSha256: SCOPE.softwareManifestSha256, pins,
      launcher: { path: 'runtime/electron/electron.exe', sha256: electronPin[0].sha256, bytes: electronPin[0].bytes } };
    state.token = await queryToken(manifest.runId, evidence => { state.tokenProbe = evidence; });
    paths = scratchPaths(manifest.runId);
    await plainPath(SCOPE.guestRoot, true);
    await mkdir(win32.join(SCOPE.guestRoot, 'scratch'), { recursive: true });
    await plainPath(win32.join(SCOPE.guestRoot, 'scratch'), true);
    // A stale lock is evidence: it is never silently reclaimed or retried.
    lock = await open(paths.lockPath, 'wx'); ownsLock = true;
    await lock.writeFile(JSON.stringify({ runId: manifest.runId, pid: process.pid, createdAt: new Date().toISOString() }) + '\n'); await lock.sync();
    await mkdir(paths.root); await plainPath(paths.root, true);
    await mkdir(paths.recoveryRoot); await plainPath(paths.recoveryRoot, true);
    evidenceReady = true;
    state.paths = paths; state.deadlines = DEADLINES; state.status = 'ADMITTED'; persist();
    const count = await nativeHostCount(); state.preexistingNativeHostCount = count;
    assert.equal(count, 0, 'OTHER_NATIVE_HOST_PRESENT');
    const jobId = randomUUID(); assert.match(jobId, UUID); state.jobId = jobId; state.status = 'NATIVE_LIFECYCLE_RUNNING'; persist();
    const child = spawn(win32.join(SCOPE.softwareRoot, 'out', 'native', 'MineruHost.exe'), [], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: paths.root,
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR },
    });
    outcome = await runNativeLifecycle({ child, jobId, installRoot: SCOPE.softwareRoot, recoveryRoot: paths.recoveryRoot, deadlines: DEADLINES,
      onRecord: row => appendFileSync(join(paths.evidenceRoot, 'native-frames.jsonl'), JSON.stringify(row) + '\n', 'utf8') });
    state.outcome = outcome;
    const recoveryEntries = await readdir(paths.recoveryRoot);
    state.recoveryEntries = recoveryEntries;
    assert.ok(outcome.passed, outcome.code);
    assert.equal(recoveryEntries.length, 0, 'RECOVERY_JOURNAL_REMAINS');
    // Check that this invocation still owns the serial lock before removing it.
    const lockState = parseJson(await readFile(paths.lockPath));
    assert.equal(lockState.runId, manifest.runId, 'SERIAL_LOCK_CHANGED'); assert.equal(lockState.pid, process.pid, 'SERIAL_LOCK_OWNER');
    await lock.close(); lock = null; await unlink(paths.lockPath); ownsLock = false;
    state.status = 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY'; state.cleanup = true;
  } catch (error) {
    state.status = 'FAIL_NATIVE_ISOLATION_PREFLIGHT'; state.code = safeCode(error); state.cleanup = false;
    if (outcome) state.outcome = outcome;
    // Keep this invocation's root, raw frames, recovery journal and serial lock.
    state.failurePreserved = true; state.serialLockPreserved = ownsLock;
  } finally {
    if (lock) await lock.close().catch(() => {});
    state.finishedAt = new Date().toISOString();
    try { persist(); } catch { state.status = 'FAIL_NATIVE_ISOLATION_PREFLIGHT'; state.code = 'EVIDENCE_WRITE_FAILED'; state.cleanup = false; }
  }
  console.log(JSON.stringify(state));
  return state.status === 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY' ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await runPreflight();
