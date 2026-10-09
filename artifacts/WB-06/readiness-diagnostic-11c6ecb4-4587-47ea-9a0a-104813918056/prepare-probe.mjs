// Same prepareSid protocol/env/EOF/60-second bound, with asynchronous metadata observation.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, lstat, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
const here = dirname(fileURLToPath(import.meta.url));
const repo = process.cwd();
const { hostFrame, HostFrameDecoder } = await import(pathToFileURL(join(repo, 'desktop/electron/sidecar/host-transport.ts')).href);
const { recoverCaseEngineTestJobs } = await import(pathToFileURL(join(repo, 'tests/product/fixtures/case-engine-recovery.mjs')).href);
const parent = await realpath(process.env.TEMP);
const owned = await mkdtemp(join(parent, 'host-prepare-probe-'));
const recoveryRoot = join(owned, 'recovery');
await mkdir(recoveryRoot);
const jobId = randomUUID();
const events = [];
const started = performance.now();
const result = { scope: 'diagnostic-prepareSid-equivalent-protocol-env-EOF-bound', jobId,
  executable: join(repo, 'out/native/SidecarHost.exe'), cwd: repo, owned, recoveryRoot,
  startedAt: new Date().toISOString(), deadlineMs: 60000, prepared: false, deadlineFired: false,
  stderrBytes: 0, events, formalAcceptance: false };
const child = spawn(result.executable, [], { cwd: repo, windowsHide: true, stdio: 'pipe', env: process.env });
result.pid = child.pid;
const decoder = new HostFrameDecoder();
const observe = (kind, metadata = {}) => {
  const row = { utc: new Date().toISOString(), elapsedMs: performance.now() - started, kind, ...metadata };
  events.push(row);
  try { appendFileSync(join(here, 'prepare-probe-events.jsonl'), JSON.stringify(row) + '\n'); }
  catch { result.observationWriteError = true; }
};
let closed = false;
const done = new Promise(resolveDone => {
  child.stdout.on('data', bytes => {
    try {
      for (const frame of decoder.push(bytes)) {
        const metadata = { event: frame.event, jobId: frame.jobId };
        if (typeof frame.code === 'string' && /^[A-Z_]{1,64}$/.test(frame.code)) metadata.code = frame.code;
        observe('host-event', metadata);
        if (frame.event === 'prepared' && frame.jobId === jobId) result.prepared = true;
      }
    } catch { result.decodeError = true; observe('decode-error'); child.kill('SIGKILL'); }
  });
  child.stderr.on('data', bytes => { result.stderrBytes += bytes.length; });
  child.on('error', error => { result.spawnErrorCode = error.code; observe('spawn-error', { code: error.code }); });
  child.stdin.on('error', error => { result.stdinErrorCode = error.code; observe('stdin-error', { code: error.code }); });
  child.on('close', (code, signal) => {
    try { decoder.end(); } catch { result.decodeError = true; observe('decode-end-error'); }
    closed = true; result.exitCode = code; result.signal = signal; result.processElapsedMs = performance.now() - started;
    observe('host-close', { exitCode: code, signal }); resolveDone();
  });
});
const timer = setTimeout(() => {
  if (!closed) { result.deadlineFired = true; observe('deadline'); result.killSent = child.kill('SIGKILL'); }
}, Math.max(0, 60000 - (performance.now() - started)));
observe('prepare-frame-and-EOF');
child.stdin.end(hostFrame({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: repo, recoveryRoot }));
await done; clearTimeout(timer);
await writeFile(join(here, 'prepare-probe-before-recovery.json'), JSON.stringify(result, null, 2) + '\n');
try {
  const ownedTarget = await realpath(owned);
  if (ownedTarget !== resolve(owned) || dirname(ownedTarget) !== parent || (await lstat(owned)).isSymbolicLink()
      || (await lstat(recoveryRoot)).isSymbolicLink() || dirname(await realpath(recoveryRoot)) !== ownedTarget) throw Error('owned recovery containment/reparse mismatch');
  result.journalsBeforeRecovery = (await readdir(recoveryRoot)).filter(name => name.endsWith('.sidecar.json'));
  if (result.journalsBeforeRecovery.length > 1 || result.journalsBeforeRecovery.some(name => name !== `${jobId}.sidecar.json`)) throw Error('foreign journal in own recovery root');
  result.journalSha256BeforeRecovery = await Promise.all(result.journalsBeforeRecovery.map(async name => ({
    name, sha256: createHash('sha256').update(await readFile(join(recoveryRoot, name))).digest('hex'),
  })));
  result.recoveredJobs = recoverCaseEngineTestJobs(repo, recoveryRoot);
  result.journalsAfterRecovery = (await readdir(recoveryRoot)).filter(name => name.endsWith('.sidecar.json'));
  if (result.recoveredJobs !== result.journalsBeforeRecovery.length || result.journalsAfterRecovery.length) throw Error('owned recovery mismatch');
  const target = await realpath(owned);
  if (dirname(target) !== parent || target !== resolve(owned) || !(await lstat(target)).isDirectory()
      || (await lstat(target)).isSymbolicLink()) throw Error('owned cleanup containment mismatch');
  const entries = await readdir(target, { withFileTypes: true });
  if (entries.length !== 1 || entries[0].name !== 'recovery' || !entries[0].isDirectory()
      || entries[0].isSymbolicLink() || (await lstat(recoveryRoot)).isSymbolicLink()
      || dirname(await realpath(recoveryRoot)) !== target || (await readdir(recoveryRoot)).length !== 0) throw Error('owned cleanup shape/reparse mismatch');
  await rm(target, { recursive: true, force: true }); result.ownedRemoved = true;
} catch (error) { result.recoveryFailure = String(error.stack ?? error); }
result.endedAt = new Date().toISOString();
result.passed = result.prepared && !result.deadlineFired && result.exitCode === 0 && result.signal === null
  && result.stderrBytes === 0 && !result.decodeError && !result.spawnErrorCode && !result.stdinErrorCode && !result.observationWriteError
  && result.ownedRemoved === true;
await writeFile(join(here, 'prepare-probe-result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ scope: result.scope, prepared: result.prepared, deadlineFired: result.deadlineFired,
  processElapsedMs: result.processElapsedMs, recoveredJobs: result.recoveredJobs, ownedRemoved: result.ownedRemoved, passed: result.passed }));
process.exitCode = result.passed ? 0 : 1;
