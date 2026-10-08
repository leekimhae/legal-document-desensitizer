// WB-02, C3.  The native passphrase prompt, tested through its own executable.
//
// What these tests are for: `case-controller.ts` obtains the seal passphrase
// from exactly one place, and that place is a separate program.  The properties
// worth pinning are the ones a build can get wrong without any TypeScript
// changing.
//
// This file was rewritten after the dialog was measured rather than reasoned
// about.  The version it replaces asserted *only* refusals - it spawned the
// prompt, killed it, and checked that `{"ok":false,"code":"CANCELLED"}` came
// back.  That suite was green against a prompt that could never be answered:
// five separate defects (an edit control sharing the OK button's id, a
// notification code masked off, `_get_osfhandle` imported from the wrong DLL, a
// `WriteFile` prototype with its arguments in the wrong slots, and a bridge that
// awaited the exit before reading fd 3) all produced, or were masked by, exactly
// the reading that was being asserted.  "It said CANCELLED" and "it can only say
// CANCELLED" are the same sentence to a test that never answers.
//
// So the answering path is driven for real.  `tools/acceptance/answer-secret-prompt.py`
// reaches user32 through `ctypes` and presses the dialog's buttons the way a
// person does; a test process cannot type into the window, and a synthetic click
// injected through the bridge would skip the whole collection chain whose
// correctness is the point.
//
// Three readings are taken from the prompt itself - its stdout, its fd-3 frame
// and its exit code - by spawning it directly.  One is taken through
// `nativeSecretPrompt()`, because "the bytes the bridge returns are the bytes
// the lawyer typed" is a property of the pair, and a frame whose four-byte
// header is counted instead of consumed satisfies every byte-count assertion
// while handing back a passphrase nobody typed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';

import { nativeSecretPrompt, readSecret } from '../../desktop/electron/case/secret-prompt.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const exe = join(root, 'out', 'native', 'SecretPrompt.exe');
const source = join(root, 'desktop', 'native', 'SecretPrompt.cs');
const bridge = join(root, 'desktop', 'electron', 'case', 'secret-prompt.ts');
const driver = join(root, 'tools', 'acceptance', 'answer-secret-prompt.py');
const python = join(root, '.runtime', 'python', 'python.exe');

/** Clearly not a real passphrase, and long enough that losing its first four
 *  bytes is visible.  35 bytes is also what the prompt reports for it, so the
 *  declaration on stdout and the frame on fd 3 are compared on a value neither
 *  of them rounded. */
const TYPED = 'synthetic-passphrase-not-a-real-one';
const HEAD = 4;

const windowsOnly = { skip: process.platform !== 'win32' };

test('case cancellation closes an owned live prompt and a cancelled call never opens another', windowsOnly, async () => {
  const owner = new AbortController();
  const timer = setTimeout(() => owner.abort(), 350);
  try { assert.equal(await nativeSecretPrompt({ signal: owner.signal }), null); }
  finally { clearTimeout(timer); }
  assert.equal(await nativeSecretPrompt({ signal: owner.signal }), null);
});

/** Start the answering driver.  It polls for the dialog, so it is safe to start
 *  before the prompt exists - which is required, because the prompt is what
 *  creates the window. */
function startDriver(mode, text) {
  // Eight seconds is generous for a dialog in the same session - a real answer
  // lands in well under one - and it is deliberately not longer: when the dialog
  // self-answers and vanishes, this poll is the whole cost of finding out, and a
  // twenty-second wait let the file's own timeout abort the run before the last
  // three tests had reported.  A mutant that stops the suite early produces the
  // same "no failures" reading as a mutant that is caught.
  const args = [driver, '--mode', mode, '--timeout-ms', '8000'];
  if (text !== undefined) args.push('--text', text);
  const child = spawn(python, args, { windowsHide: true });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { err += chunk; });
  const done = new Promise((accept) => child.on('close', (code) => accept({ code, out, err })));
  return { done };
}

/** Spawn the prompt directly, with fd 3 open, answered by the driver.
 *
 *  Spawned here rather than through the bridge because three of the readings
 *  wanted are the prompt's own: what it wrote on stdout, what it wrote on fd 3,
 *  and which exit code it chose. */
async function runPrompt(mode, text) {
  const driverRun = startDriver(mode, text);
  const prompt = await new Promise((accept) => {
    const child = spawn(exe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
    const chunks = [];
    (child.stdio[3]).on('data', (chunk) => chunks.push(chunk));
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { err += chunk; });
    // `close` fires once every pipe is finished, so the frame is complete here
    // and does not need its own settling wait.
    child.on('close', (code) => accept({ code, out, err, frame: Buffer.concat(chunks) }));
  });
  const report = await driverRun.done;
  return { ...prompt, report };
}

/** Spawn the prompt with nobody answering it and report whether it was still
 *  waiting after `ms`.
 *
 *  This is the reading that separates a prompt which waits from one that answers
 *  itself, and it is the whole reason the old suite could not see the defect: an
 *  unfixed prompt emitted `CANCELLED` in the milliseconds after `SetFocus`, and
 *  a correctly cancelled prompt emits the same line.  Silence - no exit, no
 *  stdout - is what only a waiting prompt produces. */
async function observeUnanswered(ms) {
  const child = spawn(exe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { err += chunk; });
  let closed = false;
  let acceptClose;
  const closeEvent = new Promise((accept) => { acceptClose = accept; });
  child.on('close', (code) => { closed = true; acceptClose(code); });
  await new Promise((accept) => setTimeout(accept, ms));
  const observation = { exitedDuring: closed, out, err };
  if (!closed) { child.kill(); await closeEvent; }
  return observation;
}

/** The prompt's stdout is one JSON line and nothing else, on every path.  A
 *  second line makes the bridge's strict schema reject the whole reply, which is
 *  how a clean cancellation would arrive as "the prompt said something
 *  unparseable". */
function onlyLine(out) {
  const lines = out.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 1, `expected exactly one reply line, saw ${JSON.stringify(out)}`);
  return JSON.parse(lines[0]);
}

test('the native prompt is built and the bridge names it', windowsOnly, () => {
  assert.ok(existsSync(exe), `the prompt is not built: ${exe}`);
  assert.ok(existsSync(python), `the answering driver's interpreter is missing: ${python}`);
  const text = readFileSync(bridge, 'utf8');
  assert.match(text, /SecretPrompt\.exe/, 'the bridge does not resolve the prompt by name');
  // No caller-supplied executable: the path is composed from this module's own
  // location, so a compromised caller cannot point the prompt elsewhere.
  assert.doesNotMatch(text, /spawn\(\s*(process\.env|argv|input)/,
    'the prompt path comes from a caller-supplied value');
});

test('an unanswered prompt keeps waiting instead of answering itself', windowsOnly, async () => {
  const observation = await observeUnanswered(4000);
  assert.equal(observation.out, '',
    `the prompt spoke before anyone answered it: ${JSON.stringify(observation.out)}`);
  assert.equal(observation.err, '', `the prompt wrote to stderr: ${observation.err.slice(0, 300)}`);
  assert.equal(observation.exitedDuring, false,
    'the prompt exited without an answer; a prompt that cannot be answered reports the same refusal as one that was cancelled');
});

test('an answered prompt returns the typed passphrase on fd 3 and only counts on stdout', windowsOnly, async () => {
  const run = await runPrompt('answer', TYPED);
  assert.equal(run.report.code, 0, `the driver could not press OK: ${run.report.out}${run.report.err}`);
  const driver = JSON.parse(run.report.out.trim());
  // The driver failing to find the dialog is an environment reading, not a
  // passing test: without a window there was no collection chain to measure.
  assert.equal(driver.ok, true, `the dialog was never answered: ${run.report.out}`);
  assert.equal(run.err, '', `the prompt wrote a fault to stderr: ${run.err.slice(0, 300)}`);
  assert.equal(run.code, 0, `a successful prompt must exit 0, saw ${run.code}`);

  const reply = onlyLine(run.out);
  // A `secret` field here would be a second copy of the passphrase on the one
  // stream a caller appends to a string.
  assert.deepEqual(Object.keys(reply).sort(), ['bytes', 'ok'], 'the reply grew a field');
  assert.equal(reply.ok, true);

  // The frame is what the bridge reads, and its shape is the prompt's own
  // four-byte big-endian length followed by the body.
  assert.ok(run.frame.length >= HEAD, `no frame arrived on fd 3: ${run.frame.length} bytes`);
  const declared = run.frame.readUInt32BE(0);
  assert.equal(declared, Buffer.byteLength(TYPED, 'utf8'), 'the declared length is not the typed length');
  assert.equal(run.frame.length, HEAD + declared, 'the frame carries more or fewer bytes than it declared');
  assert.equal(run.frame.subarray(HEAD).toString('utf8'), TYPED, 'the body on fd 3 is not what was typed');
  assert.equal(reply.bytes, declared, 'stdout and fd 3 disagree about the length');

  // And the passphrase is on no other stream.  This is the assertion that makes
  // "the secret never touches stdout" a measurement rather than a reading of the
  // source below.
  assert.ok(!run.out.includes(TYPED), 'the passphrase reached stdout');
});

test('the cancel button and the caption-bar close both read as a cancellation', windowsOnly, async () => {
  for (const mode of ['cancel', 'close']) {
    const run = await runPrompt(mode, undefined);
    assert.equal(run.report.code, 0, `the driver could not reach the dialog in ${mode} mode: ${run.report.out}${run.report.err}`);
    assert.equal(JSON.parse(run.report.out.trim()).ok, true, `the dialog was never ${mode}d: ${run.report.out}`);
    assert.equal(run.err, '', `${mode}: a refusal must not also write to stderr`);
    // Exit 3 rather than 2, so the two refusals stay apart in a log that kept
    // only the code.
    assert.equal(run.code, 3, `${mode} must exit 3, saw ${run.code}`);
    const reply = onlyLine(run.out);
    assert.deepEqual(Object.keys(reply).sort(), ['code', 'ok'], `${mode}: the refusal grew a field`);
    assert.equal(reply.ok, false);
    assert.equal(reply.code, 'CANCELLED', `${mode} must read as CANCELLED`);
    // A refusal writes no secret: a frame here would be an empty passphrase
    // travelling as if it were one.
    assert.equal(run.frame.length, 0, `${mode} wrote ${run.frame.length} bytes on the secret channel`);
  }
});

test('the bridge returns the typed bytes, and turns a cancellation into null', windowsOnly, async () => {
  // Answer first: `null` is also what a bridge that never read fd 3 returns, so
  // the two outcomes have to be distinguished on the same code path.
  const driverRun = startDriver('answer', TYPED);
  const secret = await nativeSecretPrompt();
  assert.ok(secret, 'an answered prompt returned no passphrase through the bridge');
  assert.ok(Buffer.isBuffer(secret), 'the passphrase must arrive as bytes a caller can wipe');
  assert.equal(secret.length, Buffer.byteLength(TYPED, 'utf8'));
  // Byte-for-byte.  Counting `bytes` from the reply instead of consuming the
  // frame's header returns the header in place of the first four characters -
  // and the length check passes, because the header is part of what arrived.
  assert.equal(secret.toString('utf8'), TYPED, 'the bridge returned a value the lawyer did not type');
  secret.fill(0);
  const driver = JSON.parse((await driverRun.done).out.trim());
  assert.equal(driver.ok, true, `the dialog was never answered: ${JSON.stringify(driver)}`);

  // Cancelling is a changed mind, not a broken build: `null`, and not a throw.
  const cancelRun = startDriver('cancel', undefined);
  assert.equal(await nativeSecretPrompt(), null, 'a cancelled prompt must return null');
  const cancelDriver = JSON.parse((await cancelRun.done).out.trim());
  assert.equal(cancelDriver.ok, true, `the dialog was never cancelled: ${JSON.stringify(cancelDriver)}`);
});

test('the frame reader refuses a truncated or over-long frame', () => {
  const frame = (body) => {
    const head = Buffer.alloc(HEAD);
    head.writeUInt32BE(body.length, 0);
    return Buffer.concat([head, body]);
  };
  const read = (bytes) => readSecret(Readable.from([bytes]), HEAD + 4096);

  // The happy path, spelled with the header included: what comes back is the
  // body, not the frame.
  const body = Buffer.from(TYPED, 'utf8');
  return Promise.all([
    read(frame(body)).then((value) => assert.equal(value.toString('utf8'), TYPED)),
    // Fewer bytes than the header declares: a partial read treated as the whole
    // passphrase would seal the case under a key nobody can reproduce.
    assert.rejects(read(frame(body).subarray(0, HEAD + 5)), /SECRET_CHANNEL_TRUNCATED/),
    // Fewer bytes than the header itself.
    assert.rejects(read(Buffer.from([0, 0])), /SECRET_CHANNEL_TRUNCATED/),
    // A header that overstates the body is the same refusal: the two are written
    // by one code path and a mismatch means one of them is not what it says.
    (() => {
      const lying = Buffer.concat([Buffer.from([0, 0, 0, 9]), Buffer.from(TYPED, 'utf8')]);
      return assert.rejects(read(lying), /SECRET_CHANNEL_TRUNCATED/);
    })(),
    // And a prompt that never stops talking cannot grow this process's heap.
    assert.rejects(read(Buffer.alloc(HEAD + 4097)), /SECRET_CHANNEL_OVERRUN/),
  ]);
});

test('the source keeps the passphrase off stdout and pins the measured defects shut', () => {
  const text = readFileSync(source, 'utf8');
  // The secret goes to fd 3 by name; a `Console.Out.Write` of it would put it on
  // the stream the caller appends to a string.
  assert.match(text, /_get_osfhandle\(3\)/, 'the secret channel is no longer fd 3');
  assert.doesNotMatch(text, /Console\.Out\.Write\s*\(\s*answer/,
    'the passphrase is written to stdout');

  // `_get_osfhandle` is a *msvcrt* export.  Declaring it against kernel32
  // compiles and throws `EntryPointNotFoundException` at first call, which
  // reached the lawyer as a CLR exception number.
  const osfHandles = [...text.matchAll(/\[DllImport\("([^"]+)"[^\]]*\)\]\s*static extern IntPtr _get_osfhandle/g)];
  assert.equal(osfHandles.length, 1, '_get_osfhandle must be declared exactly once');
  assert.equal(osfHandles[0][1].toLowerCase(), 'msvcrt.dll',
    `_get_osfhandle is imported from ${osfHandles[0][1]}, not msvcrt`);

  // `GetModuleHandleW` is a kernel32 export, and the same mistake was made
  // there.  The attribute is matched with a non-greedy body rather than `[^)]*`
  // because named arguments contain their own parentheses.
  const handleImports = [...text.matchAll(/\[DllImport\("([^"]+)"[^\]]*\)\]\s*static extern IntPtr GetModuleHandleW/g)];
  assert.equal(handleImports.length, 1, 'GetModuleHandleW must be declared exactly once');
  assert.equal(handleImports[0][1].toLowerCase(), 'kernel32.dll',
    `GetModuleHandleW is imported from ${handleImports[0][1]}, not kernel32`);

  // `WriteFile`'s fourth parameter is the count and its fifth is the out
  // pointer.  The first version had them the other way round, so the first write
  // to fd 3 was an access violation: the declaration, not the call, was wrong.
  const writeFile = text.match(/static extern bool WriteFile\(([^)]*)\)/);
  assert.ok(writeFile, 'WriteFile is no longer declared');
  assert.match(writeFile[1], /int\s+count\s*,\s*out int\s+\w+/,
    `WriteFile takes its count and its out pointer in the wrong slots: (${writeFile[1]})`);

  // The edit control must not share the OK button's id, *and* the notification
  // code must be checked.  Either one alone leaves the same shape reachable:
  // `SetFocus` on the field reports `EN_SETFOCUS` (`wParam` 0x00010001), which a
  // masked read takes for a click on control 1.
  const ids = text.match(/const int IDOK = (\d+), IDCANCEL = (\d+), IdField = (\d+);/);
  assert.ok(ids, 'the control ids are no longer declared together');
  assert.notEqual(ids[3], ids[1], 'the passphrase field was given the OK button\'s id');
  assert.match(text, /wParam\.ToInt32\(\) & 0xFFFF/, 'the control id is no longer masked out of wParam');
  assert.match(text, />> 16\) & 0xFFFF\) != 0\)\s*break/,
    'the notification code in wParam\'s high word is not checked, so every EN_* reads as a click');

  // The refusal has to be reportable once: two reports on stdout is two lines.
  assert.match(text, /if \(reported\) return/, 'Fail is not idempotent, so a late fault doubles the reply');
  // And a start-up fault has to leave through the pinned refusal.
  const main = text.slice(text.indexOf('public static int Main(string[] args)'), text.indexOf('static int Run()'));
  assert.match(main, /try\s*\{[\s\S]*return Run\(\);\s*\}\s*catch \(Exception\)\s*\{\s*return Fail\("PROMPT_UNAVAILABLE"\);/,
    'Main does not convert an unhandled fault into PROMPT_UNAVAILABLE');

  // The bridge reads the body of the frame rather than counting the whole frame.
  // Stated here as well as measured above, because the measurement needs a
  // dialog and this one does not.
  const bridgeText = readFileSync(bridge, 'utf8');
  assert.match(bridgeText, /readUInt32BE\(0\)/, 'the bridge does not read the frame\'s declared length');
  assert.match(bridgeText, /body\.subarray\(HEAD\)|body\.subarray\(4\)/,
    'the bridge counts the header instead of stripping it');
  // And the reader is attached before the exit is awaited.  A pipe still holding
  // an unread frame cannot end, and `close` is only reported once every pipe is
  // done, so reading after the exit is waiting for a read that never starts: the
  // success path hangs until its watchdog, and only the success path - the
  // refusals never write a frame, which is why this order looks harmless.
  const reader = bridgeText.indexOf('const frame = readSecret(');
  const awaiting = bridgeText.indexOf('await exit');
  assert.ok(reader !== -1 && awaiting !== -1, 'the bridge no longer reads fd 3 or awaits the exit');
  assert.ok(reader < awaiting, 'the frame is read only after the prompt has exited, so a success deadlocks');
});
