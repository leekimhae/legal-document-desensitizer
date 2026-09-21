// The case's review-day salt (WB-03's first decision).
//
// Four claims, and each of them is a refusal somewhere rather than a property of
// a variable: the record is created once and reused; its spelling is enforced, so
// "a record we wrote" and "a record somebody edited" are mechanically apart; a
// damaged record is refused *without being replaced*; and a case that already
// has a trail and no salt is refused instead of being handed a fresh one, because
// a fresh salt re-names every value the trail records and would report the damage
// as a first run.
//
// The placement claim is checked here too, and it is the reason the user's choice
// is worth anything: the salt lives outside the audit directory, so a reader who
// has copied only `04_审计与恢复` holds names of values rather than a way to
// confirm a guess at one.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  REVIEW_SALT_NAME, REVIEW_SALT_RELATIVE, REVIEW_SALT_SECTION, REVIEW_SALT_VERSION,
  classifyReviewSalt, classifyReviewSaltText, ensureReviewSalt, newReviewSaltRecord,
  readReviewSalt, reviewSaltText, reviewSaltValue,
} from '../../desktop/electron/case/review-salt.ts';
import { saltDigest } from '../../desktop/electron/case/passphrase-record.ts';
import { SALT_FILE_RELATIVE } from '../../desktop/electron/case/passphrase-record.ts';

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const fileOf = (caseRoot) => join(caseRoot, ...REVIEW_SALT_RELATIVE.split('/'));

async function caseRoot(t, name = 'wb03-review-salt-') {
  const root = await mkdtemp(join(tmpdir(), name));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, REVIEW_SALT_SECTION), { recursive: true });
  return root;
}

test('the salt record is created once, spelled canonically, and reused', async (t) => {
  const root = await caseRoot(t);
  const first = await ensureReviewSalt(root, { hasTrail: false });
  assert.equal(first.kind, 'ok');
  assert.equal(first.created, true);
  assert.ok(HEX32.test(first.record.saltHex));
  assert.ok(HEX64.test(first.record.saltSha256));
  // Recomputed, not trusted: the digest is over the *text* of the hex, the same
  // rule `passphrase.salt_digest` and `vault.envelope_receipt` use.  A second
  // algorithm for a same-named reading would disagree forever and look like
  // tampering.
  assert.equal(first.record.saltSha256, saltDigest(first.record.saltHex));
  assert.equal(first.record.saltVersion, REVIEW_SALT_VERSION);

  const bytes = await readFile(fileOf(root), 'utf8');
  assert.equal(bytes, reviewSaltText(first.record), 'the file is the canonical spelling, byte for byte');
  assert.equal(bytes.endsWith('\n'), true);
  assert.equal(bytes.includes('\r'), false);
  assert.equal((bytes.match(/\n/g) ?? []).length, 1, 'exactly one trailing LF');
  const parsed = JSON.parse(bytes.trim());
  assert.deepEqual(Object.keys(parsed), ['saltHex', 'saltSha256', 'saltVersion', 'schemaVersion']);

  // Reuse is the normal case, and it is a reuse rather than a re-draw: regenerating
  // would re-name every value a trail records.
  const second = await ensureReviewSalt(root, { hasTrail: true });
  assert.equal(second.kind, 'ok');
  assert.equal(second.created, false);
  assert.equal(second.record.saltHex, first.record.saltHex);
  assert.equal(reviewSaltValue(second.record), first.record.saltHex);

  // "Survives a restart" is a claim about the file, so it is measured by reading
  // it through a fresh call rather than through the value that was just made.
  const reread = await readReviewSalt(root);
  assert.equal(reread.kind, 'ok');
  assert.deepEqual(reread.record, first.record);
});

test('the salt is not the mapping key’s salt, and not in the audit directory', async (t) => {
  const root = await caseRoot(t);
  await ensureReviewSalt(root, { hasTrail: false });
  // Domain separation, stated where it can be read: §3.4.2.2 says this salt and
  // the mapping key's are unrelated and the second may not be borrowed for the
  // first.
  assert.notEqual(REVIEW_SALT_RELATIVE, SALT_FILE_RELATIVE);
  assert.equal(REVIEW_SALT_SECTION, '00_任务配置');
  assert.equal(REVIEW_SALT_RELATIVE, `${REVIEW_SALT_SECTION}/${REVIEW_SALT_NAME}`);
  assert.equal(REVIEW_SALT_RELATIVE.startsWith('04_审计与恢复'), false,
    'the salt must not sit beside the trail it names');
  // The placements are two different files on disk, not one file named twice.
  assert.equal(await readReviewSalt(root).then((read) => read.kind), 'ok');
  assert.equal((await readFile(fileOf(root), 'utf8')).includes('saltHex'), true);
});

test('a damaged record is refused by reason, and never replaced', async (t) => {
  const root = await caseRoot(t);
  const good = newReviewSaltRecord();
  const original = reviewSaltText(good);
  const damaged = [
    ['not json', '{ not json'],
    ['an array', '[]'],
    ['an extra key', `${JSON.stringify({ ...good, extra: 1 }).slice(0, -1)},"extra":1}`],
    ['a missing key', JSON.stringify({ saltHex: good.saltHex, saltSha256: good.saltSha256 })],
    ['a digest that disagrees with its salt', reviewSaltText({ ...good, saltSha256: 'f'.repeat(64) })],
    ['an unknown salt version', reviewSaltText({ ...good, saltVersion: 'sensitive-review-salt-v2' })],
    ['an unknown schema version', reviewSaltText({ ...good, schemaVersion: 2 })],
    ['a salt of the wrong length', reviewSaltText({ ...good, saltHex: 'a'.repeat(30) })],
    ['not the canonical spelling', `${JSON.stringify(JSON.parse(original.trim()), null, 2)}\n`],
    ['an interior newline', `${original.slice(0, -1)}\n\n`],
    ['carriage returns', `${original.replace('\n', '\r\n')}`],
  ];
  for (const [why, text] of damaged) {
    await writeFile(fileOf(root), text);
    const read = await readReviewSalt(root);
    assert.equal(read.kind, 'damaged', `${why}: expected a damaged record, got ${read.kind}`);
    assert.equal(typeof read.reason, 'string');
    const ensured = await ensureReviewSalt(root, { hasTrail: false });
    assert.equal(ensured.kind, 'refused', `${why}: a damaged record must not license a new one`);
    assert.equal(ensured.reason, 'damaged');
    // Not replaced: the bytes on disk are still the bytes that were put there, so
    // the damage is still there to be looked at.
    assert.equal(await readFile(fileOf(root), 'utf8'), text, `${why}: the record was rewritten`);
  }
  // ... and restoring the good record restores the case.
  await writeFile(fileOf(root), original);
  const restored = await readReviewSalt(root);
  assert.equal(restored.kind, 'ok');
  assert.deepEqual(restored.record, good);
});

test('a lost salt under an existing trail is refused, and nothing is created', async (t) => {
  const root = await caseRoot(t);
  // Nothing on disk, and the case already has a trail: this is the state the
  // design separates from "never sealed" for the same reason.
  const refused = await ensureReviewSalt(root, { hasTrail: true });
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.reason, 'lost');
  // The refusal is not allowed to leave a fresh salt behind: afterwards the case
  // would have a salt whose fingerprint matches nothing in the trail.
  assert.equal((await readReviewSalt(root)).kind, 'absent');
  await assert.rejects(readFile(fileOf(root)), { code: 'ENOENT' });
  // Reading it is a read: it reports the absence and writes nothing either.
  assert.equal((await readReviewSalt(root)).kind, 'absent');
  await assert.rejects(readFile(fileOf(root)), { code: 'ENOENT' });
});

test('the classifiers answer about the record and about its spelling, separately', async () => {
  const good = newReviewSaltRecord();
  assert.deepEqual(classifyReviewSalt(JSON.parse(reviewSaltText(good).trim())), { ok: true, record: good });
  // A record that is right as a record but written with two spaces is refused on
  // the text side, and one that is wrong as a record is refused on the object
  // side - two different readings, so a reader can tell which check failed.
  assert.equal(classifyReviewSaltText(reviewSaltText(good)).ok, true);
  assert.equal(classifyReviewSaltText(reviewSaltText(good).replace('{"saltHex"', '{ "saltHex"')).ok, false);
  assert.equal(classifyReviewSalt({ ...good, saltVersion: 'other' }).ok, false);
  assert.equal(classifyReviewSalt(null).ok, false);
  assert.equal(classifyReviewSalt([]).ok, false);
});
