// The case's review-day salt: where it comes from, what it may contain, and why
// it is a file rather than a function of the case id.
//
// WB-03's first decision.  WB-01 §3.4.2.2 says the `saltFingerprint` in
// `contracts/review/*` is the *review-day* salt's reading and that it is not the
// mapping key's and may not be borrowed from it - but nothing in the repository
// ever said where that salt comes from.  It cannot be derived from the clock,
// the session or a boot id: `replayDecisions` recomputes each record's value
// digest and compares it with the recorded one, so a salt that moved between
// sessions would make every settled row read as `SENSITIVE_DECISION_VALUE_MISMATCH`
// and "the decisions survived the restart" would be false by construction.
//
// Two candidates were put to the user.  A derived salt (`sha256(label +
// workspaceId)`) costs no persisted surface but buys nothing a random one does
// not, and it loses two properties a random salt has: a derived fingerprint
// carries no information, so a swapped or regenerated salt cannot be detected -
// the header's `saltFingerprint` would agree with whatever case id it was
// recomputed from; and a random salt cannot collide with another use of the same
// derivation label.  The user chose the random one.
//
// Placement follows from that choice.  A salt stored *beside* the trail in
// `04_审计与恢复` would be readable by exactly the reader who already holds the
// trail, which reduces the choice to theatre; so it lives in the case's
// configuration section instead, and a reader who has copied only the audit
// directory holds names of values rather than a way to confirm a guess at one.
//
// Three things this module is careful about, all of them silent when wrong:
//
//   * **The salt is not a secret and is not treated as one.**  §3.4.5's own
//     conclusion for the vault's salt applies unchanged: a salt may be written
//     down, the key is the secret.  Nothing here is scrubbed, and nothing here
//     is added to a privacy scan's secret list.
//   * **The record is a closed set, spelled canonically.**  Same discipline as
//     `vault-passphrase.json`: sorted keys, no spaces, exactly one trailing LF,
//     and the reader compares the bytes it read against its own canonical
//     spelling, so "a record we wrote" and "a record somebody edited" are
//     mechanically distinguishable.
//   * **Creation is `create`, never `replace`.**  Regenerating a salt under a
//     case that already has a trail would re-name every value the trail records
//     and report the change as a first run.
//
// The digest rule is the passphrase record's, copied rather than re-invented:
// `saltSha256` is over the *text* of the hex, not over the bytes it denotes,
// because that is what `passphrase.salt_digest` and `vault.envelope_receipt`
// both do.  Two same-named readings with different algorithms would make every
// recomputation disagree forever, and the disagreement would look like tampering.

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { exists } from '../workspace/recovery-io.ts';
import { PathError, withNativePaths } from '../paths/native-broker.ts';
import { saltDigest } from './passphrase-record.ts';

/** Where the record lives, and its own name.  Spelled once; `docs/verification/WB-03-验收.md`
 *  and the design's §4.9.4 table name the same path, and the acceptance asserts
 *  the three spellings agree rather than trusting this comment. */
export const REVIEW_SALT_SECTION = '00_任务配置';
export const REVIEW_SALT_NAME = 'review-salt.json';
export const REVIEW_SALT_RELATIVE = `${REVIEW_SALT_SECTION}/${REVIEW_SALT_NAME}`;

/** The version that identifies *which* salt this is.  It travels in the file so
 *  that a later change of derivation, length or domain separation is a refusal
 *  rather than a silent re-reading of an old record under new rules. */
export const REVIEW_SALT_VERSION = 'sensitive-review-salt-v1';
export const REVIEW_SALT_SCHEMA_VERSION = 1;
export const REVIEW_SALT_BYTES = 16;

const SALT_HEX = /^[0-9a-f]{32}$/;
const DIGEST_HEX = /^[0-9a-f]{64}$/;

export interface ReviewSaltRecord {
  schemaVersion: number;
  saltVersion: string;
  saltHex: string;
  saltSha256: string;
}

/** The exact bytes to write: sorted keys, no spaces, one trailing LF.
 *
 *  Written out rather than left to `JSON.stringify`'s insertion order, for the
 *  same reason the passphrase record does it: the reader compares against this
 *  spelling, so a key that moved would be a refusal rather than a
 *  re-serialisation. */
export function reviewSaltText(record: ReviewSaltRecord): string {
  return `{"saltHex":${JSON.stringify(record.saltHex)},"saltSha256":${JSON.stringify(record.saltSha256)},`
    + `"saltVersion":${JSON.stringify(record.saltVersion)},`
    + `"schemaVersion":${JSON.stringify(record.schemaVersion)}}\n`;
}

/** A fresh record.  The draw is 16 bytes from the same source the two other
 *  salts use; being a *different draw* is what §3.4.6's domain separation asks
 *  for, and it is the reason this is not read out of `vault-passphrase.json`. */
export function newReviewSaltRecord(): ReviewSaltRecord {
  const saltHex = randomBytes(REVIEW_SALT_BYTES).toString('hex');
  return { schemaVersion: REVIEW_SALT_SCHEMA_VERSION, saltVersion: REVIEW_SALT_VERSION,
    saltHex, saltSha256: saltDigest(saltHex) };
}

export type ReviewSaltCheck = { ok: true; record: ReviewSaltRecord } | { ok: false; reason: string };

/** The reader's checks, in an order that keeps "not this kind of record" apart
 *  from "this kind, damaged" - the two send a lawyer to different fixes and one
 *  code for both would send them to the wrong one. */
export function classifyReviewSalt(value: unknown): ReviewSaltCheck {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { ok: false, reason: 'not-an-object' };
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join() !== ['saltHex', 'saltSha256', 'saltVersion', 'schemaVersion'].join())
    return { ok: false, reason: 'not-the-closed-set' };
  if (record.schemaVersion !== REVIEW_SALT_SCHEMA_VERSION) return { ok: false, reason: 'schema-version' };
  if (record.saltVersion !== REVIEW_SALT_VERSION) return { ok: false, reason: 'salt-version' };
  if (typeof record.saltHex !== 'string' || !SALT_HEX.test(record.saltHex))
    return { ok: false, reason: 'salt-shape' };
  if (typeof record.saltSha256 !== 'string' || !DIGEST_HEX.test(record.saltSha256))
    return { ok: false, reason: 'digest-shape' };
  // Recomputed, not trusted: this digest is the only part of the record that
  // binds the salt to itself, and a record whose two halves disagree is a record
  // somebody joined from two different cases.
  if (record.saltSha256 !== saltDigest(record.saltHex)) return { ok: false, reason: 'digest-disagrees' };
  return { ok: true, record: { schemaVersion: record.schemaVersion as number,
    saltVersion: record.saltVersion as string, saltHex: record.saltHex, saltSha256: record.saltSha256 } };
}

/** The text-level half: one trailing LF is consumed, a CR or an interior newline
 *  is refused rather than translated, and the canonical spelling is *enforced*. */
export function classifyReviewSaltText(text: string): ReviewSaltCheck {
  const raw = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (raw.includes('\r') || raw.includes('\n')) return { ok: false, reason: 'line-endings' };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ok: false, reason: 'not-json' }; }
  const checked = classifyReviewSalt(parsed);
  if (!checked.ok) return checked;
  if (raw !== reviewSaltText(checked.record).slice(0, -1)) return { ok: false, reason: 'not-canonical' };
  return checked;
}

export type ReviewSaltRead =
  | { kind: 'ok'; record: ReviewSaltRecord }
  | { kind: 'absent' }
  | { kind: 'damaged'; reason: string };

/** Only a missing record licenses creation. The native reader binds both the
 *  case root and leaf identity, then validates and reads the same open handle. */
export async function readReviewSalt(caseRoot: string): Promise<ReviewSaltRead> {
  const path = join(caseRoot, ...REVIEW_SALT_RELATIVE.split('/'));
  if (!(await exists(path))) return { kind: 'absent' };
  let text: string;
  try {
    text = await withNativePaths(async broker => {
      const root = await broker.inspect(caseRoot);
      const fence = { anchor: caseRoot, anchorIdentity: root.identity };
      const file = await broker.inspect(path, fence);
      return (await broker.read(path, { ...fence, identity: file.identity, maxBytes: 16384 })).toString('utf8');
    });
  }
  catch { return { kind: 'damaged', reason: 'unreadable' }; }
  const checked = classifyReviewSaltText(text);
  return checked.ok ? { kind: 'ok', record: checked.record } : { kind: 'damaged', reason: checked.reason };
}

export type ReviewSaltEnsure =
  | { kind: 'ok'; record: ReviewSaltRecord; created: boolean }
  | { kind: 'refused'; reason: 'damaged' | 'lost'; detail: string };

/** Get the case a usable review salt, creating it only where creating it is right.
 *
 *  `hasTrail` answers "does this case already have a decision or batch trail".
 *  It is passed in rather than read here because the caller holds the case lock
 *  and the broker, and a second reader of the trail would be a second answer to
 *  a question that already has one.  A missing record on a case with a trail
 *  means the salt was lost: generating a fresh one would re-name every value the
 *  trail records, and the damage would be reported as a first run. */
export async function ensureReviewSalt(caseRoot: string, options: { hasTrail: boolean }): Promise<ReviewSaltEnsure> {
  const existing = await readReviewSalt(caseRoot);
  if (existing.kind === 'damaged') return { kind: 'refused', reason: 'damaged', detail: existing.reason };
  if (existing.kind === 'ok') return { kind: 'ok', record: existing.record, created: false };
  if (options.hasTrail) return { kind: 'refused', reason: 'lost', detail: 'trail-without-salt' };
  const record = newReviewSaltRecord();
  const path = join(caseRoot, ...REVIEW_SALT_RELATIVE.split('/'));
  try {
    await withNativePaths(async broker => {
      const root = await broker.inspect(caseRoot);
      await broker.atomicWrite(path, Buffer.from(reviewSaltText(record), 'utf8'),
        { mode: 'create', anchor: caseRoot, anchorIdentity: root.identity });
    });
  }
  catch (error) {
    // Native create-only promotion refuses an existing record without replacing it.
    // A collision means this Main was not the only writer; the record on disk is
    // then the authority and is read back rather than replaced, because what the
    // trail needs is *a* salt both sides agree on, not this draw of one.
    if (!(error instanceof PathError) || error.code !== 'PATH_COLLISION') throw error;
    const reread = await readReviewSalt(caseRoot);
    if (reread.kind === 'ok') return { kind: 'ok', record: reread.record, created: false };
    return { kind: 'refused', reason: 'damaged',
      detail: reread.kind === 'damaged' ? reread.reason : 'collision-without-record' };
  }
  return { kind: 'ok', record, created: true };
}

/** The salt value the journals are keyed by: the hex string, not the bytes it
 *  denotes.  Both journals canonicalise a string salt, and the fingerprint in
 *  the header is `sha256(salt)` over that same string - so this is the one
 *  spelling a reader has to reproduce to check a stored trail. */
export const reviewSaltValue = (record: ReviewSaltRecord): string => record.saltHex;
