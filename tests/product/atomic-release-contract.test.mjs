// The atomic-release contract (`atomic-release-v1`, T07.4), graded rather than
// trusted.
//
// The engine is Python and the callers are TypeScript, and what keeps them from
// disagreeing about when a release became visible is this file and the pin it
// reads.  So the questions asked here are the ones a reader would otherwise have
// to take on faith: is the checked-in pin what the engine actually prints, is a
// stop's stage an identity or a comment, do the two languages fold a name the same
// way, and - the one that is invisible - do the two languages *order* a path the
// same way?
//
// That last question is this board's version of the fold problem below it.  The
// manifest lists its entries in `utf8-bytes` order; the other language's own
// comparison is over UTF-16 code units; and the two orders agree on every name that
// appears in a release until one contains a character outside the basic plane.  So
// the corpus carries a pair of names the two rules disagree about, and this file
// asks instead of assuming - a sorted list looks sorted either way.
//
// The three schemas are asked for a *lie* each rather than trusted: every rule
// they carry is in a `superRefine`, `z.toJSONSchema` drops refinements, so an
// honest document that parsed is not evidence about the clause that makes it
// honest.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  ATOMIC_RELEASE_VERSION, PUBLISH_CHECKPOINTS, PUBLISH_CODES, PUBLISH_GUARD_CODES,
  PUBLISH_MANIFEST_NAME, PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGES,
  PUBLISH_STOP_CODES, atomicReleaseContract, publishExtensionOf, publishPlacement,
  publishReleaseIdRefusal, publishVersionPath, releaseJournalSchema, releaseManifestSchema,
  releasePointerSchema,
} from '../../desktop/shared/atomic-release-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/publish/atomic-release-v1.json');
const fixturePath = join(root, 'tests/product/fixtures/atomic-release-cases.json');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const harness = (command, args = []) => {
  const result = spawnSync(python, ['-B', 'tools/review/atomic_release_harness.py', command, ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} must run: ${result.stderr}`);
  return JSON.parse(result.stdout);
};

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const pin = JSON.parse(await readFile(pinPath, 'utf8'));
const engineContract = harness('contract');
const answers = harness('names');

test('the checked-in pin is what both implementations print', () => {
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and
  // `JSON.stringify` disagree about key order, and a check that went red for the
  // printing rather than the content would teach a reader to ignore it.
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(engineContract).sort());
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(atomicReleaseContract).sort());
  const differ = Object.keys(pin).filter((key) => canonical(pin[key]) !== canonical(engineContract[key])
    || canonical(pin[key]) !== canonical(atomicReleaseContract[key]));
  assert.deepEqual(differ, []);
  assert.equal(pin.releaseVersion, ATOMIC_RELEASE_VERSION);
});

test('a stop belongs to exactly one stage and a guard to none of them', () => {
  // One way round is not enough: a code listed under two stages would pass a test
  // that only asked whether every stop appears somewhere, and a stage that had
  // quietly lost an entry would still look like a list.
  const stageOf = (code) => PUBLISH_STAGES.filter((stage) => atomicReleaseContract.stageCodes[stage].includes(code));
  for (const code of PUBLISH_STOP_CODES) assert.equal(stageOf(code).length, 1, `${code} is answered once`);
  const union = PUBLISH_STAGES.flatMap((stage) => atomicReleaseContract.stageCodes[stage]);
  assert.deepEqual([...union].sort(), [...PUBLISH_STOP_CODES].sort());
  assert.equal(union.length, PUBLISH_STOP_CODES.length, 'no stop is answered twice');
  for (const code of PUBLISH_GUARD_CODES) {
    assert.equal(stageOf(code).length, 0, `${code} belongs to no stage`);
    assert.ok(PUBLISH_CODES.includes(code), `${code} is in the code list`);
    assert.ok(!PUBLISH_STOP_CODES.includes(code), `${code} is not a stop`);
  }
  assert.deepEqual([...PUBLISH_CODES].sort(),
    [...PUBLISH_STOP_CODES, ...PUBLISH_GUARD_CODES].sort());
  // The stages are four names a reader may be sent looking under, and the guards
  // are printed beside them precisely so that a guard cannot be deleted unnoticed.
  assert.deepEqual([...PUBLISH_STAGES], pin.stages);
  assert.deepEqual([...PUBLISH_CHECKPOINTS], pin.checkpoints);
  assert.equal(PUBLISH_CHECKPOINTS.length, 8);
});

test('the engine and this file answer one name and one version number the same way', () => {
  // A fold that only ever ran against one corpus has been compared with itself,
  // not with the other language.  The battery holds a full-width name, a
  // two-dot name, a name with no dot and a full-width directory, so both halves of
  // the extension rule and both halves of the placement rule answer for a name of
  // their own.
  const names = answers.names;
  assert.ok(names.length >= 12, `${names.length} names were answered`);
  for (const answer of names) {
    assert.equal(answer.extension, publishExtensionOf(answer.name), `${answer.name} extension`);
    assert.deepEqual(answer.extensions, [...(publishPlacement(answer.directory) ?? [])],
      `${answer.name} in ${answer.directory}`);
  }
  // Both answers of both questions have to occur, or "they agree" is a statement
  // about a corpus where nothing was ever decided.
  assert.ok(names.some((answer) => answer.extension === ''), 'a name with no extension is in the battery');
  assert.ok(names.some((answer) => answer.extensions.length === 0), 'a directory outside the layout is too');
  assert.ok(names.some((answer) => answer.extensions.includes(answer.extension)), 'a name that crosses is');
  assert.ok(names.some((answer) => answer.extensions.length > 0
    && !answer.extensions.includes(answer.extension)), 'and so is a misplaced one');
  const numbers = answers.releaseIds;
  assert.ok(numbers.length >= 16, `${numbers.length} release-number shapes were answered`);
  for (const answer of numbers) {
    assert.equal(answer.refused, publishReleaseIdRefusal(answer.releaseId) !== null,
      `${JSON.stringify(answer.releaseId)}`);
  }
  assert.ok(numbers.some((answer) => !answer.refused), 'an honest number is in the battery');
  assert.ok(numbers.filter((answer) => answer.refused).length >= 8, 'and so are the shapes that fail');
  // The version path is derivable from the number, which is why a pointer carrying
  // any other path is a document this layer could not have written.
  assert.equal(publishVersionPath('release_2026-09'), 'versions/release_2026-09');
});

test('the two order rules disagree about a name the corpus carries', () => {
  // The rule is printed in the pin, and a rule a corpus cannot see is a rule
  // nothing measures: both orders are sorted, so a manifest looks right either way
  // until a name contains a character outside the basic plane.
  const orderNames = fixture.orderNames;
  assert.ok(Array.isArray(orderNames) && orderNames.length >= 2, 'the corpus holds an ordering pair');
  assert.equal(pin.pathOrder, 'utf8-bytes');
  assert.equal(pin.pathCase, 'insensitive');
  assert.equal(pin.nameRule, 'nfkc-then-ascii-lowercase');
  const byBytes = [...orderNames].sort((left, right) =>
    Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8')));
  const byUnits = [...orderNames].sort();
  assert.deepEqual(byBytes, orderNames, 'the pair is written in the order the contract prints');
  assert.notDeepEqual(byBytes, byUnits, 'the other language would sort the same pair the other way round');
});

test('the three shapes refuse the lies they are written against', () => {
  const pointer = {
    schemaVersion: 1, releaseVersion: ATOMIC_RELEASE_VERSION,
    releaseId: fixture.releases[0].releaseId, manifestDigest: 'a'.repeat(64),
    versionPath: publishVersionPath(fixture.releases[0].releaseId), previousReleaseId: null,
  };
  // Written by hand rather than read off a release, and written in the order the
  // contract prints: `AGENT.md` before `documents/x.md` before `index.json` is
  // what comparing the paths byte by byte gives, and it is *not* what a sort of
  // the same three names gives (`AGENT.md` < `index.json` < `documents/x.md`).
  // A hand-written document that only looked sorted would fail this file's own
  // first assertion, which is how the ordering clause gets a witness.
  const manifest = {
    schemaVersion: 1, releaseVersion: ATOMIC_RELEASE_VERSION,
    releaseId: fixture.releases[0].releaseId,
    entries: [{ path: 'AGENT.md', byteSize: 1, digest: 'c'.repeat(64) },
      { path: 'documents/x.md', byteSize: 1, digest: 'b'.repeat(64) },
      { path: 'index.json', byteSize: 1, digest: 'a'.repeat(64) }],
    counts: { entryCount: 3, byteCount: 3 },
    contentDigest: 'd'.repeat(64),
    provenance: { sourcePlanDigest: null, indexDigest: null, reportDigest: null },
  };
  const journal = { schemaVersion: 1, releaseVersion: ATOMIC_RELEASE_VERSION,
    state: 'idle', releaseId: null, staging: null };
  // The honest documents parse: a shape nobody can satisfy is not a shape.
  assert.ok(releasePointerSchema.safeParse(pointer).success);
  assert.ok(releaseManifestSchema.safeParse(manifest).success);
  assert.ok(releaseJournalSchema.safeParse(journal).success);
  const lies = [
    ['the version path is not the one the number implies',
      releasePointerSchema, { ...pointer, versionPath: 'versions/somebody-else' }],
    ['a release is its own predecessor',
      releasePointerSchema, { ...pointer, previousReleaseId: pointer.releaseId }],
    ['the counts are not what they count',
      releaseManifestSchema, { ...manifest, counts: { entryCount: 3, byteCount: 2 } }],
    ['the entries are not in bytes order',
      releaseManifestSchema, { ...manifest, entries: [...manifest.entries].reverse() }],
    // Two rules refuse this one and either would do: a name outside the layout is
    // not an entry, and the manifest is not part of the tree it describes.  The
    // clause that says the second is therefore a second line of defence rather
    // than the one this lie isolates - kept because the engine keeps the same rule
    // when it walks a candidate, and stated here so that a reader does not count
    // this lie as a witness for a clause no document can reach on its own.
    ['the manifest describes itself',
      releaseManifestSchema, { ...manifest, entries: [...manifest.entries,
        { path: PUBLISH_MANIFEST_NAME, byteSize: 1, digest: 'e'.repeat(64) }]
        .sort((left, right) => Buffer.compare(Buffer.from(left.path, 'utf8'),
          Buffer.from(right.path, 'utf8'))) }],
    ['an idle journal names a release',
      releaseJournalSchema, { ...journal, state: 'idle', releaseId: pointer.releaseId }],
    ['a committed journal names no release',
      releaseJournalSchema, { ...journal, state: 'committed', releaseId: null }],
    ['a staging journal has no staging name',
      releaseJournalSchema, { ...journal, state: 'staging', releaseId: null, staging: 'x' }],
  ];
  for (const [why, schema, document] of lies) {
    assert.equal(schema.safeParse(document).success, false, why);
  }
  // The two bounds are policy constants, printed so that a caller reading the pin
  // knows what this layer will refuse rather than discovering it by trying.
  assert.equal(pin.maxEntries, PUBLISH_MAX_ENTRIES);
  assert.equal(pin.maxFileBytes, PUBLISH_MAX_FILE_BYTES);
  assert.deepEqual(pin.contentDigestExcludes, [PUBLISH_MANIFEST_NAME]);
});

test('the corpus is what its generator produces', () => {
  const run = spawnSync(process.execPath, ['tools/review/make-atomic-release-fixtures.mjs', '--check'],
    { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const pinRun = spawnSync(process.execPath, ['tools/review/export-atomic-release-contracts.mjs', '--check'],
    { cwd: root, encoding: 'utf8' });
  assert.equal(pinRun.status, 0, pinRun.stderr || pinRun.stdout);
  assert.equal(fixture.releaseVersion, ATOMIC_RELEASE_VERSION);
  assert.equal(fixture.releases.length, 3, 'three releases, so "the previous one" is a different tree');
  assert.deepEqual(fixture.rootFiles, [...atomicReleaseContract.rootFiles]);
});
