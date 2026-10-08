// WB-02, U-B.  The case's passphrase salt file, and the one party allowed to write it.
//
// What this file is for.  `docs/WB-01-接线与权限设计.md` §3.4.2.1 settles a
// conflict between two approved requirements - "the vault writes the salt" and
// "the engine writes only `grant.output`" - by giving the file to Main.  A design
// sentence is not an implementation, and two things about this one can be wrong
// without anything else noticing:
//
//   * **the byte spelling.**  `passphrase.parse_record` enforces sorted keys, no
//     spaces and a single trailing LF instead of accepting any JSON, so a writer
//     that emitted `{"schemaVersion": 1, ...}` would be refused by the very reader
//     it exists for.  Every check below that involves bytes therefore drives *the
//     engine* over a file this side wrote, rather than comparing against a second
//     hand-written string here.
//   * **when it may be written.**  "Create it if it is missing" and "create it if
//     it is missing *and this case has never been sealed*" differ in exactly one
//     case, and that case is the one where a lost salt would otherwise be reported
//     as a first run.
//
// The mirror of the parameter bounds in `passphrase-record.ts` is checked here by
// boundary rather than by eye: both sides are driven with the same values and have
// to agree, so a one-sided edit fails a test instead of drifting silently.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createOwnedTestRoot } from '../../tools/regression/owned-test-temp.mjs';
import { join, resolve } from 'node:path';

import {
  PASSPHRASE_KDF_VERSION, SALT_BYTES, SALT_FILE_NAME, SALT_FILE_RELATIVE,
  checkSaltParams, classifySaltRecordText, ensureSaltRecord, newSaltRecord, readSaltRecord, saltRecordText,
} from '../../desktop/electron/case/passphrase-record.ts';
import { SENSITIVE_MAPPING_SECTION } from '../../desktop/shared/sensitive-contract.ts';

const root = resolve('.');
const ownedFixtures = [];
after(async () => { for (const owned of ownedFixtures) await owned.remove({ recursive: true }); });
const python = join(root, '.runtime/python/python.exe');
const PIN = JSON.parse(await readFile(join(root, 'contracts/sensitive/passphrase-kdf-v1.json'), 'utf8'));

/** The engine's constants, printed by the engine. */
const PROBE_CONTRACT = [
  'import json, sys',
  "sys.path.insert(0, 'python-core')",
  'from desensitizer_core.sensitive import passphrase as P',
  "print(json.dumps({'saltFileName': P.SALT_FILE_NAME, 'saltFileRelative': P.salt_file_relative(),",
  "  'saltBytes': P.SALT_BYTES, 'recordFields': sorted(P.RECORD_FIELDS),",
  "  'paramFields': {k: sorted(v) for k, v in P.PARAM_FIELDS.items()}, 'kdfs': list(P.KFDS),",
  "  'scrypt': {'n': P.SCRYPT_N, 'r': P.SCRYPT_R, 'p': P.SCRYPT_P},",
  "  'nMax': P.SCRYPT_N_MAX, 'rRange': list(P.SCRYPT_R_RANGE), 'pRange': list(P.SCRYPT_P_RANGE),",
  "  'iterationsMin': P.PBKDF2_ITERATIONS_MIN, 'iterations': P.PBKDF2_ITERATIONS,",
  "  'version': P.PASSPHRASE_KDF_VERSION}))",
].join('\n');

/** Read one file through the engine's own reader, and say what it made of it.
 *
 *  The missing case is delegated to `parse_record(None)` rather than decided
 *  here: "there is no file" is one of the three states the engine names, and a
 *  harness that named it itself would be a second opinion about the reader. */
const PROBE_READ = [
  'import json, os, sys',
  "sys.path.insert(0, 'python-core')",
  'from desensitizer_core.sensitive import passphrase as P',
  'try:',
  "    raw = open(sys.argv[1], 'rb').read() if os.path.exists(sys.argv[1]) else None",
  '    record = P.parse_record(raw)',
  'except P.PassphraseError as error:',
  "    print(json.dumps({'ok': False, 'code': error.code}))",
  'else:',
  "    print(json.dumps({'ok': True, 'record': record,",
  "                      'bytes': P.salt_file_bytes(record).decode('utf-8')}))",
].join('\n');

const probe = (script, args = []) => {
  const result = spawnSync(python, ['-B', '-c', script, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  assert.equal(result.status, 0, `the engine probe must run: ${result.stderr}`);
  return JSON.parse(result.stdout.trim());
};

const engine = probe(PROBE_CONTRACT);

const sha256Ascii = (text) => createHash('sha256').update(Buffer.from(text, 'ascii')).digest('hex');
/** A case root with the section the record lives in.  The tree is the store's to
 *  make, not this module's: `ensureSaltRecord` may create the one file and must
 *  not be able to create a directory, so the fixture has to lay the case out the
 *  way `WorkspaceStore` does. */
const newCase = async () => {
  const owned = await createOwnedTestRoot('wb02-salt-');
  ownedFixtures.push(owned);
  const caseRoot = owned.path;
  await mkdir(join(caseRoot, SENSITIVE_MAPPING_SECTION), { recursive: true });
  return caseRoot;
};
const saltPath = (caseRoot) => join(caseRoot, ...SALT_FILE_RELATIVE.split('/'));

/** `json.dumps(..., sort_keys=True, separators=(',', ':'))`, in this language.
 *
 *  Used to build the *non*-canonical cases as well: spelling the record with this
 *  helper means each case differs from the canonical form in exactly the one way
 *  it is named for, so a refusal cannot be credited to the wrong reason. */
const canonicalJson = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  : JSON.stringify(value);
const recordText = (record) => `${canonicalJson(record)}\n`;

/** Write bytes exactly as given - `writeFile` with a string would re-encode, and
 *  half of these cases are about bytes that are *not* the canonical spelling. */
async function put(caseRoot, bytes) {
  await writeFile(saltPath(caseRoot), Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, 'utf8'));
}
const readEngineView = (caseRoot) => probe(PROBE_READ, [saltPath(caseRoot)]);

test('the pin, this side, and the engine are the same facts', () => {
  // The pin is the only checked-in spelling; the other two are read out of the
  // implementations rather than copied here, so a change on either side has to
  // move the pin to stay green.
  assert.equal(PIN.saltFileName, SALT_FILE_NAME);
  assert.equal(PIN.saltFileName, engine.saltFileName);
  assert.equal(PIN.saltFileRelative, SALT_FILE_RELATIVE);
  assert.equal(PIN.saltFileRelative, engine.saltFileRelative);
  assert.equal(PIN.saltBytes, SALT_BYTES);
  assert.equal(PIN.saltBytes, engine.saltBytes);
  assert.equal(PIN.version, PASSPHRASE_KDF_VERSION);
  assert.equal(PIN.version, engine.version);
  assert.deepEqual(PIN.recordFields, engine.recordFields);
  assert.deepEqual(PIN.paramFields, engine.paramFields);
  assert.deepEqual(PIN.kdf, engine.kdfs);
  assert.equal(PIN.defaultKdf, 'scrypt');
  assert.deepEqual({ n: PIN.scrypt.n, r: PIN.scrypt.r, p: PIN.scrypt.p },
    { n: engine.scrypt.n, r: engine.scrypt.r, p: engine.scrypt.p });
  assert.equal(PIN.scrypt.nMax, engine.nMax);
  assert.deepEqual(PIN.scrypt.rRange, engine.rRange);
  assert.deepEqual(PIN.scrypt.pRange, engine.pRange);
  assert.equal(PIN.pbkdf2.iterationsMin, engine.iterationsMin);
  assert.equal(PIN.pbkdf2.iterations, engine.iterations);
  // The record this side generates is the one the pin says it should be.
  assert.deepEqual(newSaltRecord().params, { n: PIN.scrypt.n, r: PIN.scrypt.r, p: PIN.scrypt.p });
  assert.deepEqual(newSaltRecord('pbkdf2-sha256').params, { iterations: PIN.pbkdf2.iterations });
});

test('the bytes this side writes are the bytes the engine reads back', async () => {
  for (const kdf of PIN.kdf) {
    const record = newSaltRecord(kdf);
    const text = saltRecordText(record);
    const bytes = Buffer.from(text, 'utf8');
    // Line-ending discipline, checked on the bytes rather than on the string:
    // one LF, no CR, nothing after it.
    assert.equal(bytes.filter((byte) => byte === 0x0d).length, 0, `${kdf}: a CR reached the record`);
    assert.equal(bytes.filter((byte) => byte === 0x0a).length, 1, `${kdf}: not exactly one LF`);
    assert.equal(bytes[bytes.length - 1], 0x0a, `${kdf}: the record does not end with LF`);
    // The digest is recomputed here rather than taken from the record: it is the
    // only part of the record that binds the salt to itself.
    assert.equal(record.saltSha256, sha256Ascii(record.saltHex), `${kdf}: saltSha256 is over something else`);
    assert.equal(text, recordText(record), `${kdf}: this side's spelling is not the canonical one`);

    const caseRoot = await newCase();
    await put(caseRoot, bytes);
    const view = await readEngineView(caseRoot);
    assert.equal(view.ok, true, `${kdf}: the engine refused the bytes this side wrote: ${JSON.stringify(view)}`);
    assert.equal(view.bytes, text, `${kdf}: the engine's canonical spelling is not this side's`);
    assert.deepEqual(view.record, record, `${kdf}: the engine read back different fields`);
    // The same reading this side's own reader makes.
    assert.deepEqual(classifySaltRecordText(text), { kind: 'ok', record });
  }
});

test('a spelling the engine does not accept is refused by both readers, by name', async () => {
  const record = newSaltRecord();
  const canonical = saltRecordText(record);
  const body = canonical.slice(0, -1);
  const cases = [
    // The engine compares the file against its own canonical form, so these are
    // *refusals*, not re-serialisations - and the second reader in this repository
    // has to make the same call, or one of the two would be the odd one out.
    ['unsorted keys', `{"schemaVersion":1,${body.slice(1)}`, 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['a space after a colon', body.replace('"kdf":', '"kdf": '), 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['carriage return', `${body}\r\n`, 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['two lines', `${body}\n\n`, 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['not JSON', 'not a record at all\n', 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['a newer schema', recordText({ ...record, schemaVersion: 2 }), 'SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED'],
    ['an unknown kdf', recordText({ ...record, kdf: 'argon2id' }), 'SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED'],
  ];
  for (const [label, text, code] of cases) {
    const caseRoot = await newCase();
    await put(caseRoot, text);
    const view = await readEngineView(caseRoot);
    assert.equal(view.ok, false, `${label}: the engine accepted a spelling it must refuse`);
    assert.equal(view.code, code, `${label}: the engine named it differently`);
    assert.deepEqual(classifySaltRecordText(text), { kind: 'refused', code },
      `${label}: this side named it differently from the engine`);
  }
  // A record with no trailing LF is the one spelling both sides *accept*: the LF
  // is consumed if present and the remainder compared against a form that has
  // none.  Asserting what is true rather than what would read better - if either
  // side tightened this, the other would have to move with it.
  const caseRoot = await newCase();
  await put(caseRoot, body);
  const view = await readEngineView(caseRoot);
  assert.equal(view.ok, true, 'a record without its trailing LF must still parse');
  assert.deepEqual(classifySaltRecordText(body), { kind: 'ok', record });
});

test('both sides agree on every boundary of the parameter table', async () => {
  const base = newSaltRecord();
  const cases = [
    ['n at the floor', 'scrypt', { n: 2, r: 8, p: 1 }],
    ['n = 1', 'scrypt', { n: 1, r: 8, p: 1 }],
    ['n not a power of two', 'scrypt', { n: 3, r: 8, p: 1 }],
    ['n = 2^20', 'scrypt', { n: 1048576, r: 8, p: 1 }],
    ['n above the ceiling', 'scrypt', { n: 2097152, r: 8, p: 1 }],
    ['r at zero', 'scrypt', { n: 32768, r: 0, p: 1 }],
    ['r above the range', 'scrypt', { n: 32768, r: 33, p: 1 }],
    ['p at zero', 'scrypt', { n: 32768, r: 8, p: 0 }],
    ['p above the range', 'scrypt', { n: 32768, r: 8, p: 17 }],
    ['a missing param', 'scrypt', { n: 32768, r: 8 }],
    ['an extra param', 'scrypt', { n: 32768, r: 8, p: 1, q: 1 }],
    ['a fractional param', 'scrypt', { n: 32768.5, r: 8, p: 1 }],
    ['a string param', 'scrypt', { n: '32768', r: 8, p: 1 }],
    ['a boolean param', 'scrypt', { n: 32768, r: 8, p: true }],
    ['pbkdf2 below the floor', 'pbkdf2-sha256', { iterations: 99999 }],
    ['pbkdf2 at the floor', 'pbkdf2-sha256', { iterations: 100000 }],
  ];
  for (const [label, kdf, params] of cases) {
    // The digest is recomputed for the value under test so that the *only* thing
    // wrong with the record is the cost - otherwise every case would be refused
    // for the same reason and the table would prove nothing.
    const text = recordText({ schemaVersion: 1, kdf, params, saltHex: base.saltHex,
      saltSha256: sha256Ascii(base.saltHex) });
    const caseRoot = await newCase();
    await put(caseRoot, text);
    const view = await readEngineView(caseRoot);
    const mine = await readSaltRecord(caseRoot);
    assert.equal(mine.kind === 'ok', view.ok === true, `${label}: this side and the engine disagree about acceptance`);
    if (!view.ok) assert.equal(mine.kind === 'refused' ? mine.code : null, view.code, `${label}: different refusal names`);
    assert.equal(checkSaltParams(kdf, params), view.ok === true,
      `${label}: the mirrored bounds disagree with the reader's`);
  }
});

test('the first seal creates the record, and nothing else does', async () => {
  const caseRoot = await newCase();
  // Reading is not creating: a case with no seal has no record until one is asked
  // for, so "absent" must be a state a reader can leave behind.
  assert.deepEqual(await readSaltRecord(caseRoot), { kind: 'absent' });
  assert.equal((await readEngineView(caseRoot)).ok, false, 'a reader left something behind');

  const first = await ensureSaltRecord(caseRoot, { sealed: false });
  assert.equal(first.kind, 'ok', `creating the first record was refused: ${JSON.stringify(first)}`);
  assert.equal(first.created, true, 'the first call must report that it created the record');
  const bytes = await readFile(saltPath(caseRoot));
  assert.equal(saltRecordText(first.record), bytes.toString('utf8'), 'the file is not the record that was reported');
  assert.equal((await readEngineView(caseRoot)).ok, true, 'the engine refuses the record this side created');
  assert.deepEqual(Object.keys(first.record).sort(), PIN.recordFields, 'the record is not the pinned five fields');

  const again = await ensureSaltRecord(caseRoot, { sealed: false });
  assert.equal(again.kind, 'ok');
  assert.equal(again.created, false, 'a second call rewrote the record instead of reusing it');
  assert.equal(again.record.saltHex, first.record.saltHex, 'the salt changed on a second call');
  assert.equal((await readFile(saltPath(caseRoot))).toString('utf8'), bytes.toString('utf8'),
    'the second call left different bytes on disk');
  // A seal that already exists reuses the same record rather than creating one.
  const sealed = await ensureSaltRecord(caseRoot, { sealed: true });
  assert.equal(sealed.kind, 'ok');
  assert.equal(sealed.created, false);
  assert.equal(sealed.record.saltHex, first.record.saltHex);
});

test('a sealed case with no record is refused, not handed a new salt', async () => {
  const caseRoot = await newCase();
  // This is the case §3.4.2.1 separates out.  The salt is what makes the master
  // reproducible; a fresh one under an existing mapping would seal a *new* mapping
  // under a key nothing else in the case agrees with, and would report the whole
  // thing as a first run.
  const refused = await ensureSaltRecord(caseRoot, { sealed: true });
  assert.deepEqual(refused, { kind: 'refused', code: 'SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING' });
  assert.deepEqual(await readSaltRecord(caseRoot), { kind: 'absent' },
    'a refusal created the record it refused to create');
});

test('a damaged record is refused by its own name, and never overwritten', async () => {
  const record = newSaltRecord();
  const damaged = [
    ['a digest of something else', recordText({ ...record, saltSha256: sha256Ascii('deadbeef') }),
      'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
    ['an unsupported kdf', recordText({ ...record, kdf: 'argon2id' }),
      'SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED'],
    ['an extra field', recordText({ ...record, extra: 1 }),
      'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'],
  ];
  for (const [label, text, code] of damaged) {
    const caseRoot = await newCase();
    await put(caseRoot, text);
    // Both states are driven: a damaged record must be refused for being damaged
    // whether or not the case is already sealed, and never be reported as missing
    // - those two send the lawyer to two different fixes.
    for (const sealed of [false, true]) {
      const outcome = await ensureSaltRecord(caseRoot, { sealed });
      assert.deepEqual(outcome, { kind: 'refused', code },
        `${label} (sealed=${sealed}): refused differently, or not at all`);
    }
    assert.equal((await readFile(saltPath(caseRoot))).toString('utf8'), text,
      `${label}: the refusal overwrote the file it refused`);
  }
});

test('two racing first seals end on one salt, and it is the one on disk', async () => {
  const caseRoot = await newCase();
  // The case lock serialises the product's own callers, so this drives the
  // mechanism underneath it: `create` semantics are what make "exactly one record"
  // true, and a loser that silently kept its own salt would produce a mapping its
  // own next run could not open.
  const [left, right] = await Promise.all([
    ensureSaltRecord(caseRoot, { sealed: false }),
    ensureSaltRecord(caseRoot, { sealed: false }),
  ]);
  assert.equal(left.kind, 'ok', `first caller: ${JSON.stringify(left)}`);
  assert.equal(right.kind, 'ok', `second caller: ${JSON.stringify(right)}`);
  assert.equal(left.record.saltHex, right.record.saltHex, 'the two callers walked away with different salts');
  assert.equal([left.created, right.created].filter(Boolean).length, 1,
    'exactly one of the two callers must report having created the record');
  const onDisk = await readSaltRecord(caseRoot);
  assert.equal(onDisk.kind, 'ok');
  assert.equal(onDisk.record.saltHex, left.record.saltHex, 'the file does not carry the salt that was reported');
  assert.equal((await readEngineView(caseRoot)).ok, true, 'the engine refuses the record left by the race');
});
