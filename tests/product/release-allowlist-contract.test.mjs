// The release-allowlist contract (`release-allowlist-v1`, T07.3), graded rather
// than trusted.
//
// The engine is Python and the callers are TypeScript, and the only thing keeping
// them from disagreeing about what a release *is* is this file and the pin it
// reads.  So the questions asked here are the ones a reader would otherwise have
// to take on faith: is the checked-in pin what the engine actually prints, are the
// schemas rules that refuse a falsified plan rather than descriptions that happen
// to fit the real one, and - the one that would be invisible - do the two
// languages fold a name the same way?
//
// That last question is why this board is shaped the way it is.  A fold is a rule
// nobody sees: `casefold` answers `ss` for `ß` and `toLowerCase` does not, and the
// two never disagree on any name that appears in a release until the day one does.
// So the fold is printed in the pin as `nfkc-then-ascii-lowercase`, the corpus
// carries both shapes it *can* reach (a fullwidth spelling and an uppercase one),
// and this file asks the two implementations about the same forty-one names
// instead of asking each about its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import test, { after } from 'node:test';
import {
  RELEASE_ALLOWED_EXTENSIONS, RELEASE_ALLOWLIST_VERSION, RELEASE_ENTRY_KINDS,
  RELEASE_EXCLUSION_CODES, RELEASE_GUARD_CODES, RELEASE_STAGES, RELEASE_STOP_CODES,
  foldReleaseName, releaseAllowlistContract, releaseExtensionOf, releaseMatchingMarkers,
  releaseNameVerdict, releasePlanSchema, releaseRecordSchema,
} from '../../desktop/shared/release-allowlist-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/publish/release-allowlist-v1.json');
const fixturePath = join(root, 'tests/product/fixtures/release-allowlist-materials.json');
const harnessPath = join(root, 'tools/review/release_allowlist_harness.py');
const tempParent = realpathSync(tmpdir());
const ownedRoot = await mkdtemp(join(tempParent, 'wb08-allowlist-contract-'));
const ownedIdentity = lstatSync(ownedRoot, { bigint: true });
function assertOwnedRoot() {
  const part = relative(tempParent, ownedRoot);
  assert.ok(!isAbsolute(part) && /^wb08-allowlist-contract-[A-Za-z0-9]+$/u.test(part));
  assert.equal(dirname(ownedRoot), tempParent);
  assert.equal(realpathSync(ownedRoot), ownedRoot, 'the fixture root must retain its real path');
  const current = lstatSync(ownedRoot, { bigint: true });
  assert.ok(current.isDirectory() && !current.isSymbolicLink());
  assert.equal(current.dev, ownedIdentity.dev);
  assert.equal(current.ino, ownedIdentity.ino, 'the fixture root must retain its created identity');
  for (let path = ownedRoot; ; path = dirname(path)) {
    assert.equal(lstatSync(path).isSymbolicLink(), false, 'fixture ancestors must not be reparse links');
    if (dirname(path) === path) break;
  }
}
assertOwnedRoot();
after(async () => {
  assertOwnedRoot();
  await rm(ownedRoot, { recursive: true });
  assert.equal(existsSync(ownedRoot), false, 'the owned fixture and its in-scope junction must be removed');
});
// Load the real harness without its CLI entry point, then redirect only its
// synthetic material root. REPO, FIXTURE, main and the production functions stay
// those of the actual checked-in harness; the shared .runtime BASE is untouched.
const isolatedHarness = [
  'import os,runpy,sys',
  'owned=os.path.abspath(sys.argv[2])',
  'assert os.path.realpath(owned)==owned and os.path.isdir(owned) and not os.path.islink(owned)',
  'scope=runpy.run_path(sys.argv[1],run_name="wb08_allowlist_contract_fixture")',
  'main=scope["main"]',
  'main.__globals__["BASE"]=owned',
  'raise SystemExit(main([sys.argv[1],*sys.argv[3:]]))',
].join('\n');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const harness = (command, input, args = []) => {
  assertOwnedRoot();
  assert.ok(['contract', 'names', 'case'].includes(command), 'this test never runs the shared sweep');
  if (command === 'case') assert.ok(args.length === 1 && ['release', 'junction'].includes(args[0]));
  const result = spawnSync(python, ['-B', '-c', isolatedHarness, harnessPath, ownedRoot, command, ...args],
    { cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8:backslashreplace', PYTHONUTF8: '1' } });
  assert.equal(result.status, 0, `${command} must run: ${result.stderr}`);
  return JSON.parse(result.stdout);
};

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const names = harness('names');
const release = harness('case', undefined, ['release']);
const junction = harness('case', undefined, ['junction']);

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const engine = harness('contract');
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and
  // `JSON.stringify` disagree about key order, and a check that went red for the
  // printing rather than the content would teach a reader to ignore it.
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(engine).sort(),
    'the engine prints exactly the keys the pin carries');
  for (const key of Object.keys(pin))
    assert.equal(canonical(pin[key]), canonical(engine[key]), `pin and engine disagree about ${key}`);
  // And the pin is the TypeScript contract's own value, so the document a caller
  // reads is not a third opinion.
  assert.equal(canonical(pin), canonical(releaseAllowlistContract),
    'the checked-in pin is the TypeScript contract, printed');
  assert.equal(pin.allowlistVersion, RELEASE_ALLOWLIST_VERSION);
});

test('the contract says which codes a caller can be refused at and which are guards', () => {
  // The guards are *in* the printed list on purpose: a guard nobody can see is a
  // guard a later change can delete unnoticed.  But they are not a stage - a
  // guard says this layer contradicted itself, which is never something a caller
  // did - so the two lists have to be printed and kept apart.
  const contract = releaseAllowlistContract;
  assert.deepEqual([...contract.codes].sort(),
    [...RELEASE_STOP_CODES, ...RELEASE_EXCLUSION_CODES, ...RELEASE_GUARD_CODES].sort());
  assert.equal(new Set(contract.codes).size, contract.codes.length, 'no code is printed twice');
  assert.deepEqual([...contract.stages], [...RELEASE_STAGES]);
  for (const guard of RELEASE_GUARD_CODES)
    assert.ok(!contract.stages.includes(guard), `${guard} is not a stage`);
  for (const code of contract.codes)
    assert.ok(contract.messages[code]?.trim(), `${code} has no sentence`);
  // The layout is a pair per directory: the extension alone does not say where a
  // file belongs, so "materials are `.md`" would publish a `.md` in `assets`.
  assert.deepEqual(contract.layout, [
    { directory: 'documents', extensions: ['.md'] },
    { directory: 'tables', extensions: ['.json'] },
    { directory: 'assets', extensions: ['.png'] },
  ]);
  // The union of the layout, in the order the engine sorts it.  Written out here
  // as well, because "the two lists are equal" and "the list is the layout's
  // union" are two claims and a list computed on both sides would only test the
  // first.
  assert.deepEqual([...RELEASE_ALLOWED_EXTENSIONS], ['.json', '.md', '.png']);
  assert.deepEqual([...new Set(contract.layout.flatMap((entry) => entry.extensions))].sort(),
    [...RELEASE_ALLOWED_EXTENSIONS], 'the allowed extensions are the layout\u2019s own');
  // One kind per laid-out directory: a plan whose `kind` had gained a fourth
  // spelling would fail to parse and be read as a malformed plan rather than as a
  // vocabulary that grew.
  assert.deepEqual([...RELEASE_ENTRY_KINDS], ['document', 'table', 'asset']);
  assert.equal(RELEASE_ENTRY_KINDS.length, contract.layout.length,
    'a kind per directory, so a layout that grew a directory has to say what it holds');
});

test('the fixture is what its generator produces and its battery covers the vocabulary', () => {
  const generated = spawnSync(process.execPath, ['tools/review/make-release-allowlist-fixtures.mjs', '--check'],
    { cwd: root, encoding: 'utf8' });
  assert.equal(generated.status, 0, `the fixture must match its generator: ${generated.stdout}`);
  const vocabulary = releaseAllowlistContract;
  const declared = [...vocabulary.privateTokens, ...vocabulary.privateParts,
    ...vocabulary.privatePrefixes, ...vocabulary.privateSuffixes];
  assert.equal(fixture.battery.length, declared.length,
    'every marker in the vocabulary has a name of its own');
  assert.deepEqual(fixture.battery.map((entry) => entry.marker).sort(), [...declared].sort());
  // Each one fires *alone*: a battery where twelve of thirteen markers only ever
  // fire alongside another would not say which word is load-bearing.
  for (const entry of fixture.battery) {
    assert.deepEqual(releaseMatchingMarkers(entry.name), [entry.marker],
      `${entry.name} should hit exactly its own marker`);
  }
  for (const entry of fixture.accepted) {
    assert.deepEqual(releaseMatchingMarkers(entry.name), [],
      `${entry.name} is an honest name and must hit nothing`);
  }
});

test('the fold reaches exactly the two shapes it says it does', () => {
  assert.equal(releaseAllowlistContract.nameRule, 'nfkc-then-ascii-lowercase');
  assert.equal(foldReleaseName('ＡＢＣ'), 'abc', 'a fullwidth spelling folds to ASCII');
  assert.equal(foldReleaseName('INTERNAL-清单.md'), 'internal-清单.md', 'uppercase folds');
  // And the library calls that are *not* used, measured rather than described:
  // `casefold` would answer 'ss' here, `toLowerCase` would answer 'i̇' below.
  assert.equal(foldReleaseName('ß'), 'ß');
  assert.equal(foldReleaseName('İ'), 'İ');
  const mismatched = names.filter((answer) => foldReleaseName(answer.name) !== answer.folded);
  assert.deepEqual(mismatched, [], 'both languages fold the same forty-one names the same way');
});

test('an ASCII marker is a whole word and a Chinese marker is a substring', () => {
  // The whole-word side, with the names a real release carries: these contain the
  // letters of `raw` and `temp` without containing the words.  Each is asked about
  // the directory it actually sits in, because "allowed" and "misplaced" are two
  // different answers and only one of them is about the name.
  for (const honest of [['withdrawal-notice.md', 'documents'], ['drafts.md', 'documents'],
    ['原件说明.md', 'documents'], ['示意图-drawing.png', 'assets'],
    ['template-附表.png', 'assets']])
    assert.equal(releaseNameVerdict(honest[0], honest[1]).code, null,
      `${honest[0]} must be allowed where it sits`);
  for (const entry of fixture.accepted)
    assert.equal(releaseNameVerdict(entry.name, entry.directory).code, null,
      `${entry.name} is an honest control`);
  // The substring side: a Chinese marker written in the middle of a longer name is
  // still the marker, because a Chinese name has no word boundary to test.
  for (const refused of ['会议内部纪要.md', '会议报价纪要.md'])
    assert.equal(releaseNameVerdict(refused, 'documents').code, 'SENSITIVE_RELEASE_NAME_IS_PRIVATE');
  // And the same directory question, asked the other way round: a `.md` in
  // `assets` is not a private name and not an unknown extension.
  assert.equal(releaseNameVerdict('附表.md', 'assets').code, 'SENSITIVE_RELEASE_MISPLACED_MATERIAL');
  // `drafts.md` is allowed because `drafts` is not the word `draft`; `drafts` as a
  // directory is refused because it is not in the layout.  Two answers about one
  // spelling, which is what makes the whole-word rule a rule.
  assert.equal(releaseNameVerdict('附表.md', 'drafts').code, 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED');
  assert.equal(releaseAllowlistContract.markerRule,
    'ascii-marker-is-a-whole-word-chinese-marker-is-a-substring');
});

test('the extension is the last dot, and a leading dot names the file', () => {
  assert.equal(releaseAllowlistContract.extensionRule, 'last-dot');
  assert.equal(releaseExtensionOf('archive.md.bak'), '.bak');
  assert.equal(releaseExtensionOf('说明.MD'), '.md');
  assert.equal(releaseExtensionOf('材料'), '');
  // `.DS_Store` has no extension at all - `splitext` agrees - and it is refused by
  // the name rule long before the extension is asked about.
  assert.equal(releaseExtensionOf('.DS_Store'), '');
  const mismatched = names.filter((answer) => releaseExtensionOf(answer.name) !== answer.extension);
  assert.deepEqual(mismatched, [], 'both languages read the same extension off every name');
});

test('the two languages pass one verdict on one battery of names', () => {
  assert.ok(names.length >= 41, `the battery is ${names.length} names`);
  const differing = names.map((answer) => {
    const mine = releaseNameVerdict(answer.name, answer.directory);
    return canonical({ folded: foldReleaseName(answer.name), markers: releaseMatchingMarkers(answer.name),
      extension: releaseExtensionOf(answer.name), code: mine.code })
      === canonical({ folded: answer.folded, markers: answer.markers,
        extension: answer.extension, code: answer.code })
      ? null : `${answer.name}: TypeScript ${mine.code} vs Python ${answer.code}`;
  }).filter(Boolean);
  assert.deepEqual(differing, []);
  assert.equal(names.filter((answer) => answer.code === null).length, fixture.accepted.length,
    'exactly the honest controls are allowed');
  assert.deepEqual(names.filter((answer) => answer.expected === 'refused'
    && answer.code !== 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'), [],
  'every marker name is refused by the name rule, not by a rule that came after it');
});

test('the schemas refuse a falsified plan rather than describing a real one', () => {
  const plan = release.plan;
  assert.ok(releasePlanSchema.safeParse(plan).success, 'the engine plan is one the renderer would draw');
  const copy = () => JSON.parse(JSON.stringify(plan));
  // A path nobody declared as the place it sits in.
  const outOfLayout = copy();
  outOfLayout.copies[0].path = 'notes/' + outOfLayout.copies[0].path.split('/').pop();
  assert.ok(!releasePlanSchema.safeParse(outOfLayout).success, 'a path outside the layout is refused');
  // Two entries with one path: the count would still add up and the release would
  // still hold the name once.
  const duplicated = copy();
  duplicated.copies[1].path = duplicated.copies[0].path;
  assert.ok(!releasePlanSchema.safeParse(duplicated).success, 'a repeated path is refused');
  // A count that is not the sum of what it names.
  const miscounted = copy();
  miscounted.counts.copyCount += 1;
  assert.ok(!releasePlanSchema.safeParse(miscounted).success, 'a count that is not the sum is refused');
  // An unknown key: this shape is closed, so a plan that grew a field without a
  // contract change is a plan a caller has never agreed to read.
  const extended = copy();
  extended.somethingNew = true;
  assert.ok(!releasePlanSchema.safeParse(extended).success, 'an undeclared key is refused');
});

test('the schema refuses a record whose target count is not its list of copies', () => {
  const document = release.outcome.record;
  assert.ok(releaseRecordSchema.safeParse(document).success,
    'the record the engine returned is one the renderer would draw');
  const wrong = JSON.parse(JSON.stringify(document));
  wrong.targetEntryCount += 1;
  assert.ok(!releaseRecordSchema.safeParse(wrong).success,
    'the target holds the copies and nothing else, so the two numbers are one number');
});

test('the three families the task names each come back with a code of their own', () => {
  // An unknown extension, a private name and a name that is only misplaced: three
  // answers, not one "not allowed" for everything.
  const refused = new Map((release.plan.refused ?? []).map((item) => [item.path, item.code]));
  assert.equal(refused.get('documents/notes.txt'), 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED');
  assert.equal(refused.get('documents/内部纪要.md'), 'SENSITIVE_RELEASE_NAME_IS_PRIVATE');
  assert.equal(refused.get('assets/附表.md'), 'SENSITIVE_RELEASE_MISPLACED_MATERIAL');
  // And the link is not one more exclusion: it stops the run, and the run writes
  // nothing - which is why the junction case has no plan to be refused by.
  assert.equal(junction.outcome.stop, 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK');
  assert.equal(junction.outcome.record, undefined);
  assert.deepEqual(junction.outcome.target, {});
});

test('the engine copies the entries it declared and nothing else', () => {
  const record = release.outcome.record;
  const declared = release.plan.copies.map((entry) => entry.path).sort();
  assert.deepEqual(record.copied.map((entry) => entry.path).sort(), declared);
  assert.equal(record.targetEntryCount, declared.length);
  // The target was enumerated a second time by the harness, by `listdir` and by
  // digest, so this is not the record agreeing with itself.
  assert.deepEqual(Object.keys(release.outcome.target).sort(), declared);
  assert.ok(declared.length > 0);
  // The source holds more than the target: the refused entries stayed behind.
  assert.ok(Object.keys(release.materialised).length > declared.length);
});
