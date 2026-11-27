import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const DEFAULT_ROOT = resolve(import.meta.dirname, '../../..');
const INSTALL_ROOT = resolve(process.env.WB08_C04_INSTALL_ROOT || DEFAULT_ROOT);
const GEN_ID = process.env.WB08_C04_GEN_ID || 'c04-candidate10-20261127-prep';
const GEN_DIR = resolve(process.env.WB08_C04_GEN_DIR || join(DEFAULT_ROOT, 'artifacts/WB-08', GEN_ID));
const AUTH_PATH = resolve(process.env.WB08_C04_AUTH_PATH || join(GEN_DIR, 'g-authorization.json'));
const ONCE_PATH = resolve(process.env.WB08_C04_ONCE_PATH || join(GEN_DIR, 'g.once.json'));
const EXEC_DIR = resolve(process.env.WB08_C04_EXEC_DIR || join(GEN_DIR, 'execution'));
const INPUTS_ROOT = resolve(process.env.WB08_C04_INPUTS_ROOT || DEFAULT_ROOT);
const READINESS_PATH = resolve(process.env.WB08_C04_READINESS_PATH || join(DEFAULT_ROOT, 'contracts/acceptance/wb08-candidate10-wp06-readiness.json'));
const WORK_PARENT = process.env.WB08_C04_WORK_PARENT ? resolve(process.env.WB08_C04_WORK_PARENT) : tmpdir();

const READINESS = JSON.parse(readFileSync(READINESS_PATH, 'utf8'));
const auth = JSON.parse(readFileSync(AUTH_PATH, 'utf8'));
assert.equal(auth.gAllowed, true, 'G_NOT_AUTHORIZED');
assert.equal(auth.fullAllowed, false, 'FULL_MUST_REMAIN_CLOSED');
assert.equal(auth.candidate.zipSha256, READINESS.candidate.zipSha256, 'CANDIDATE_MISMATCH');

// Enforce strict single-run once-lock
writeFileSync(ONCE_PATH, JSON.stringify({
  schemaVersion: 1,
  generationId: GEN_ID,
  runId: `WB08-C04-G-C10-${Date.now()}`,
  claimedAt: new Date().toISOString(),
  installRoot: INSTALL_ROOT,
  starts: { init: 1, g: 1, full: 0 },
}, null, 2) + '\n', { flag: 'wx' });

mkdirSync(EXEC_DIR, { recursive: true });

const events = [];
let seq = 0;
function emit(kind, data) {
  events.push({ seq: ++seq, kind, monotonicNs: process.hrtime.bigint().toString(), utc: new Date().toISOString(), ...data });
}

function fileIdentity(filePath) {
  const broker = join(INSTALL_ROOT, 'out', 'native', 'PathBroker.exe');
  const id = randomUUID();
  const req = `${JSON.stringify({ id, op: 'inspect', path: filePath })}\n`;
  const res = spawnSync(broker, [], { input: req, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  assert.equal(res.status, 0, `PathBroker inspect failed for ${filePath}: ${res.stderr}`);
  const line = (res.stdout || '').trim().split(/\r?\n/)[0];
  assert.ok(line, `PathBroker returned empty stdout for ${filePath}`);
  const msg = JSON.parse(line);
  assert.equal(msg.id, id, 'PathBroker reply id mismatch');
  assert.equal(msg.ok, true, `PathBroker inspect not ok: ${JSON.stringify(msg)}`);
  return msg.result.identity;
}

function countAppContainerAces(targetPath) {
  const ps = `$acl = Get-Acl -LiteralPath '${targetPath.replaceAll("'", "''")}'; @($acl.Access | Where-Object { $_.IdentityReference.Value -match '^S-1-15-2-' }).Count`;
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, PSModulePath: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules' },
  });
  assert.equal(r.status, 0, `Get-Acl failed for ${targetPath}: ${r.stderr}`);
  const count = Number.parseInt((r.stdout || '').trim(), 10);
  assert.ok(Number.isInteger(count) && count >= 0, `Invalid ACL count for ${targetPath}: ${r.stdout}`);
  return count;
}

function grantSid(targetPath, sid, perm) {
  const r = spawnSync('icacls', [targetPath, '/grant', `*${sid}:${perm}`, '/Q'], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `icacls grant failed: ${r.stdout} ${r.stderr}`);
}

function revokeSid(targetPath, sid) {
  spawnSync('icacls', [targetPath, '/remove', `*${sid}`, '/Q'], { encoding: 'utf8', windowsHide: true });
}

function runNativeJob({ role, exePath, recoveryRoot, method, params, timeoutMs, cleanupTimeoutMs, isMineru, grantInput, grantOutDir, workingDirectory, onPrepared, jobId: fixedJobId, caseId: fixedCaseId }) {
  return new Promise((resolveJob) => {
    const jobId = fixedJobId || randomUUID();
    const requestId = randomUUID();
    const caseId = fixedCaseId || randomUUID();
    const t0 = process.hrtime.bigint();
    let tPrepareDispatched = null, tPrepared = null, tStarted = null, tResult = null, tExited = null, tCleaned = null;
    let sid = null, pid = null, terminalResult = null, terminalError = null, cleanupSent = false;
    const frames = [];

    const child = spawn(exePath, [], { cwd: INSTALL_ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buf = Buffer.alloc(0);
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });

    function send(obj) {
      const b = Buffer.from(JSON.stringify(obj), 'utf8');
      const h = Buffer.alloc(4);
      h.writeUInt32BE(b.length, 0);
      child.stdin.write(Buffer.concat([h, b]));
    }

    const outer = setTimeout(() => { try { child.kill(); } catch {} }, timeoutMs + cleanupTimeoutMs + 180000);

    child.stdout.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (buf.length < 4 + len) break;
        const msg = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
        buf = buf.subarray(4 + len);
        frames.push(msg);
        emit('frame', { role, jobId, msgType: msg.type, event: msg.event ?? msg.stage ?? null, code: msg.code ?? null });

        if (msg.type === 'host' && msg.event === 'prepared') {
          tPrepared = process.hrtime.bigint();
          sid = msg.sid;
          if (grantInput) grantSid(grantInput, sid, '(R)');
          if (grantOutDir) grantSid(grantOutDir, sid, '(OI)(CI)(M)');
          if (onPrepared) onPrepared({ jobId, sid });
          send(isMineru
            ? { protocolVersion: 1, type: 'host.run', jobId }
            : { protocolVersion: 1, type: 'host.run', jobId, workingDirectory: workingDirectory || grantOutDir });
        } else if (msg.type === 'host' && msg.event === 'started') {
          tStarted = process.hrtime.bigint();
          pid = msg.pid;
          send({ protocolVersion: 1, type: 'request', requestId, jobId, caseId, method, params, timeoutMs });
        } else if (msg.type === 'result') {
          tResult = process.hrtime.bigint();
          terminalResult = msg.result;
        } else if (msg.type === 'error') {
          tResult = process.hrtime.bigint();
          terminalError = msg.error;
        } else if (msg.type === 'host' && msg.event === 'exited' && !cleanupSent) {
          tExited = process.hrtime.bigint();
          cleanupSent = true;
          if (grantInput && sid) revokeSid(grantInput, sid);
          if (grantOutDir && sid) revokeSid(grantOutDir, sid);
          send({ protocolVersion: 1, type: 'host.cleanup', jobId });
          child.stdin.end();
        } else if (msg.type === 'host' && msg.event === 'cleaned') {
          tCleaned = process.hrtime.bigint();
        } else if (msg.type === 'host' && msg.event === 'failed') {
          child.stdin.end();
        }
      }
    });

    child.on('exit', (code) => {
      clearTimeout(outer);
      const tEnd = process.hrtime.bigint();
      const ms = (a, b) => (a && b ? Number((b - a) / 1_000_000n) : null);
      resolveJob({
        role,
        jobId,
        sid,
        pid,
        exitCode: code,
        tPrepareDispatchedNs: tPrepareDispatched?.toString() ?? null,
        tPreparedNs: tPrepared?.toString() ?? null,
        tCleanedNs: tCleaned?.toString() ?? null,
        totalMs: ms(t0, tEnd),
        workMs: ms(tStarted, tResult),
        cleanupMs: ms(tExited, tCleaned),
        result: terminalResult,
        error: terminalError,
        cleanedFrame: frames.find((f) => f.type === 'host' && f.event === 'cleaned') ?? null,
        exitedFrame: frames.find((f) => f.type === 'host' && f.event === 'exited') ?? null,
        stderrTail: stderr.slice(-400),
      });
    });

    tPrepareDispatched = process.hrtime.bigint();
    emit('prepare', { role, jobId, method });
    send({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: INSTALL_ROOT, recoveryRoot });
  });
}

function runRecover(exePath, recoveryRoot) {
  return new Promise((resolveRec) => {
    const child = spawn(exePath, [], { cwd: INSTALL_ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const frames = [];
    let buf = Buffer.alloc(0);
    child.stdout.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (buf.length < 4 + len) break;
        frames.push(JSON.parse(buf.subarray(4, 4 + len).toString('utf8')));
        buf = buf.subarray(4 + len);
      }
    });
    child.on('exit', (code) => resolveRec({ exitCode: code, frames }));
    const b = Buffer.from(JSON.stringify({ protocolVersion: 1, type: 'host.recover', installRoot: INSTALL_ROOT, recoveryRoot }), 'utf8');
    const h = Buffer.alloc(4);
    h.writeUInt32BE(b.length, 0);
    child.stdin.write(Buffer.concat([h, b]));
    child.stdin.end();
  });
}

mkdirSync(WORK_PARENT, { recursive: true });
const workRoot = mkdtempSync(join(WORK_PARENT, 'wb08-c10-formal-g-'));
const recoveryRoot = join(workRoot, 'recovery');
mkdirSync(recoveryRoot, { recursive: true });

const mkRuntime = join(INSTALL_ROOT, '.runtime', 'markitdown-0.1.7');
const padRuntime = join(INSTALL_ROOT, '.runtime', 'paddleocr-cpu');
const preAcl = { markitdown: countAppContainerAces(mkRuntime), paddle: countAppContainerAces(padRuntime) };

const tRunStart = process.hrtime.bigint();
emit('run-start', { generationId: GEN_ID, engineMode: 'paddleocr-c10', installRoot: INSTALL_ROOT });

let mineruPromise = null;
try {
  let resolveMineruPrepared;
  const mineruPrepared = new Promise((r) => { resolveMineruPrepared = r; });

  // Start MineruHost (1x init) and trigger the 4 ordinary SidecarHost conversions immediately upon MineruHost prepared
  // so ordinary jobs naturally overlap with MineruHost's live [prepared, cleaned] window and contend on shared ACL lock.
  mineruPromise = runNativeJob({
    role: 'mineru-init',
    exePath: join(INSTALL_ROOT, 'out', 'native', 'MineruHost.exe'),
    recoveryRoot,
    method: 'mineru.initialize',
    params: {},
    timeoutMs: auth.limits.ocrInitializeMs,
    cleanupTimeoutMs: auth.limits.cleanupMs,
    isMineru: true,
    onPrepared: (info) => {
      emit('trigger-ordinary-on-mineru-prepared', info);
      resolveMineruPrepared(info);
    },
  });

  // Race against mineruPromise settling early in case of prepare failure
  await Promise.race([mineruPrepared, mineruPromise]);

  const ordinaryResults = [];
  for (const sample of READINESS.stagedFourFormats) {
    // Match sidecar_worker.py fail-closed case directory layout:
    //   <caseRoot>/01_原始材料/<materialUuid>/<fileUuid>.<format>
    //   <caseRoot>/02_解析中间产物/<jobId>/document.md
    const caseId = randomUUID();
    const jobId = randomUUID();
    const materialId = randomUUID();
    const fileId = randomUUID();
    const caseRoot = join(workRoot, caseId);
    const materialDir = join(caseRoot, '01_原始材料', materialId);
    const outDir = join(caseRoot, '02_解析中间产物', jobId);
    mkdirSync(materialDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    const srcCopy = join(materialDir, `${fileId}.${sample.format}`);
    const srcOriginal = process.env.WB08_C04_INPUTS_DIR
      ? join(resolve(process.env.WB08_C04_INPUTS_DIR), basename(sample.path))
      : resolve(INPUTS_ROOT, sample.path);
    copyFileSync(srcOriginal, srcCopy);
    const outFile = join(outDir, 'document.md');
    const params = {
      inputPath: srcCopy,
      outputPath: outFile,
      inputIdentity: fileIdentity(srcCopy),
      outputDirectoryIdentity: fileIdentity(outDir),
      format: sample.format,
      sourceSha256: sample.sha256,
    };
    const r = await runNativeJob({
      role: `ordinary-${sample.format}`,
      exePath: join(INSTALL_ROOT, 'out', 'native', 'SidecarHost.exe'),
      recoveryRoot,
      method: 'document.convert',
      params,
      timeoutMs: auth.limits.ordinaryConvertMs,
      cleanupTimeoutMs: auth.limits.cleanupMs,
      isMineru: false,
      grantInput: srcCopy,
      grantOutDir: outDir,
      workingDirectory: outDir,
      jobId,
      caseId,
    });
    ordinaryResults.push(r);
  }

  const mineruResult = await mineruPromise;
  const sidecarRecover = await runRecover(join(INSTALL_ROOT, 'out', 'native', 'SidecarHost.exe'), recoveryRoot);
  const mineruRecover = await runRecover(join(INSTALL_ROOT, 'out', 'native', 'MineruHost.exe'), recoveryRoot);
  const postAcl = { markitdown: countAppContainerAces(mkRuntime), paddle: countAppContainerAces(padRuntime) };
  const totalWallMs = Number((process.hrtime.bigint() - tRunStart) / 1_000_000n);

  const mStart = mineruResult.tPreparedNs ? BigInt(mineruResult.tPreparedNs) : 0n;
  const mEnd = mineruResult.tCleanedNs ? BigInt(mineruResult.tCleanedNs) : 0n;
  const overlaps = ordinaryResults.map((o) => {
    const oDispatch = o.tPrepareDispatchedNs ? BigInt(o.tPrepareDispatchedNs) : 0n;
    const oPrepared = o.tPreparedNs ? BigInt(o.tPreparedNs) : 0n;
    const oEnd = o.tCleanedNs ? BigInt(o.tCleanedNs) : 0n;
    const lo = mStart > oDispatch ? mStart : oDispatch;
    const hi = mEnd < oEnd ? mEnd : oEnd;
    const overlapMs = hi > lo ? Number((hi - lo) / 1_000_000n) : 0;
    const liveLo = mStart > oPrepared ? mStart : oPrepared;
    const liveOverlapMs = hi > liveLo ? Number((hi - liveLo) / 1_000_000n) : 0;
    return { role: o.role, overlapMs, liveOverlapMs, distinctSid: Boolean(o.sid && mineruResult.sid && o.sid !== mineruResult.sid) };
  });

  const allOrdinaryPassed = ordinaryResults.every((o) => o.exitCode === 0 && o.result?.output === 'document.md'
    && o.cleanedFrame?.runtimeAclRemoved === true && o.cleanedFrame?.profileDeleted === true
    && o.workMs !== null && o.workMs <= auth.limits.ordinaryConvertMs
    && o.cleanupMs !== null && o.cleanupMs <= auth.limits.cleanupMs);
  const mineruPassed = mineruResult.exitCode === 0 && mineruResult.result?.state === 'ready'
    && mineruResult.result?.productionReady === true
    && mineruResult.cleanedFrame?.runtimeAclRemoved === true && mineruResult.cleanedFrame?.profileDeleted === true
    && mineruResult.workMs !== null && mineruResult.workMs <= auth.limits.ocrInitializeMs
    && mineruResult.cleanupMs !== null && mineruResult.cleanupMs <= auth.limits.cleanupMs;
  const hasOverlap = overlaps.some((o) => o.overlapMs > 0 && o.distinctSid);
  const cleanAfter = postAcl.markitdown === 0 && postAcl.paddle === 0
    && sidecarRecover.exitCode === 0 && sidecarRecover.frames[0]?.jobs === 0
    && mineruRecover.exitCode === 0 && mineruRecover.frames[0]?.jobs === 0;

  const status = allOrdinaryPassed && mineruPassed && hasOverlap && cleanAfter && totalWallMs <= auth.limits.outerTimeoutMs
    ? 'FORMAL_G_PASSED' : 'FORMAL_G_FAILED';

  const receipt = {
    schemaVersion: 1,
    kind: 'WB08_C04_FORMAL_G_RECEIPT',
    generationId: GEN_ID,
    installRoot: INSTALL_ROOT,
    candidate: auth.candidate,
    status,
    starts: { init: 1, g: 1, full: 0 },
    totalWallMs,
    limits: auth.limits,
    preAcl,
    postAcl,
    mineru: mineruResult,
    ordinary: ordinaryResults,
    overlaps,
    hasNaturalOverlapWithDistinctSids: hasOverlap,
    recover: { sidecar: sidecarRecover, mineru: mineruRecover },
    checks: { allOrdinaryPassed, mineruPassed, hasOverlap, cleanAfter, withinOuterTimeout: totalWallMs <= auth.limits.outerTimeoutMs },
  };

  writeFileSync(join(EXEC_DIR, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
  writeFileSync(join(EXEC_DIR, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ status, totalWallMs, checks: receipt.checks, overlaps, preAcl, postAcl }, null, 2));
  if (status !== 'FORMAL_G_PASSED') process.exit(1);
} finally {
  if (mineruPromise) {
    try { await mineruPromise; } catch {}
  }
  try { rmSync(workRoot, { recursive: true, force: true }); } catch {}
}
