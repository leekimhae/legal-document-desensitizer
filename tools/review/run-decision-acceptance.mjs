// Acceptance for the lawyer's decisions and their trail (T06.3).
//
//   node tools/review/run-decision-acceptance.mjs
//
// The task's acceptance is two words long - *durable* and *auditable* - and both
// halves are measured here against something other than the implementation.
//
// **Durable** is measured as a restart, not as a variable that survived: the
// trail is written into a real workspace through the store, everything holding
// it is dropped, the directory is read back, and the replayed state is compared
// byte for byte with the state that was committed.  A trail that only persists
// while the process that wrote it is alive looks identical until this point.
//
// **Auditable** is measured by attacking it.  Seven mutations of the engine -
// each declared in advance, with the checks it is expected to break - are
// applied one at a time, the sweep is re-run, and the set of failing checks has
// to be *exactly* the one that was named.  Both kinds of surprise are reported
// rather than absorbed: a mutation that also breaks a check nobody predicted is
// not evidence for the predicted one, and a predicted check that stays green is
// a claim the probe did not actually test.  An eighth mutation rewrites a
// comment and must leave the sweep green, so that "the sweep goes red" is shown
// to be caused by the defect and not by the editing.
//
// The cross-language half is byte equality: the same plan, carried out by the
// Python engine and by the main process, has to produce the same journal - and
// the same refusals for the same bad inputs - or the two sides disagree about a
// case one of them is about to act on.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  SENSITIVE_DECISIONS_VERSION, sensitiveDecisionContract,
} from '../../desktop/shared/decision-contract.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import {
  appendDecision, applyDecisions, decodeDecisionJournal, encodeDecisionJournal, newDecisionJournal,
  replayDecisions,
} from '../../desktop/electron/review/decision-journal.ts';
import { DecisionJournalStore } from '../../desktop/electron/review/decision-journal-store.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import {
  decisionActor, decisionAt, decisionLater, decisionDocuments, decisionPlan, decisionReceipt, decisionSalt,
} from '../../tests/product/fixtures/decision-case.mjs';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T06.3');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const run = (args, options = {}) => spawnSync(process.execPath, ['--experimental-strip-types', ...args],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
// Read as text and hash the text, the way every other acceptance file in this
// repository binds its sources.  Reading the bytes back as `binary` first would
// hash the *byte string* instead - each byte above 0x7f re-encoded as two - which
// is a different number for every file that has any non-ASCII in it, so a
// binding written here could never be recomputed by a reader using the
// repository's own convention.
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');

// The same plan, carried out here.  Written against the fixture rather than the
// engine's own output, so the two sides are compared as two runs and not as a
// run against itself.
function carryOut(listing, salt) {
  let journal = newDecisionJournal(listing.resolutionVersion, salt);
  for (const action of decisionPlan(listing.rows)) {
    if (action.kind === 'undo') {
      const standing = replayDecisions(journal, listing, salt).entries.find((entry) => entry.rowId === action.rowId);
      journal = appendDecision(journal, listing, salt,
        { rowId: action.rowId, kind: 'revoke', actor: decisionActor, at: decisionLater, revokes: standing.seq });
    } else {
      journal = appendDecision(journal, listing, salt,
        { rowId: action.rowId, kind: action.kind, actor: decisionActor, at: decisionAt, token: action.token ?? null });
    }
  }
  return journal;
}

const documents = decisionDocuments();
const listing = buildSensitiveReviewList(decisionReceipt());
const journal = carryOut(listing, decisionSalt);
const view = replayDecisions(journal, listing, decisionSalt);
const applied = applyDecisions(documents, listing, journal, decisionSalt);
Object.assign(MEASUREMENTS, {
  rowCount: view.stats.rowCount, recordCount: view.stats.recordCount, byKind: view.stats.byKind,
  undecidedCount: view.stats.undecidedCount, keptCount: view.stats.keptCount,
  untouchedCount: applied.stats.untouchedCount, substitutedCount: applied.stats.substitutedCount,
  journalBytes: encodeDecisionJournal(journal).length, documentCount: documents.length,
  entityCount: new Set(listing.rows.map((row) => row.entityId)).size,
});

// --- the engine's own sweep ------------------------------------------------
const unit = spawnSync(PYTHON, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_sensitive_decisions.py'],
  { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, (unit.stderr || unit.stdout).split('\n').slice(-2).join(' '));

const sweepRun = spawnSync(PYTHON, ['tools/review/decision_harness.py', 'sweep'], { cwd: REPO, encoding: 'utf8' });
if (sweepRun.status !== 0) {
  record('the-sweep-runs', false, (sweepRun.stderr || '').split('\n').slice(-4).join(' '));
}
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', sweep.checks?.length >= 20, `${sweep.checks?.length ?? 0} checks`);

// --- the two languages produce the same bytes ------------------------------
const engineHex = sweep.trailHex ?? '';
const ours = encodeDecisionJournal(journal);
record('both-languages-write-the-same-trail-byte-for-byte',
  engineHex === ours.toString('hex'),
  `${engineHex.length / 2} bytes from the engine, ${ours.length} from the main process`);
const decoded = decodeDecisionJournal(ours);
record('the-main-process-can-read-back-what-the-engine-wrote',
  engineHex.length > 0 && decodeDecisionJournal(Buffer.from(engineHex, 'hex')).records.length === decoded.records.length,
  `${decoded.records.length} records both ways`);

// A refusal is part of the contract too: the same bad input has to be refused by
// name on both sides, or one of them is about to accept something the other
// would not.  The engine's sweep collects the names it reaches; this collects
// the names the main process reaches for the same five inputs, and the two lists
// are compared as lists - a code that is merely *allowed* to exist proves
// nothing, so each one has to be produced by an input that is really refused.
// The specifiers are file: URLs because a Windows drive letter is not a
// specifier: `C:/...` is read as a bare module name and the probe dies before it
// refuses anything, which would look exactly like two languages agreeing.
const REFUSAL_CODES = [
  'SENSITIVE_DECISION_TOKEN_INVALID', 'SENSITIVE_DECISION_ROW_UNKNOWN',
  'SENSITIVE_DECISION_KIND_INVALID', 'SENSITIVE_DECISION_REVOKE_STALE',
  'SENSITIVE_DECISION_INPUT_INVALID',
];
const spec = (path) => pathToFileURL(join(REPO, path)).href;
const refusalProbe = run(['--input-type=module', '-e', `
  import { appendDecision, newDecisionJournal } from '${spec('desktop/electron/review/decision-journal.ts')}';
  import { buildSensitiveReviewList } from '${spec('desktop/shared/review-contract.ts')}';
  import { decisionReceipt, decisionSalt } from '${spec('tests/product/fixtures/decision-case.mjs')}';
  const listing = buildSensitiveReviewList(decisionReceipt());
  const base = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  const row = listing.rows[0].rowId;
  const codes = [];
  const probe = (fn) => { try { fn(); codes.push(null); } catch (error) { codes.push(error.code ?? 'threw'); } };
  probe(() => appendDecision(base, listing, decisionSalt, { rowId: row, kind: 'edit', actor: '刘律师', at: '2026-09-12T18:30:00Z', token: 'not-a-token' }));
  probe(() => appendDecision(base, listing, decisionSalt, { rowId: 'zz#zz:1', kind: 'confirm', actor: '刘律师', at: '2026-09-12T18:30:00Z' }));
  probe(() => appendDecision(base, listing, decisionSalt, { rowId: row, kind: 'approve', actor: '刘律师', at: '2026-09-12T18:30:00Z' }));
  probe(() => appendDecision(base, listing, decisionSalt, { rowId: row, kind: 'revoke', actor: '刘律师', at: '2026-09-12T18:30:00Z', revokes: 1 }));
  probe(() => appendDecision(base, listing, 'synthetic-case-salt-0002', { rowId: row, kind: 'keep', actor: '刘律师', at: '2026-09-12T18:30:00Z' }));
  console.log(JSON.stringify(codes));
`]);
const crossCodes = refusalProbe.status === 0
  ? JSON.parse(refusalProbe.stdout.trim().split('\n').pop()) : [];
record('both-languages-refuse-the-same-inputs-by-the-same-name',
  JSON.stringify(crossCodes) === JSON.stringify(REFUSAL_CODES),
  refusalProbe.status === 0 ? JSON.stringify(crossCodes)
    : `the probe exited ${refusalProbe.status}: ${(refusalProbe.stderr || '').split('\n').filter(Boolean).slice(-1)}`);
const engineRefusals = spawnSync(PYTHON, ['tools/review/decision_harness.py', 'refuse'],
  { cwd: REPO, encoding: 'utf8' });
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

// --- the checked-in contracts ---------------------------------------------
const contractDocument = JSON.parse(await readFile(join(REPO, 'contracts/review/decision-v1.json'), 'utf8'));
const engineContract = JSON.parse(execFileSync(PYTHON, ['-c',
  'import json,sys; sys.path.insert(0,"python-core");'
  + 'from desensitizer_core.sensitive import decisions; print(json.dumps(decisions.contract()))',
], { cwd: REPO, encoding: 'utf8' }));
const sameKeys = Object.keys(contractDocument).every((key) =>
  JSON.stringify(contractDocument[key]) === JSON.stringify(sensitiveDecisionContract[key])
  && JSON.stringify(contractDocument[key]) === JSON.stringify(engineContract[key]));
record('the-three-copies-of-the-contract-agree', sameKeys,
  `engine, TypeScript and contracts/review/decision-v1.json over ${Object.keys(contractDocument).length} keys`);
record('the-pin-is-the-current-version',
  contractDocument.decisionsVersion === SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISIONS_VERSION);

// --- durable: a real workspace, written and read back ---------------------
const root = await mkdtemp(join(tmpdir(), 't063-decisions-'));
try {
  await mkdir(join(root, 'internal'));
  await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const workspace = await store.create(join(root, 'publish'), '合成决定');
  const journalStore = new DecisionJournalStore(store);
  const before = encodeDecisionJournal(journal);
  const summary = await journalStore.commit(workspace.workspaceId, journal);
  record('committing-a-trail-writes-one-file-per-record',
    summary.appendedCount === journal.records.length && summary.recordCount === journal.records.length,
    `${summary.appendedCount} files for ${journal.records.length} records`);

  const directory = join(store.internalRoot, workspace.workspaceId, '04_审计与恢复');
  const names = (await readdir(directory)).sort();
  // The header is a decision-* file too, so "one file per record" has to be
  // counted by the record files' own shape and not by their prefix: counting by
  // prefix would let a trail of n records pass with n+1 files on disk.
  const recordFiles = (listing) => listing.filter((name) => /^decision-v2-\d{6}-[a-f0-9]{16}\.json$/.test(name));
  record('the-store-keeps-the-audit-directory-it-was-given',
    names.includes('decision-v2-header.json') && names.length === recordFiles(names).length + 1
    && recordFiles(names).length === journal.records.length,
    `${names.length} entries in 04_审计与恢复, ${recordFiles(names).length} of them record files for ${journal.records.length} records`);

  const loaded = await journalStore.load(workspace.workspaceId);
  record('the-trail-survives-a-restart-byte-for-byte',
    loaded !== null && encodeDecisionJournal(loaded).equals(before),
    loaded === null ? 'nothing was read back' : `${encodeDecisionJournal(loaded).length} bytes read back`);

  const reread = replayDecisions(loaded, listing, decisionSalt);
  record('the-state-after-the-restart-is-the-state-before-it',
    JSON.stringify(reread.entries) === JSON.stringify(view.entries)
    && JSON.stringify(reread.stats) === JSON.stringify(view.stats),
    `${reread.stats.recordCount} records, ${reread.stats.undecidedCount} undecided, both times`);

  const again = await journalStore.commit(workspace.workspaceId, journal);
  record('committing-an-unchanged-trail-appends-nothing', again.appendedCount === 0,
    `${again.appendedCount} files written for a trail already on disk`);

  const extra = appendDecision(journal, listing, decisionSalt, {
    rowId: view.entries.find((entry) => entry.state === 'undecided').rowId, kind: 'keep',
    actor: decisionActor, at: decisionLater,
  });
  const grown = await journalStore.commit(workspace.workspaceId, extra);
  const reloaded = await journalStore.load(workspace.workspaceId);
  record('one-more-decision-writes-one-more-file-and-nothing-else',
    grown.appendedCount === 1 && encodeDecisionJournal(reloaded).equals(encodeDecisionJournal(extra))
    && recordFiles(await readdir(directory)).length === extra.records.length,
    `appended ${grown.appendedCount}, trail now ${extra.records.length} records`);

  // A rewritten file is refused on load, and the header is what makes two cases
  // unable to share one directory.
  const victim = names.find((name) => /^decision-v2-\d{6}-/.test(name));
  const victimPath = join(directory, victim);
  const original = await readFile(victimPath);
  const tampered = JSON.parse(original.toString('utf8'));
  tampered.actor = 'somebody else';
  await writeFile(victimPath, JSON.stringify(tampered));
  let tamperRefused = null;
  try {
    await journalStore.load(workspace.workspaceId);
  } catch (error) {
    tamperRefused = error.code ?? error.name;
  }
  await writeFile(victimPath, original);
  record('a-tampered-record-file-is-refused-on-load', tamperRefused === 'INVALID_RESPONSE',
    `load reported ${tamperRefused}`);
  const restored = await journalStore.load(workspace.workspaceId);
  record('restoring-the-file-restores-the-trail',
    restored !== null && encodeDecisionJournal(restored).equals(encodeDecisionJournal(extra)),
    'the directory reads back as it did before the tamper');
} finally {
  await rm(root, { recursive: true, force: true });
}

// --- auditable: seven declared mutations, one clean control ---------------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The sets below
// are not guesses - they were measured once, and the acceptance now fails if a
// later change moves them, which is the point: a mutation whose blast radius
// changed is a mutation whose meaning changed.
const MUTATIONS = [
  { id: 'the-fold-lets-a-withdrawn-decision-stand',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "        if record['kind'] == REVOKE_KIND:\n            effective.pop(record['rowId'], None)",
    replace: "        if record['kind'] == REVOKE_KIND:\n            pass",
    expect: ['a-withdrawn-row-is-undecided-and-nothing-comes-back-to-life',
      'the-state-of-a-row-is-the-fold-of-its-records',
      'the-draft-is-the-fold-and-not-a-second-opinion',
      'keep-and-undecided-add-up-to-every-untouched-span',
      'a-case-with-a-row-still-undecided-is-blocked',
      'the-measurement-is-not-vacuous'] },
  { id: 'the-digest-stops-covering-the-actor',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "    unsigned = {key: record[key] for key in keys if key != 'digest'}",
    replace: "    unsigned = {key: record[key] for key in keys if key not in ('digest', 'actor')}",
    expect: ['a-rewritten-trail-is-refused-by-name'] },
  { id: 'a-kept-row-is-redacted-anyway',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "                replacement = row['text']\n                kept_characters += len(row['text'])",
    replace: "                replacement = row['suggestedToken']\n                substituted += 1",
    expect: ['the-draft-is-the-fold-and-not-a-second-opinion',
      'keep-and-undecided-add-up-to-every-untouched-span'] },
  // The anchor moved with T06.4: the same rule is now stated over the *canonical*
  // entity (so a declared merge makes two ids one person), which is why it reads
  // `other_token` and asks `_canonical_entity` rather than comparing ids.  The
  // probe is the same probe - drop the refusal - and the rule it breaks is the
  // same rule.
  { id: 'the-token-conflict-check-is-dropped',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "            if (same_entity and other_token != proposed) or (not same_entity and other_token == proposed):\n                raise DecisionError('SENSITIVE_DECISION_TOKEN_CONFLICT')",
    replace: "            if False:\n                raise DecisionError('SENSITIVE_DECISION_TOKEN_CONFLICT')",
    expect: ['every-refusal-code-is-producible'] },
  { id: 'the-value-digest-is-not-salted',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "    return _sha256(_salt_of(salt).encode('utf-8') + b'\\x00' + payload)",
    replace: "    return _sha256(payload)",
    expect: ['the-same-value-under-two-salts-digests-to-two-names'] },
  { id: 'an-undecided-row-is-reported-as-settled',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "            'undecidedCount': len(undecided), 'keptCount': len(kept),",
    replace: "            'undecidedCount': 0, 'keptCount': len(kept),",
    expect: ['keep-and-undecided-add-up-to-every-untouched-span',
      'a-case-with-a-row-still-undecided-is-blocked', 'the-measurement-is-not-vacuous'] },
  { id: 'an-unplaced-row-may-be-confirmed',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: "        raise DecisionError('SENSITIVE_DECISION_ROW_UNPLACED')\n\n    # Validate every historical value binding",
    replace: "        pass\n\n    # Validate every historical value binding",
    expect: ['an-unplaced-row-is-settled-but-never-confirmed', 'every-refusal-code-is-producible'] },
  { id: 'a-comment-is-rewritten-and-nothing-else',
    file: 'python-core/desensitizer_core/sensitive/decisions.py',
    find: '# Four acts, and the asymmetry between them is the design.',
    replace: '# Four acts; the asymmetry between them is the design.', expect: [] },
];
// What each mutation is *for* - the design rule it is trying to break.  Kept
// beside the table rather than inside it so the anchors stay readable, and
// required to be non-empty by the acceptance test.
const MUTATION_INTENTS = {
  'the-fold-lets-a-withdrawn-decision-stand': '撤销是追加的一条记录，不是删除：被撤销的那一行必须回到未决定，且旧决定不得复活',
  'the-digest-stops-covering-the-actor': '摘要覆盖除 digest 外的全部字段：谁做的决定是决定的一部分',
  'a-kept-row-is-redacted-anyway': '保留是有行为人与时间的决定，原值必须留在草稿里',
  'the-token-conflict-check-is-dropped': '一个实体一个代称、一个代称一个实体，双向都要拒绝',
  'the-value-digest-is-not-salted': '值的摘要在每案盐下计算，同一个值在两个案子里不得同名',
  'an-undecided-row-is-reported-as-settled': '没人决定的案件是 blocked，不是「全部保留、可以发布」',
  'an-unplaced-row-may-be-confirmed': '没有建议代称的行不能被「确认」，否则确认会退化成保留',
  'a-comment-is-rewritten-and-nothing-else': '对照组：只改注释，扫描必须保持全绿',
};
const mutations = [];
for (const mutation of MUTATIONS) {
  const path = join(REPO, mutation.file);
  const before = await readFile(path);
  const text = before.toString('utf8').replaceAll('\r\n', '\n');
  const occurrences = text.split(mutation.find).length - 1;
  if (occurrences !== 1) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file,
      control: mutation.expect.length === 0, anchorsUnique: false, expectedChecks: [...mutation.expect],
      caughtBy: [], unspent: [], verdict: 'anchor-not-unique', ok: false, restored: true });
    continue;
  }
  await writeFile(path, text.replace(mutation.find, mutation.replace));
  const mutated = spawnSync(PYTHON, ['tools/review/decision_harness.py', 'sweep'], { cwd: REPO, encoding: 'utf8' });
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
record('seven-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 7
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
const afterSweep = spawnSync(PYTHON, ['tools/review/decision_harness.py', 'sweep'], { cwd: REPO, encoding: 'utf8' });
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok),
  'no red artefact is left behind for the next reader');

// --- bindings and limits --------------------------------------------------
const BOUND = [
  'python-core/desensitizer_core/sensitive/source_binding.py',
  'python-core/tests/test_sensitive_source_binding.py',
  'desktop/shared/source-binding.ts',
  'tests/product/source-binding.test.mjs',
  'python-core/desensitizer_core/sensitive/decisions.py',
  'python-core/tests/test_sensitive_decisions.py',
  'desktop/shared/decision-contract.ts',
  'desktop/shared/review-matching.ts',
  'desktop/electron/review/decision-journal.ts',
  'desktop/electron/review/decision-journal-store.ts',
  'tools/review/decision_harness.py',
  'tools/review/run-decision-acceptance.mjs',
  'tools/review/export-decision-contracts.mjs',
  'contracts/review/decision-v1.json',
  'contracts/review/decision-journal-v1.json',
  'tests/product/fixtures/decision-case.mjs',
  'tests/product/fixtures/decision-documents.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T06.3 的交付证据：决定版本 '
  + `${SENSITIVE_DECISIONS_VERSION}、清单版本 ${listing.resolutionVersion}。四种决定由引擎（Python）与 main 进程（node:crypto）各自独立实现，并逐字节比对；渲染进程只做词汇、形状与链结构校验，不重算任何摘要。`,
  '本层尚未接入 IPC 与界面：引擎是 main 进程调用的库，今天还没有任何面板让律师下决定。决定界面属 T06.4，批量复核与影响范围预览属 T06.5/T06.6，IPC 通道属 P06 后续任务。',
  '核对「一条记录指向的值确实是它声称的那个值」需要案件盐，而盐刻意不进日记（只留 saltFingerprint）。只有字节的读者能证明历史没有被改写，但无法核出记录名的是哪个值——那需要盐与原案。这是刻意保留的代价，不是缺陷。',
  '共享契约把摘要当字符串比较、绝不重算（渲染进程没有哈希）。因此「改了内容又修好整条链」的轨迹在共享层按设计通过，只在持有哈希处被拒——验收台用一处变异演示了这条边界。',
  '日记一条记录一行、每次读取全量重放。数万条决定的案件需要折叠缓存，本轮没有建。',
  '合成本案没有未放置行，因此「未放置行由保留或修改了结、确认被具名拒绝」由扫描里另一个 blocked 案件行使，而不是由被测计划行使。',
  '行为人只做形状校验：本层能拒绝空名字，拒绝不了假名字。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} known limitations recorded`);
record('the-artefact-carries-no-document-text',
  !JSON.stringify({ MEASUREMENTS, mutations }).includes(documents[0].text.slice(0, 40))
  && !documents.some((document) => JSON.stringify({ MEASUREMENTS, mutations }).includes(document.text)),
  'counts, digests and ids only');

const artifact = {
  schemaVersion: 1,
  task: 'T06.3',
  generatedAt: new Date().toISOString(),
  decisionsVersion: SENSITIVE_DECISIONS_VERSION,
  resolutionVersion: listing.resolutionVersion,
  productionReady: false,
  syntheticOnly: true,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  trailSha256: createHash('sha256').update(ours).digest('hex'),
  unitSuites: ['python-core/tests/test_sensitive_decisions.py'],
  sourceSha256, knownLimitations,
};
// Evidence is measurements and hashes: no absolute path, no environment path,
// and none of the synthetic case's own text.  Checked on the serialised form of
// the whole object because that is what a reader of the file actually gets.
const serialised = JSON.stringify(artifact);
const leaked = documents.filter((document) => serialised.includes(document.text)).map((d) => d.documentId);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  leaked.length === 0 && !/[A-Za-z]:[\\/]/.test(serialised)
  && !/\.runtime|node_modules/.test(serialised),
  leaked.length ? `产物泄露了正文：${leaked.join(',')}` : '相对路径、计数与指纹');

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'decision-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
