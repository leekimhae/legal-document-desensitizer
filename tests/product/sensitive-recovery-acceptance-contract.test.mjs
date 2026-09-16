// The T08.2 evidence file, graded rather than trusted.
//
// Where `sensitive-recovery-contract.test.mjs` asks whether the offline contract is
// the engine's own print, this file asks whether the *evidence* is entitled to say
// "passed": `status` is recomputed from the checks it carries, the numbers are
// re-derived from the bound sources, the four clauses of the task are required to be
// present by name, and the mutation record is held to the project's rule that a
// failure set must equal its declaration - neither a superset (a check nobody
// predicted fired) nor a subset (a check slept through the break it exists for).
//
// The two questions are kept apart deliberately.  A rig can print a perfectly valid
// contract and still have measured nothing; a contract can be misprinted and still
// have been measured thoroughly.  Folding them into one file would let one of the
// two go quietly unasked.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_RECOVERED_NAME, SENSITIVE_RECOVERY_CODES, SENSITIVE_RECOVERY_SECTION,
  SENSITIVE_RECOVERY_STEPS, SENSITIVE_RECOVERY_VERSION, SENSITIVE_RECOVERY_WARNING_FACTS,
  SENSITIVE_VAULT_VERSION, renderRecoveryWarning,
  sensitiveRecoveryContractSchema, sensitiveRecoveryWarningTemplates,
} from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T08.2/recovery-flow-acceptance.json');
const pinPath = join(root, 'contracts/sensitive/recovery-flow-v1.json');
// The same normalisation the rig uses, so a digest copied from it still matches
// after the file has been through a Windows checkout.
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

// The four clauses of T08.2, each translated into the named checks that carry it.
// Written as a table so that "we still test all four" is a statement about a list
// rather than about a paragraph: renaming a check out of this table would leave a
// clause untested while the run still looked green.
const CLAUSES = {
  明确警示: ['the-warning-says-every-fact-it-declares-and-nothing-else',
    'the-warning-is-a-function-of-the-case-and-not-of-the-session',
    'the-warning-counts-come-from-the-envelope-rather-than-the-caller',
    'the-warning-names-the-internal-destination-it-will-use',
    'the-warning-templates-are-the-same-in-both-languages',
    'both-languages-render-the-warning-the-same-way'],
  律师确认: ['a-confirmation-with-no-warning-is-refused', 'a-tampered-warning-is-refused',
    'a-foreign-warning-is-refused', 'a-missing-confirmation-is-refused',
    'a-challenge-confirms-only-once', 'a-grant-issued-to-one-session-is-not-accepted-by-another',
    'a-grant-this-session-never-issued-is-refused',
    'a-grant-retargeted-to-another-case-is-refused',
    'a-grant-retargeted-to-another-warning-is-refused'],
  内部输出: ['the-publish-area-is-refused-by-its-own-code',
    'a-forbidden-destination-is-refused-before-any-key-exists',
    'a-target-outside-the-internal-section-is-refused-unnamed',
    'a-recovered-file-under-another-name-is-refused',
    'a-refusal-that-produced-nothing-does-not-spend-the-confirmation',
    'both-languages-answer-the-destination-question-the-same-way',
    'the-publish-refusal-takes-precedence-over-the-section-refusal',
    'the-recovery-section-is-one-the-workspace-actually-has'],
  失败安全关闭: ['a-failed-decryption-terminates-with-the-world-untouched',
    'the-decryption-really-was-attempted-before-it-failed',
    'a-failed-attempt-consumes-the-confirmation',
    'an-interrupted-write-leaves-the-destination-untouched-and-no-residue',
    'the-interrupted-write-really-had-staged-its-plaintext',
    'a-write-that-cannot-complete-is-named-and-closes-the-session',
    'a-closed-session-refuses-further-work'],
};

test('the T08.2 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T08.2');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.recoveryVersion, SENSITIVE_RECOVERY_VERSION);
  assert.equal(artifact.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.ok(artifact.checks.length >= 45, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  // Recomputed here, so a hand-written `status` cannot pass.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('the four clauses of the task are each carried by named checks that exist', async () => {
  const artifact = await load();
  const ids = new Set(artifact.checks.map((check) => check.id));
  assert.deepEqual(Object.keys(artifact.clauses).sort(), Object.keys(CLAUSES).sort(),
    '交付要求的名字必须就是任务书上的那四条');
  for (const [clause, wanted] of Object.entries(CLAUSES)) {
    assert.ok(wanted.length >= 2, `${clause} 至少要两条检查`);
    for (const id of wanted) {
      assert.ok(ids.has(id), `${clause} 缺检查 ${id}`);
      // The clause map travels with the evidence; a name in it that no check
      // carries would be a claim about a check that does not exist.
      assert.ok(artifact.clauses[clause].includes(id), `产物条款表漏了 ${id}`);
    }
  }
  // The controls that make the negative results mean something are checks of their
  // own, not prose: without the honest case, "every mutation was refused" is
  // satisfied by a rig that refuses everything.
  for (const control of ['the-battery-contains-a-case-that-succeeds',
    'a-challenge-confirms-only-once',
    'a-refusal-that-produced-nothing-does-not-spend-the-confirmation',
    'the-destination-table-contains-both-acceptances-and-refusals',
    'the-interrupted-write-really-had-staged-its-plaintext'])
    assert.ok(ids.has(control), `缺少对照组检查 ${control}`);
});

test('the battery is graded against its own declarations, key by key', async () => {
  const artifact = await load();
  assert.ok(artifact.cases.length >= 18, '每一条用例都必须随产物一起交出');
  // The comparison the rig makes is of *every* key a case declared - not only the
  // refusal code.  A case that declared `reopenCalls: 0` and observed 1 is a
  // failure even when the code matched, and that asymmetry is the battery's whole
  // method, so it is re-derived here rather than trusted.
  const disagreements = artifact.cases.flatMap((entry) => Object.entries(entry.declared)
    .filter(([key, want]) => JSON.stringify(entry.observed[key]) !== JSON.stringify(want))
    .map(([key]) => `${entry.caseId}.${key}`));
  assert.deepEqual(disagreements, [], '实测必须逐键等于事前声明');
  for (const entry of artifact.cases)
    assert.ok(Object.keys(entry.declared).length > 0, `${entry.caseId} 没有声明任何期望`);
  assert.equal(artifact.measurements.batteryDisagreementCount, 0);
  assert.equal(artifact.measurements.batteryCaseCount, artifact.cases.length);
  // At least one case must really have written a file, or "everything refused" and
  // "refused by name" look the same.
  const wrote = artifact.cases.filter((entry) => entry.observed.fileWritten === true);
  assert.ok(wrote.length >= 2, '必须有真的写成了的用例');
  // The two cases that must be told apart: a refusal that produced nothing leaves
  // the confirmation unspent, a refusal that got as far as touching the cipher
  // consumes it.  Both are refusals, so only the pair shows the difference.
  const unspent = artifact.cases.find((entry) => entry.observed.refused
    && entry.observed.spent === false);
  const spent = artifact.cases.find((entry) => entry.observed.refused
    && entry.observed.spent === true && entry.observed.reopenCalls === 1);
  assert.ok(unspent && spent, '必须同时存在「未消费凭据的拒绝」与「已消费凭据的失败」');
  // No secret field may appear on a case record.
  for (const entry of artifact.cases) {
    for (const field of ['master', 'salt', 'nonce', 'ciphertext', 'tag', 'key', 'plaintext'])
      assert.equal(field in entry, false, `${entry.caseId}.${field}`);
    if (entry.observed.witnessed != null)
      assert.equal('values' in entry.observed.witnessed, false, '回执不得携带被还原的取值');
  }
});

test('every refusal code the layer can report is reachable, and every one is named', async () => {
  const artifact = await load();
  const observed = new Set(artifact.cases.map((entry) => entry.observed.refused).filter(Boolean));
  for (const code of SENSITIVE_RECOVERY_CODES)
    assert.equal(observed.has(code), true, `${code} 在产物中不可达`);
  assert.equal(artifact.measurements.namedRefusalCount, SENSITIVE_RECOVERY_CODES.length);
  assert.equal(artifact.measurements.observedRefusalCount, observed.size);
  // The two vocabularies must not be confused with one another: a recovery code
  // that happened to be spelled like a vault code would make "the underlying cause
  // was preserved" untestable, because a caller could no longer tell a forwarded
  // name from an invented one.
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  for (const code of SENSITIVE_RECOVERY_CODES)
    assert.equal(pin.vaultCodes.includes(code), false, code);
  // The code the layer must forward rather than invent: an auth failure has to
  // arrive at the caller as the vault's own name, not as a recovery paraphrase.
  const decrypt = artifact.cases.find((entry) => entry.caseId === 'decrypt-failed');
  assert.ok(decrypt, '缺少解密失败用例');
  assert.equal(decrypt.observed.cause, 'SENSITIVE_VAULT_AUTH_FAILED',
    '解密失败必须原样传出金库自己的码，而不是另起一个说法');
  assert.ok(pin.vaultCodes.includes(decrypt.observed.cause),
    '被传出的原因必须是金库确实会抛的名字');
});

test('the contract the artifact quotes is the pinned one, and the pin is valid', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.equal(artifact.contract.path, 'contracts/sensitive/recovery-flow-v1.json');
  assert.equal(artifact.contract.sha256, digest(await readFile(pinPath, 'utf8')));
  assert.deepEqual(artifact.contract.steps, [...SENSITIVE_RECOVERY_STEPS]);
  assert.deepEqual(artifact.contract.codes, [...SENSITIVE_RECOVERY_CODES]);
  assert.deepEqual(artifact.contract.warningFacts, [...SENSITIVE_RECOVERY_WARNING_FACTS]);
  assert.equal(artifact.contract.recoverySection, SENSITIVE_RECOVERY_SECTION);
  assert.equal(artifact.contract.recoveredName, SENSITIVE_RECOVERED_NAME);
  assert.equal(sensitiveRecoveryContractSchema.safeParse(pin).success, true);
  assert.equal(artifact.measurements.contractKeyCount, Object.keys(pin).length);
  // The four clauses are four steps, in the task's own order: dropping one has to
  // be a schema failure rather than a shorter list that still validates.
  assert.deepEqual([...SENSITIVE_RECOVERY_STEPS],
    ['warning', 'confirmation', 'internal-output', 'fail-safe-close']);
});

test('the warning in the artifact is a template, not one rendering of it', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.equal(typeof pin.warningTemplates, 'object');
  assert.deepEqual(Object.keys(pin.warningTemplates).sort(),
    [...SENSITIVE_RECOVERY_WARNING_FACTS].sort(), '每项事实各有一条模板');
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS) {
    assert.equal(pin.warningTemplates[fact], sensitiveRecoveryWarningTemplates[fact],
      `${fact} 的两种语言模板必须逐字相同`);
  }
  // A pinned sentence and a pinned way of producing it are different claims: if the
  // template had arrived pre-filled with this case's numbers, a diff would look the
  // same and the first other case recovered would be wrong.
  const rendered = renderRecoveryWarning(3, 7);
  assert.notEqual(rendered, renderRecoveryWarning(4, 9),
    '计数若未代入，两个不同的案件会渲染出同一段警示');
  assert.equal(artifact.measurements.warningFactCount, SENSITIVE_RECOVERY_WARNING_FACTS.length);
});

test('the evidence is bound to the current engine sources', async () => {
  const artifact = await load();
  const bound = Object.entries(artifact.sourceSha256);
  assert.ok(bound.length >= 7, 'every source the behaviour passes through must be bound');
  for (const [path, hash] of bound) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_]+\.py|tools\/sensitive\/sensitive_harness\.py|tools\/sensitive\/export-recovery-contract\.mjs|python-core\/tests\/test_sensitive_recovery\.py|desktop\/shared\/sensitive-contract\.ts)$/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  // Both languages that answer the destination question must be bound: the rig
  // grades the two against each other, so binding only one would let the other
  // drift while the evidence still looked fresh.
  for (const path of ['python-core/desensitizer_core/sensitive/recovery.py',
    'python-core/desensitizer_core/sensitive/vault.py',
    'python-core/tests/test_sensitive_recovery.py',
    'desktop/shared/sensitive-contract.ts'])
    assert.ok(path in artifact.sourceSha256, `${path} 必须被绑定`);
  // The destination table must carry both answers, or "the two languages agree" is
  // satisfied by two classifiers that refuse everything.
  assert.ok(artifact.measurements.targetVectorCount >= 10);
  assert.ok(artifact.measurements.targetVerdictKinds >= 3,
    '落点表必须含至少三种判定（含接受），否则「一致」等于「都拒绝」');
  for (const row of artifact.targets) assert.equal(row.python, row.typescript, row.path);
});

test('the artifact records its limitations, its handovers, and nothing secret', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6);
  const notes = artifact.knownLimitations.join('\n');
  // The limitations a reader would otherwise mistake for defects.
  assert.match(notes, /主密钥/);
  assert.match(notes, /身份|确认人/);
  assert.match(notes, /同卷|原子/);
  // Work handed to later boards must be named rather than left implicit.
  for (const token of ['T08.3', 'T08.4', 'artifacts/T05.5/', 'artifacts/T08.1/'])
    assert.ok(notes.includes(token), token);
  // Evidence is counts, fingerprints and check ids: no absolute path, no
  // environment path, no key material, and no recovered value.  The needles are
  // long enough to be needles - a short hex string is a substring of any artifact
  // full of digests, the same trap as an empty `Buffer` in the vault rig.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules|AppData/);
  assert.doesNotMatch(serialized, /张三|110101198503050039|【姓名|【身份证/);
  assert.equal(/[0-9a-f]{64}/.test(serialized), true,
    '产物里应当有摘要，否则下面那条按长度过滤的检查是空的');
  assert.equal(artifact.checks.find((check) =>
    check.id === 'the-artifact-records-no-key-material-no-value-and-no-absolute-path').ok, true);
  // The plaintext digest is a fingerprint of the recovered bytes, which is exactly
  // what a reader needs to confirm the two halves describe the same file - it is
  // not the bytes.
  assert.match(artifact.control.plaintextSha256, /^[0-9a-f]{64}$/);
});

test('the mutation record declares before it breaks, equals its measurement, and has one control', async () => {
  const artifact = await load();
  const rows = artifact.mutations;
  assert.ok(Array.isArray(rows) && rows.length >= 7, '变异记录至少 7 处');
  for (const row of rows) {
    assert.match(row.id, /^M\d+$/);
    assert.ok(row.file.length > 0 && row.change.length > 0, `${row.id} 必须点名文件与改法`);
    assert.ok(row.note.length > 0, `${row.id} 必须说明为什么恰好是这几条`);
    assert.ok(Array.isArray(row.declared) && Array.isArray(row.observed));
    assert.deepEqual([...row.observed].sort(), [...row.declared].sort(),
      `${row.id} 的失败集必须恰好等于声明集`);
    // Every mutation must name a file the artifact also binds by digest: a record
    // of a break against an unbound file could have been applied anywhere.
    assert.ok(Object.keys(artifact.sourceSha256).includes(row.file),
      `${row.id} 改动的 ${row.file} 必须在 sourceSha256 里被绑定`);
  }
  // A control is what separates "the checks can fail" from "the rig is fragile":
  // one row must declare an empty failure set and be measured as green.
  const control = rows.filter((row) => row.declared.length === 0 && row.observed.length === 0);
  assert.equal(control.length, 1, '恰好一处对照，声明与实测都是空集');
  // The record must be graded by checks of its own, or it is prose in a JSON file.
  const graded = artifact.checks.filter((check) =>
    ['each-mutation-failed-exactly-where-it-was-declared-to',
      'every-source-a-mutation-touched-is-bound-by-this-artifact',
      'the-mutation-record-carries-exactly-one-control'].includes(check.id));
  assert.equal(graded.length, 3);
  assert.ok(graded.every((check) => check.ok === true));
  // The self-referential checks must not appear inside a row's failure set: a row
  // that contained the record's own grading would make every row red while the
  // measurement said otherwise.
  for (const row of rows)
    for (const id of ['each-mutation-failed-exactly-where-it-was-declared-to',
      'the-mutation-record-carries-exactly-one-control'])
      assert.equal(row.observed.includes(id), false, `${row.id} 的失败集含自指检查 ${id}`);
  // Every clause of the task must have a break aimed at it, or a clause is carried
  // by checks that nobody ever tried to break.
  assert.deepEqual(Object.keys(artifact.clauseCoverage).sort(), Object.keys(CLAUSES).sort());
  for (const [clause, ids] of Object.entries(artifact.clauseCoverage))
    assert.ok(ids.length >= 1, `${clause} 没有任何变异瞄过它`);
});
