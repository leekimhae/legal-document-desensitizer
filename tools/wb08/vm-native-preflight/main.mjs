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
async function queryToken() {
  const nonce = randomUUID(), source = await readFile(join(here, 'token-proof.ps1'), 'utf8');
  const command = '& {' + source + '} -TargetPid ' + process.pid + " -Nonce '" + nonce + "'";
  const result = await execute(psPath(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 30_000, maxBuffer: 1_048_576, encoding: 'utf8' });
  assert.equal(result.stderr.trim(), '', 'TOKEN_PROBE_STDERR');
  return validateTokenProof(parseJson(result.stdout.trim()), process.pid, nonce);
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
    state.token = await queryToken();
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
