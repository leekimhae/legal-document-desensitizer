// WB-02, C3.  The native passphrase prompt, tested through its own executable.
//
// What these tests are for: `case-controller.ts` obtains the seal passphrase
// from exactly one place, and that place is a separate program.  The
// properties worth pinning are the ones a build can get wrong without any
// TypeScript changing:
//
//   * the executable exists and starts - a prompt that throws on start-up
//     (`EntryPointNotFoundException` from a misdeclared import, for instance)
//     used to reach the lawyer as a CLR exception number;
//   * a refusal is the pinned envelope on stdout and *only* that envelope -
//     the passphrase has its own descriptor, so no reading of stdout can ever
//     contain it;
//   * cancelling is exit code 3 and `{"ok":false,"code":"CANCELLED"}`, which is
//     the reading `nativeSecretPrompt` turns into `null` (a changed mind) and
//     not into a thrown error (a broken build).
//
// The dialog itself is not clickable from a test, so the answering path is
// covered by the shape of both sides rather than by a synthetic click: the
// prompt writes the length-prefixed frame on fd 3 and the caller insists the
// declared count matches.  What is asserted here is the boundary either side of
// that frame.
//
// Reads the built executable only; nothing here builds it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const exe = join(root, 'out', 'native', 'SecretPrompt.exe');
const source = join(root, 'desktop', 'native', 'SecretPrompt.cs');
const bridge = join(root, 'desktop', 'electron', 'case', 'secret-prompt.ts');

/** Run the prompt with fd 3 open and no answer coming, then kill it.
 *
 *  A dialog nobody answers is exactly what a test can create; what it cannot
 *  create is a click.  Closing the process is the cancellation path as the
 *  prompt sees it ("the window went away with no answer"), and the reading it
 *  must produce is the pinned one rather than a stack trace. */
function runUntilKilled() {
  return new Promise((accept) => {
    const child = spawn(exe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { err += chunk; });
    // The prompt draws a window; killing it after it has had time to reach the
    // message loop is what makes this a test of its refusal rather than of its
    // start-up speed.
    const timer = setTimeout(() => child.kill(), 4000);
    child.on('close', (code) => { clearTimeout(timer); accept({ code, out, err }); });
  });
}

test('the native prompt is built and the bridge names it', { skip: process.platform !== 'win32' }, () => {
  assert.ok(existsSync(exe), `the prompt is not built: ${exe}`);
  const text = readFileSync(bridge, 'utf8');
  assert.match(text, /SecretPrompt\.exe/, 'the bridge does not resolve the prompt by name');
  // No caller-supplied executable: the path is composed from this module's own
  // location, so a compromised caller cannot point the prompt elsewhere.
  assert.doesNotMatch(text, /spawn\(\s*(process\.env|argv|input)/,
    'the prompt path comes from a caller-supplied value');
});

test('a prompt that starts does not die with a CLR exception', { skip: process.platform !== 'win32' }, async () => {
  const run = await runUntilKilled();
  // A CLR crash exits with a large negative-cast code and prints a stack trace.
  // `EntryPointNotFoundException` from a kernel32 import declared against
  // user32 was exactly that, and it is why this assertion exists.
  assert.equal(run.err, '', `the prompt wrote a start-up fault to stderr: ${run.err.slice(0, 300)}`);
  assert.ok(run.code === 3 || run.code === 0,
    `unexpected exit code ${run.code}; stderr=${run.err.slice(0, 300)}`);
});

test('a cancelled prompt says so on stdout and nowhere else', { skip: process.platform !== 'win32' }, async () => {
  const run = await runUntilKilled();
  const lines = run.out.trim().split('\n').filter(Boolean);
  // One line, and one refusal: the caller's schema is strict, so a second
  // report would make the whole reply unparseable.
  assert.equal(lines.length, 1, `expected exactly one reply line, saw ${JSON.stringify(run.out)}`);
  const reply = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(reply).sort(), ['code', 'ok'],
    'the reply grew a field; a `secret` field here would be a second copy of the passphrase');
  assert.equal(reply.ok, false);
  assert.ok(reply.code === 'CANCELLED' || reply.code === 'PROMPT_UNAVAILABLE', reply.code);
  assert.equal(run.err, '', 'a refusal must not also write to stderr');
  if (reply.code === 'CANCELLED') assert.equal(run.code, 3, 'CANCELLED must be exit 3');
});

test('the source keeps the passphrase off stdout and never echoes it', () => {
  const text = readFileSync(source, 'utf8');
  // The secret goes to fd 3 by name; a `Console.Out.Write` of it would put it
  // on the stream the caller appends to a string.
  assert.match(text, /_get_osfhandle\(3\)/, 'the secret channel is no longer fd 3');
  assert.doesNotMatch(text, /Console\.Out\.Write\s*\(\s*answer/,
    'the passphrase is written to stdout');
  // `GetModuleHandleW` is a kernel32 export.  Declaring it against user32
  // compiles and fails at call time, which is the defect this pins shut.  The
  // attribute is matched with a non-greedy body rather than `[^)]*` because
  // named arguments contain their own parentheses.
  const handleImports = [...text.matchAll(/\[DllImport\("([^"]+)"[^\]]*\)\]\s*static extern IntPtr GetModuleHandleW/g)];
  assert.equal(handleImports.length, 1, 'GetModuleHandleW must be declared exactly once');
  assert.equal(handleImports[0][1].toLowerCase(), 'kernel32.dll',
    `GetModuleHandleW is imported from ${handleImports[0][1]}, not kernel32`);
  // The refusal has to be reportable once: two reports on stdout is two lines.
  assert.match(text, /if \(reported\) return/, 'Fail is not idempotent, so a late fault doubles the reply');
  // And a start-up fault has to leave through the pinned refusal.
  assert.match(text, /static int Main\(\)[\s\S]{0,900}catch \(Exception\)[\s\S]{0,200}PROMPT_UNAVAILABLE/,
    'Main does not convert an unhandled fault into PROMPT_UNAVAILABLE');
});
