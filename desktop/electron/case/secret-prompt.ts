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
 *  uses.  It is read to completion before the caller sees anything: a partial
 *  read that was treated as the whole passphrase would seal the case under a key
 *  that cannot be reproduced from what the lawyer typed. */
function readSecret(stream: NodeJS.ReadableStream, expected: number): Promise<Buffer> {
  return new Promise((accept, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const finish = (error?: Error) => {
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
      if (error) { for (const chunk of chunks) chunk.fill(0); reject(error); return; }
      const body = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (body.length !== expected) { body.fill(0); reject(Error('SECRET_CHANNEL_TRUNCATED')); return; }
      accept(body);
    };
    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      total += chunk.length;
      // The count is checked as the bytes arrive, not only at the end: an
      // unbounded accumulator would let a prompt that never stopped talking
      // grow this process's heap, and the expected size is known up front.
      if (total > expected) { finish(Error('SECRET_CHANNEL_OVERRUN')); return; }
      if (total === expected) finish();
    };
    const onEnd = () => finish(Error('SECRET_CHANNEL_TRUNCATED'));
    const onError = (error: Error) => finish(error);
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
export async function nativeSecretPrompt(): Promise<Buffer | null> {
  if (process.platform !== 'win32') throw Error('SECRET_PROMPT_UNAVAILABLE');
  const child = spawn(promptPath(), [], {
    windowsHide: true,
    // fd 3 is the secret channel.  'pipe' is what creates it; the prompt
    // refuses rather than succeeding if it cannot open the descriptor, so a
    // spawning mistake surfaces as a refusal instead of as an empty passphrase.
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  const secretStream = child.stdio[3] as NodeJS.ReadableStream | null;
  if (!secretStream) { child.kill(); throw Error('SECRET_PROMPT_UNAVAILABLE'); }

  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => { out += chunk; if (out.length > 64 * 1024) child.kill(); });
  // The prompt writes nothing to stderr by design; draining it keeps a stray
  // write from filling the pipe and blocking the child.
  child.stderr.resume();

  const exit = new Promise<number>((accept) => child.on('close', (code) => accept(code ?? 2)));
  const code = await exit;
  if (code === CANCELLED_EXIT) return null;
  if (code !== 0) throw Error(out.trim() ? 'SECRET_PROMPT_FAILED' : 'SECRET_PROMPT_UNAVAILABLE');

  let reply: z.infer<typeof replySchema>;
  try { reply = replySchema.parse(JSON.parse(out.trim())); }
  catch { throw Error('SECRET_PROMPT_PROTOCOL'); }
  if (!reply.ok) throw Error(reply.code);
  // The bytes are read only once the prompt has said how many there are, and
  // the count it declared is the count this side insists on.
  return await readSecret(secretStream, reply.bytes);
}
