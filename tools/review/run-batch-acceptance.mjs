// Acceptance for batch review (T06.4).
//
//   node tools/review/run-batch-acceptance.mjs
//
// The task's acceptance is one sentence - a merge and a bulk replacement, with
// the impact shown and confirmed - and both halves of it are measured here
// against something other than the implementation.
//
// **The impact is shown** is measured as an enumeration, not a count: the plan
// itself is asserted to be an enumeration (its counts are its lists' lengths,
// and what a selector matched is what changes plus what is already in force),
// and the case is built so those two numbers differ.  A preview that reported
// "ten matched, ten changed" would be a summary wearing the word preview.
//
// **The confirmation is bound** is measured by moving the case underneath a
// digest that was taken before it moved, and requiring a named refusal.  Six
// mutations of the engine - each declared in advance, with the checks it is
// expected to break - are applied one at a time, the sweep is re-run, and the
// set of failing checks has to be *exactly* the one that was named.  Both kinds
// of surprise are reported rather than absorbed: a mutation that also breaks a
// check nobody predicted is not evidence for the predicted one, and a predicted
// check that stays green is a claim the probe did not actually test.  A seventh
// mutation rewrites a comment and must leave the sweep green, so that "the sweep
// goes red" is shown to be caused by the defect and not by the editing.
//
// The cross-language half is byte equality: the same acts, carried out by the
// Python engine and by the main process, have to produce the same ledger **and**
// the same decision trail - and the same refusals for the same bad inputs - or
// the two sides disagree about a case one of them is about to act on.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  SENSITIVE_BATCH_VERSION, batchLedgerStructureProblem, sensitiveBatchContract,
} from '../../desktop/shared/batch-contract.ts';
import { buildSensitiveReviewList, SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { SENSITIVE_DECISIONS_VERSION } from '../../desktop/shared/decision-contract.ts';
import {
  batchRecordDigest, confirmBatch, decodeBatchJournal, encodeBatchJournal, newBatchJournal,
  parseBatchJournal, planBatch, replayBatches,
} from '../../desktop/electron/review/batch-journal.ts';
import {
  decodeDecisionJournal, encodeDecisionJournal, newDecisionJournal, replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import {
  batchActor, batchAt, batchDocuments, batchReceipt, batchRequests, batchSalt,
} from '../../tests/product/fixtures/batch-case.mjs';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T06.4');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const run = (args, options = {}) => spawnSync(process.execPath, ['--experimental-strip-types', ...args],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
// Read as text and hash the text, the way every other acceptance file in this
// repository binds its sources: reading the bytes back as `binary` first would
// hash the byte string instead, which is a different number for every file with
// any non-ASCII in it.
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');

// The same acts, carried out here.  Written against the fixture rather than the
// engine's own output, so the two sides are compared as two runs and not as a
// run against itself.
function carryOut(listing, salt) {
  let decisions = newDecisionJournal(listing.resolutionVersion, salt);
  let ledger = newBatchJournal(listing.resolutionVersion, salt);
  const steps = [];
  for (const request of batchRequests(listing.rows)) {
    const plan = planBatch(listing, decisions, ledger, request, salt);
    const result = confirmBatch(listing, decisions, ledger, request, plan.scopeDigest,
      { actor: batchActor, at: batchAt }, salt);
    decisions = result.decisions;
    ledger = result.batches;
    steps.push(result.applied);
  }
  return { decisions, ledger, steps };
}

const documents = batchDocuments();
const listing = buildSensitiveReviewList(batchReceipt());
const { decisions, ledger, steps } = carryOut(listing, batchSalt);
const applied = (() => {
  const view = replayDecisions(decisions, listing, batchSalt);
  return { view };
})();
Object.assign(MEASUREMENTS, {
  rowCount: listing.rows.length, documentCount: documents.length,
  batchCount: ledger.records.length, decisionRecordCount: decisions.records.length,
  affectedTotal: steps.reduce((total, step) => total + step.affectedCount, 0),
  unchangedTotal: steps.reduce((total, step) => total + step.unchangedCount, 0),
  selectedTotal: steps.reduce((total, step) => total + step.selectedCount, 0),
  ledgerBytes: encodeBatchJournal(ledger).length, trailBytes: encodeDecisionJournal(decisions).length,
  undecidedAfter: applied.view.stats.undecidedCount,
});

// --- the engine's own sweep ------------------------------------------------
const unit = spawnSync(PYTHON, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_sensitive_batch.py'],
  { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, (unit.stderr || unit.stdout).split('\n').slice(-2).join(' '));

const sweepRun = spawnSync(PYTHON, ['tools/review/batch_harness.py', 'sweep'], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (sweepRun.status !== 0) record('the-sweep-runs', false, (sweepRun.stderr || '').split('\n').slice(-4).join(' '));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {}, codesReached: [] };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 20, `${sweep.checks?.length ?? 0} checks`);

// --- the two languages produce the same bytes ------------------------------
const ledgerHex = sweep.ledgerHex ?? '';
const trailHex = sweep.trailHex ?? '';
const ourLedger = encodeBatchJournal(ledger);
const ourTrail = encodeDecisionJournal(decisions);
record('both-languages-write-the-same-ledger-byte-for-byte',
  ledgerHex.length > 0 && ledgerHex === ourLedger.toString('hex'),
  `${ledgerHex.length / 2} bytes from the engine, ${ourLedger.length} from the main process`);
record('both-languages-write-the-same-trail-byte-for-byte',
  trailHex.length > 0 && trailHex === ourTrail.toString('hex'),
  `${trailHex.length / 2} bytes of decisions from the engine, ${ourTrail.length} from the main process`);
const decodedLedger = decodeBatchJournal(Buffer.from(ledgerHex, 'hex'));
record('the-main-process-can-read-back-what-the-engine-wrote',
  decodedLedger.records.length === ledger.records.length
  && decodeDecisionJournal(Buffer.from(trailHex, 'hex')).records.length === decisions.records.length,
  `${decodedLedger.records.length} batches and ${decisions.records.length} decisions both ways`);

// A refusal is part of the contract too: the same bad input has to be refused by
// name on both sides, or one of them is about to accept something the other
// would not.  The specifiers are file: URLs because a Windows drive letter is not
// a specifier: `C:/...` is read as a bare module name and the probe dies before
// it refuses anything, which would look exactly like two languages agreeing.
const REFUSAL_CODES = [
  'SENSITIVE_BATCH_KIND_INVALID', 'SENSITIVE_BATCH_TOKEN_INVALID',
  'SENSITIVE_BATCH_SELECTION_EMPTY', 'SENSITIVE_BATCH_TARGET_UNKNOWN',
  'SENSITIVE_BATCH_MERGE_INCOMPLETE',
];
const spec = (path) => pathToFileURL(join(REPO, path)).href;
const refusalProbe = run(['--input-type=module', '-e', `
  import { newBatchJournal, planBatch } from '${spec('desktop/electron/review/batch-journal.ts')}';
  import { newDecisionJournal } from '${spec('desktop/electron/review/decision-journal.ts')}';
  import { buildSensitiveReviewList } from '${spec('desktop/shared/review-contract.ts')}';
  import { batchReceipt, batchSalt } from '${spec('tests/product/fixtures/batch-case.mjs')}';
  const listing = buildSensitiveReviewList(batchReceipt());
  const trail = newDecisionJournal(listing.resolutionVersion, batchSalt);
  const ledger = newBatchJournal(listing.resolutionVersion, batchSalt);
  const rows = listing.rows;
  const codes = [];
  const probe = (request) => { try { planBatch(listing, trail, ledger, request, batchSalt); codes.push(null); } catch (error) { codes.push(error.code ?? 'threw'); } };
  probe({ kind: 'purge', method: 'confirm', axis: 'row', values: [rows[0].rowId], token: null });
  probe({ kind: 'replace', method: 'token', axis: 'entity', values: [rows[0].entityId], token: 'nonsense' });
  probe({ kind: 'replace', method: 'confirm', axis: 'risk', values: ['unverified'], token: null });
  probe({ kind: 'replace', method: 'confirm', axis: 'entity', values: ['zz-9'], token: null });
  probe({ kind: 'merge', method: 'token', axis: 'entity', values: [rows[0].entityId], token: '【姓名1】' });
  console.log(JSON.stringify(codes));
`]);
const crossCodes = refusalProbe.status === 0
  ? JSON.parse(refusalProbe.stdout.trim().split('\n').pop()) : [];
record('both-languages-refuse-the-same-inputs-by-the-same-name',
  crossCodes.length > 0 && JSON.stringify(crossCodes) === JSON.stringify(REFUSAL_CODES),
  refusalProbe.status === 0 ? JSON.stringify(crossCodes)
    : `the probe exited ${refusalProbe.status}: ${(refusalProbe.stderr || '').split('\n').filter(Boolean).slice(-1)}`);
const engineRefusals = spawnSync(PYTHON, ['tools/review/batch_harness.py', 'refuse'],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const engineAnswers = engineRefusals.status === 0 ? JSON.parse(engineRefusals.stdout) : { codes: [] };
record('the-two-languages-answer-the-same-bad-inputs-the-same-way',
  engineRefusals.status === 0
  && JSON.stringify(engineAnswers.codes) === JSON.stringify(crossCodes)
  && JSON.stringify(crossCodes) === JSON.stringify(REFUSAL_CODES),
  `the engine asked its own five inputs: ${JSON.stringify(engineAnswers.codes)}, the main process: ${JSON.stringify(crossCodes)}`);
Object.assign(MEASUREMENTS, {
  refusalInputs: engineAnswers.inputs ?? [],
  refusalAnswers: { engine: engineAnswers.codes, mainProcess: crossCodes },
});

// --- the checked-in contracts ----------------------------------------------
const contractDocument = JSON.parse(await readFile(join(REPO, 'contracts/review/batch-v1.json'), 'utf8'));
const engineContract = JSON.parse(execFileSync(PYTHON, ['-c',
  'import json,sys; sys.path.insert(0,"python-core");'
  + 'from desensitizer_core.sensitive import batch; print(json.dumps(batch.contract()))',
], { cwd: REPO, encoding: 'utf8' }));
record('the-three-copies-of-the-contract-agree',
  Object.keys(contractDocument).every((key) =>
    JSON.stringify(contractDocument[key]) === JSON.stringify(sensitiveBatchContract[key])
    && JSON.stringify(contractDocument[key]) === JSON.stringify(engineContract[key])),
  `engine, TypeScript and contracts/review/batch-v1.json over ${Object.keys(contractDocument).length} keys`);
record('the-pin-is-the-current-version',
  contractDocument.batchVersion === SENSITIVE_BATCH_VERSION, SENSITIVE_BATCH_VERSION);

// --- durable: onto a disk, the writer dropped, read back --------------------
// Both journals are written, everything holding them is discarded, and the
// directory is read back: a ledger that only survives while the process that
// wrote it is alive looks identical until this point.  A batch's claim about the
// decisions it produced is re-verified from the two files alone.
const root = await mkdtemp(join(tmpdir(), 't064-batch-'));
try {
  const ledgerPath = join(root, 'batch-journal.json');
  const trailPath = join(root, 'decision-journal.json');
  await writeFile(ledgerPath, ourLedger);
  await writeFile(trailPath, ourTrail);
  const readLedger = decodeBatchJournal(await readFile(ledgerPath));
  const readTrail = decodeDecisionJournal(await readFile(trailPath));
  record('the-ledger-survives-a-restart-byte-for-byte',
    encodeBatchJournal(readLedger).equals(ourLedger) && encodeDecisionJournal(readTrail).equals(ourTrail),
    `${ourLedger.length} bytes of ledger and ${ourTrail.length} of decisions read back`);
  const state = replayBatches(readLedger, readTrail);
  record('the-merges-survive-the-restart-and-still-bind-the-decisions',
    JSON.stringify(state) === JSON.stringify(replayBatches(ledger, decisions))
    && state.mergedGroups.length === 1 && state.mergedGroups[0].from.length === 2,
    `re-read from disk: ${state.mergedGroups.length} merged group, ${state.stats.batchCount} batches`);

  const original = await readFile(ledgerPath);
  const tampered = JSON.parse(original.toString('utf8'));
  tampered.records[0].actor = 'somebody else';
  await writeFile(ledgerPath, JSON.stringify(tampered));
  let tamperRefused = null;
  try {
    decodeBatchJournal(await readFile(ledgerPath));
  } catch (error) {
    tamperRefused = error.code ?? error.name;
  }
  await writeFile(ledgerPath, original);
  record('a-tampered-ledger-file-is-refused-by-name', tamperRefused === 'SENSITIVE_BATCH_JOURNAL_TAMPERED',
    `reading it reported ${tamperRefused}`);
  record('restoring-the-file-restores-the-ledger',
    encodeBatchJournal(decodeBatchJournal(await readFile(ledgerPath))).equals(ourLedger),
    'the file reads back as it did before the tamper');
  // Two statements about where the proof ends, demonstrated rather than
  // described.  First: a record whose contents were edited **and** whose chain
  // was repaired - every later `previousDigest` re-linked and every digest
  // recomputed - is accepted by both the shared contract and the side holding
  // the hash: the digest proves the history was not rewritten, and a forgery
  // that rewrites the history consistently is a different claim.  Second: the
  // binding to the decision trail is what catches a record that lost the
  // decisions it named, and that check is real.
  const repaired = JSON.parse(JSON.stringify(decodeBatchJournal(ourLedger)));
  repaired.records[0].actor = 'somebody else';
  repaired.records.forEach((record, index) => {
    if (index > 0) record.previousDigest = repaired.records[index - 1].digest;
    record.digest = batchRecordDigest(record);
  });
  record('an-edited-record-with-a-repaired-chain-passes-the-renderer-and-that-is-the-boundary',
    batchLedgerStructureProblem(repaired) === null
    && parseBatchJournal(repaired).records[0].actor === 'somebody else',
    'the renderer can prove the ledger was not rewritten, not that a record means what it says');
  const shortenedTrail = JSON.parse(JSON.stringify(decodeDecisionJournal(ourTrail)));
  shortenedTrail.records = shortenedTrail.records.slice(0, -1);
  let shortRefused = null;
  try {
    replayBatches(decodeBatchJournal(ourLedger), shortenedTrail);
  } catch (error) {
    shortRefused = error.code ?? error.name;
  }
  record('the-binding-to-the-decisions-catches-a-trail-that-lost-one',
    shortRefused === 'SENSITIVE_BATCH_JOURNAL_TAMPERED',
    `a trail missing its last record is refused by name: ${shortRefused}`);
} finally {
  await rm(root, { recursive: true, force: true });
}

// --- six declared mutations, one clean control ----------------------------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The sets below
// are not guesses - they were measured once, and the acceptance now fails if a
// later change moves them, which is the point: a mutation whose blast radius
// changed is a mutation whose meaning changed.
const MUTATIONS = [
  { id: 'the-unchanged-rows-are-counted-as-changed',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "        if entry['token'] == next_token:",
    replace: "        if False:",
    // Seven checks, not four: collapsing "selected" into "changed" moves the
    // scope digest, the stale refusal, the merge's own rows and the refusal
    // vocabulary as well as the two counts.  This is the measured blast radius,
    // recorded rather than trimmed to the tidiest subset.
    expect: ['the-scope-names-every-occurrence-it-will-change',
      'selected-and-affected-are-not-the-same-number',
      'a-confirmation-whose-scope-moved-is-refused',
      'a-batch-that-changes-nothing-is-refused',
      'the-merge-leaves-every-row-of-both-entities-with-one-token',
      'every-refusal-code-is-producible',
      'the-measurement-is-not-vacuous'] },
  { id: 'the-conflict-check-is-dropped',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "        if owner.setdefault(token, key) != key or token_of.setdefault(key, token) != token:\n            raise BatchError('SENSITIVE_BATCH_CONFLICT')",
    replace: "        if False:\n            raise BatchError('SENSITIVE_BATCH_CONFLICT')",
    expect: ['a-replace-cannot-merge-two-entities', 'every-refusal-code-is-producible'] },
  { id: 'a-batch-does-not-check-the-scope-it-was-shown',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "    if plan['scopeDigest'] != scope_digest:\n        raise BatchError('SENSITIVE_BATCH_SCOPE_STALE')",
    replace: "    if False:\n        raise BatchError('SENSITIVE_BATCH_SCOPE_STALE')",
    expect: ['a-confirmation-whose-scope-moved-is-refused', 'every-refusal-code-is-producible'] },
  { id: 'a-batch-that-changes-nothing-is-recorded',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "    if plan['affectedCount'] == 0:\n        raise BatchError('SENSITIVE_BATCH_NO_EFFECT')",
    replace: "    if False:\n        raise BatchError('SENSITIVE_BATCH_NO_EFFECT')",
    expect: ['a-batch-that-changes-nothing-is-refused', 'every-refusal-code-is-producible'] },
  // The whole refusal block, not one guard inside it: the length guard and the
  // digest comparison cover the same truncation, so disabling either alone is
  // masked by the other and a one-line mutation would be reported as "not
  // caught" while the refusal itself still worked.  Both declared checks fail
  // together, and that is what makes both guards load-bearing.
  { id: 'the-ledger-stops-checking-the-decisions-it-names',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "        if last > len(records):\n            raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')\n        window = records[first - 1:last]\n        if len(window) != record['affectedCount'] or window[-1]['digest'] != record['decisionDigest']:\n            raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')",
    replace: "        window = records[first - 1:last]",
    expect: ['a-trail-that-lost-a-record-is-refused-by-the-ledger',
      'a-ledger-refuses-a-trail-whose-last-record-was-rewritten'] },
  { id: 'a-merge-needs-two-named-entities',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: "        if axis != 'entity' or len(values) != 2 or method != TOKEN_METHOD:",
    replace: "        if len(values) != 2:",
    // `len(values) != 2` is kept: dropping it as well would make a one-entity
    // merge reach `values[1]` and die with an IndexError, which is a crash and
    // not a measurement.  What is dropped is the axis and the method, and each
    // has its own check.
    expect: ['a-merge-may-only-select-by-entity',
      'a-merge-cannot-accept-the-engines-suggestions'] },
  { id: 'a-comment-is-rewritten-and-nothing-else',
    file: 'python-core/desensitizer_core/sensitive/batch.py',
    find: '# Two acts.  Both expand into ordinary decisions',
    replace: '# Two acts; both expand into ordinary decisions', expect: [] },
];
// What each mutation is *for* - the design rule it is trying to break.  Kept
// beside the table rather than inside it so the anchors stay readable, and
// required to be non-empty by the acceptance test.
const MUTATION_INTENTS = {
  'the-unchanged-rows-are-counted-as-changed': '匹配与改动必须分开：已经带着这个代称的行是被选中的，不是被改动的',
  'the-conflict-check-is-dropped': '一个实体一个代称、一个代称一个实体；两个实体共用一个代称必须走合并',
  'a-batch-does-not-check-the-scope-it-was-shown': '确认绑定在律师看过的那个范围上，改动了就按名拒绝',
  'a-batch-that-changes-nothing-is-recorded': '什么都没改变的批量操作不得被记下：它既没有内容也没有痕迹价值',
  'the-ledger-stops-checking-the-decisions-it-names': '账本要指名它产出的那些决定，决定日记被截断或被改写即拒',
  'a-merge-needs-two-named-entities': '合并要两个不同的实体、按实体选择、并且只能自带一个代称：三者缺一都不是合并',
  'a-comment-is-rewritten-and-nothing-else': '对照组：只改注释，扫描必须保持全绿',
};
const mutations = [];
for (const mutation of MUTATIONS) {
  const path = join(REPO, mutation.file);
  const before = await readFile(path);
  const text = before.toString('utf8');
  const occurrences = text.split(mutation.find).length - 1;
  if (occurrences !== 1) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file,
      control: mutation.expect.length === 0, anchorsUnique: false, expectedChecks: [...mutation.expect],
      caughtBy: [], unspent: [], verdict: 'anchor-not-unique', ok: false, restored: true });
    continue;
  }
  await writeFile(path, text.replace(mutation.find, mutation.replace));
  const mutated = spawnSync(PYTHON, ['tools/review/batch_harness.py', 'sweep'],
    { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const failed = mutated.status === 0
    ? JSON.parse(mutated.stdout).checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
  await writeFile(path, before);
  const restoredBytes = await readFile(path);
  const expected = new Set(mutation.expect);
  const unexpected = failed.filter((id) => !expected.has(id));
  const unspent = [...expected].filter((id) => !failed.includes(id));
  const verdict = mutation.expect.length === 0
    ? (failed.length === 0 ? 'clean-control' : 'the-control-was-not-inert')
    : (failed.length === 0 ? 'not-caught'
      : unexpected.length ? 'caught-by-another-check'
        : unspent.length ? 'caught-without-one-of-the-declared-checks' : 'caught-as-declared');
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file,
    control: mutation.expect.length === 0, anchorsUnique: true, expectedChecks: [...mutation.expect],
    caughtBy: failed, unspent, verdict, ok: verdict === 'caught-as-declared' || verdict === 'clean-control',
    observed: failed, restored: restoredBytes.equals(before) });
}
record('six-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 6
  && MUTATIONS.filter((mutation) => mutation.expect.length === 0).length === 1
  && mutations.every((mutation) => mutation.verdict !== 'anchor-not-unique'),
  `${MUTATIONS.length} mutations, ${MUTATIONS.filter((m) => m.expect.length > 0).length} of them with a declared failing set`);
record('every-mutation-was-caught-by-the-check-that-named-it',
  mutations.filter((mutation) => !mutation.control).every((mutation) => mutation.ok),
  JSON.stringify(mutations.map((mutation) => `${mutation.id}:${mutation.verdict}`)));
record('the-control-mutation-left-the-sweep-green',
  mutations.filter((mutation) => mutation.control).length === 1
  && mutations.some((mutation) => mutation.verdict === 'clean-control'),
  'one mutation changes a comment and nothing else');
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => mutation.restored === true),
  'the engine is back exactly as it was');
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} intentions recorded`);
const afterSweep = spawnSync(PYTHON, ['tools/review/batch_harness.py', 'sweep'],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok),
  'no red artefact is left behind for the next reader');

// --- bindings and limits --------------------------------------------------
const BOUND = [
  'python-core/desensitizer_core/sensitive/source_binding.py',
  'desktop/shared/source-binding.ts',
  'python-core/desensitizer_core/sensitive/batch.py',
  'python-core/desensitizer_core/sensitive/decisions.py',
  'python-core/desensitizer_core/sensitive/review.py',
  'python-core/tests/test_sensitive_batch.py',
  'desktop/shared/batch-contract.ts',
  'desktop/electron/review/batch-journal.ts',
  'desktop/electron/review/decision-journal.ts',
  'tools/review/batch_harness.py',
  'tools/review/run-batch-acceptance.mjs',
  'tools/review/export-batch-contracts.mjs',
  'contracts/review/batch-v1.json',
  'contracts/review/batch-journal-v1.json',
  'tests/product/fixtures/batch-case.mjs',
  'tests/product/fixtures/batch-case-receipt.json',
  'tests/product/fixtures/batch-documents.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T06.4 的交付证据：批次版本 '
  + `${SENSITIVE_BATCH_VERSION}。合并与批量替换由引擎（Python）与 main 进程（node:crypto）各自独立实现，账本与决定日记都逐字节比对；渲染进程只做词汇、形状与链结构校验，不重算任何摘要。`,
  '本层尚未接入 IPC，也还没有批量复核的面板：引擎是 main 进程调用的库，`planBatch` 与 `confirmBatch` 是给界面用的接口。图片区域复核属 T06.5，人工选词规则属 T06.6，通道与界面属 P06 后续任务。',
  '影响范围计划是 O(选中行数 × 已生效的修改数)：冲突检查每加一条记录都要与已生效的修改比对一次。数万行的批量在真实案件里需要按实体分桶的索引，本轮没有建。',
  '「确认」绑定的是范围摘要，而摘要只覆盖**将要改动**的那些行；已被选中但本来就不需要改动的行不在摘要里。这是刻意的——它们不改动，移动了也不影响将被写入的内容。',
  '核对「账本指名的那些决定确实是它写下的」需要同时持有决定日记与账本；只有账本字节的读者能证明账本自身没有被改写，无法核出它指的那几条记录是否还在。',
  '值绑定需要案件盐：账本只留 `saltFingerprint`，盐刻意不进日记，所以「这一批确实作用在这些值上」只能在持有案件盐的一侧核对。只有账本字节的读者得到的是「这些 id 属于同一批」，不是「这些值确实是那些值」。',
  '共享契约把摘要当字符串比较、绝不重算（渲染进程没有哈希）。因此「改了内容又修好整条链」的账本在共享层按设计通过，只在持有哈希处被拒。',
  '行为人只做形状校验：本层能拒绝空名字，拒绝不了假名字。同理，合并是律师的事实主张，本层只保证身份算术自洽（一个实体一个代称、一个代称一个实体），不保证两个人真的是同一个人。',
  '合并之后，被并掉的那个实体在引擎里的建议代称（例如 `【姓名2】`）与合并结果相抵触，因此对那一行再执行「确认」会被代称冲突拒绝。这是正确行为，但意味着批量确认「所有 verified 行」在合并之后会被整体拒绝，律师需要改用按实体或按行选择。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} known limitations recorded`);
record('the-artefact-carries-no-document-text',
  !documents.some((document) => JSON.stringify({ MEASUREMENTS, mutations }).includes(document.text)),
  'counts, digests and ids only');

const artifact = {
  schemaVersion: 1,
  task: 'T06.4',
  generatedAt: new Date().toISOString(),
  batchVersion: SENSITIVE_BATCH_VERSION,
  decisionsVersion: SENSITIVE_DECISIONS_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  productionReady: false,
  syntheticOnly: true,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  ledgerSha256: createHash('sha256').update(ourLedger).digest('hex'),
  trailSha256: createHash('sha256').update(ourTrail).digest('hex'),
  unitSuites: ['python-core/tests/test_sensitive_batch.py'],
  sourceSha256, knownLimitations,
};
const serialised = JSON.stringify(artifact);
const leaked = documents.filter((document) => serialised.includes(document.text)).map((d) => d.documentId);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  leaked.length === 0 && !/[A-Za-z]:[\\/]/.test(serialised) && !/\.runtime|node_modules/.test(serialised),
  leaked.length ? `产物泄露了正文：${leaked.join(',')}` : '相对路径、计数与指纹');

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'batch-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
