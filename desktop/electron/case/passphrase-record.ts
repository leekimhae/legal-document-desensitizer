// The case's passphrase salt file: who writes it, when, and what makes it reusable.
//
// U-B, decided by the reviewer: **Main is the only writer** of
// `03_实体与映射/vault-passphrase.json` (design §3.4.2.1).  The alternative was to
// let the engine write it, which would have needed a second write target inside
// the case root - the opposite of the direction the path-grant work is going, and
// a direct contradiction of P3 ("the engine writes only `grant.output`").  So the
// engine *reads* this file and is granted exactly that one file; Main creates it.
//
// Four things this module is careful about, because getting any of them wrong is
// silent:
//
//   * **The write happens once per case, not once per attempt.**  It is called
//     from `commitReplace`'s `body` hook, which only runs when the ledger says the
//     arrival is a *first* run.  A replay of a committed seal therefore neither
//     rewrites the salt nor asks for the passphrase again.
//   * **Creation happens before the job starts, and only then.**  The engine reads
//     the record as its first act, so "the record appears during the seal" is not
//     a thing - a seal that ran without one has already refused.
//   * **Reuse is the normal case, and it is a *reuse*, not a rewrite.**  Rewriting
//     the salt would make an existing case's mapping unopenable forever: the key is
//     derived from the passphrase *and* this salt.
//   * **"Not there yet" and "not there any more" are different refusals.**  A case
//     with no seal has no salt because it has never been sealed - create one.  A
//     case that already has a sealed mapping and no salt file has lost it; creating
//     a fresh salt there would seal a *new* mapping under a key nothing else in the
//     case agrees with, and would report the whole thing as a first run.
//
// The byte spelling is not this file's invention: `sensitive/passphrase.py`'s
// `parse_record` *enforces* sorted keys, no spaces and exactly one LF rather than
// accepting any JSON, so the writer has to match it exactly.  That match is
// checked by driving the Python reader over the bytes this module produces.

import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { exists } from '../workspace/recovery-io.ts';
import { PathError, withNativePaths } from '../paths/native-broker.ts';
import { SENSITIVE_MAPPING_SECTION, classifyVaultTarget } from '../../shared/sensitive-contract.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';

/** The file's own name.  Spelled once here; the design's §4.9.4 table and the
 *  Python reader (`passphrase.SALT_FILE_NAME`) are the other two spellings, and
 *  `tests/product/passphrase-record.test.mjs` asserts all three agree. */
export const SALT_FILE_NAME = 'vault-passphrase.json';
export const SALT_FILE_RELATIVE = `${SENSITIVE_MAPPING_SECTION}/${SALT_FILE_NAME}`;

/** `contracts/sensitive/passphrase-kdf-v1.json` is the pin; these are the same
 *  facts in the form this side can use.  A test compares them to the pin, so a
 *  change to the pin fails here rather than drifting. */
export const PASSPHRASE_KDF_VERSION = 'vault-passphrase-kdf-v1';
export const SALT_RECORD_SCHEMA_VERSION = 1;
export const SALT_BYTES = 16;
/** scrypt, per §3.4.2: `n = 2^15, r = 8, p = 1`.  The ranges are the reader's,
 *  and they are mirrored here for one reason only - Main must be able to tell a
 *  reusable record from a damaged one *before* it hands the path to the engine.
 *  A boundary table in the test drives both sides so the mirror cannot drift
 *  silently. */
export const SALT_KDFS = Object.freeze(['scrypt', 'pbkdf2-sha256'] as const);
export const SALT_DEFAULT_KDF = 'scrypt';
const SALT_PARAM_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  scrypt: ['n', 'p', 'r'], 'pbkdf2-sha256': ['iterations'],
});
const SCRYPT_BOUNDS = Object.freeze({ n: [2, 1048576], r: [1, 32], p: [1, 16] });
const PBKDF2_MIN_ITERATIONS = 100000;
const SALT_PARAMS: Readonly<Record<string, Readonly<Record<string, number>>>> = Object.freeze({
  scrypt: Object.freeze({ n: 32768, r: 8, p: 1 }), 'pbkdf2-sha256': Object.freeze({ iterations: 600000 }),
});

const SALT_HEX = /^[0-9a-f]{32}$/;
const DIGEST_HEX = /^[0-9a-f]{64}$/;

export interface SaltRecord {
  schemaVersion: number;
  kdf: string;
  saltHex: string;
  params: Record<string, number>;
  saltSha256: string;
}

/** `sha256` over the *text* of `saltHex`, not over the bytes it denotes.
 *
 *  `vault.envelope_receipt` hashes the envelope's salt as
 *  `sha256(envelope['salt'].encode('ascii'))`; `passphrase.salt_digest` makes the
 *  same choice on purpose, and this is the third copy.  Two same-named readings
 *  with different algorithms would make every recomputation check disagree
 *  forever, and the disagreement would look like tampering. */
export const saltDigest = (saltHex: string): string =>
  createHash('sha256').update(Buffer.from(saltHex, 'ascii')).digest('hex');

/** The exact bytes to write: sorted keys, no spaces, one trailing LF.
 *
 *  Key order is written out rather than left to `JSON.stringify`'s insertion
 *  order: `parse_record` compares the file it read against its own canonical
 *  spelling, so a key that moved would be a refusal, not a re-serialisation. */
export function saltRecordText(record: SaltRecord): string {
  const params = SALT_PARAM_FIELDS[record.kdf] ?? [];
  const ordered = [...params].sort().map((name) => [name, record.params[name]] as const);
  const paramsText = ordered.length ? `{${ordered.map(([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`).join(',')}}` : '{}';
  return `{"kdf":${JSON.stringify(record.kdf)},"params":${paramsText},`
    + `"saltHex":${JSON.stringify(record.saltHex)},"saltSha256":${JSON.stringify(record.saltSha256)},`
    + `"schemaVersion":${JSON.stringify(record.schemaVersion)}}\n`;
}

/** A fresh record, in the spelling both sides accept.  The salt is 16 bytes from
 *  the same source the envelope salt comes from - a *different draw*, which is
 *  what §3.4.6's domain separation requires. */
export function newSaltRecord(kdf: string = SALT_DEFAULT_KDF): SaltRecord {
  const saltHex = randomBytes(SALT_BYTES).toString('hex');
  return { schemaVersion: SALT_RECORD_SCHEMA_VERSION, kdf,
    saltHex, params: { ...SALT_PARAMS[kdf] }, saltSha256: saltDigest(saltHex) };
}

/** The reader's checks, in the reader's order, with the reader's names.
 *
 *  Order matters for the same reason it does in `passphrase._checked_record`: a
 *  file that names a KDF this build does not implement is "upgrade", while a file
 *  that contradicts itself is "damaged", and one code for both would send the
 *  lawyer to the wrong fix. */
export function classifySaltRecord(value: unknown): { ok: true; record: SaltRecord } | { ok: false; code: CaseErrorCode } {
  const refused = (code: CaseErrorCode) => ({ ok: false as const, code });
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join() !== ['kdf', 'params', 'saltHex', 'saltSha256', 'schemaVersion'].join())
    return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  if (record.schemaVersion !== SALT_RECORD_SCHEMA_VERSION) return refused('SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED');
  // A well-formed record naming a KDF this build does not implement is "upgrade",
  // not "damaged" - the same split `passphrase._checked_record` makes, and the
  // reason this is not folded into the record-invalid branch below.
  if (typeof record.kdf !== 'string' || !(SALT_KDFS as readonly string[]).includes(record.kdf))
    return refused('SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED');
  if (typeof record.saltHex !== 'string' || !SALT_HEX.test(record.saltHex))
    return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  // A stored record's parameters are wrong *as stored state*, so a tampered cost
  // is `RECORD_INVALID` and not `PARAMS_INVALID` - the same choice the Python
  // reader makes, and the reason `PARAMS_INVALID` does not appear below.
  const params = record.params;
  if (!checkSaltParams(record.kdf, params)) return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  if (typeof record.saltSha256 !== 'string' || !DIGEST_HEX.test(record.saltSha256))
    return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  // Recomputed, not trusted: this digest is the only part of the record that binds
  // the salt to itself.
  if (record.saltSha256 !== saltDigest(record.saltHex)) return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  return { ok: true, record: { schemaVersion: record.schemaVersion, kdf: record.kdf,
    saltHex: record.saltHex, params: { ...(params as Record<string, number>) }, saltSha256: record.saltSha256 } };
}

/** Exported so the boundary table can drive this validator directly: a mirror that
 *  cannot be called from a test is a mirror nobody checks. */
export function checkSaltParams(kdf: string, params: unknown): boolean {
  const fields = SALT_PARAM_FIELDS[kdf];
  if (!fields || typeof params !== 'object' || params === null || Array.isArray(params)) return false;
  const entries = params as Record<string, unknown>;
  if (Object.keys(entries).sort().join() !== [...fields].sort().join()) return false;
  for (const value of Object.values(entries))
    if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  if (kdf === 'scrypt') {
    const n = entries.n as number;
    const [nMin, nMax] = SCRYPT_BOUNDS.n;
    // "a power of two" by its own arithmetic, the way the Python side checks it.
    if (n < nMin || n > nMax || (n & (n - 1)) !== 0) return false;
    for (const key of ['r', 'p'] as const) {
      const [min, max] = SCRYPT_BOUNDS[key];
      const value = entries[key] as number;
      if (value < min || value > max) return false;
    }
    return true;
  }
  return (entries.iterations as number) >= PBKDF2_MIN_ITERATIONS;
}

export type SaltRecordRead =
  | { kind: 'ok'; record: SaltRecord }
  | { kind: 'absent' }
  | { kind: 'refused'; code: CaseErrorCode };

/** Read the record, or say which of the three states it is in.
 *
 *  The broker validates the path and reads from the checked handle. The existence
 *  probe is separate from the read for the same reason `workspace-store` keeps
 *  them apart - a missing file and an unreadable one are different states, and
 *  only one of them licenses creating a new one. */
export async function readSaltRecord(caseRoot: string): Promise<SaltRecordRead> {
  const target = classifyVaultTarget(SALT_FILE_RELATIVE);
  // The publish area is refused before the section is looked for: a salt file that
  // ever landed in the Agent-readable tree is the one leak this path has to make
  // impossible, and the same order is used on the Python side.
  if (!target.ok) return { kind: 'refused', code: target.code };
  const path = join(caseRoot, ...SALT_FILE_RELATIVE.split('/'));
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
  catch { return { kind: 'refused', code: 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID' }; }
  return classifySaltRecordText(text);
}

/** The text-level half of the reader: one trailing LF is consumed, a CR or an
 *  interior newline is refused rather than translated, and the canonical spelling
 *  is *enforced* - accepting any spelling would make the writer's discipline
 *  unobservable from the outside. */
export function classifySaltRecordText(text: string): SaltRecordRead {
  const refused = (code: CaseErrorCode) => ({ kind: 'refused' as const, code });
  const raw = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (raw.includes('\r') || raw.includes('\n')) return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'); }
  const checked = classifySaltRecord(parsed);
  if (!checked.ok) return { kind: 'refused', code: checked.code };
  if (raw !== saltRecordText(checked.record).slice(0, -1))
    return refused('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID');
  return { kind: 'ok', record: checked.record };
}

export type SaltRecordEnsure =
  | { kind: 'ok'; record: SaltRecord; created: boolean }
  | { kind: 'refused'; code: CaseErrorCode };

/** Get the case a usable salt record, creating it only where creating it is right.
 *
 *  `sealed` answers "does this case already have a committed `vault.seal`".  It is
 *  passed in rather than read here because the caller holds the case lock and the
 *  broker, and a second reader of the mapping would be a second answer to a
 *  question that already has one. */
export async function ensureSaltRecord(caseRoot: string, options: { sealed: boolean }): Promise<SaltRecordEnsure> {
  const existing = await readSaltRecord(caseRoot);
  if (existing.kind === 'refused') return existing;
  if (existing.kind === 'ok') return { kind: 'ok', record: existing.record, created: false };
  // The two failures the design distinguishes.  A missing record on a case that
  // has never been sealed is first-time setup; the same file missing on a case
  // that *has* a sealed mapping means the salt was lost, and generating a new one
  // would seal under a key that nothing else in the case agrees with - the damage
  // would be reported as a first run and only surface when someone tried to open
  // the new mapping with the old passphrase.
  if (options.sealed) return { kind: 'refused', code: 'SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING' };
  const record = newSaltRecord();
  const path = join(caseRoot, ...SALT_FILE_RELATIVE.split('/'));
  try {
    await withNativePaths(async broker => {
      const root = await broker.inspect(caseRoot);
      await broker.atomicWrite(path, Buffer.from(saltRecordText(record), 'utf8'),
        { mode: 'create', anchor: caseRoot, anchorIdentity: root.identity });
    });
  }
  catch (error) {
    // A new-name promotion refuses an existing record instead of overwriting it.
    // A collision here means this Main was not the only writer; the record on disk
    // is then the authority and is read back rather than replaced, because the
    // outcome the seal needs is *a* salt both sides agree on, not this draw of one.
    if (!(error instanceof PathError) || error.code !== 'PATH_COLLISION') throw error;
    const reread = await readSaltRecord(caseRoot);
    if (reread.kind !== 'ok') return { kind: 'refused',
      code: reread.kind === 'refused' ? reread.code : 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID' };
    return { kind: 'ok', record: reread.record, created: false };
  }
  return { kind: 'ok', record, created: true };
}
