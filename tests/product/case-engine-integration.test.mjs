// The case channel's real Main-to-engine call.
//
// What this file is for: `case-controller.ts` decides *what* goes in an engine
// frame; every other test of it stops at the frame.  This one spawns
// `out/native/SidecarHost.exe` - the real one - drives the same control sequence
// the supervisor drives, and reads the worker's answer off the process's own
// stdout.
//
// The transport is exercised as a conversation, because that is what it is: the
// host refuses a job request before it has been prepared (`HOST_STATE`) and
// refuses one after the worker has gone.  A test that sent a request frame alone
// would be measuring the protocol's guard rail, not the engine.
//
// Two claims that only a run can support, and that are the reason the file
// exists:
//
//   1. `sensitive.vault-seal` behaves differently when the secret arrives on the
//      host's secret channel than when it does not.  The passphrase is never a
//      frame field, so a seal that succeeded without the secret frame would mean
//      the worker derived a key from nothing.
//   2. The passphrase does not appear in anything the host writes.  It is
//      checked against the host's entire stdout, its stderr, and the file the
//      seal wrote - not against a summary of them.
//
// No mock and no stub: the host is the delivered executable, and a missing
// executable is a skip, not a pass.
//
// The run happens inside an AppContainer, so the case root has to be granted to
// the container's own SID before the job starts.  That grant is applied here with
// `icacls` because this test drives the host directly rather than through Main -
// and it is deliberately *wider* than anything the product applies: the app's
// `PathGrantService` grants a `read` template (`Read | Synchronize`, inheriting)
// for inputs and an `output` template (that plus `Write | Delete`) for one job
// directory, never `(OI)(CI)(M)` over a whole tree.  So this file is a transport
// and protocol test resting on a controlled fixture, and it does **not** check the
// production authorisation chain: with the fixture already providing the access,
// it cannot tell whether the product owes its own.  That question is
// `case-controller-chain.test.mjs`'s, and it is asked there with no grant at all.

import test, { after } from 'node:test';
import { recoverCaseEngineTestJobs } from './fixtures/case-engine-recovery.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { rmdir } from 'node:fs/promises';
import { createOwnedTestRoot } from '../../tools/regression/owned-test-temp.mjs';
import { join, resolve } from 'node:path';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { ENVELOPE_PRODUCT_NAME } from '../../desktop/electron/case/engine-session.ts';

const root = resolve('.');
const exe = resolve('out/native/SidecarHost.exe');
/** The host pins its recovery targets under a root of its own; keeping it out of
 *  the case root matters here, because the case root is exactly what the module
 *  grant covers and a recovery path inside it would be covered too. */
// Give this invocation its own journal directory: a filtered or concurrent run
// must never recover another invocation's still-active jobs.
const recoveryRoot = join(root, '.runtime', 'case-engine-recovery', randomUUID());
const ownedFixtures = [];
const skip = existsSync(exe) ? false : 'out/native/SidecarHost.exe has not been built';
after(async () => {
  if (!skip) console.log(`case-engine recovery: ${recoverCaseEngineTestJobs(root, recoveryRoot)} test jobs reclaimed`);
  for (const owned of ownedFixtures) await owned.remove({ recursive: true });
  if (existsSync(recoveryRoot)) await rmdir(recoveryRoot);
}, { timeout: 1_800_000 });

// A distinctive ASCII sentence: a match in any output is unambiguous, which a
// short or common string would not give.
const PASSPHRASE = 'correct horse battery staple';
const POLICY = { policyVersion: 'sensitive-policy-v2', enabled: ['phone', 'name'] };
const DOCUMENT = '甲与乙通话，号码 13800138000。';

const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

function framed(value, head = Buffer.alloc(4)) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

/** The length-prefix a raw (non-JSON) frame carries.  Kept apart from `framed`
 *  because `framed` serialises its argument: passing it a Buffer would put
 *  `{"type":"Buffer","data":[...]}` on the wire, the host would not recognise the
 *  secret label, and the resulting `HOST_PROTOCOL` would look like a host defect
 *  when the fixture was the thing that mangled it.  A secret frame is bytes whose
 *  first four happen to spell `SEN1`, so it is framed as bytes. */
function framedBytes(body) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

/** `SEN1` + 8 salt bytes + 4-byte big-endian length + body, itself framed.
 *
 *  Spelled out here rather than imported so the test states the wire format the
 *  host is being held to, instead of trusting the host's own reading of it. */
function secretFrame(secret) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(secret.length);
  const body = Buffer.concat([Buffer.from('SEN1', 'ascii'), Buffer.alloc(8, 0x01), length, secret]);
  return framedBytes(body);
}

/** The identity spelling `ValidateCaseParams` requires: `volumeSerial:fileIndex`.
 *
 *  Taken from `NativePathBroker.inspect` rather than composed here, because the
 *  worker re-checks the identity before opening the root and the value has to be
 *  the one the worker will compute.  A value composed from `stat` has the right
 *  shape and does not agree with it, so the frame would be refused at the identity
 *  check and this test would report a transport failure where the real fault was
 *  its own fixture. */
async function nativeIdentity(path) {
  const broker = new NativePathBroker();
  try { return (await broker.inspect(path)).identity; } finally { await broker.close(); }
}

/** Drive one complete host conversation and return every frame it emitted.
 *
 *  The control sequence is the supervisor's: `prepare` -> (grant) -> `run` ->
 *  `request` -> terminal frame -> `cleanup`.  Ending the input stream instead
 *  would leave the job tree unreclaimed, and a job whose tree was not reclaimed
 *  has not finished, so the cleanup frame is part of the measurement. */
async function conversation({ caseRoot, output, method, input, secret, closeAfterRequest = false, secretBeforeStarted = false, timeoutMs = 120_000, cancelWithRequest = false, cancelAfterWorkerIsUp = false, killWorker = false }) {
  const jobId = randomUUID();
  const child = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let pending = Buffer.alloc(0);
  let stderr = '';
  let closed = false;
  const events = [];
  const waiters = [];
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
  child.stdin.on('error', () => {});
  child.stdout.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4 && pending.length >= pending.readUInt32BE() + 4) {
      const length = pending.readUInt32BE();
      events.push(JSON.parse(pending.subarray(4, 4 + length).toString('utf8')));
      pending = pending.subarray(4 + length);
      for (const check of waiters.slice()) check();
    }
  });
  const done = new Promise((accept, reject) => {
    child.on('error', reject);
    child.on('close', (code) => { closed = true; for (const check of waiters.slice()) check(); accept(code); });
  });
  const send = (value, head) => child.stdin.write(framed(value, head));
  const wait = (name) => new Promise((accept, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error(`timed out waiting for ${name}: ${JSON.stringify(events)}`)); }, timeoutMs);
    const check = () => {
      const found = events.find((event) => event.event === name || event.event === 'failed');
      if (!found && !closed) return;
      clearTimeout(timer);
      waiters.splice(waiters.indexOf(check), 1);
      if (found?.event === name) accept(found);
      // A rejected wait has to end the host as well: after a `failed` event the
      // host keeps reading its own stdin, so a fixture that only threw would
      // leave an orphan holding the job's handles and `node --test` would sit
      // there waiting for a child nobody is driving.
      else { child.kill(); reject(Error(`expected ${name}, saw ${JSON.stringify(events)}`)); }
    };
    waiters.push(check); check();
  });
  // The same waiter, for a frame the host does not name: the worker's own
  // progress frame is the only signal that its reader thread is up, and that is
  // the sync point the boundary cases below need.  A test that guessed with a
  // sleep would be measuring the machine instead.
  const waitFor = (predicate, label) => new Promise((accept, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error(`timed out waiting for ${label}: ${JSON.stringify(events)}`)); }, timeoutMs);
    const check = () => {
      const found = events.find(predicate);
      const failed = events.find((event) => event.event === 'failed');
      if (!found && !failed && !closed) return;
      clearTimeout(timer);
      waiters.splice(waiters.indexOf(check), 1);
      if (found) accept(found); else reject(Error(`expected ${label}, saw ${JSON.stringify(events)}`));
    };
    waiters.push(check); check();
  });

  // The recovery root has to exist and be outside the case root: the host pins it
  // before the job starts, and a path inside the case would be covered by the
  // module grant the test is trying to exercise.
  mkdirSync(recoveryRoot, { recursive: true });
  send({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: root, recoveryRoot });
  const prepared = await wait('prepared');
  // The container is allowed its own working directory and nothing else; the
  // case root is granted to its exact SID, which is the grant the app's path
  // service applies before every job.
  const sid = prepared.sid;
  await grant(caseRoot, sid);
  const identity = { input: await nativeIdentity(caseRoot), output: await nativeIdentity(output) };
  // A secret delivered before the worker process exists is refused by name
  // rather than queued: the host's `DeliverSecret` opens with
  // `if(!Prepared||!Started||Exited||Failed)Fail("HOST_STATE")`, because the queue
  // a secret is written into is created together with that process.  The product
  // therefore has to deliver the secret between `host.run` and the request frame,
  // and this fixture can produce the other order on purpose, so that the window is
  // a checkable claim rather than a comment.
  if (secret && secretBeforeStarted) {
    child.stdin.write(secretFrame(secret));
    const failure = await wait('failed');
    const code = await done;
    await revoke(caseRoot, sid);
    return { events, stderr, code, leftover: pending.length, failure };
  }
  send({ protocolVersion: 1, type: 'host.run', jobId, workingDirectory: output });
  const started = await wait('started');
  if (secret) child.stdin.write(secretFrame(secret));
  const requestId = randomUUID();
  send({
    protocolVersion: 1, type: 'request', requestId, jobId, caseId: jobId, method,
    params: {
      inputPath: caseRoot, outputPath: output, inputIdentity: identity.input,
      outputDirectoryIdentity: identity.output, format: 'txt',
      sourceSha256: sha256(JSON.stringify(input)), input,
    },
    timeoutMs: 60_000,
  });
  // A cancel names the request it cancels: the worker refuses one whose identity
  // does not match, so the frame's identity is built from the request's own
  // values rather than composed again.
  const cancel = { protocolVersion: 1, type: 'cancel', requestId, jobId, caseId: jobId, reason: 'CANCELLED' };
  if (cancelWithRequest) {
    // The one burst the drain exists for: a second frame is accepted by `Main`,
    // and the stream ends before the writer thread is guaranteed to have put
    // either on the wire.  For the host to answer with the worker's name, both
    // frames have to survive that ordering.
    send(cancel);
    child.stdin.end();
    const code = await done;
    await revoke(caseRoot, sid);
    return { events, stderr, code, leftover: pending.length, workerPid: started.pid };
  }
  if (cancelAfterWorkerIsUp) {
    // The worker's own progress frame is the sync point: it is emitted once its
    // control reader thread exists, so the cancel that follows cannot be lost to
    // a reader that has not started.  Without this the round would be a race
    // between the reader thread and the frame, which is what `cancelWithRequest`
    // above measures on purpose and what this case must not depend on.
    await waitFor((event) => event.type === 'progress', "the worker's first progress frame");
    send(cancel);
  }
  if (killWorker) {
    // The worker is stopped from outside the host while its stream is still
    // open.  That is "the worker exits early" as a fact rather than as a race:
    // the sync point is the same progress frame, so the process being killed is
    // known to have reached its reader loop.
    await waitFor((event) => event.type === 'progress', "the worker's first progress frame");
    spawnSync('taskkill', ['/PID', String(started.pid), '/F'], { windowsHide: true });
    await wait('exited');
    // The stream is ended by the caller *after* the worker is gone, which is the
    // ordering a drain has to survive without inventing a transport failure.
    child.stdin.end();
    const code = await done;
    await revoke(caseRoot, sid);
    return { events, stderr, code, leftover: pending.length, workerPid: started.pid };
  }
  // `take_secret` refuses immediately only when the stream has *ended* without a
  // secret; an open stream means the passphrase may still be coming, and the job
  // deadline is the right thing to report.  Ending the stream here - after the
  // request, while the worker is still waiting for a secret - is what makes "no
  // secret is coming at all" true rather than merely "none has arrived yet".
  // No cleanup frame can follow a stream this test has deliberately ended, so
  // the host's own exit is the last event observed.
  if (closeAfterRequest) {
    child.stdin.end();
    const code = await done;
    await revoke(caseRoot, sid);
    return { events, stderr, code, leftover: pending.length, workerPid: started.pid };
  }
  await wait('exited');
  send({ protocolVersion: 1, type: 'host.cleanup', jobId });
  await wait('cleaned');
  const code = await done;
  await revoke(caseRoot, sid);
  return { events, stderr, code, leftover: pending.length, workerPid: started.pid };
}

/** `icacls <path> /grant *<sid>:(OI)(CI)(M)`.  A controlled fixture for a test
 *  that drives the host itself - not the grant production applies, and not
 *  evidence about it: the product's own templates are narrower (`read` adds no
 *  `Write`/`Delete`; `output` adds them for one job directory only), and the
 *  chain that exercises them is `case-controller-chain.test.mjs`. */
function icacls(path, args) {
  return new Promise((accept, reject) => {
    const child = spawn('icacls.exe', [path, ...args], { windowsHide: true, stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? accept() : reject(Error(`icacls ${args[0]} -> ${code}`))));
  });
}
const grant = (path, sid) => icacls(path, ['/grant', `*${sid}:(OI)(CI)(M)`]);
const revoke = (path, sid) => icacls(path, ['/remove:g', `*${sid}`]);

/** A throwaway case root with one module output directory inside it.
 *
 *  The output directory sits at `<caseRoot>/02_解析中间产物/<jobId>`, which is
 *  where the grant service creates it; a test that placed it elsewhere would be
 *  measuring a layout the app never produces. */
async function caseRoot() {
  const owned = await createOwnedTestRoot('case-engine-');
  ownedFixtures.push(owned);
  const base = owned.path;
  const root = join(base, 'case');
  const output = join(root, '02_解析中间产物', randomUUID());
  mkdirSync(output, { recursive: true });
  mkdirSync(join(root, '03_实体与映射'), { recursive: true });
  mkdirSync(join(root, '.runtime/case-engine-recovery'), { recursive: true });
  return { base, root, output };
}

test('the delivered host is the artifact under test', { skip }, () => {
  assert.ok(existsSync(exe));
});

test('a scan reaches the engine and answers with a receipt', { skip }, async () => {
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.scan',
    input: { policy: POLICY, documents: [{ documentId: 'm-1', text: DOCUMENT }] }, secret: null });
  assert.equal(run.stderr, '', 'the host wrote to stderr');
  assert.equal(run.code, 0, `the host exited ${run.code}`);
  assert.equal(run.leftover, 0, 'a partial frame was left in the host output');
  const answer = run.events.find((event) => event.type === 'result');
  assert.ok(answer, `no result frame: ${JSON.stringify(run.events)}`);
  // The engine names itself, so a `result` cannot be a document-engine answer
  // that happened to parse.
  assert.equal(answer.result.engine, 'sensitive');
  assert.equal(answer.result.state, 'complete');
  assert.equal(answer.result.receipt.documents[0].findings.length > 0, true);
});

test('a secret sent before the worker exists is refused by name, not queued', { skip }, async () => {
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
    input: { records: [{ token: '【姓名1】', categoryId: 'name', values: ['甲'] }],
      envelopeSaltHex: 'ab'.repeat(16) },
    secret: Buffer.from(PASSPHRASE, 'utf8'), secretBeforeStarted: true });
  // The host's own name for it, not a transport failure: `HOST_STATE` is what the
  // worker's absence is, and a caller that delivered its secret at the wrong
  // moment has to be able to read that from the answer rather than infer it.
  assert.equal(run.failure.event, 'failed');
  assert.equal(run.failure.code, 'HOST_STATE', 'the host did not name the early secret');
  assert.equal(JSON.stringify(run.events).includes(PASSPHRASE), false,
    'the refused secret appeared in the host output');
  assert.equal(run.stderr.includes(PASSPHRASE), false, 'the refused secret appeared in stderr');
});

test('a seal reads the delivered secret, and no passphrase reaches any output', { skip }, async () => {
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
    input: { records: [{ token: '【姓名1】', categoryId: 'name', values: ['甲'] }],
      envelopeSaltHex: 'ab'.repeat(16) },
    secret: Buffer.from(PASSPHRASE, 'utf8') });
  assert.equal(run.stderr, '', 'the host wrote to stderr');
  const answer = run.events.find((event) => event.type === 'result');
  const refused = run.events.find((event) => event.type === 'error');
  // Either outcome is informative, but not the one where the secret was read as
  // absent: that name would mean the frame never arrived.  Which of the other
  // two it is depends on whether the case has a passphrase record, and this
  // fixture deliberately has none, so the refusal is the expected reading.
  assert.ok(answer || refused, `no terminal frame: ${JSON.stringify(run.events)}`);
  if (refused) {
    assert.notEqual(refused.error.code, 'SENSITIVE_VAULT_KEY_UNAVAILABLE',
      'a delivered secret was still read as absent');
  }
  // The passphrase is searched for in the host's whole stdout and its whole
  // stderr - not in a field of either.
  assert.equal(JSON.stringify(run.events).includes(PASSPHRASE), false,
    'the passphrase appeared in the host output');
  assert.equal(run.stderr.includes(PASSPHRASE), false, 'the passphrase appeared in stderr');
  // The envelope belongs on the job's own write surface, and the case's mapping
  // path belongs to Main.  This fixture has no passphrase record, so the seal is
  // refused and neither is produced - the paths are named rather than left
  // implicit so that a run which wrote the wrong one could not pass by absence.
  assert.equal(existsSync(join(casePath, '03_实体与映射', 'mapping.json')), false,
    'the engine wrote the case mapping path, which holds the container, not the envelope');
  const written = join(output, ENVELOPE_PRODUCT_NAME);
  if (answer?.result?.state === 'complete')
    assert.ok(existsSync(written), 'a completed seal left no envelope for Main to wrap');
  if (existsSync(written)) {
    assert.equal(readFileSync(written).includes(Buffer.from(PASSPHRASE, 'utf8')), false,
      'the passphrase reached the seal product');
  }
});

test('the same seal without a secret frame is refused by the key, not by the timeout', { skip }, async () => {
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
    input: { records: [], envelopeSaltHex: 'ab'.repeat(16) }, secret: null,
    closeAfterRequest: true });
  const refused = run.events.find((event) => event.type === 'error');
  assert.ok(refused, `expected a named refusal: ${JSON.stringify(run.events)}`);
  // The stream ended without a secret, so the passphrase is not coming: the
  // refusal has to name the key.  `TIMEOUT` here would mean the worker waited
  // for a deadline it could already see it would never beat - "it hung" instead
  // of "no passphrase was supplied" - and `INTERNAL_ERROR` would mean the
  // refusal was swallowed on the way out.
  assert.equal(refused.error.code, 'SENSITIVE_VAULT_KEY_UNAVAILABLE');
  assert.equal(existsSync(join(output, ENVELOPE_PRODUCT_NAME)), false, 'a refused seal still wrote a product');
});

// The queue and the end of the stream are ordered by the host, not by luck.
//
// `Main` accepts a `request` into the queue and the `Writer` thread puts it on the
// wire, while "our own input ended" is known to `Main` immediately.  If the write
// end is closed first, a frame that is still queued - or half written - makes the
// writer raise `HOST_PIPE`, and `Failure` reaps the job at once: the worker that
// was about to answer is killed and the caller reads a transport failure where a
// named refusal was ready.  The window is not hypothetical, and it is not
// permanent either: the host's own trace of the old order shows the queue still
// holding the request at the moment the stream ended (`eof queued=1`).
//
// The interleaving is arranged as tightly as the protocol allows - the request and
// the end of the stream in one burst, with a frame large enough that its write
// cannot be assumed finished - and repeated, because the two orderings differ by a
// thread hand-off rather than by an observable state.  The criterion is fixed
// before the run, and it is conjunctive: every round must answer with the engine's
// own name, no round may report a host failure, no round may end reaped, and the
// answer must be the same in every round.  A round that produced no answer at all
// is a failure of the criterion, not a missing measurement.
const ROUNDS = 8;
test('the frames already accepted reach the worker before the stream ends', { skip }, async () => {
  // The frame is made larger than any pipe buffer the OS will hand out (the
  // host's own `CreatePipe` asks for the default, and neither a 4 KiB nor a
  // 64 KiB buffer can hold this), so the write cannot complete into the kernel
  // and return: the writer thread is provably still holding the frame when the
  // stream ends.  That is what makes this a measurement of the drain rather
  // than of a queue that happened to be empty - the earlier rounds of this case
  // used a 200 000-byte body, which was already over the buffer but left the
  // reason implicit.
  const FILLER = 'x'.repeat(900_000);
  const frames = {
    method: 'sensitive.vault-seal',
    input: { records: [], envelopeSaltHex: 'ab'.repeat(16), filler: FILLER },
  };
  const body = Buffer.byteLength(JSON.stringify(frames), 'utf8');
  assert.ok(body > 512 * 1024, `the frame is too small to block a write: ${body} bytes`);
  assert.ok(body < 1024 * 1024, `the frame exceeds the protocol's own limit: ${body} bytes`);
  const answers = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const { root: casePath, output } = await caseRoot();
    // A payload big enough to keep the frame out of a single small write, and one
    // the worker has no reason to accept: the point is that it is *delivered*
    // whole, so whatever the worker says about it is its own name rather than the
    // transport's.
    const run = await conversation({ caseRoot: casePath, output, method: frames.method,
      input: frames.input, secret: null, closeAfterRequest: true });
    const refused = run.events.find((event) => event.type === 'error');
    const failed = run.events.find((event) => event.event === 'failed');
    const exited = run.events.find((event) => event.event === 'exited');
    answers.push({ round, code: refused?.error?.code ?? null, failed: failed?.code ?? null,
      exitCode: exited?.exitCode ?? null, frames: run.events.length });
  }
  assert.deepEqual(answers.filter((answer) => answer.code === null), [],
    `a round produced no engine answer: ${JSON.stringify(answers)}`);
  assert.deepEqual(answers.filter((answer) => /^HOST_/.test(answer.code ?? '')), [],
    `a transport failure replaced the worker's answer: ${JSON.stringify(answers)}`);
  assert.deepEqual(answers.filter((answer) => answer.failed !== null), [],
    `a round reported a host failure: ${JSON.stringify(answers)}`);
  assert.deepEqual(answers.filter((answer) => answer.exitCode === 125), [],
    `a round was reaped instead of exiting on its own: ${JSON.stringify(answers)}`);
  assert.deepEqual([...new Set(answers.map((answer) => answer.code))], ['SENSITIVE_VAULT_KEY_UNAVAILABLE'],
    `the rounds did not all answer by the key: ${JSON.stringify(answers)}`);
});

test('the host refuses a case request before the job is prepared', { skip }, async () => {
  // The guard rail stated as a test: a request frame on its own does not reach
  // the worker.  This is also why the other cases here drive a whole
  // conversation rather than sending one frame.  The host answers `HOST_STATE`
  // rather than `HOST_PROTOCOL`, because a request is a *valid* frame arriving
  // at a point where no job has been started - the refusal names the state, and
  // calling it a protocol error would blame the frame's shape instead.
  const child = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = Buffer.alloc(0);
  child.stdout.on('data', (chunk) => { out = Buffer.concat([out, chunk]); });
  const closed = new Promise((accept) => child.on('close', accept));
  child.stdin.end(framed({
    protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId: randomUUID(),
    caseId: randomUUID(), method: 'sensitive.scan',
    params: { inputPath: 'C:\\case', outputPath: 'C:\\case\\out', inputIdentity: '00000001:0000000000000001',
      outputDirectoryIdentity: '00000001:0000000000000002', format: 'txt',
      sourceSha256: 'a'.repeat(64), input: { policy: POLICY, documents: [] } },
    timeoutMs: 30_000,
  }));
  await closed;
  assert.deepEqual(JSON.parse(out.subarray(4, 4 + out.readUInt32BE()).toString('utf8')),
    { protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_STATE' });
});

// ---------------------------------------------------------------------------
// The drain, at its boundaries.
//
// `FinishWriting` ends the worker's input in one order: stop accepting, let the
// writer thread put out what it already holds, and only then close the stream.
// The case above measures the middle step on the normal path.  These measure
// what the new bound and the new ordering do at the edges - a cancel queued
// behind the request, a cancel the worker has to read while it is running, a
// worker that is gone before the stream ends, and what "the caller ended the
// stream" does and does not claim about cleanup.  None of them asserts that the
// host still works; each names a reading that the old order could not produce.
// ---------------------------------------------------------------------------

/** The pids the machine is running, so "the worker is gone" is a PID lookup
 *  rather than an inference from the host's own report. */
function runningPids() {
  const listed = spawnSync('tasklist', ['/NH', '/FO', 'CSV'], { encoding: 'utf8', windowsHide: true });
  return (listed.stdout ?? '').split('\n').map((line) => line.split(',')[1])
    .filter(Boolean).map((field) => field.replace(/"/g, '').trim());
}

test('a cancel queued behind the request is delivered before the stream ends', { skip }, async () => {
  // Both frames are accepted by `Main` and the stream ends in the same burst, so
  // neither is guaranteed to have reached the worker when the write end would
  // have been closed by the old order.  Five rounds: the number is declared here
  // rather than grown until a green appears, and every round is reported.
  const ROUNDS = 5;
  const rounds = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const { root: casePath, output } = await caseRoot();
    const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
      input: { records: [], envelopeSaltHex: 'ab'.repeat(16) }, secret: null, cancelWithRequest: true });
    const refused = run.events.find((event) => event.type === 'error');
    const failed = run.events.find((event) => event.event === 'failed');
    rounds.push({ round, code: refused?.error?.code ?? null, failed: failed?.code ?? null,
      stderr: run.stderr, leftover: run.leftover,
      // The frames, named rather than counted: a round that produced no worker
      // answer and a round whose answer the host refused look identical in
      // `code` alone, and the difference is which side spoke.
      frames: run.events.map((event) => event.event ?? `${event.type}:${event.error?.code ?? ''}`) });
  }
  // The cancel and the end of the stream both mean "stop", and which of the two
  // the worker sees first is genuinely unordered now that both frames arrive -
  // so either of its own names is a pass, and the transport's is not.  What is
  // being measured is that both frames survived the burst at all: a lost cancel
  // leaves `SENSITIVE_VAULT_KEY_UNAVAILABLE` indistinguishable, but a frame lost
  // to the closed write end produces `HOST_PIPE` and a reaped job instead.
  const codes = rounds.map((round) => round.code);
  assert.deepEqual(rounds.filter((round) => round.failed !== null), [],
    `a round reported a host failure: ${JSON.stringify(rounds)}`);
  assert.deepEqual(rounds.filter((round) => /^HOST_/.test(round.code ?? '')), [],
    `a transport failure replaced the worker's answer: ${JSON.stringify(rounds)}`);
  assert.deepEqual(rounds.filter((round) => round.stderr !== ''), [],
    `the host wrote to stderr: ${JSON.stringify(rounds)}`);
  for (const code of codes) {
    assert.ok(['CANCELLED', 'SENSITIVE_VAULT_KEY_UNAVAILABLE'].includes(code),
      `the worker did not answer with one of its own names: ${JSON.stringify(rounds)}`);
  }
});

test('a cancel reaches the worker while the job is still running', { skip }, async () => {
  // The sync point is the worker's first progress frame: it is emitted once the
  // control reader thread exists, so the cancel that follows is read by a thread
  // that is already running and no EOF competes with it.  The stream stays open,
  // which makes the answer the cancel's alone.
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
    input: { records: [], envelopeSaltHex: 'ab'.repeat(16) }, secret: null, cancelAfterWorkerIsUp: true });
  assert.equal(run.stderr, '', 'the host wrote to stderr');
  const refused = run.events.find((event) => event.type === 'error');
  const failed = run.events.find((event) => event.event === 'failed');
  assert.equal(failed, undefined, `the host reported a failure: ${JSON.stringify(run.events)}`);
  assert.equal(refused?.error?.code, 'CANCELLED',
    `the cancel was not the answer: ${JSON.stringify(run.events)}`);
  // Cancelled is a state the caller asked for, not a failure of the job: the
  // engine ends on its own and the host reports that end rather than reaping.
  const exited = run.events.find((event) => event.event === 'exited');
  assert.equal(exited?.treeReaped, true, `the job tree was not reclaimed: ${JSON.stringify(run.events)}`);
  assert.equal(run.code, 0, `the host exited ${run.code}`);
  assert.ok(run.events.some((event) => event.event === 'cleaned'),
    `a completed conversation did not report cleanup: ${JSON.stringify(run.events)}`);
});

test('a worker that is gone before the stream ends is the worker\'s own end', { skip }, async () => {
  // "The worker exits early" made deterministic: it is stopped from outside the
  // host after its reader loop is up, and only then does the caller end the
  // stream.  The drain therefore runs with a dead reader on the other end of the
  // pipe, which is the case that decides whether the new bound waits out a write
  // that can no longer succeed.
  const { root: casePath, output } = await caseRoot();
  const run = await conversation({ caseRoot: casePath, output, method: 'sensitive.vault-seal',
    input: { records: [], envelopeSaltHex: 'ab'.repeat(16) }, secret: null, killWorker: true });
  const failed = run.events.find((event) => event.event === 'failed');
  const exited = run.events.find((event) => event.event === 'exited');
  assert.equal(failed, undefined,
    `the host blamed the transport for a worker it watched die: ${JSON.stringify(run.events)}`);
  assert.equal(exited?.treeReaped, true, `the job tree was not reclaimed: ${JSON.stringify(run.events)}`);
  assert.notEqual(exited?.exitCode, undefined, 'the host reported no exit code for the worker');
  assert.equal(run.stderr, '', 'the host wrote to stderr');
  assert.equal(run.code, 0, `the host exited ${run.code}`);
  assert.equal(runningPids().includes(String(run.workerPid)), false,
    `the worker survived its own kill: ${run.workerPid}`);
});

test('the caller ending the stream is not a claim that cleanup happened', { skip }, async () => {
  // The stream can end without `host.cleanup`, and the host must not report a
  // cleanup it did not perform: the supervisor turns exactly that absence into
  // `ISOLATION_REQUIRED`.  The same conversation with the cleanup frame is run
  // beside it, so the reading is a difference between two runs rather than an
  // assumption about what `cleaned` means.
  const cancelled = await caseRoot();
  const closed = await conversation({ caseRoot: cancelled.root, output: cancelled.output,
    method: 'sensitive.vault-seal', input: { records: [], envelopeSaltHex: 'ab'.repeat(16) },
    secret: null, cancelWithRequest: true });
  assert.equal(closed.events.some((event) => event.event === 'cleaned'), false,
    `a stream that ended mid-job reported cleanup: ${JSON.stringify(closed.events)}`);
  assert.equal(runningPids().includes(String(closed.workerPid)), false,
    `the worker outlived the job: ${closed.workerPid}`);

  const finished = await caseRoot();
  const clean = await conversation({ caseRoot: finished.root, output: finished.output,
    method: 'sensitive.scan', input: { policy: POLICY, documents: [{ documentId: 'm-1', text: DOCUMENT }] },
    secret: null });
  assert.equal(clean.events.some((event) => event.event === 'cleaned'), true,
    `a conversation that asked for cleanup did not report it: ${JSON.stringify(clean.events)}`);
  assert.equal(runningPids().includes(String(clean.workerPid)), false,
    `the worker outlived a clean job: ${clean.workerPid}`);
});
