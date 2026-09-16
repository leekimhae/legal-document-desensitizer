// The T08.3 evidence file, graded rather than trusted.
//
// Where `sensitive-audit-contract.test.mjs` asks whether the offline contract is
// the engine's own print, this file asks whether the *evidence* is entitled to
// say "passed": `status` is recomputed from the checks it carries, the numbers
// are re-derived from the bound sources, the three delivery clauses are required
// to be present by name, and the mutation record is held to the project's rule
// that a failure set must equal its declaration - neither a superset (a check
// nobody predicted fired) nor a subset (a check slept through the break it
// exists for).
//
// This layer's evidence has an extra duty the earlier ones did not.  An audit
// log is the one artifact that accumulates across cases and outlives the
// session, so what has to be shown is not only that the line was written but
// that nothing which should have been removed is recorded *anywhere* - including
// in the evidence about the removal.  That is why the leak guard is a check of
// its own and why the vectors travel as fingerprints of their inputs rather than
// as their inputs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_AUDIT_ACTIONS, SENSITIVE_AUDIT_CODES, SENSITIVE_AUDIT_FIELD_RULES,
  SENSITIVE_AUDIT_FIELDS, SENSITIVE_AUDIT_NAME, SENSITIVE_AUDIT_OUTCOMES,
  SENSITIVE_AUDIT_REDACTION, SENSITIVE_AUDIT_SECTION, SENSITIVE_AUDIT_STEPS,
  SENSITIVE_AUDIT_STRUCTURAL_LABELS, SENSITIVE_AUDIT_VERSION, SENSITIVE_VAULT_VERSION,
  sensitiveAuditMessages, sensitiveCategoryCatalog,
} from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T08.3/audit-log-acceptance.json');
const pinPath = join(root, 'contracts/sensitive/audit-log-v1.json');
// The same normalisation the rig uses, so a digest copied from it still matches
// after the file has been through a Windows checkout.
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

// The three clauses of T08.3, each translated into the named checks that carry
// it.  Written as a table so that "we still test all three" is a statement about
// a list rather than about a paragraph: renaming a check out of this table would
// leave a clause untested while the run still looked green.
const CLAUSES = {
  只记标识动作结果: ['the-field-table-is-closed-and-carries-every-kind',
    'an-unknown-field-is-refused-rather-than-ignored',
    'an-empty-or-oversized-actor-is-refused',
    'an-actor-carrying-a-newline-is-refused',
    'an-oversized-object-id-is-refused',
    'a-correlation-id-outside-its-alphabet-is-refused',
    'a-newline-in-a-text-field-cannot-forge-a-second-line',
    'an-action-outside-the-declared-list-is-refused',
    'an-outcome-outside-the-declared-list-is-refused',
    'a-timestamp-off-its-declared-format-is-refused',
    'a-count-that-is-not-a-non-negative-integer-is-refused',
    'a-case-or-category-outside-the-catalogue-is-refused',
    'a-case-id-outside-the-permitted-alphabet-is-refused',
    'the-action-and-outcome-vocabularies-are-the-declared-ones',
    'the-entry-digest-covers-every-field-but-itself',
    'the-policy-fields-are-recorded-as-settings-rather-than-inputs',
    'the-contract-declares-the-five-field-rules'],
  写入前主动清洗: ['the-caller-text-fields-are-the-ones-the-screen-touches',
    'a-mobile-number-in-a-text-field-is-removed',
    'a-resident-id-in-a-text-field-is-removed',
    'the-screen-reports-kinds-and-positions-rather-than-values',
    'both-languages-screen-the-same-text-the-same-way',
    'the-screen-vector-set-contains-both-hits-and-misses',
    'the-log-is-scrubbed-again-at-the-write-not-only-at-the-build',
    'what-reaches-the-disk-is-what-the-reader-gets-back',
    'a-second-append-adds-to-the-log-instead-of-replacing-it',
    'a-field-the-layer-generates-is-not-screened',
    'key-material-is-removed-whichever-name-it-arrives-under',
    'the-redaction-marker-is-the-declared-one',
    'the-structural-vocabulary-and-its-vectors-agree',
    'the-secret-vocabulary-is-the-vaults-rather-than-a-second-copy'],
  落点与契约: ['the-publish-area-is-refused-by-its-own-code',
    'a-log-under-another-name-is-refused',
    'a-log-in-another-internal-section-is-refused',
    'a-forbidden-destination-leaves-no-half-written-line',
    'a-write-that-cannot-complete-is-named-and-leaves-no-half-line',
    'both-languages-answer-the-destination-question-the-same-way',
    'the-destination-table-contains-both-acceptances-and-refusals',
    'a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code',
    'the-audit-section-is-one-the-workspace-actually-has',
    'the-pin-is-the-python-engines-own-contract',
    'the-pin-passes-its-own-schema',
    'a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
    'the-pin-and-the-typescript-document-are-the-same-document',
    'the-contract-declares-the-clauses-of-the-task-as-steps',
    'every-refusal-code-has-a-sentence-and-no-sentence-is-orphaned',
    'the-boards-own-generator-refuses-a-stale-pin'],
};

test('the T08.3 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T08.3');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.auditVersion, SENSITIVE_AUDIT_VERSION);
  assert.equal(artifact.entryVersion, 'audit-entry-v1');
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

test('the three clauses of the task are each carried by named checks that exist', async () => {
  const artifact = await load();
  const ids = new Set(artifact.checks.map((check) => check.id));
  assert.deepEqual(Object.keys(artifact.clauses).sort(), Object.keys(CLAUSES).sort(),
    '交付要求的名字必须就是任务书上的那两条加落点');
  for (const [clause, wanted] of Object.entries(CLAUSES)) {
    assert.ok(wanted.length >= 2, `${clause} 至少要两条检查`);
    for (const id of wanted) {
      assert.ok(ids.has(id), `${clause} 缺检查 ${id}`);
      // The clause map travels with the evidence; a name in it that no check
      // carries would be a claim about a check that does not exist.
      assert.ok(artifact.clauses[clause].includes(id), `产物条款表漏了 ${id}`);
    }
  }
  // The controls that make the negative results mean something are checks of
  // their own, not prose: without the honest case, "every write was refused" is
  // satisfied by a layer that refuses everything.
  for (const control of ['the-battery-contains-a-case-that-succeeds',
    'the-screen-vector-set-contains-both-hits-and-misses',
    'the-destination-table-contains-both-acceptances-and-refusals',
    'a-field-the-layer-generates-is-not-screened',
    'a-second-append-adds-to-the-log-instead-of-replacing-it'])
    assert.ok(ids.has(control), `缺少对照组检查 ${control}`);
});

test('the battery is graded against its own declarations, key by key', async () => {
  const artifact = await load();
  assert.ok(artifact.cases.length >= 18, '每一条用例都必须随产物一起交出');
  // The comparison the rig makes is of *every* key a case declared - not only
  // the refusal code.  A case that declared `entry.redactedCount: 0` and
  // observed 1 is a failure even when the code matched, and that asymmetry is
  // the battery's whole method, so it is re-derived here rather than trusted.
  const disagreements = artifact.cases.flatMap((entry) => Object.entries(entry.declared)
    .filter(([key, want]) => JSON.stringify(entry.observed.declared?.[key]) !== JSON.stringify(want))
    .map(([key]) => `${entry.caseId}.${key}`));
  assert.deepEqual(disagreements, [], '实测必须逐键等于事前声明');
  for (const entry of artifact.cases)
    assert.ok(Object.keys(entry.declared).length > 0, `${entry.caseId} 没有声明任何期望`);
  assert.equal(artifact.measurements.batteryDisagreementCount, 0);
  assert.equal(artifact.measurements.batteryCaseCount, artifact.cases.length);
  // Every declaration must name a reading that was actually taken.  The harness
  // echoes each declared key back under `observed.declared`, so a declaration
  // that named nothing would otherwise compare `undefined` with `undefined` and
  // report agreement - the project's "a declaration naming no reading is a
  // harness fault" rule, asserted at the artifact rather than only in the rig.
  for (const entry of artifact.cases)
    for (const key of Object.keys(entry.declared))
      assert.equal(key in (entry.observed.declared ?? {}), true,
        `${entry.caseId} 声明的 ${key} 没有对应的读数`);
  // At least two cases must really have built an entry, or "everything refused"
  // and "refused by name" look the same.
  const built = artifact.cases.filter((entry) => entry.observed.entry !== null
    && entry.observed.entry !== undefined);
  assert.ok(built.length >= 4, '必须有真的造出了条目的用例');
});

test('every refusal code the layer can report is reachable, and every one is named', async () => {
  const artifact = await load();
  const observed = new Set(artifact.cases.map((entry) => entry.observed.refused).filter(Boolean));
  for (const code of SENSITIVE_AUDIT_CODES)
    assert.equal(observed.has(code), true, `${code} 在产物中不可达`);
  assert.equal(artifact.measurements.namedRefusalCount, SENSITIVE_AUDIT_CODES.length);
  assert.equal(artifact.measurements.observedRefusalCount, observed.size);
  // The two vocabularies must not be confused with one another: an audit code
  // that happened to be spelled like a vault code would make "the cause was
  // forwarded rather than paraphrased" untestable.
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  for (const code of SENSITIVE_AUDIT_CODES)
    assert.equal(pin.vaultCodes.includes(code), false, code);
  // The refusal that must be *counted* rather than inferred: three destinations
  // are refused and the layer reports the same code for all three, so what
  // separates them is the reading, not the name.  The case set is what shows it.
  for (const destination of ['publish-forbidden', 'wrong-name-forbidden', 'wrong-section-forbidden']) {
    const entry = artifact.cases.find((row) => row.caseId === destination);
    assert.ok(entry, `缺少落点用例 ${destination}`);
    assert.equal(entry.observed.refused, 'SENSITIVE_AUDIT_TARGET_FORBIDDEN', destination);
    assert.equal(entry.observed.fileWritten, false, `${destination} 不得留下文件`);
    assert.deepEqual(entry.observed.residue, [], `${destination} 的目录必须是空的`);
  }
});

test('the contract the artifact quotes is the pinned one, and the pin is valid', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.equal(artifact.contract.path, 'contracts/sensitive/audit-log-v1.json');
  assert.equal(artifact.contract.sha256, digest(await readFile(pinPath, 'utf8')));
  assert.deepEqual(artifact.contract.steps, [...SENSITIVE_AUDIT_STEPS]);
  assert.deepEqual(artifact.contract.fieldRules, [...SENSITIVE_AUDIT_FIELD_RULES]);
  assert.deepEqual(artifact.contract.scrubbedFields, ['actor', 'objectId', 'correlationId']);
  assert.deepEqual(artifact.contract.codes, [...SENSITIVE_AUDIT_CODES]);
  assert.equal(artifact.contract.auditSection, SENSITIVE_AUDIT_SECTION);
  assert.equal(artifact.contract.auditName, SENSITIVE_AUDIT_NAME);
  assert.equal(artifact.measurements.contractKeyCount, Object.keys(pin).length);
  assert.equal(artifact.measurements.fieldCount, SENSITIVE_AUDIT_FIELDS.length);
  assert.equal(artifact.measurements.fieldRuleCount, SENSITIVE_AUDIT_FIELD_RULES.length);
  assert.equal(artifact.measurements.scrubbedFieldCount, 3);
  assert.equal(artifact.measurements.actionCount, SENSITIVE_AUDIT_ACTIONS.length);
  assert.equal(artifact.measurements.outcomeCount, SENSITIVE_AUDIT_OUTCOMES.length);
  assert.equal(artifact.measurements.structuralLabelCount, SENSITIVE_AUDIT_STRUCTURAL_LABELS.length);
  // The pin is the authority for the second clause, so the key that says which
  // fields the screen covers has to be *in* it.  A pin without it would still
  // validate under a shape-only schema, which is why this is asserted here.
  assert.deepEqual(pin.scrubbedFields, ['actor', 'objectId', 'correlationId']);
  // The two clauses are the first two steps, in the task's own order: dropping
  // one has to be a schema failure rather than a shorter list that still
  // validates.
  assert.deepEqual([...SENSITIVE_AUDIT_STEPS],
    ['identifiers-only', 'scrub-before-write', 'append-internally']);
  // The field table is the first clause written down: twelve names, each with a
  // kind, and the kinds are the three the clause permits.
  assert.equal(artifact.contract.fields.length, 12);
  assert.deepEqual([...new Set(SENSITIVE_AUDIT_FIELDS.map((field) => field.kind))].sort(),
    ['action', 'identifier', 'outcome']);
});

test('the evidence is bound to the current engine sources', async () => {
  const artifact = await load();
  const bound = Object.entries(artifact.sourceSha256);
  assert.ok(bound.length >= 7, 'every source the behaviour passes through must be bound');
  const stale = [];
  for (const [path, hash] of bound) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_]+\.py|tools\/sensitive\/sensitive_harness\.py|tools\/sensitive\/export-audit-contract\.mjs|python-core\/tests\/test_sensitive_audit\.py|desktop\/shared\/sensitive-contract\.ts)$/, path);
    if (digest(await readFile(join(root, path), 'utf8')) !== hash) stale.push(path);
  }
  // Collected rather than asserted one by one, so the failure names every source
  // that moved instead of stopping at the first - the same reason the rig
  // reports a refusal set rather than a boolean.
  assert.deepEqual(stale, [], `以下被绑定的源已改动，本产物是陈旧证据：${stale.join('、')}`);
  // Both languages that answer the screening and destination questions must be
  // bound: the rig grades the two against each other, so binding only one would
  // let the other drift while the evidence still looked fresh.
  for (const path of ['python-core/desensitizer_core/sensitive/audit.py',
    'python-core/desensitizer_core/sensitive/vault.py',
    'python-core/tests/test_sensitive_audit.py',
    'desktop/shared/sensitive-contract.ts'])
    assert.ok(path in artifact.sourceSha256, `${path} 必须被绑定`);
  // The destination table must carry both answers, or "the two languages agree"
  // is satisfied by two classifiers that refuse everything.
  assert.ok(artifact.measurements.targetVectorCount >= 10);
  assert.ok(artifact.measurements.scrubVectorCount >= 8);
});

test('the vectors travel as fingerprints, not as the text they screened', async () => {
  const artifact = await load();
  assert.equal(artifact.scrubVectors.length, artifact.measurements.scrubVectorCount);
  for (const row of artifact.scrubVectors) {
    // A vector's input is raw text by definition - that is what makes it a
    // vector - so the artifact records a fingerprint and a length instead.  A
    // phone number in the evidence about removing phone numbers is the failure
    // this layer exists to prevent, one level up.
    assert.match(row.inputSha256, /^[0-9a-f]{16}$/, '输入只以指纹交出');
    assert.ok(!('input' in row), '输入原文不得随产物交出');
    // `inputChars` may be zero: one vector is deliberately the empty string, so
    // that "nothing to remove" is a measured answer rather than an assumption.
    assert.ok(Number.isInteger(row.inputChars) && row.inputChars >= 0, row.inputSha256);
    assert.equal(typeof row.python, 'string', row.inputSha256);
    assert.equal(row.python, row.typescript, `向量 ${row.inputSha256} 两侧结果不同`);
    assert.deepEqual(row.pythonLabels, row.typescriptLabels, row.inputSha256);
    assert.equal(row.pythonCount, row.typescriptCount, row.inputSha256);
    // The empty vector is the one whose answer must be empty on both sides: a
    // screen that returned a marker for empty input would put one into every
    // blank field it met.
    if (row.inputChars === 0) {
      assert.equal(row.python, '', '空输入必须原样返回');
      assert.deepEqual(row.pythonLabels, []);
      assert.equal(row.pythonCount, 0);
    }
  }
  // The fingerprints must be distinct, or two vectors could be the same text
  // and the table would be claiming more coverage than it has.
  const prints = artifact.scrubVectors.map((row) => row.inputSha256);
  assert.equal(new Set(prints).size, prints.length, '向量指纹不得重复');
  // Every declared structural label has to be reached by some vector, or the
  // vocabulary is a list with entries nothing has ever seen fire.
  const reached = new Set(artifact.scrubVectors.flatMap((row) => row.pythonLabels));
  for (const label of SENSITIVE_AUDIT_STRUCTURAL_LABELS)
    assert.equal(reached.has(label), true, `结构标签 ${label} 没有任何向量触发它`);
});

test('the control readings agree with the contract the pin declares', async () => {
  const artifact = await load();
  const control = artifact.control;
  assert.equal(control.redaction, SENSITIVE_AUDIT_REDACTION);
  assert.deepEqual(control.redaction, SENSITIVE_AUDIT_REDACTION);
  assert.deepEqual(control.structuralLabels, [...SENSITIVE_AUDIT_STRUCTURAL_LABELS]);
  assert.deepEqual(control.scrubbedFields, ['actor', 'objectId', 'correlationId']);
  assert.deepEqual(control.actions, [...SENSITIVE_AUDIT_ACTIONS]);
  assert.deepEqual(control.outcomes, [...SENSITIVE_AUDIT_OUTCOMES]);
  assert.deepEqual(control.fields, SENSITIVE_AUDIT_FIELDS.map((field) => field.name));
  // The append-only property, read from counts rather than from a flag: a log
  // whose second write replaced the first would look identical right up until
  // the second write.
  assert.ok(control.appended >= 2, '对照组必须真的写过多条');
  assert.equal(control.appendedLines, control.appended, '一条条目一行');
  assert.ok(control.afterSecondAppend > control.appended, '第二次写入必须是追加而不是覆盖');
  // The category catalogue is the engine's, and the count is quoted so a
  // category added elsewhere moves this evidence rather than slipping past.
  assert.equal(artifact.measurements.categoryCount, sensitiveCategoryCatalog.categories.length);
  assert.equal(artifact.measurements.appendedEntryCount, control.appended);
});

test('the artifact records its limitations, its handovers, and nothing secret', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 8);
  const notes = artifact.knownLimitations.join('\n');
  // The limitations a reader would otherwise mistake for defects.
  assert.match(notes, /形状识别|形状/);
  assert.match(notes, /并发/);
  assert.match(notes, /轮转|保留期/);
  // Work handed to later boards must be named rather than left implicit.
  for (const token of ['T08.4', 'artifacts/T05.5/', 'artifacts/T08.1/', 'artifacts/T08.2/'])
    assert.ok(notes.includes(token), token);
  // The two known coverage gaps and the unobservable ordering must be recorded
  // rather than papered over: a mutation that only the unit suite catches is a
  // fact about the rig, and hiding it would make the mutation record look
  // stronger than it is.
  assert.match(notes, /M5/);
  assert.match(notes, /M7/);
  assert.match(notes, /不可观测/);
  // Evidence is counts, fingerprints and check ids: no absolute path, no
  // environment path, no key material, no recovered value.  The needles are the
  // plaintext spellings the screen is supposed to remove - a needle that is a
  // long hex string would be a substring of any artifact full of digests, the
  // same trap as an empty `Buffer` in the vault rig.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules|AppData/);
  assert.equal(serialized.includes('13800138000'), false, '被清洗的手机号不得进产物');
  assert.equal(serialized.includes('110101198503050039'), false, '被清洗的身份证号不得进产物');
  // The control that makes the three clauses above non-vacuous: the needles have
  // to be long enough that the search means something.
  assert.ok('13800138000'.length >= 8 && '110101198503050039'.length >= 8);
  assert.equal(artifact.checks.find((check) =>
    check.id === 'the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path').ok,
  true);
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
    // Every mutation must name a file the artifact also binds by digest: a
    // record of a break against an unbound file could have been applied anywhere.
    assert.ok(Object.keys(artifact.sourceSha256).includes(row.file),
      `${row.id} 改动的 ${row.file} 必须在 sourceSha256 里被绑定`);
    // Every declared check id must be a real check, or a row could declare a
    // failure that nothing could ever report.
    const ids = new Set(artifact.checks.map((check) => check.id));
    for (const id of row.declared) assert.ok(ids.has(id), `${row.id} 声明了不存在的检查 ${id}`);
  }
  // A control is what separates "the checks can fail" from "the rig is fragile":
  // one row must declare an empty failure set and be measured as green.
  const control = rows.filter((row) => row.declared.length === 0 && row.observed.length === 0);
  assert.equal(control.length, 1, '恰好一处对照，声明与实测都是空集');
  assert.equal(control[0].id, 'M11');
  // The record must be graded by checks of its own, or it is prose in a JSON
  // file - and those checks must not appear inside any row's failure set, or
  // every row would be red while the measurement said otherwise.
  const graded = artifact.checks.filter((check) =>
    ['each-mutation-failed-exactly-where-it-was-declared-to',
      'every-source-a-mutation-touched-is-bound-by-this-artifact',
      'the-mutation-record-carries-exactly-one-control'].includes(check.id));
  assert.equal(graded.length, 3);
  assert.ok(graded.every((check) => check.ok === true));
  for (const row of rows)
    for (const id of ['each-mutation-failed-exactly-where-it-was-declared-to',
      'the-mutation-record-carries-exactly-one-control'])
      assert.equal(row.observed.includes(id), false, `${row.id} 的失败集含自指检查 ${id}`);
  // Every clause of the task must have a break aimed at it, or a clause is
  // carried by checks that nobody ever tried to break.
  assert.deepEqual(Object.keys(artifact.clauseCoverage).sort(), Object.keys(CLAUSES).sort());
  for (const [clause, ids] of Object.entries(artifact.clauseCoverage))
    assert.ok(ids.length >= 1, `${clause} 没有任何变异瞄过它`);
  // And the clause map must be derivable from the record itself: a clause claimed
  // as covered by M4 has to be covered by M4's own failure set.
  for (const [clause, ids] of Object.entries(artifact.clauseCoverage)) {
    const wanted = new Set(CLAUSES[clause]);
    for (const id of ids) {
      const row = rows.find((entry) => entry.id === id);
      assert.ok(row, `${clause} 声称由 ${id} 覆盖，但记录里没有这一行`);
      assert.ok(row.observed.some((check) => wanted.has(check)),
        `${clause} 声称由 ${id} 覆盖，但该行的失败集里没有本条款的检查`);
    }
  }
});
