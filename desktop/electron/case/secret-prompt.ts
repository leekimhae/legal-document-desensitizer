import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

// WB-02, C3.  The Main-side half of the native passphrase prompt.
//
// What this file is for: `case-controller.ts` refuses `vault.seal` with
// `SENSITIVE_VAULT_KEY_UNAVAILABLE` when no collector is wired, and a refusal
// that is the *only* reachable answer is not an implementation of the action.
// This is the collector production uses, so the refusal means "the lawyer
// cancelled" rather than "nobody built the prompt".
//
// The passphrase never crosses this boundary as a string.  `SecretPrompt.exe`
// writes the JSON line and the secret separately: stdout carries
// `{"ok":true,"bytes":N}` and nothing else, while the passphrase arrives as
// raw length-prefixed bytes on fd 3.  Both readings matter -
//   * a caller that logs the child's stdout cannot log the secret by accident,
//     because the secret was never on that stream;
//   * `Buffer` is what a caller can `fill(0)`, and what this module returns.
//     Returning a `string` would hand back a value JavaScript cannot wipe and
//     that the V8 heap may have copied already.

/** The reply the prompt writes on stdout.  Pinned strictly: a prompt that grew a
 *  `secret` field in a later edit would be caught here rather than quietly
 *  becoming a second, logged copy of the passphrase. */
const replySchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), bytes: z.number().int().positive().max(4096) }),
  z.strictObject({ ok: z.literal(false), code: z.enum(['CANCELLED', 'PROMPT_UNAVAILABLE']) }),
]);

/** Exit codes the prompt uses deliberately.  `CANCELLED` is 3 rather than 2 so
 *  that the two refusals stay apart in a log that only kept the code. */
const CANCELLED_EXIT = 3;

function promptPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // The same split `native-broker.ts` makes: a source test resolves relative to
  // `desktop/electron/case/`, and bundled Main resolves beside its own chunk.
  // No caller-supplied executable is ever spawned.
  return here.endsWith('case')
    ? resolve(here, '../../..', 'out/native/SecretPrompt.exe')
    : resolve(here, '..', here.endsWith('chunks') ? '../native/SecretPrompt.exe' : 'native/SecretPrompt.exe');
}

/** Read the length-prefixed secret off the prompt's fd-3 pipe.
 *
 *  The frame is 4 bytes of big-endian length followed by that many bytes, which
 *  is the shape the prompt writes and the shape the host's own secret channel
 *  uses.  The body is what this returns; the header is consumed and checked
 *  against it.
 *
 *  Two things here are load-bearing.
 *
 *  The header is stripped rather than counted.  Reading a total of `N` bytes -
 *  the length the prompt declared on its JSON line - would look correct, and
 *  the length check would even pass, because the header is part of what
 *  arrived.  What it hands back is four header bytes in place of the
 *  passphrase's first four characters.  Nothing downstream could tell: the key
 *  would derive, the case would seal, and the bytes that reproduce it would be
 *  gone.  So the header is parsed, and the count it declares is the count the
 *  caller's `bytes` has to agree with.
 *
 *  The read starts when the pipe is created, not when the process has exited.
 *  A stream that still holds an unread frame cannot end, and a child whose
 *  stdout has closed is not reported as `close` until every pipe is done - so
 *  waiting for the exit before reading is waiting for a read that never starts.
 *  This is why the caller attaches the reader up front and only interprets it
 *  after the exit code is known.
 *
 *  It is read to completion before the caller sees anything: a partial read that
 *  was treated as the whole passphrase would seal the case under a key that
 *  cannot be reproduced from what the lawyer typed.
 *
 *  Exported so the frame boundary can be measured with a synthetic stream.  The
 *  three properties above are the ones that went wrong, and none of them is
 *  reachable through `nativeSecretPrompt()` alone: the prompt always writes a
 *  well-formed frame, so only a doctored stream can show that a truncated or
 *  over-long one is refused rather than accepted. */
export function readSecret(stream: NodeJS.ReadableStream, limit: number): Promise<Buffer> {
  const HEAD = 4;
  return new Promise((accept, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let finished = false;
    const onData = (chunk: Buffer) => {
      // Consumed even after the outcome is decided: a tail left unread would
      // hold the stream open and stall the caller's `close` the same way an
      // unread frame does.
      if (finished) return;
      chunks.push(chunk);
      total += chunk.length;
      // Checked as the bytes arrive, not only at the end: the frame is bounded,
      // and an unbounded accumulator would let a prompt that never stopped
      // talking grow this process's heap.
      if (total > limit) { finished = true; for (const held of chunks) held.fill(0); reject(Error('SECRET_CHANNEL_OVERRUN')); }
    };
    const onEnd = () => {
      if (finished) return;
      finished = true;
      const body = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (body.length < HEAD) { body.fill(0); reject(Error('SECRET_CHANNEL_TRUNCATED')); return; }
      const declared = body.readUInt32BE(0);
      if (body.length !== HEAD + declared) { body.fill(0); reject(Error('SECRET_CHANNEL_TRUNCATED')); return; }
      const secret = Buffer.from(body.subarray(HEAD));
      body.fill(0);
      accept(secret);
    };
    const onError = (error: Error) => { if (finished) return; finished = true; reject(error); };
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
  });
}

/** Run the native prompt and return the passphrase, or `null` when the lawyer
 *  cancelled.
 *
 *  Cancelling is not an error: the controller turns an absent passphrase into
 *  the same named refusal as "no collector wired", because from the seal's point
 *  of view both mean "there is no key to derive from".  A prompt that is missing
 *  or fails to start is a different thing and throws, so that a build which
 *  forgot to ship the executable cannot masquerade as a user who changed their
 *  mind.
 *
 *  The dialog is deliberately not shown when the process is not on Windows or
 *  has no display: a prompt nobody can answer would hang the seal until its
 *  deadline, and `TIMEOUT` is the reading this design reserves for "the worker
 *  waited too long", not for "the prompt never appeared". */
export async function nativeSecretPrompt(options: { signal?: AbortSignal; purpose?: 'migration-source'|'migration-target'|'migration-confirm' } = {}): Promise<Buffer | null> {
  if (options.signal?.aborted) return null;
  if (process.platform !== 'win32') throw Error('SECRET_PROMPT_UNAVAILABLE');
  const purpose=z.enum(['migration-source','migration-target','migration-confirm']).optional().parse(options.purpose);
  const child = spawn(promptPath(), purpose?[purpose]:[], {
    // This child is a GUI executable. A hidden startup also hides its first
    // ShowWindow, leaving the passphrase request waiting on an invisible dialog.
    windowsHide: false,
    // fd 3 is the secret channel.  'pipe' is what creates it; the prompt
    // refuses rather than succeeding if it cannot open the descriptor, so a
    // spawning mistake surfaces as a refusal instead of as an empty passphrase.
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  let aborted = false;
  const abort = () => { aborted = true; child.kill(); };
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const secretStream = child.stdio[3] as NodeJS.ReadableStream | null;
  if (!secretStream) { child.kill(); throw Error('SECRET_PROMPT_UNAVAILABLE'); }

  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => { out += chunk; if (out.length > 64 * 1024) child.kill(); });
  // The prompt writes nothing to stderr by design; draining it keeps a stray
  // write from filling the pipe and blocking the child.
  child.stderr.resume();
  // The secret channel is drained from here, before the exit is awaited.  The
  // frame is self-describing, so the read needs nothing from the reply line to
  // begin - and it has to begin now: a pipe that still holds an unread frame
  // cannot end, and `close` is only reported once every pipe is done.
  const frame = readSecret(secretStream, 4 + 4096);
  // A refusal never writes one, and those paths do not await it; without this
  // the rejection would surface as an unhandled one.
  frame.catch(() => undefined);

  const exit = new Promise<number>((accept) => child.on('close', (code) => accept(code ?? 2)));
  const code = await exit;
  options.signal?.removeEventListener('abort', abort);
  const discard = async () => { const held = await frame.catch(() => null); held?.fill(0); };
  if (aborted || code === CANCELLED_EXIT) { await discard(); return null; }
  if (code !== 0) { await discard(); throw Error(out.trim() ? 'SECRET_PROMPT_FAILED' : 'SECRET_PROMPT_UNAVAILABLE'); }

  let reply: z.infer<typeof replySchema>;
  try { reply = replySchema.parse(JSON.parse(out.trim())); }
  catch { await discard(); throw Error('SECRET_PROMPT_PROTOCOL'); }
  if (!reply.ok) { await discard(); throw Error(reply.code); }
  // The count the prompt declared on the line is the count the frame must
  // actually carry; the two are written by the same code path and a mismatch
  // means one of them is not what it says it is.
  const secret = await frame;
  if (secret.length !== reply.bytes) { secret.fill(0); throw Error('SECRET_CHANNEL_LENGTH'); }
  return secret;
}
