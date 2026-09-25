// T09.1 artefact contract.  The acceptance run proves the six categories are
// green on this machine at this moment; this file proves that the *evidence*
// can still be read as evidence.  The two are separate on purpose: a run can be
// honest and its artefact stale, and a stale artefact is what a reader actually
// receives.
//
// The distinction that matters here is between "the suites passed" and "the
// suites that exist were the ones that ran".  The first is a reading; the
// second is a claim about a set, and it decays every time somebody adds a test
// file.  So the artefact is re-checked against a fresh walk of the test roots
// rather than against the counts it recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATEGORY_NAMES, CLOSING_CHECK, KNOWN_RED_REGISTER, MALICIOUS_KINDS, MEMBERSHIP, TEST_ROOTS,
} from '../../tools/regression/categories.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T09.1/full-regression-acceptance.json');
const taskBookPath = join(root, 'docs/产品设计与分阶段任务书.md');
const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const toPosix = (value) => value.split(sep).join('/');

const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

function walkTests() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile()) continue;
      if (!(entry.name.endsWith('.test.mjs') || /^test_.+\.py$/.test(entry.name))) continue;
      found.push(toPosix(relative(root, full)));
    }
  };
  for (const area of TEST_ROOTS) walk(join(root, area));
  return found.sort();
}

test('the regression artefact is a completed run and its status is derived from its own checks', () => {
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.task, 'T09.1');
  assert.equal(artifact.mode, 'full');
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.syntheticOnly, true);
  assert.ok(Array.isArray(artifact.checks) && artifact.checks.length > 0);
  // `status` must be a function of `checks`, never an independent assertion.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
});

test('every regression check explains itself in one line and a failed one says so', () => {
  for (const check of artifact.checks) {
    assert.equal(typeof check.id, 'string');
    assert.ok(check.id.length > 0, 'check id must not be empty');
    assert.equal(typeof check.ok, 'boolean');
    assert.equal(typeof check.detail, 'string');
    assert.ok(check.detail.length > 0, `${check.id}: detail must be non-empty`);
    assert.ok(!check.detail.includes('\n'), `${check.id}: detail must be a single line`);
    assert.ok(check.detail.length <= 400, `${check.id}: detail must stay under 400 characters`);
    // A failing check whose sentence reads like a success sentence is the
    // failure mode this assertion exists for: the artefact is handed to a
    // reader exactly when something failed.
    if (!check.ok) assert.match(check.detail, /未|没有|不|无|却|多出|失败|红|空/,
      `${check.id}: a failing check must state the negative`);
  }
});

test('the six category names in the artefact are the task book T09.1 row own words, in order', () => {
  const row = readFileSync(taskBookPath, 'utf8').split(/\r?\n/).find((line) => line.startsWith('| T09.1 |'));
  assert.ok(row, 'the task book must still carry a T09.1 row');
  const cell = row.split('|')[3];
  const inOrder = CATEGORY_NAMES.filter((name) => cell.includes(name))
    .sort((left, right) => cell.indexOf(left) - cell.indexOf(right));
  assert.deepEqual(inOrder, CATEGORY_NAMES);
  assert.deepEqual(artifact.plan.categoryNamesFromTaskBook, CATEGORY_NAMES);
  assert.deepEqual(artifact.plan.categoryNamesRequired, CATEGORY_NAMES);
  assert.deepEqual(artifact.measurements.byCategory.map((entry) => entry.name), CATEGORY_NAMES);
});

test('every member file of a category has exactly one reading, and no reading is a stranger', () => {
  // The counts inside an artefact are all derived from `targets`, so an artefact
  // whose `targets` lost an entry still adds up: `filesMeasured` would agree with
  // the shorter list, and the category would still look measured.  The only way
  // to see a missing reading is to check it against the membership, which lives
  // outside the artefact.  This is the assertion that closes that hole.
  for (const entry of artifact.measurements.byCategory) {
    const expected = MEMBERSHIP[entry.name].filter((file) => file !== CLOSING_CHECK);
    const recorded = entry.targets.map((target) => target.file);
    assert.deepEqual(expected.filter((file) => !recorded.includes(file)), [],
      `${entry.name}: member files with no reading at all`);
    assert.deepEqual(recorded.filter((file) => !expected.includes(file)), [],
      `${entry.name}: readings for files that are not members`);
    assert.equal(new Set(recorded).size, recorded.length, `${entry.name}: a file was read twice`);
    // "One reading" is stronger than "one entry": an entry may be the record of
    // an attempt that ran out of budget, which is not a reading.
    for (const target of entry.targets)
      assert.equal(typeof target.measuredAt, 'string', `${entry.name}/${target.file}: entry without a reading`);
  }
});

test('measured long case chains receive bounded time and finish with real readings', () => {
  const targets = artifact.measurements.byCategory.flatMap((entry) => entry.targets);
  const minimumMinutes = new Map([
    ['tests/product/case-controller-chain.test.mjs', 12],
    ['tests/product/case-engine-integration.test.mjs', 25],
    ['tests/product/decision-regroup.test.mjs', 12],
    ['tests/product/manual-case-chain.test.mjs', 12],
    ['tests/product/region-case-chain.test.mjs', 35],
  ]);
  for (const [file, minutes] of minimumMinutes) {
    const target = targets.find((entry) => entry.file === file);
    assert.ok(target, `${file}: no regression target`);
    assert.equal(target.timedOut, false, `${file}: timed out without a reading`);
    assert.equal(target.status, 0, `${file}: failed`);
    assert.ok(target.budgetMs >= minutes * 60 * 1000,
      `${file}: ${target.budgetMs}ms budget is below its measured native duration`);
    assert.ok(target.durationMs <= target.budgetMs, `${file}: reading exceeded its budget`);
  }
});

test('the artefact is still true of the test files that exist now', () => {
  const onDisk = walkTests();
  assert.equal(artifact.plan.discoveredTestFiles, onDisk.length,
    'the recorded file count no longer matches the tree: re-run the regression');
  const claimed = new Set(Object.values(MEMBERSHIP).flat());
  assert.deepEqual(onDisk.filter((file) => !claimed.has(file)), [],
    'the declared partition no longer claims every test file on disk');
  assert.deepEqual([...claimed].filter((file) => !onDisk.includes(file)), [],
    'the partition declares test files that no longer exist');
  assert.equal(artifact.plan.claimedTestFiles, claimed.size);
  assert.deepEqual(artifact.plan.unclaimed, []);
  assert.deepEqual(artifact.plan.missing, []);
  assert.ok(artifact.plan.discoveredTestFiles > 0);
});

test('every category was executed, read something, and is green or a declared red', () => {
  assert.equal(artifact.measurements.byCategory.length, CATEGORY_NAMES.length);
  for (const entry of artifact.measurements.byCategory) {
    assert.ok(entry.members > 0, `${entry.name}: a category with no members cannot pass`);
    assert.ok(entry.tests > 0, `${entry.name}: a category that read zero cases cannot pass`);
    assert.ok(entry.targets.length > 0, `${entry.name}: no file was measured`);
    // Every measured file carries an integer exit status and the channel it was
    // run in: a reading whose channel is unrecorded cannot be compared with any
    // other reading, because the two channels are not interchangeable.
    for (const target of entry.targets) {
      assert.ok(Number.isInteger(target.status), `${entry.name}/${target.file}: status must be an integer`);
      assert.equal(target.timedOut, false, `${entry.name}/${target.file}: a timed-out file takes no reading`);
      assert.ok(/\S/.test(target.channel ?? ''), `${entry.name}/${target.file}: channel must be named`);
      assert.ok(target.tests > 0, `${entry.name}/${target.file}: a file that read zero cases cannot pass`);
    }
    assert.deepEqual(entry.pending, [], `${entry.name}: every member file must have a reading`);
    // A reading with no moment attached to it is a reading nobody can place.
    assert.equal(typeof entry.measuredAt, 'string', `${entry.name}: a reading must say when it was taken`);
    assert.ok(Number.isFinite(Date.parse(entry.measuredAt)), `${entry.name}: measuredAt must be a timestamp`);
    assert.ok(['passed', 'known-red', 'failed'].includes(entry.verdict), `${entry.name}: ${entry.verdict}`);
    // A category may only be `known-red` through the register, and a red that is
    // not in the register must show up as `failed` rather than as a footnote.
    if (entry.verdict === 'known-red')
      assert.ok(entry.red.length > 0 && entry.red.every((file) => KNOWN_RED_REGISTER.some((row) => row.file === file)),
        `${entry.name}: a declared red must name a registered file`);
    if (entry.verdict === 'failed') assert.ok(entry.red.length > 0);
  }
  assert.equal(artifact.measurements.casesRead,
    artifact.measurements.byCategory.reduce((sum, entry) => sum + entry.tests, 0));
  assert.equal(artifact.measurements.casesPassed,
    artifact.measurements.byCategory.reduce((sum, entry) => sum + entry.pass, 0));
  assert.equal(artifact.measurements.filesMeasured,
    artifact.measurements.byCategory.reduce((sum, entry) => sum + entry.targets.length, 0));
  assert.equal(artifact.measurements.filesPending, 0, 'a `full` artefact has no unmeasured file');
  assert.ok(artifact.measurements.casesRead >= artifact.measurements.uniqueTestFiles,
    'the six categories together must read at least one case per discovered file');
  // `full` means all six are covered by this document, however many invocations
  // it took to measure them; a document with a missing category is `partial` and
  // must say so rather than read as a completed regression.
  assert.equal(artifact.mode, 'full');
  assert.equal(artifact.measurements.byCategory.filter((entry) => entry.measuredAt === null).length, 0);
});

test('the runs that produced the readings were allowed to finish, and a timeout took no reading', () => {
  // The budget one file is given must be strictly smaller than the deadline the
  // runner keeps for itself.  If it were larger, the inner timeout could never
  // fire and an over-long file would take the whole invocation down with it,
  // losing every reading written after the last persist instead of one.
  assert.ok(Number.isFinite(artifact.environment.targetTimeoutMs));
  if (artifact.environment.windowMs > 0)
    assert.ok(artifact.environment.targetTimeoutMs < artifact.environment.windowMs,
      'the per-file budget must stay below the run deadline');
  assert.equal(artifact.environment.stoppedEarly, false, 'a `full` artefact was not stopped by its own deadline');
  assert.ok(artifact.environment.channels.length >= 1, 'the channels must be named');
  for (const channel of artifact.environment.channels) assert.ok(/\S/.test(channel));
  // The second half of the name above — "a timeout took no reading" — has to be
  // asserted per target, or the name is a promise the body never keeps: a check
  // whose whole content is `targetTimeoutMs < windowMs` cannot notice a reading
  // that was dressed as a timeout, and `timedOut` would be a field nothing
  // reads.  Each direction is asserted separately so that a failure says which
  // half is broken.
  for (const entry of artifact.measurements.byCategory)
    for (const target of entry.targets) {
      assert.ok(Number.isInteger(target.budgetMs) && target.budgetMs >= 0,
        `${entry.name}/${target.file}: the run must record the budget it was given`);
      // 0 is this board's spelling for "that invocation gave the file no
      // per-file limit" — `spawnSync` treats `timeout: 0` as no timeout — and it
      // has to be *earned*: the limit this artefact records would have cut that
      // run off, which is the only reason to lift it.  Without this, one field
      // would mean both "no budget" and "unlimited budget" and a reading could
      // be relabelled either way.  A reading's budget is not compared with
      // `environment.targetTimeoutMs`: the artefact is a composite of several
      // invocations (that is what carrying readings is for), and the environment
      // records only the last one's configuration.
      if (target.budgetMs === 0)
        assert.ok(target.durationMs > artifact.environment.targetTimeoutMs,
          `${entry.name}/${target.file}: a run that lifted the per-file limit must say why it had to`);
      if (target.timedOut) assert.equal(target.measuredAt, null,
        `${entry.name}/${target.file}: a timeout must not carry a reading`);
      if (target.measuredAt !== null) assert.equal(target.timedOut, false,
        `${entry.name}/${target.file}: a reading is not a timeout`);
    }
});

test('the red set is exactly the declared register, and the register stays small', () => {
  const observed = artifact.measurements.observedRed;
  const declared = KNOWN_RED_REGISTER.map((row) => row.file).sort();
  assert.deepEqual(artifact.measurements.declaredRed, declared);
  assert.deepEqual(observed, declared,
    'an unregistered red was produced, or a registered red has gone green');
  assert.deepEqual(artifact.measurements.extraRed, []);
  assert.deepEqual(artifact.measurements.missingRed, []);
  assert.equal(artifact.measurements.crashes, 0,
    'a suite that exited non-zero without naming a failing case is not a pass');
  assert.ok(KNOWN_RED_REGISTER.length <= 2, 'the register must stay small');
  for (const row of KNOWN_RED_REGISTER) {
    assert.ok(CATEGORY_NAMES.includes(row.category));
    assert.ok(row.reason.length > 0 && row.clearing.length > 0);
  }
});

test('no suite was cancelled or skipped into a green', () => {
  for (const entry of artifact.measurements.byCategory) {
    assert.equal(entry.cancelled, 0, `${entry.name}: cancelled cases`);
    assert.equal(entry.skipped, 0, `${entry.name}: skipped cases`);
  }
});

test('the malicious-input category keeps a witness for each kind the task book lists', () => {
  const line = readFileSync(taskBookPath, 'utf8').split(/\r?\n/).find((row) => row.includes('恶意输入测试：'));
  assert.ok(line, 'the task book must still spell out what malicious input is made of');
  // Comparing two *sets* rather than walking the declared one.  A walk over
  // MALICIOUS_KINDS only asks whether the spells somebody wrote have witnesses,
  // so deleting a kind deletes the obligation with it and the check goes on
  // passing.  The book is the only copy of that list the partition's author did
  // not write, so the two have to be compared against each other.
  const squeeze = (value) => value.replace(/\s+/g, '');
  const fromBook = line.split('恶意输入测试：')[1].replace(/。/g, '').split('、')
    .map((kind) => squeeze(kind.trim())).filter(Boolean).sort();
  const declared = Object.keys(MALICIOUS_KINDS).map(squeeze).sort();
  assert.deepEqual(declared, fromBook);
  assert.deepEqual(artifact.plan.maliciousKindsFromTaskBook.map(squeeze).sort(), fromBook);
  assert.deepEqual(artifact.plan.maliciousKindsRequired.map(squeeze).sort(), declared);
  const members = MEMBERSHIP['恶意文件'];
  assert.ok(members.length > 0);
  for (const [kind, witness] of Object.entries(MALICIOUS_KINDS))
    assert.ok(members.includes(witness), `${kind}: witness ${witness} is not a member of 恶意文件`);
});

test('the artefact carries counts, fingerprints and check ids, never case content or a local path', async () => {
  const text = JSON.stringify(artifact);
  assert.doesNotMatch(text, /[A-Za-z]:[\\/]/, 'no absolute path may appear');
  assert.doesNotMatch(text, /\.runtime|node_modules/, 'no scratch directory may appear');
  const corpus = JSON.parse(await readFile(join(root, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json'), 'utf8'));
  for (const item of corpus.cases)
    for (const document of item.documents)
      if (document.text.length >= 12) assert.ok(!text.includes(document.text), `${item.caseId}: corpus text leaked`);
  assert.ok(artifact.knownLimitations.length >= 5);
});

test('the artefact is bound to the partition, the runner and the task book that produced it', () => {
  for (const [path, digest] of Object.entries(artifact.sourceSha256)) {
    assert.match(digest, /^[a-f0-9]{64}$/, `${path}: digest must be a SHA-256`);
    const onDisk = sha256(readFileSync(join(root, path), 'utf8'));
    assert.equal(onDisk, digest, `${path}: changed since the regression ran — re-run it rather than editing the digest`);
  }
  for (const path of ['tools/regression/categories.mjs', 'tools/regression/run-full-regression.mjs',
    'tools/regression/test-process.mjs',
    'tests/product/full-regression-acceptance-contract.test.mjs', 'docs/产品设计与分阶段任务书.md'])
    assert.ok(Object.keys(artifact.sourceSha256).includes(path), `${path}: must be bound`);
  assert.ok(statSync(artifactPath).size > 0);
});
