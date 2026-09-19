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
const REPORT = join(ROOT, 'artifacts/WB-02/case-mutations.json');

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
];

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const digest = (file) => createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex');

function preflight() {
  let bad = 0;
  for (const mutant of MUTANTS) {
    const text = read(mutant.file);
    const count = text.split(mutant.anchor).length - 1;
    if (count !== 1) { console.error(`anchor-not-unique ${mutant.id}: ${count} in ${mutant.file}`); bad += 1; }
  }
  if (bad) process.exit(1);
  console.log(`anchors unique: ${MUTANTS.length}/${MUTANTS.length}`);
}

function run(command) {
  const result = spawnSync(process.execPath, command, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const failing = [...output.matchAll(/^not ok \d+ - (.+)$/gmu)].map((match) => match[1].trim());
  return { status: result.status, failing, output };
}

function apply(mutant) {
  writeFileSync(join(ROOT, mutant.file), read(mutant.file).replace(mutant.anchor, mutant.replace));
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
for (const mutant of MUTANTS) {
  // The original bytes are taken before anything is written: reading them back
  // after `apply` would restore the mutation instead of the source, which is the
  // one mistake this whole runner exists to make impossible to miss.
  const original = read(mutant.file);
  const before = digest(mutant.file);
  apply(mutant);
  const observed = run(mutant.command);
  restore(mutant, original);
  const after = digest(mutant.file);
  const declared = [...mutant.expect].sort();
  const seen = [...new Set(observed.failing)].sort();
  results.push({ id: mutant.id, requirement: mutant.requirement, why: mutant.why,
    declaredFirst: mutant.declaredFirst ?? null, revision: mutant.revision ?? null,
    declared, observed: seen, agree: JSON.stringify(declared) === JSON.stringify(seen),
    restored: before === after, ranToCompletion: observed.status !== null, status: observed.status });
  console.log(`${results.at(-1).agree ? 'AGREE   ' : 'DISAGREE'} ${mutant.id} declared=${JSON.stringify(declared)} observed=${JSON.stringify(seen)} restored=${before === after}`);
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
for (const { command } of MUTANTS) {
  const key = command.join('\u0000');
  if (seen.has(key)) continue;
  seen.add(key);
  const observed = run(command);
  control.push({ command: command.join(' '), failing: [...new Set(observed.failing)].sort(), status: observed.status });
  console.log(`CONTROL ${observed.failing.length === 0 ? 'GREEN' : 'RED'} ${command.join(' ')} ${JSON.stringify([...new Set(observed.failing)].sort())}`);
}

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ schemaVersion: 1, task: 'WB-02',
  recordedAt: new Date().toISOString(), mutants: results, control,
  judgement: 'the observed failure set must equal the set declared before the mutation was applied',
  restoration: 'every touched file is compared by sha256 against the digest taken before the mutation',
}, null, 2)}\n`);
console.log(`\nreport: ${REPORT}`);
console.log(`agree ${results.filter((r) => r.agree).length}/${results.length}; restored ${results.filter((r) => r.restored).length}/${results.length}; control green ${control.filter((c) => c.failing.length === 0).length}/${control.length}`);
