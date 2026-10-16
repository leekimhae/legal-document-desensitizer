import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const exe = resolve(root, 'out/native/SecretPrompt.exe');
const python = resolve(root, '.runtime/python/python.exe');
const expectedSha256 = '6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb';
const sha256 = async () => createHash('sha256').update(await readFile(exe)).digest('hex');
const beforeSha256 = await sha256();
if (beforeSha256 !== expectedSha256) throw Error('EXACT_BASELINE_BINARY_REQUIRED');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function trial(windowsHide) {
  const child = spawn(exe, [], { windowsHide, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  let stdout = '', stderrBytes = 0, secretChannelBytes = 0, closed = false;
  const errors = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderrBytes += chunk.length; });
  child.stdio[3].on('data', chunk => { secretChannelBytes += chunk.length; chunk.fill(0); });
  child.on('error', error => errors.push(error.code ?? error.name));
  const completion = new Promise(resolve => child.once('close', (code, signal) => {
    closed = true; resolve({ code, signal });
  }));
  let observer = null, observerExit = null, forcedOwnedChildKill = false;
  try {
    const helper = spawn(python, [resolve(here, 'observe-owned-prompt.py'), '--pid', String(child.pid),
      ...(windowsHide ? ['--second-show'] : [])], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let helperOut = '', helperErrorBytes = 0;
    helper.stdout.setEncoding('utf8');
    helper.stdout.on('data', chunk => { helperOut += chunk; });
    helper.stderr.on('data', chunk => { helperErrorBytes += chunk.length; });
    const helperDone = new Promise(resolve => {
      helper.once('error', error => { errors.push(`OBSERVER_${error.code ?? error.name}`); resolve(null); });
      helper.once('close', code => resolve(code));
    });
    const helperDeadline = await Promise.race([helperDone.then(code => ({ code })), delay(8000).then(() => null)]);
    if (!helperDeadline) {
      helper.kill(); await helperDone; errors.push('OBSERVER_DEADLINE');
    } else observerExit = helperDeadline.code;
    if (helperErrorBytes) errors.push('OBSERVER_STDERR');
    if (helperOut.trim()) observer = JSON.parse(helperOut.trim());
    await Promise.race([completion, delay(2500)]);
  } finally {
    if (!closed) { forcedOwnedChildKill = true; child.kill(); }
  }
  const exit = await Promise.race([completion, delay(3000).then(() => null)]);
  let ownedPidStillPresent = false;
  if (child.pid) {
    try { process.kill(child.pid, 0); ownedPidStillPresent = true; }
    catch (error) { if (error.code !== 'ESRCH') errors.push(`PID_CHECK_${error.code ?? error.name}`); }
  }
  let reply = null;
  try { const parsed = JSON.parse(stdout.trim()); reply = { ok: parsed.ok, code: parsed.code }; }
  catch { errors.push('NO_VALID_CANCELLATION_REPLY'); }
  return { windowsHide, ownedPid: child.pid, observerExit, observer, exit, reply,
    stderrBytes, secretChannelBytes, forcedOwnedChildKill, ownedPidStillPresent, errors };
}

const trials = [];
trials.push(await trial(true));
trials.push(await trial(false));
const afterSha256 = await sha256();
const cleanupPassed = trials.every(t => t.exit && !t.ownedPidStillPresent && !t.forcedOwnedChildKill);
const observationPassed = trials.every(t => t.errors.length === 0 && t.observerExit === 0 &&
  t.observer?.windows.length === 1 && t.exit?.code === 3 && t.reply?.ok === false &&
  t.reply?.code === 'CANCELLED' && t.secretChannelBytes === 0 && t.stderrBytes === 0 &&
  t.observer.windows[0].closePosted);
const hidden = trials[0].observer?.windows[0], visible = trials[1].observer?.windows[0];
const visibilityContrastObserved = !!hidden && !!visible && hidden.visibleBefore === false && visible.visibleBefore === true;
const hypothesisSupported = !!hidden && !!visible && hidden.visibleBefore === false &&
  hidden.visibleAfterSecondShow === true && visible.visibleBefore === true;
const report = { schemaVersion: 1, task: 'WB-08 isolated prompt visibility diagnostic',
  recordedAt: new Date().toISOString(), executable: exe, expectedSha256, beforeSha256, afterSha256,
  sourceOrBinaryModified: false, secretInputPerformed: false, caseDataAccessed: false,
  screenshotCaptured: false, trials, cleanupPassed, observationPassed, visibilityContrastObserved, hypothesisSupported,
  hypothesisDefinition: 'The original strict check requires hidden startup, successful external second ShowWindow intervention, and visible non-hidden startup.',
  interventionLimitation: 'The observer itself is spawned with windowsHide:true. Its first external ShowWindow call cannot establish what a second ShowWindow call from inside the target process would do.',
  scope: 'Developer host only. Does not prove the target T process phase or target root cause.',
  primaryDocumentation: 'https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-showwindow' };
await writeFile(resolve(here, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ cleanupPassed, observationPassed, hypothesisSupported,
  windows: trials.map(t => ({ windowsHide: t.windowsHide, windows: t.observer?.windows, exit: t.exit,
    forcedOwnedChildKill: t.forcedOwnedChildKill, ownedPidStillPresent: t.ownedPidStillPresent, errors: t.errors })),
  result: resolve(here, 'result.json') }));
if (!cleanupPassed || !observationPassed || beforeSha256 !== afterSha256) process.exitCode = 1;
