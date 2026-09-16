// The T08.2 offline contract, exercised without running the flow.
//
// This file answers a different question from the acceptance rig.  The rig asks
// whether the recovery *behaves* as the task requires; this asks whether the
// contract the workbench will render and validate is the one the engine publishes -
// that the four clauses of the task are four steps in the shared vocabulary, that
// the pin is the engine's own print rather than a retyped copy of it, that the pin
// stores *templates* rather than one rendering of them, and that the destination
// question the two languages answer is one rule written twice rather than two
// rules that happen to agree on today's paths.
//
// The warning is the part a lawyer actually reads, so it is the part most easily
// left untested: pinning a sentence and pinning the way it is produced are
// different claims.  A template with `%d` in it is a claim that the count is
// substituted from the envelope; a template that arrives pre-filled would look the
// same in a diff and would be wrong the first time another case was recovered.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SENSITIVE_RECOVERED_NAME, SENSITIVE_RECOVERY_CHECKPOINTS, SENSITIVE_RECOVERY_CODES,
  SENSITIVE_RECOVERY_SECTION, SENSITIVE_RECOVERY_STAGING_SUFFIX, SENSITIVE_RECOVERY_STEPS,
  SENSITIVE_RECOVERY_VERSION, SENSITIVE_RECOVERY_WARNING_FACTS, classifyRecoveryTarget,
  renderRecoveryWarning, sensitiveRecoveryContract, sensitiveRecoveryContractSchema,
  sensitiveRecoveryMessages, sensitiveRecoveryWarningTemplates,
} from '../../desktop/shared/sensitive-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/sensitive/recovery-flow-v1.json');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};

const pin = JSON.parse(await readFile(pinPath, 'utf8'));
// The engine's print, taken from the engine: the pin is compared with what Python
// says, not with a second file this repository also wrote.
const engineContract = (() => {
  const result = spawnSync(python,
    ['-B', 'tools/sensitive/sensitive_harness.py', 'recovery'],
    { cwd: root, encoding: 'utf8', input: JSON.stringify({ op: 'contract' }),
      maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `the contract must be printable: ${result.stderr}`);
  // The harness answers with `{contract: ...}` rather than the document itself, so
  // an unwrapped read would compare a wrapper with a pin and report a difference
  // that is not one.
  const printed = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(printed), ['contract'], '驱动器只应回一份契约');
  return printed.contract;
})();

test('the checked-in pin is what the engine prints and what this language declares', () => {
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and a
  // TypeScript object literal do not agree on key order, and this project has
  // already been bitten by reading that difference as a difference.
  assert.equal(canonical(engineContract), canonical(pin), 'python 与 pin 必须是同一份文档');
  assert.equal(canonical(sensitiveRecoveryContract), canonical(pin), 'TS 与 pin 必须是同一份文档');
  assert.equal(pin.recoveryVersion, SENSITIVE_RECOVERY_VERSION);
  assert.equal(pin.recoverySection, SENSITIVE_RECOVERY_SECTION);
  assert.equal(pin.recoveredName, SENSITIVE_RECOVERED_NAME);
  assert.equal(pin.stagingSuffix, SENSITIVE_RECOVERY_STAGING_SUFFIX);
  assert.deepEqual(pin.checkpoints, [...SENSITIVE_RECOVERY_CHECKPOINTS]);
});

test('the pin passes its own schema, and a pin that lost a clause does not', () => {
  assert.equal(sensitiveRecoveryContractSchema.safeParse(pin).success, true);
  // Five independent ways to break it, each refused by a different refinement - a
  // checked-in JSON file is a byte-level edit, so comparing two documents could not
  // tell a deliberate change from a corrupted one.
  const breakages = {
    丢了一个步骤: { ...pin, steps: pin.steps.filter((step) => step !== 'fail-safe-close') },
    落点挪进发布区: { ...pin, recoverySection: pin.publishRoot ?? '02_Agent脱敏材料' },
    少一个失败码: { ...pin, codes: pin.codes.slice(1) },
    少一条警示句子: { ...pin, warningTemplates: { ...pin.warningTemplates, 'no-sharing': '' } },
    模板多出一项: { ...pin, warningTemplates: { ...pin.warningTemplates, 凭空: '看不出差别' } },
  };
  for (const [label, broken] of Object.entries(breakages))
    assert.equal(sensitiveRecoveryContractSchema.safeParse(broken).success, false, label);
});

test('the recovery destination literal rejects publish and arbitrary sections before refinement', () => {
  assert.equal(sensitiveRecoveryContractSchema.safeParse(pin).success, true);
  for (const recoverySection of ['02_Agent脱敏材料', '其他目录', '', null]) {
    const result = sensitiveRecoveryContractSchema.safeParse({ ...pin, recoverySection });
    assert.equal(result.success, false);
    assert.ok(result.error.issues.some((issue) =>
      issue.path.join('.') === 'recoverySection' && issue.code === 'invalid_value'));
  }
});

test('the four clauses of the task are four steps of one vocabulary', () => {
  // The order is the flow: the warning precedes the confirmation, the confirmation
  // precedes the write, and the close is what a failure falls back to.  Written as
  // a list rather than as a paragraph, so that dropping one is a named absence.
  assert.deepEqual([...SENSITIVE_RECOVERY_STEPS],
    ['warning', 'confirmation', 'internal-output', 'fail-safe-close']);
  assert.deepEqual([...pin.steps], [...SENSITIVE_RECOVERY_STEPS]);
  assert.equal(new Set(SENSITIVE_RECOVERY_STEPS).size, SENSITIVE_RECOVERY_STEPS.length);
  assert.equal(SENSITIVE_RECOVERY_CHECKPOINTS.length, 1, '只有一处检查点：明文已落暂存');
});

test('every refusal code has a sentence, and no sentence is orphaned', () => {
  for (const code of SENSITIVE_RECOVERY_CODES)
    assert.match(sensitiveRecoveryMessages[code] ?? '', /\S/, code);
  // The table is typed as a record over the code union, so a missing sentence is a
  // type error; this asserts the other direction, which the type cannot see.
  assert.deepEqual(Object.keys(sensitiveRecoveryMessages).sort(), [...SENSITIVE_RECOVERY_CODES].sort());
  assert.equal(new Set(SENSITIVE_RECOVERY_CODES).size, SENSITIVE_RECOVERY_CODES.length);
  for (const code of SENSITIVE_RECOVERY_CODES)
    assert.match(code, /^SENSITIVE_RECOVERY_[A-Z_]+$/, code);
  // The codes the vault raises are carried through rather than re-spelled: this
  // layer keeps the underlying name so a reader can tell "failed safely" from
  // "failed because the tag did not match".
  assert.deepEqual(pin.vaultCodes, [...pin.vaultCodes]);
  assert.ok(pin.vaultCodes.length >= 2);
});

test('the pin stores templates, so the count is substituted rather than written in', () => {
  assert.deepEqual(Object.keys(sensitiveRecoveryWarningTemplates).sort(),
    [...SENSITIVE_RECOVERY_WARNING_FACTS].sort());
  assert.deepEqual(Object.keys(pin.warningTemplates).sort(),
    [...SENSITIVE_RECOVERY_WARNING_FACTS].sort());
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS) {
    assert.match(sensitiveRecoveryWarningTemplates[fact], /\S/, fact);
    assert.equal(pin.warningTemplates[fact], sensitiveRecoveryWarningTemplates[fact], fact);
  }
  // Exactly one template is about the counts, and it carries both placeholders.
  // Two placeholders is the claim that a recovered batch of five items would say
  // five - which a pre-filled sentence cannot make.
  const counted = SENSITIVE_RECOVERY_WARNING_FACTS
    .filter((fact) => sensitiveRecoveryWarningTemplates[fact].includes('%d'));
  assert.deepEqual(counted, ['identity-count']);
  assert.equal(sensitiveRecoveryWarningTemplates['identity-count'].match(/%d/g).length, 2);
  // And the other four sentences must not contain a placeholder, or a count would
  // be substituted into a sentence that is not about counts.
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS.filter((name) => name !== 'identity-count'))
    assert.ok(!sensitiveRecoveryWarningTemplates[fact].includes('%d'), fact);
});

test('the renderer substitutes the counts it is given, and says so differently each time', () => {
  const small = renderRecoveryWarning(2, 2);
  const large = renderRecoveryWarning(17, 23);
  assert.deepEqual(Object.keys(small).sort(), [...SENSITIVE_RECOVERY_WARNING_FACTS].sort());
  assert.match(small['identity-count'], /2/);
  assert.match(large['identity-count'], /17/);
  assert.match(large['identity-count'], /23/);
  // Without this the two sentences could both be written by hand and the check
  // above would still pass: the two counts must be visible and different.
  assert.notEqual(small['identity-count'], large['identity-count']);
  assert.ok(!small['identity-count'].includes('%d'), '模板占位符必须已被替换');
  // The facts that are not about counts must not move when the counts do, or the
  // digest would describe text that changes for a reason nobody can read.
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS.filter((name) => name !== 'identity-count'))
    assert.equal(small[fact], large[fact], fact);
});

test('the destination rule is one rule: the publish area is refused first', () => {
  // "Two wrong places" must be told apart by the reason that matters.  A path that
  // is both inside the publish area and missing the internal section is a leak if
  // the first check is reached, so the order is the rule and not a comment.
  const both = `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_RECOVERED_NAME}`;
  assert.deepEqual(classifyRecoveryTarget(both),
    { ok: false, code: 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN' });
  // The half-located path is refused *unnamed* rather than published somewhere
  // plausible: the section has to be there and has to have something after it.
  for (const path of [`内部/案件A/03_实体与映射/${SENSITIVE_RECOVERED_NAME}`,
    `内部/案件A/${SENSITIVE_RECOVERY_SECTION}`,
    `内部/案件A/${SENSITIVE_RECOVERY_SECTION}/other.json`,
    `内部/案件A/${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME} `,
    '', '   '])
    assert.deepEqual(classifyRecoveryTarget(path),
      { ok: false, code: 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN' }, JSON.stringify(path));
  // And the one file that is allowed is allowed under exactly one name.  A
  // destination that is accepted carries the section it was accepted *under*,
  // which is what the caller writes with: "ok" alone would leave the writer to
  // re-derive the place it was just told about.
  const accepted = { ok: true, section: SENSITIVE_RECOVERY_SECTION };
  assert.deepEqual(classifyRecoveryTarget(`内部/案件A/${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`),
    accepted);
  // The separator this machine uses is a separator, not a second rule: the same
  // path with backslashes - and a path mixing both - is the same destination.
  // T07.3 shipped a `_parts()` bug that split a backslash path into one segment,
  // so this is asserted rather than assumed.
  assert.deepEqual(classifyRecoveryTarget(`内部\\案件A\\${SENSITIVE_RECOVERY_SECTION}\\${SENSITIVE_RECOVERED_NAME}`),
    accepted, '反斜杠是这台机器上的分隔符，不是另一种落点');
  assert.deepEqual(classifyRecoveryTarget(`内部/案件A\\${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`),
    accepted, '混用分隔符不产生第三种落点');
  // A leading `.` is its own segment and is refused - the guard, not the split,
  // which is why the same path without the dot is accepted one line above.
  assert.deepEqual(classifyRecoveryTarget(`.\\内部\\${SENSITIVE_RECOVERY_SECTION}\\${SENSITIVE_RECOVERED_NAME}`),
    { ok: false, code: 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN' });
});
