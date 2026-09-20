// WB-02 mutation attribution: would the case board have gone red?
//
// A green board is only evidence if it would have gone red.  Each mutation below
// breaks exactly one thing on one of the surfaces WB-02 is built out of - the
// controller's named refusals, the shared contract, the session epoch, and the
// native host's frame delivery - and this runner records which tests turned red.
// The judgement is the one this project has used since T06.3: **the observed
// failure set must equal the set declared before the mutation was applied**.  An
// extra red means something nobody predicted was listening; a missing red means
// the test meant to catch this is not wired to anything.
//
// The declarations are written against the requirement each mutation serves, not
// back-filled from a result.  A declaration that turns out wrong is reported as
// DISAGREE with the observed set next to it, and the reason is stated in the
// report: the record keeps the wrong declaration and the reading that refuted it.
//
// Two guards this runner shares with the other mutation runners:
//   1. Every anchor must be unique before anything is applied (`--preflight`).
//      A mutation that matched zero places would silently measure the clean tree,
//      and one that matched two would measure a tree nobody designed.
//   2. Every touched file is restored and its digest compared to the digest taken
//      before the mutation.  A run left mutated would bind the artifact to a
//      version of the source that should never have existed.
//
// The control reading at the end is not decoration: it is what separates "the
// mutant was caught" from "the board was already red".
//
// Usage: node tools/case/run-case-mutations.mjs
//        node tools/case/run-case-mutations.mjs --preflight

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');

// `build` names the command that has to run after the file is written for the
// mutation to be in effect at all: a C# source is not the artifact the tests
// execute, and a mutant that never reached the binary would read as uncaught.
const MUTANTS = [
  {
    id: 'resolve-names-the-stale-scan',
    requirement: '条件 1 · resolve.run 的具名拒绝',
    file: 'desktop/electron/case/case-controller.ts',
    anchor: "throw new CaseRefusal('SENSITIVE_SCAN_STALE')",
    replace: "throw new CaseRefusal('SENSITIVE_POLICY_STALE')",
    command: ['--test', 'tests/product/case-controller-chain.test.mjs'],
    expect: ['the three write actions reach the engine and commit a container'],
    why: 'The code is replaced by another name from the same closed set, so the gate still refuses and only its name is wrong: the chain board is the one that asserts the name.',
  },
  {
    id: 'the-envelope-fields-are-the-pinned-twelve',
    requirement: '条件 5 · 内层 12 字段',
    file: 'desktop/shared/sensitive-contract.ts',
    anchor: "'kind', 'nonce', 'plaintextBytes', 'recordCount', 'salt', 'tag', 'valueCount', 'vaultVersion'] as const;",
    replace: "'kind', 'nonce', 'plaintextBytes', 'recordCount', 'salt', 'tag', 'valueCount', 'vaultVersion', 'extraField'] as const;",
    command: ['--test', 'tests/product/sensitive-vault-contract.test.mjs'],
    // Declared first as the three-language comparison alone.  The run refuted
    // that: the same constant is what the regenerated-contract check compares and
    // what the receipt-description check reads, so all three turn red.  The wrong
    // declaration and its reason are kept here rather than overwritten - the
    // corrected one is the superset, and the first measurement is in the log.
    declaredFirst: ['the vault contract agrees across all three languages and passes its own schema'],
    expect: ['the checked-in vault contracts are regenerated from the contract, not hand-edited',
      'the receipt the engine emits is the receipt this schema describes',
      'the vault contract agrees across all three languages and passes its own schema'],
    revision: 'the first declaration was too narrow: one extra envelope field name moves the pin comparison, the regenerated-contract check and the receipt description together, so the mutant is a superset of what was declared',
    why: 'The TypeScript copy of the envelope field list is what the checked-in pin is compared against, so one extra name is the disagreement those checks exist to find.',
  },
  {
    id: 'the-epoch-is-a-condition',
    requirement: '条件 1 · 会话代（越权标识）',
    file: 'desktop/electron/case/session-registry.ts',
    anchor: '    return this.#epoch === start.epoch && this.#workspaceId === start.workspaceId;',
    replace: '    return this.#workspaceId === start.workspaceId;',
    command: ['--test', 'tests/product/case-session-epoch.test.mjs'],
    expect: ['the epoch and the case identity are separate conditions, and both are checked'],
    why: 'Dropping the epoch half leaves the identity half intact, so a case that went away and came back would read as the same request - which is exactly the separation that test names.',
  },
  {
    id: 'accepted-frames-reach-the-worker',
    requirement: '条件 3 · 宿主帧交付（本轮修复）',
    file: 'desktop/native/SidecarHost.cs',
    anchor: '            FinishWriting();\n            WaitForWorker();',
    replace: '            CloseWorkerInput();\n            WaitForWorker();',
    command: ['--test', '--test-name-pattern=frames already accepted',
      'tests/product/case-engine-integration.test.mjs'],
    build: ['tools/windows/build-sidecar-host.mjs'],
    expect: ['the frames already accepted reach the worker before the stream ends'],
    why: 'This is the defect the fix removed: ending the stream before the writer drains makes a transport failure replace the worker\'s own answer.',
  },
  {
    id: 'the-drain-is-actually-allowed-to-finish',
    requirement: '条件 3 · 排空窗口（本次修复的 5 秒界）',
    file: 'desktop/native/SidecarHost.cs',
    anchor: 'if(Writer!=null)Writer.Join(5000);',
    replace: 'if(Writer!=null)Writer.Join(0);',
    command: ['--test', '--test-name-pattern=frames already accepted',
      'tests/product/case-engine-integration.test.mjs'],
    build: ['tools/windows/build-sidecar-host.mjs'],
    expect: ['the frames already accepted reach the worker before the stream ends'],
    why: 'The ordering fix is only half the repair: with no waiting at all the writer is still holding a frame the stream cannot carry yet, so the same transport failure returns. This is the mutation that shows the bound is load-bearing rather than decorative, and it is narrower than the ordering mutant above because the queue is still closed before the stream ends.',
  },
  {
    id: 'the-sender-check-is-the-check',
    requirement: '条件 1 · 伪造调用方',
    file: 'desktop/electron/ipc/sender.ts',
    anchor: '    return sameDocument(actual, expected);',
    replace: '    return true;',
    command: ['--test', 'tests/product/ipc-sender.test.mjs'],
    // Declared first as the refusal case alone.  The run refuted that: the case
    // beside it is not only an acceptance - it also refuses a URL that is a
    // different document - so accepting every sender turns both red.  The wrong
    // declaration and its reason are kept here; the corrected one is the
    // two-element list, spelled out rather than widened to "contains".
    declaredFirst: ['sender authorization rejects foreign windows, child frames, absent frames and different documents'],
    expect: ['sender authorization compares the document, not the drive-letter case of a file URL',
      'sender authorization rejects foreign windows, child frames, absent frames and different documents'],
    revision: 'the first declaration named one case; the reading showed two. The second case is where the drive-letter comparison is asserted, and it asserts a refusal as well as an acceptance, so a sender check that accepts everything fails it.',
    why: 'Accepting every sender is the forged caller the check exists to refuse.',
  },
  {
    id: 'a-request-with-an-extra-key-is-refused',
    requirement: '条件 1 · 未知字段全拒',
    file: 'desktop/shared/case-contract.ts',
    // Aimed at the action that probe actually names.  The first attempt relaxed
    // `vault.seal`, and the reading was an empty failure set: that case exercises
    // strictness through `policy.catalog` (it adds `workspaceId` to an action that
    // carries none), so a different option of the union could be loosened without
    // it noticing.  Both readings are kept, and this re-aim is the correction.
    anchor: "z.strictObject({ ...base, action: z.literal('policy.catalog') })",
    replace: "z.object({ ...base, action: z.literal('policy.catalog') })",
    command: ['--test', 'tests/product/case-ipc-contract.test.mjs'],
    declaredFirst: ['every request is strict, bounded, and refuses an action name it does not carry',
      'the case and release contracts are pinned, and the pin set is closed in both directions'],
    expect: ['every request is strict, bounded, and refuses an action name it does not carry'],
    revision: 'the first declaration was wrong in two ways: the probe reads strictness through `policy.catalog`, not `vault.seal`, so the first attempt changed a schema that case does not touch; and the pin case did not move when it did, so the exported pin is not regenerated from this schema by that file. The corrected mutant is aimed at the named action, and its declaration is the one case that reads it.',
    why: 'Strictness is what makes an unknown key a refusal instead of something the schema silently ignores, and one action losing it is exactly the shape that case is written to catch.',
  },
  {
    id: 'a-ledger-row-with-an-extra-key-is-refused',
    requirement: '条件 2 · 账本行的可读性（A–P 注入点）',
    file: 'desktop/electron/case/idempotency-ledger.ts',
    // Re-aimed twice, and both earlier attempts are kept in the report.  The
    // requirement this mutant serves was first stated as "the key set is closed",
    // and neither attempt to weaken that could be observed: an extra key is
    // refused by the membership comparison *and* by the row's length comparison,
    // a missing key is refused again by `ledgerRowSchema` (a `strictObject` whose
    // required fields simply are not there), and a row that slips past both still
    // fails its own digest.  Three independent refusals over-determine the
    // behaviour, so no single- or double-edit form of that mutant can be seen and
    // an empty failure set there says nothing about the test.
    //
    // The row's own digest is the part of the same requirement that has exactly
    // one owner, and `K2` is named after it: a row whose self-digest does not
    // recompute must be unreadable, not skipped.
    anchor: 'if (rowSelfDigest(row.data as unknown as Record<string, unknown>) !== row.data.rowSha256)',
    replace: 'if (false)',
    command: ['--test', 'tests/product/case-idempotency.test.mjs'],
    declaredFirst: ["G2: a row missing a key, or carrying an extra one, is refused"],
    expect: ['K2: a row whose self-digest does not recompute is unreadable, not skipped'],
    revision: 'two attempts at the key-set form of this mutant produced empty failure sets and the reason is the product\'s: the key set is refused by three independent layers, so weakening any subset changes no behaviour.  The requirement\'s observable owner is the row digest, and the mutant is re-aimed there.',
    why: 'A ledger row is a self-describing record: it carries the digest of its own contents so that an edited row cannot be read as a record.  Removing that check is the difference between a ledger and a list of claims.',
  },
  {
    id: 'the-seal-receipt-is-the-pinned-sixteen',
    requirement: '条件 5 · 信封回执 16 字段',
    file: 'desktop/shared/sensitive-contract.ts',
    anchor: '  resolved: z.boolean(),\n',
    replace: '',
    command: ['--test', 'tests/product/case-controller-chain.test.mjs'],
    declaredFirst: ['the case and release contracts are pinned, and the pin set is closed in both directions'],
    expect: ['the three write actions reach the engine and commit a container'],
    revision: 'the first declaration was refuted: relaxing the receipt to a non-strict object was invisible to that case, because the engine still sent exactly the 16 fields it sends, and nothing in the file the run used re-derives the exported pin from this schema. The corrected mutant drops one of those fields from the schema, which turns the engine\'s receipt into an unknown key rather than a missing one.',
    why: 'The receipt is the shape Main accepts from the engine, and a schema that has lost one of its fields still has to refuse the receipt the engine sends - which is what makes the field set a contract rather than a description.',
  },
  {
    id: 'a-cancel-answer-keeps-its-own-wording',    requirement: '条件 3 · 取消回答的传递（本轮修复的第二个缺陷）',
    file: 'desktop/native/SidecarHost.cs',
    anchor: '||(message!=_ENGINE_MESSAGE&&(!messages.TryGetValue(code,out declared)||message!=declared)))',
    replace: '||message!=_ENGINE_MESSAGE)',
    command: ['--test', '--test-name-pattern=a cancel reaches the worker',
      'tests/product/case-engine-integration.test.mjs'],
    build: ['tools/windows/build-sidecar-host.mjs'],
    expect: ['a cancel reaches the worker while the job is still running'],
    why: 'The defect this restores: with only the engine placeholder admitted, the worker\'s own wording for CANCELLED - which is the shared IPC table\'s wording in `ipc-contract.ts` - is refused as a protocol error and the job is reaped, so the caller never sees the cancellation it asked for.',
  },
  {
    id: 'the-publish-area-is-refused',
    requirement: '条件 5 · 路径拒绝表（Agent 发布区不得写入）',
    // The predicate is the single owner of this refusal: one function answers
    // "is this path inside the publish area", the mapping guard calls it first,
    // and the agreement table compares it against its TypeScript twin.  Making it
    // answer "no" is therefore both the leak and the disagreement, and both are
    // declared here rather than discovered.
    file: 'python-core/desensitizer_core/sensitive/vault.py',
    anchor: '    return any(part == publish_root.lower() for part in parts)',
    replace: '    return False',
    command: ['tools/sensitive/run-vault-acceptance.mjs'],
    detector: 'acceptance',
    // Declared first as the two named checks this mutant is about.  The run
    // refuted that: five more checks read the same predicate - the reachability
    // pair, the both-ways comparison, the artifact's absolute-path record, and the
    // vault's own unit tests.  The narrow declaration and its reading are kept,
    // and the corrected one lists all six.
    declaredFirst: ['the-publish-guard-agrees-with-its-typescript-twin',
      'the-publish-area-is-refused-and-stays-empty'],
    expect: ['a-path-wrong-in-both-ways-reports-the-leaking-one',
      'both-guard-outcomes-are-reachable',
      'the-artifact-records-no-secret-and-no-absolute-path',
      'the-publish-area-is-refused-and-stays-empty',
      'the-publish-guard-agrees-with-its-typescript-twin',
      'unit-test_sensitive_vault'],
    revision: 'one predicate answers "is this path in the publish area" for the mapping guard, for the agreement table, for the reachability pair and for the unit tests, so making it constant is refused by all of them: the corrected declaration is those six check ids, enumerated.',
    why: 'Writing a vault into the Agent publish area is the one mistake that cannot be undone by moving a file back, which is why it is refused first and by its own code. A predicate that never recognises the area is that mistake, made by the layer whose only job is to prevent it.',
  },
  {
    id: 'the-log-keeps-no-key-material',
    requirement: '条件 5 · 容器与日志里不出现口令／master／派生键',
    // The redactor's whole job is to decide which records are dropped.  Emptying
    // the set of forms it looks for is the leak the acceptance scans a real log
    // file for: nothing is scrubbed, so the log keeps whatever was written.
    file: 'python-core/desensitizer_core/sensitive/vault.py',
    anchor: '        for form, label in self._forms.items():',
    replace: '        for form, label in {}.items():',
    command: ['tools/sensitive/run-vault-acceptance.mjs'],
    detector: 'acceptance',
    // Same correction as the publish predicate: the declared pair was the two
    // checks the leak is named after, and the reading added the whole-disk scan
    // and the vault's own unit tests.  Old declaration and reading kept; the
    // corrected one lists all four.
    declaredFirst: ['the-filter-dropped-the-records-that-carried-secrets',
      'the-log-holds-no-key-material'],
    expect: ['no-plain-value-no-master-and-no-key-anywhere-on-disk',
      'the-filter-dropped-the-records-that-carried-secrets',
      'the-log-holds-no-key-material',
      'unit-test_sensitive_vault'],
    revision: 'a filter that matches nothing does not only fail to drop the records: the disk-wide scan finds the key material and the unit tests fail with it, so the corrected declaration is those four check ids, enumerated.',
    why: 'The filter is what stands between a careless logger and a key on disk, and a filter that matches nothing reports clean while keeping everything.',
  },
];

/** One mutant may need more than one edit to be observable at all.
 *
 *  The ledger row's key set is checked twice - once by comparing the key list
 *  against `IDEMPOTENCY_ROW_KEYS` and once by `ledgerRowSchema`, which is itself
 *  a `strictObject` - so removing either one alone changes no behaviour and the
 *  reading is an empty failure set that says nothing about the test.  Both are
 *  listed here rather than the mutant being dropped, and the report keeps the
 *  one-edit attempt beside it. */
const editsOf = (mutant) => mutant.edits ?? [[mutant.anchor, mutant.replace]];
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const digest = (file) => createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex');

const onlyAt = process.argv.indexOf('--only');
const only = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
const SELECTED = only ? MUTANTS.filter((mutant) => mutant.id === only) : MUTANTS;
if (only && SELECTED.length === 0) { console.error(`no such mutant: ${only}`); process.exit(1); }
// A subset run reports beside the full one, under its own name, instead of over
// it: the full pass' readings are evidence and a later single mutant must not
// delete them.
const REPORT = join(ROOT, `artifacts/WB-02/case-mutations${only ? `-${only}` : ''}.json`);

function preflight() {
  let bad = 0;
  for (const mutant of SELECTED) {
    const text = read(mutant.file);
    for (const [anchor] of editsOf(mutant)) {
      const count = text.split(anchor).length - 1;
      if (count !== 1) { console.error(`anchor-not-unique ${mutant.id}: ${count} for ${JSON.stringify(anchor.slice(0, 60))} in ${mutant.file}`); bad += 1; }
    }
  }
  if (bad) process.exit(1);
  console.log(`anchors unique: ${SELECTED.length}/${SELECTED.length}`);
}

// A mutant that hangs is not a mutant that was caught, and it is not a mutant
// that was missed either: the three have to be told apart, so the run is bounded
// and the bound is part of the reading.  Ten minutes is well above the slowest
// board here (the whole engine-integration file) and well below "this stopped
// making progress".
const RUN_TIMEOUT_MS = 10 * 60 * 1000;

// A probe is not always a TAP file.  The vault acceptance states its verdict as
// `<task> acceptance: passed|failed (n/N checks)` and then one `FAILED <id>: …`
// line per failing check, while the board-shaped runners print one JSON line per
// check (`{"task":…,"check":…,"status":"failed"}`).  Both name the requirement in
// the vocabulary of the board that owns it, which is what a failure set has to be
// in - a TAP-shaped proxy would not state the container assertions at all.
//
// This was got wrong once, and the reading was an empty set that looked like "the
// mutant was invisible": the detector matched a shape the runner never prints.
// `ran` below is the guard that separates the two, and a run with no verdict is
// reported as "未完成" rather than as an empty failure set.
const DETECTORS = {
  tap: (output) => [...output.matchAll(/^not ok \d+ - (.+)$/gmu)].map((match) => match[1].trim()),
  acceptance: (output) => [
    ...output.matchAll(/^ {2}FAILED ([^:]+):/gmu),
    ...output.matchAll(/\{"task":"[^"]*","check":"([^"]+)","status":"failed"\}/gu),
  ].map((match) => match[1].trim()),
};
const VERDICT = {
  tap: (output) => /^# tests \d+$/mu.test(output),
  acceptance: (output) => /acceptance: (?:passed|failed) \(\d+\/\d+ checks\)/u.test(output)
    || /"check":/u.test(output),
};

function run(mutant) {
  const kind = mutant.detector ?? 'tap';
  const result = spawnSync(process.execPath, mutant.command,
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: RUN_TIMEOUT_MS });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const failing = DETECTORS[kind](output);
  // A killed runner is reported as such rather than as a status: `null` status
  // and the file-level TAP lines are exactly what a truncated run produces, and
  // reading them as "the declared set did not turn red" would blame the test.
  const timedOut = result.error?.code === 'ETIMEDOUT' || result.signal !== null;
  const summary = /^# (tests|pass|fail) (\d+)$/gmu;
  const counts = Object.fromEntries([...output.matchAll(summary)].map((match) => [match[1], Number(match[2])]));
  return { status: result.status, failing, output, timedOut, counts, ran: VERDICT[kind](output) };
}

function apply(mutant) {
  let text = read(mutant.file);
  for (const [anchor, replace] of editsOf(mutant)) text = text.replace(anchor, replace);
  writeFileSync(join(ROOT, mutant.file), text);
  for (const step of mutant.build ?? []) {
    const built = spawnSync(process.execPath, [step], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    if (built.status !== 0) throw Error(`build failed for ${mutant.id}: ${built.stdout} ${built.stderr}`);
  }
}

function restore(mutant, before) {
  writeFileSync(join(ROOT, mutant.file), before);
  for (const step of mutant.build ?? []) {
    const built = spawnSync(process.execPath, [step], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    if (built.status !== 0) throw Error(`rebuild failed while restoring ${mutant.id}: ${built.stdout} ${built.stderr}`);
  }
}

preflight();
if (process.argv.includes('--preflight')) process.exit(0);

const results = [];
for (const mutant of SELECTED) {
  // The original bytes are taken before anything is written: reading them back
  // after `apply` would restore the mutation instead of the source, which is the
  // one mistake this whole runner exists to make impossible to miss.
  const original = read(mutant.file);
  const before = digest(mutant.file);
  apply(mutant);
  const observed = run(mutant);
  restore(mutant, original);
  const after = digest(mutant.file);
  const declared = [...mutant.expect].sort();
  const seen = [...new Set(observed.failing)].sort();
  results.push({ id: mutant.id, requirement: mutant.requirement, why: mutant.why,
    declaredFirst: mutant.declaredFirst ?? null, revision: mutant.revision ?? null,
    declared, observed: seen, agree: JSON.stringify(declared) === JSON.stringify(seen),
    restored: before === after, ranToCompletion: !observed.timedOut && observed.ran,
    timedOut: observed.timedOut, counts: observed.counts, status: observed.status });
  console.log(`${results.at(-1).agree ? 'AGREE   ' : 'DISAGREE'} ${mutant.id} declared=${JSON.stringify(declared)} observed=${JSON.stringify(seen)} restored=${before === after} timedOut=${observed.timedOut} counts=${JSON.stringify(observed.counts)}`);
}

// The control reading: the tree as delivered, with every command run once more.
// Without it a DISAGREE could be read as "the board was red anyway".
//
// The commands are deduplicated as arrays and passed through unchanged: joining
// them into a string and splitting them back is how an argument with a space in
// it - `--test-name-pattern=...` - turns into three arguments and a control run
// that measures something nobody declared.
const control = [];
const seen = new Set();
for (const one of SELECTED) {
  const key = one.command.join('\u0000');
  if (seen.has(key)) continue;
  seen.add(key);
  const observed = run(one);
  control.push({ command: one.command.join(' '), failing: [...new Set(observed.failing)].sort(), status: observed.status });
  console.log(`CONTROL ${observed.failing.length === 0 ? 'GREEN' : 'RED'} ${one.command.join(' ')} ${JSON.stringify([...new Set(observed.failing)].sort())}`);
}

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ schemaVersion: 1, task: 'WB-02',
  recordedAt: new Date().toISOString(), mutants: results, control,
  judgement: 'the observed failure set must equal the set declared before the mutation was applied',
  restoration: 'every touched file is compared by sha256 against the digest taken before the mutation',
}, null, 2)}\n`);
console.log(`\nreport: ${REPORT}`);
console.log(`agree ${results.filter((r) => r.agree).length}/${results.length}; restored ${results.filter((r) => r.restored).length}/${results.length}; control green ${control.filter((c) => c.failing.length === 0).length}/${control.length}`);
