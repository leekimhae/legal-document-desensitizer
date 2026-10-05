import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalDecision } from '../review/decision-journal.ts';

// WB-02, §4.7.4.2.  A `replace` action's product is not the bare receipt on
// disk but a container: the wire shape stays exactly what the existing contracts
// already pin (`payload`), while the file on disk also carries what it takes to
// recognise *this* operation later.  That is how "no response shape is rewritten"
// and "the product must identify its own operation" hold at the same time -
// contracts govern the wire, the container governs the disk.
//
// The container carries no field describing the file it lives in.  An earlier
// version put the whole-file digest inside the container, which is an equation
// whose value depends on itself.  `containerSha256` is computed over the
// container *minus that key* - the same trick the ledger's `rowSha256` uses - and
// the whole-file digest (`artifactDigest`) and byte count (`artifactBytes`) are
// written to the ledger only.
export const CONTAINER_SCHEMA_VERSION = 1;
export const CONTAINER_KEYS = ['schemaVersion', 'action', 'operationId', 'requestDigest', 'inputDigest',
  'preStateDigest', 'containerSha256', 'resultPayload', 'stableDigest', 'payload'] as const;
/** Field names that would make the container describe its own file.  Named here so
 *  a test can assert their absence rather than a reader having to notice. */
export const CONTAINER_SELF_DESCRIBING_KEYS = ['artifactBytes', 'artifactDigest', 'fileBytes',
  'fileDigest', 'containerBytes', 'containerDigest', 'bytes', 'sha256'] as const;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const commitContainerSchema = z.strictObject({
  schemaVersion: z.literal(CONTAINER_SCHEMA_VERSION),
  action: z.string().min(1).max(64),
  operationId: z.uuid(),
  requestDigest: digest,
  inputDigest: digest,
  preStateDigest: digest.nullable(),
  containerSha256: digest,
  resultPayload: z.record(z.string(), z.unknown()),
  stableDigest: digest,
  payload: z.record(z.string(), z.unknown()),
});
export type CommitContainer = z.infer<typeof commitContainerSchema>;

export type ContainerInput = Omit<CommitContainer, 'schemaVersion' | 'containerSha256'>;

const sha256Hex = (payload: Buffer | string): string =>
  createHash('sha256').update(typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload).digest('hex');

/** The canonical walk the decision journal already uses.  Reusing it rather than
 *  writing a second one is the point: two canonicalisations of one object would
 *  eventually disagree, and a digest that disagrees with its own recomputation is
 *  indistinguishable from tampering. */
export const canonicalJson = canonicalDecision;

/** The single place line endings are normalised (§4.7.4.2.1 step 3).  Everything
 *  downstream reads and re-digests raw bytes, so a second normalisation at a read
 *  site would make the file's own digest depend on a form that was never written -
 *  and V2 would pass on a file that actually contains CR. */
export const normalizeLf = (text: string): string => text.replace(/\r\n?/g, '\n');

export function crCount(bytes: Buffer): number {
  let count = 0;
  for (const byte of bytes) if (byte === 0x0d) count += 1;
  return count;
}

/** `containerSha256` = sha256(canonical(container without that key)). */
export function containerSelfDigest(container: Record<string, unknown>): string {
  const unsigned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(container)) if (key !== 'containerSha256') unsigned[key] = value;
  return sha256Hex(canonicalJson(unsigned));
}

export function buildContainer(input: ContainerInput): CommitContainer {
  const unsigned = { schemaVersion: CONTAINER_SCHEMA_VERSION, ...input };
  return commitContainerSchema.parse({ ...unsigned, containerSha256: containerSelfDigest(unsigned) });
}

/** Step 3: serialise, then normalise line endings exactly once, and hand back the
 *  bytes that will be written.  `intendedWriteBytes` / `intendedWriteDigest` are
 *  read off this buffer, so "what was assembled" and "what landed" are the same
 *  string measured at two moments rather than two strings that are hoped to match. */
export function containerBytes(container: CommitContainer): Buffer {
  return Buffer.from(normalizeLf(`${canonicalJson(container)}\n`), 'utf8');
}

/** The external, whole-file digest: raw bytes as they are, no normalisation. */
export function bytesDigest(bytes: Buffer): string {
  return sha256Hex(bytes);
}

export type ContainerVerdict =
  | { ok: true; container: CommitContainer; bytes: Buffer; artifactDigest: string }
  | { ok: false; reason: 'incomplete' | 'tampered' };

/** V1 (read side, no ledger needed): does this file still contain what it claims?
 *  A container that fails this is not a product - it must not be unwrapped, used
 *  as a `preState`, or cited as "the state on disk is consistent". */
export function verifyContainer(bytes: Buffer): ContainerVerdict {
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { return { ok: false, reason: 'incomplete' }; }
  const container = commitContainerSchema.safeParse(parsed);
  if (!container.success) return { ok: false, reason: 'incomplete' };
  if (containerSelfDigest(container.data) !== container.data.containerSha256)
    return { ok: false, reason: 'tampered' };
  return { ok: true, container: container.data, bytes, artifactDigest: bytesDigest(bytes) };
}
