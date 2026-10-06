// The T08.4 evidence file, graded rather than trusted.
//
// Where `sensitive-signature-contract.test.mjs` asks whether the offline contract
// is the engine's own print, this file asks whether the *evidence* is entitled to
// say "passed": `status` is recomputed from the checks it carries, the counts are
// re-derived from the bound sources, the five delivery clauses are required to be
// present by name, and the mutation record is held to the project's rule that a
// failure set must equal its declaration - neither a superset (a check nobody
// predicted fired) nor a subset (a check slept through the break it exists for).
//
// This layer's evidence has a duty the earlier ones did not, and it is the reason
// this file is longer than its T08.3 counterpart.  Three of the four clauses are
// claims *about other documents*: the rule version, the safety report and the
// material hashes.  Each of the three is a claim this layer must re-derive rather
// than copy, so the evidence has to show not only that a record was written but
// that the record is the *shape* of a claim - digests and counts about a release -
// and never a copy of the release.  That is why one test below grades the records
// the artifact carries field by field, and why the reviewer is graded as an
// identifier that the screen *refuses* rather than launders: the one clause that
// is not a re-derivation is the one where a rewritten value would leave a record
// naming a person the screen had to edit to make storable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_AUDIT_REDACTION, SENSITIVE_PUBLISH_ROOT_NAME, SENSITIVE_SIGN_CODES,
  SENSITIVE_SIGN_FIELD_KINDS, SENSITIVE_SIGN_FIELD_RULES, SENSITIVE_SIGN_FIELDS,
  SENSITIVE_SIGN_MANIFEST_NAME, SENSITIVE_SIGN_NAME, SENSITIVE_SIGN_RECORD_VERSION,
  SENSITIVE_SIGN_REVIEWER_PATTERN, SENSITIVE_SIGN_SCRUBBED_FIELDS, SENSITIVE_SIGN_SCREEN_POLICY,
  SENSITIVE_SIGN_SECTION,
  SENSITIVE_SIGN_STEPS, SENSITIVE_SIGN_TEMP_SUFFIX, SENSITIVE_SIGN_VERSION,
  SENSITIVE_VAULT_VERSION, sensitiveSignMessages, sensitiveSignatureContractSchema,
} from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T08.4/release-signature-acceptance.json');
const pinPath = join(root, 'contracts/sensitive/release-signature-v1.json');
// The same normalisation the rig uses, so a digest copied from it still matches
// after the file has been through a Windows checkout.
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const flat = (value) => (value === null || typeof value !== 'object' ? [value]
  : Object.values(value).flatMap(flat));

// The clauses of T08.4, each translated into the named checks that carry it.  This
// is the same map the rig ships in `artifact.clauses`, restated here so that a
// clause dropped from the rig is a named absence in the *test* rather than a
// smaller map that still validates against itself.  The first four keys are the
// four nouns of the task-book cell.
const CLAUSES = {
  复核人: ['a-name-is-refused-because-a-signature-names-an-identifier',
    'an-identifier-shaped-telephone-number-is-caught-by-the-screen',
    'an-empty-reviewer-is-refused',
    'a-reviewer-outside-the-permitted-alphabet-is-refused',
    'an-oversized-reviewer-is-refused-by-the-length-bound',
    'the-same-screen-gates-the-reviewer-and-rewrites-the-handle',
    'the-reviewer-reaches-the-record-unmangled',
    'a-handle-outside-its-alphabet-is-refused-rather-than-screened',
    'an-empty-handle-is-refused',
    'a-timestamp-off-its-declared-format-is-refused',
    'an-unknown-field-is-refused-rather-than-ignored',
    'both-languages-classify-the-reviewer-the-same-way',
    'the-reviewer-table-contains-both-acceptances-and-refusals'],
  规则版本: ['the-rule-version-is-read-out-of-the-engine-rather-than-taken-from-the-caller',
    'the-two-rule-fields-are-recorded-in-the-record-itself'],
  安全报告: ['a-release-without-a-safety-report-cannot-be-signed',
    'a-report-that-contradicts-the-manifest-is-refused-as-drift',
    'a-report-naming-another-release-is-refused-as-drift',
    'a-report-of-an-unrecognised-shape-is-refused-as-drift',
    'a-report-whose-body-was-edited-after-its-digest-is-refused',
    'a-self-consistent-report-that-says-no-is-refused-as-blocked',
    'a-report-that-has-not-converged-is-refused-as-blocked',
    'the-three-report-states-are-three-distinguishable-names',
    'the-report-is-attested-as-a-digest-and-two-counts-rather-than-attached',
    'the-shapes-this-layer-accepts-are-the-declared-ones'],
  材料哈希: ['a-material-whose-bytes-moved-is-refused',
    'a-material-that-is-gone-is-refused',
    'a-count-that-disagrees-with-the-entries-is-refused',
    'a-path-that-climbs-out-of-the-release-is-refused-before-the-filesystem-is-asked',
    'the-material-root-is-recomputed-from-the-bytes-rather-than-copied',
    'the-material-root-is-recomputed-rather-than-taken-from-the-manifest',
    'the-manifest-digest-is-the-digest-of-the-file-on-disk',
    'a-manifest-carrying-a-field-this-layer-does-not-know-is-refused',
    'a-manifest-whose-release-id-is-not-a-release-id-is-refused'],
  落点与台账: ['the-field-table-is-closed-and-every-kind-is-represented',
    'each-of-the-four-clauses-is-answered-by-a-field-of-its-own-kind',
    'the-record-digest-covers-every-field-but-itself',
    'a-version-that-already-has-a-signature-cannot-be-signed-again',
    'the-ledger-accumulates-across-signatures',
    'a-ledger-that-cannot-be-read-is-not-the-same-as-one-that-cannot-be-written',
    'the-publish-area-is-refused-even-with-the-right-section',
    'a-ledger-under-another-name-is-refused',
    'a-ledger-in-another-internal-section-is-refused',
    'a-forbidden-destination-leaves-no-half-written-file',
    'an-empty-batch-is-refused-by-the-vocabularies-default-code',
    'a-write-that-cannot-complete-is-named-and-leaves-no-half-file',
    'both-languages-answer-the-destination-question-the-same-way',
    'the-destination-table-contains-both-acceptances-and-refusals',
    'a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code',
    'the-signature-section-is-one-the-workspace-actually-has',
    'the-contract-declares-the-five-field-rules',
    'the-pin-is-the-python-engines-own-contract',
    'the-pin-passes-its-own-schema',
    'a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
    'the-pin-and-the-typescript-document-are-the-same-document',
    'the-pin-declares-the-four-clauses-and-the-two-policies',
    'every-refusal-code-has-a-sentence-and-no-sentence-is-orphaned',
    'the-layer-that-records-a-signature-does-not-reach-into-the-publisher',
    'the-boards-own-generator-refuses-a-stale-pin'],
};

// The record the layer writes, as the pin declares it.  Read from the pin rather
// than restated so that a re-arranged record has to be followed here rather than
// quietly graded against a stale list.
const RECORD_FIELDS = [...SENSITIVE_SIGN_FIELDS.map((field) => field.name), 'recordDigest'];
// The checks that report on the mutation table.  A table cannot measure itself, so
// these must be green *and* absent from every row's failure set.
const SELF_REFERENTIAL = ['each-mutation-failed-exactly-where-it-was-declared-to',
  'every-source-a-mutation-touched-is-bound-by-this-artifact',
  'the-mutation-record-carries-exactly-one-control'];

test('the T08.4 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T08.4');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.signVersion, SENSITIVE_SIGN_VERSION);
  assert.equal(artifact.recordVersion, SENSITIVE_SIGN_RECORD_VERSION);
  assert.equal(artifact.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.ok(artifact.checks.length >= 65, 'every individual check must be carried');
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
    '交付要求的名字必须就是任务书上的那四个名词加落点与台账');
  for (const [clause, wanted] of Object.entries(CLAUSES)) {
    assert.ok(wanted.length >= 2, `${clause} 至少要两条检查`);
    for (const id of wanted) {
      assert.ok(ids.has(id), `${clause} 缺检查 ${id}`);
      // The clause map travels with the evidence; a name in it that no check
      // carries would be a claim about a check that does not exist.
      assert.ok(artifact.clauses[clause].includes(id), `产物条款表漏了 ${id}`);
    }
  }
  // Each of the four nouns must be answered by a *field kind of its own*, which is
  // what makes "all four were recorded" checkable rather than a sentence.
  assert.equal(Object.keys(CLAUSES).length, 5);
  // The controls that make the negative results mean something are checks of their
  // own, not prose: without the honest case, "every signature was refused" is
  // satisfied by a layer that refuses everything.
  for (const control of ['the-battery-contains-a-case-that-succeeds',
    'the-reviewer-table-contains-both-acceptances-and-refusals',
    'the-destination-table-contains-both-acceptances-and-refusals',
    'the-battery-runs'])
    assert.ok(ids.has(control), `缺少对照组检查 ${control}`);
});

test('the battery is graded against its own declarations, key by key', async () => {
  const artifact = await load();
  assert.ok(artifact.cases.length >= 30, '每一条用例都必须随产物一起交出');
  // The comparison the rig makes is of *every* key a case declared - not only the
  // refusal code.  A case that declared `record.reviewer: 'lawyer-001'` and
  // observed a scrubbed value is a failure even when nothing was refused, and that
  // asymmetry is the battery's whole method, so it is re-derived here.
  const disagreements = artifact.cases.flatMap((entry) => Object.entries(entry.declared)
    .filter(([key, want]) => JSON.stringify(entry.observed.declared?.[key]) !== JSON.stringify(want))
    .map(([key]) => `${entry.caseId}.${key}`));
  assert.deepEqual(disagreements, [], '实测必须逐键等于事前声明');
  for (const entry of artifact.cases)
    assert.ok(Object.keys(entry.declared).length > 0, `${entry.caseId} 没有声明任何期望`);
  assert.equal(artifact.measurements.batteryDisagreementCount, 0);
  assert.equal(artifact.measurements.batteryCaseCount, artifact.cases.length);
  // Every declaration must name a reading that was actually taken.  The harness
  // echoes each declared key back under `observed.declared`, so a declaration that
  // named nothing would otherwise compare `undefined` with `undefined` and report
  // agreement - the project's "a declaration naming no reading is a harness fault"
  // rule, asserted at the artifact rather than only in the rig.
  for (const entry of artifact.cases)
    for (const key of Object.keys(entry.declared))
      assert.equal(key in (entry.observed.declared ?? {}), true,
        `${entry.caseId} 声明的 ${key} 没有对应的读数`);
  // At least three cases must really have built a record - the honest one and the
  // two halves of the screen-policy pair - or "everything refused" and "refused by
  // name" look the same.  The threshold is the count this battery has rather than a
  // round number.
  const built = artifact.cases.filter((entry) => entry.observed.record !== null
    && entry.observed.record !== undefined);
  assert.ok(built.length >= 3, '必须有真的造出了记录的用例');
});

test('every refusal code the layer can report is reachable, and every one is named', async () => {
  const artifact = await load();
  const observed = new Set(artifact.cases.map((entry) => entry.observed.refused).filter(Boolean));
  for (const code of SENSITIVE_SIGN_CODES)
    assert.equal(observed.has(code), true, `${code} 在产物中不可达`);
  assert.equal(artifact.measurements.namedRefusalCount, SENSITIVE_SIGN_CODES.length);
  assert.equal(artifact.measurements.observedRefusalCount, observed.size);
  // The three report states must be three *reachable* names.  A vocabulary with a
  // name nothing can raise is this project's "defined but never reached" fault,
  // and the three are what keep "the paperwork disagrees with itself" apart from
  // "the paperwork is consistent and says no".
  const reportStates = [...observed].filter((code) => /_REPORT_/.test(code)).sort();
  assert.deepEqual(reportStates, ['SENSITIVE_SIGN_REPORT_ABSENT',
    'SENSITIVE_SIGN_REPORT_BLOCKED', 'SENSITIVE_SIGN_REPORT_DRIFT']);
  assert.equal(artifact.measurements.reportStateCount, reportStates.length);
  // And none of them is a name for another condition: the three ledger/destination
  // codes must each be reachable separately.
  for (const code of ['SENSITIVE_SIGN_ALREADY_SIGNED', 'SENSITIVE_SIGN_LEDGER_INVALID',
    'SENSITIVE_SIGN_WRITE_FAILED'])
    assert.equal(observed.has(code), true, `${code} 必须真的被触发过`);
  assert.equal(new Set(['SENSITIVE_SIGN_LEDGER_INVALID', 'SENSITIVE_SIGN_WRITE_FAILED']).size, 2,
    '「读到了但读不懂」与「根本没读」必须有两个名字');
  // The refusal that must be *counted* rather than inferred: three destinations are
  // refused and the layer reports the same code for all three, so what separates
  // them is the reading, not the name.  The case set is what shows it.
  for (const destination of ['publish-forbidden', 'wrong-name-forbidden', 'wrong-section-forbidden']) {
    const entry = artifact.cases.find((row) => row.caseId === destination);
    assert.ok(entry, `缺少落点用例 ${destination}`);
    assert.equal(entry.observed.refused, 'SENSITIVE_SIGN_TARGET_FORBIDDEN', destination);
    assert.equal(entry.observed.fileWritten, false, `${destination} 不得留下文件`);
    assert.deepEqual(entry.observed.residue, [], `${destination} 的目录必须是空的`);
    assert.equal(entry.observed.record, null, `${destination} 不得留下记录`);
  }
});

test('a signature is a claim about a release, not a copy of it', async () => {
  const artifact = await load();
  const records = artifact.cases.map((entry) => entry.observed.record)
    .filter((record) => record !== null && record !== undefined);
  assert.ok(records.length >= 3, '至少要有一条可读的记录来判它的形状');
  const allowed = new Set(RECORD_FIELDS);
  for (const record of records) {
    // The field table is closed: a record carrying a key outside it would mean the
    // engine's own refusal of unknown fields is not the last word, and the pin
    // would describe a record the engine does not write.
    for (const key of Object.keys(record))
      assert.ok(allowed.has(key), `记录里出现了字段表之外的键 ${key}`);
    assert.equal(Object.keys(record).length, RECORD_FIELDS.length, '每条记录都必须写满字段表');
    // Every clause is a digest, a count, a version or an identifier - never text.
    // The bound here is the point: a signature that carried a document body would
    // be a copy of the case at rest inside the audit area.
    for (const value of flat(record)) {
      assert.ok(['string', 'number'].includes(typeof value), '记录的值只能是字符串或数字');
      if (typeof value === 'string')
        assert.equal(/[\r\n]/.test(value), false, '记录的值不得含换行');
      if (typeof value === 'string') assert.ok(value.length <= 64, `记录里出现了过长取值（${value.length} 字符）`);
    }
    // The safety report appears as a digest and two counts rather than as itself.
    assert.match(record.reportDigest, /^[0-9a-f]{64}$/, '报告只以摘要与两个计数与会');
    assert.ok(Number.isInteger(record.reportDocumentCount) && record.reportDocumentCount >= 0);
    assert.ok(Number.isInteger(record.reportRefusedCount) && record.reportRefusedCount >= 0);
    // The material root and the manifest digest are digests, not manifests.
    assert.match(record.materialRoot, /^[0-9a-f]{64}$/, '材料根必须是摘要');
    assert.match(record.manifestDigest, /^[0-9a-f]{64}$/, '清单只以摘要与会');
    assert.ok(Number.isInteger(record.materialCount) && record.materialCount >= 1);
    // The record names its own shape, so a stored line says what it is.
    assert.equal(record.recordVersion, SENSITIVE_SIGN_RECORD_VERSION);
    assert.match(record.releaseId, /^[0-9a-f-]{36}$/, '版本标识必须是一个标识');
    // The reviewer is an identifier and it is *unmangled*: the screen gates this
    // field rather than laundering it, so a record naming a value the screen had
    // edited would be the failure this layer exists to prevent.
    assert.match(record.reviewer, new RegExp(SENSITIVE_SIGN_REVIEWER_PATTERN),
      '落盘复核人必须仍满足标识的形状');
    // And the rules the record stamps are the rules the pin declares - the clause
    // that is read out of the engine rather than taken from the caller, checked
    // across two documents rather than inside one.
    assert.equal(record.ruleSetVersion, artifact.control.engineRuleSetVersion);
    assert.equal(record.policyVersion, artifact.control.enginePolicyVersion);
  }
  // The two halves of the same record must be the same record: the honest case's
  // digest is recorded separately, and the record it was taken over travels here.
  const honest = records[0];
  assert.equal(honest.recordDigest, artifact.control.honestRecordDigest);
  assert.equal(artifact.control.sealed, 1, '一次签署一行');
  assert.equal(artifact.measurements.sealedLineCount, artifact.control.sealed);
  assert.equal(artifact.measurements.materialCount, honest.materialCount,
    '产物里的材料条数与记录里的必须同源');
});

test('the rule version is read out of the engine, and the artifact shows it has no entrance', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  // The clause's *negative* half, read from the artifact rather than only from a
  // check id: the constructor's parameter list is quoted, and no parameter of it is
  // a place for the rules.  A layer that took the rule version from the caller
  // would still record the same value on every honest call - which is exactly why
  // the parameter list, and not an outcome, is what has to be inspectable.
  const parameters = artifact.control.recordParameters;
  assert.ok(Array.isArray(parameters) && parameters.length >= 5, '构造函数的参数表必须被交出');
  assert.deepEqual(parameters.filter((name) => /rule|policy|version/i.test(name)), [],
    '构造函数的参数表里不得有规则版本的位置');
  // Its *positive* half: the two rule fields exist, and the value the engine
  // stamps equals the value the pinned contract declares.
  assert.equal(artifact.control.engineRuleSetVersion, pin.ruleSetVersion);
  assert.equal(artifact.control.engineRuleSetVersion, artifact.contract.ruleSetVersion);
  assert.equal(artifact.control.enginePolicyVersion, artifact.contract.policyVersion);
  assert.equal(artifact.control.enginePolicyVersion, pin.policyVersion);
  const ruleFields = SENSITIVE_SIGN_FIELDS.filter((field) => field.kind === 'rules');
  assert.deepEqual(ruleFields.map((field) => field.name), ['ruleSetVersion', 'policyVersion']);
  // "Rules version recorded" is a step whose kind has fields behind it, so the
  // pairing describes a record the engine actually writes.
  assert.ok(SENSITIVE_SIGN_FIELDS.some((field) => field.kind === 'rules'));
});

test('the contract the artifact quotes is the pinned one, and the pin is valid', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.equal(artifact.contract.path, 'contracts/sensitive/release-signature-v1.json');
  assert.equal(artifact.contract.sha256, digest(await readFile(pinPath, 'utf8')));
  assert.deepEqual(artifact.contract.steps, [...SENSITIVE_SIGN_STEPS]);
  assert.deepEqual(artifact.contract.fieldRules, [...SENSITIVE_SIGN_FIELD_RULES]);
  assert.deepEqual(artifact.contract.scrubbedFields, [...SENSITIVE_SIGN_SCRUBBED_FIELDS]);
  assert.deepEqual(artifact.contract.codes, [...SENSITIVE_SIGN_CODES]);
  assert.deepEqual(artifact.contract.fields,
    SENSITIVE_SIGN_FIELDS.map((field) => `${field.name}:${field.kind}`));
  assert.deepEqual(artifact.contract.stepKinds,
    artifact.control.stepKinds.map((row) => `${row.step}:${row.kind}`));
  assert.deepEqual(artifact.contract.screenPolicy,
    SENSITIVE_SIGN_SCREEN_POLICY.map((row) => `${row.field}:${row.policy}`),
    '门与改写这一对必须随契约交出：只带字段表会让「复核人是门」无法从文档判定');
  assert.equal(artifact.contract.signatureSection, SENSITIVE_SIGN_SECTION);
  assert.equal(artifact.contract.signatureName, SENSITIVE_SIGN_NAME);
  assert.equal(artifact.measurements.contractKeyCount, Object.keys(pin).length);
  assert.equal(artifact.measurements.fieldCount, SENSITIVE_SIGN_FIELDS.length);
  assert.equal(artifact.measurements.fieldCount, 13);
  assert.equal(artifact.measurements.fieldKindCount, SENSITIVE_SIGN_FIELD_KINDS.length);
  assert.equal(artifact.measurements.clauseCount, SENSITIVE_SIGN_STEPS.length);
  assert.equal(artifact.measurements.scrubbedFieldCount, SENSITIVE_SIGN_SCRUBBED_FIELDS.length);
  assert.equal(artifact.measurements.screenPolicyCount, 2);
  // The pin has to be the document the two languages both accept, not merely a file
  // this repository wrote: it is what the workbench will validate a form against.
  assert.equal(sensitiveSignatureContractSchema.safeParse(pin).success, true,
    'pin 必须通过它自己的 schema');
  // The four clauses are four steps in the task's own order, and dropping one has
  // to be a schema failure rather than a shorter list that still validates.
  assert.deepEqual([...SENSITIVE_SIGN_STEPS],
    ['reviewer-recorded', 'rules-version-recorded', 'report-attested', 'materials-rehashed']);
  // The destination clause is fixed to an internal section under a fixed name, and
  // the name is not the publisher's folder: the two are different places, which is
  // what the whole destination rule turns on.
  assert.equal(SENSITIVE_SIGN_NAME.endsWith('.jsonl'), true, '一个版本一行');
  assert.notEqual(SENSITIVE_SIGN_SECTION, SENSITIVE_PUBLISH_ROOT_NAME);
  assert.equal(pin.signatureName, SENSITIVE_SIGN_NAME);
  assert.equal(pin.manifestName, SENSITIVE_SIGN_MANIFEST_NAME);
  assert.equal(pin.signatureTempSuffix, SENSITIVE_SIGN_TEMP_SUFFIX);
  // Every code the pin declares has a sentence, and no sentence is orphaned.
  assert.deepEqual(Object.keys(sensitiveSignMessages).sort(), [...SENSITIVE_SIGN_CODES].sort());
});

test('the evidence is bound to the current engine sources', async () => {
  const artifact = await load();
  const bound = Object.entries(artifact.sourceSha256);
  assert.ok(bound.length >= 8, 'every source the behaviour passes through must be bound');
  const stale = [];
  for (const [path, hash] of bound) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_]+\.py|tools\/sensitive\/(?:sensitive_harness\.py|export-signature-contract\.mjs|signature_writer\.py|signature-native-writer\.mjs|prepare-signature-append\.py)|python-core\/tests\/test_sensitive_signature\.py|desktop\/shared\/sensitive-contract\.ts|desktop\/electron\/paths\/native-broker\.ts|desktop\/native\/PathBroker\.cs)$/, path);
    if (digest(await readFile(join(root, path), 'utf8')) !== hash) stale.push(path);
  }
  // Collected rather than asserted one by one, so the failure names every source
  // that moved instead of stopping at the first - the same reason the rig reports a
  // refusal set rather than a boolean.
  assert.deepEqual(stale, [], `以下被绑定的源已改动，本产物是陈旧证据：${stale.join('、')}`);
  // Every source a *mutation* touched has to be bound as well, or "the sources are
  // as they were" would be a sentence about files this evidence never looked at.
  for (const row of artifact.mutations)
    assert.ok(Object.keys(artifact.sourceSha256).includes(row.file),
      `${row.id} 改动的 ${row.file} 必须在 sourceSha256 里被绑定`);
  // Both languages that answer the reviewer and destination questions must be
  // bound: the rig grades the two against each other, so binding only one would let
  // the other drift while the evidence still looked fresh.
  for (const path of ['python-core/desensitizer_core/sensitive/signature.py',
    'python-core/desensitizer_core/sensitive/vault.py',
    'python-core/desensitizer_core/sensitive/audit.py',
    'python-core/tests/test_sensitive_signature.py',
    'desktop/shared/sensitive-contract.ts', 'tools/sensitive/signature_writer.py',
    'tools/sensitive/signature-native-writer.mjs', 'tools/sensitive/prepare-signature-append.py',
    'desktop/electron/paths/native-broker.ts', 'desktop/native/PathBroker.cs'])
    assert.ok(path in artifact.sourceSha256, `${path} 必须被绑定`);
  // The two vector tables must each carry both answers, or "the two languages
  // agree" is satisfied by two classifiers that refuse everything.
  assert.ok(artifact.measurements.reviewerVectorCount >= 10);
  assert.ok(artifact.measurements.destinationVectorCount >= 10);
});

test('the vectors travel as fingerprints, not as the text they screened', async () => {
  const artifact = await load();
  assert.equal(artifact.reviewerVectors.length, artifact.measurements.reviewerVectorCount);
  const verdicts = new Set();
  for (const row of artifact.reviewerVectors) {
    // A vector's input is raw text by definition - that is what makes it a vector -
    // so the artifact records a fingerprint and a length instead.  A telephone
    // number in the evidence about refusing telephone numbers is the failure this
    // layer exists to prevent, one level up.
    assert.match(row.inputSha256, /^[0-9a-f]{16}$/, '输入只以指纹交出');
    assert.ok(!('input' in row), '输入原文不得随产物交出');
    // `inputChars` may be zero: one vector is deliberately the empty string, so
    // that "nothing was typed" is a measured answer rather than an assumption.
    assert.ok(Number.isInteger(row.inputChars) && row.inputChars >= 0, row.inputSha256);
    assert.equal(typeof row.python, 'string', row.inputSha256);
    assert.equal(row.python, row.typescript, `向量 ${row.inputSha256} 两侧判定不同`);
    assert.equal(row.pythonScreenCount, row.typescriptScreenCount, row.inputSha256);
    verdicts.add(row.python === 'ok');
  }
  // A table the engine refused wholesale would agree with a twin that refused
  // wholesale, so both answers have to appear.
  assert.equal(verdicts.size, 2, '复核人向量表必须同时有接受与拒绝');
  // The empty vector is the one whose answer is a refusal: an empty reviewer is a
  // missing name, not an anonymous signer.
  const blank = artifact.reviewerVectors.find((row) => row.inputChars === 0);
  assert.ok(blank, '必须有一条空输入向量');
  assert.equal(blank.python, 'SENSITIVE_SIGN_REVIEWER_INVALID');
  // The gate has two locks and both are measured: some refusal is caused by the
  // *shape* and some by the *screen*, which is what "an identifier-shaped telephone
  // number is caught by the screen" means.  A table where every refusal had
  // screenCount 0 would make the second lock decorative.
  const refused = artifact.reviewerVectors.filter((row) => row.python !== 'ok');
  assert.ok(refused.some((row) => row.pythonScreenCount > 0),
    '必须有一条拒绝是被过筛抓住的，否则「门」与「过筛」无法区分');
  // And the measured limit is recorded rather than papered over: the longest
  // accepted reviewer is longer than an identifier, because the screen is shape
  // recognition and one spelling slips past it.  Asserted as an existence claim, so
  // the limitation cannot be quietly removed from the text while the table still
  // carries the row.
  const accepted = artifact.reviewerVectors.filter((row) => row.python === 'ok');
  assert.ok(accepted.some((row) => row.inputChars >= 18),
    '复核人向量表里必须留着那条「长且被接受」的边界向量');
  // The fingerprints must be distinct, or two vectors could be the same text and
  // the table would be claiming more coverage than it has.
  const prints = artifact.reviewerVectors.map((row) => row.inputSha256);
  assert.equal(new Set(prints).size, prints.length, '向量指纹不得重复');
  assert.equal(artifact.destinationVectors.length, artifact.measurements.destinationVectorCount);
  for (const row of artifact.destinationVectors) {
    assert.equal(row.python, row.typescript, `落点 ${row.path} 两侧判定不同`);
    assert.equal(row.accepted, row.python === 'ok', row.path);
  }
  assert.equal(new Set(artifact.destinationVectors.map((row) => row.accepted)).size, 2,
    '落点表必须同时有接受与拒绝');
});

test('the control readings agree with the contract the pin declares', async () => {
  const artifact = await load();
  const control = artifact.control;
  assert.equal(control.redaction, SENSITIVE_AUDIT_REDACTION);
  assert.deepEqual(control.scrubbedFields, [...SENSITIVE_SIGN_SCRUBBED_FIELDS]);
  assert.deepEqual(control.fields, SENSITIVE_SIGN_FIELDS.map((field) => field.name));
  assert.deepEqual(control.fieldKinds, [...SENSITIVE_SIGN_FIELD_KINDS]);
  assert.deepEqual(control.steps, [...SENSITIVE_SIGN_STEPS]);
  assert.deepEqual(control.stepKinds, [{ step: 'reviewer-recorded', kind: 'signer' },
    { step: 'rules-version-recorded', kind: 'rules' },
    { step: 'report-attested', kind: 'report' },
    { step: 'materials-rehashed', kind: 'materials' }]);
  // The length bounds are read out rather than assumed: "an oversized reviewer is
  // refused" is only a measurement if there is a bound to exceed, and the bound the
  // reader is shown has to be the one the check used.
  assert.ok(Number.isInteger(control.limits.reviewerChars) && control.limits.reviewerChars > 0);
  assert.equal(control.limits.digestChars, 64);
  assert.ok(control.limits.materials >= 1 && control.limits.materialBytes >= 1);
  // The recomputation clause, read as a pair of readings rather than a flag: the
  // root on disk equals the manifest's, *and* the manifest's digest is the digest
  // of the file on disk.  "It wrote nothing" and "it never tried" leave the world
  // in the same state, so both were taken.
  assert.equal(control.materialRootMatchesManifest, true, '材料根必须与盘上重算的一致');
  assert.equal(control.manifestDigestMatchesFile, true, '清单摘要必须就是盘上那份文件的摘要');
  assert.match(control.materialDigestFromManifest, /^[0-9a-f]{64}$/);
  assert.match(control.reportDigestFromManifest, /^[0-9a-f]{64}$/);
  assert.match(control.honestRecordDigest, /^[0-9a-f]{16,64}$/);
  assert.equal(artifact.measurements.materialCount >= 1, true);
  // The ledger rule, read from counts rather than from a flag: a ledger whose
  // second write replaced the first would look identical right up until the second
  // write.  Two *different* releases are needed, because the uniqueness rule makes
  // two signatures for one release impossible - so the pair below is the only way
  // the question can be asked at all.
  assert.equal(control.sealed, 1, '一次签署之后台账里恰好一行');
  assert.equal(control.afterRefusedSecondSeal, 1, '被拒的第二次签署不得改动台账');
  assert.equal(control.accumulated, 2, '两次签署（两个版本）之后台账必须累积到两行');
  assert.equal(new Set(control.accumulatedReleases).size, 2, '两行必须是两个不同版本');
  // The destination is the internal section, and the residue list says what a
  // successful write left there: the ledger and nothing else.
  assert.deepEqual(control.directory, [SENSITIVE_SIGN_NAME]);
  // The constructor's parameters travel as a list, because the rule-version clause's
  // negative half is a claim about a parameter list and nothing else can show it.
  assert.ok(control.recordParameters.includes('reviewer'));
  assert.ok(control.recordParameters.includes('redactor'));
});

test('the artifact records its limitations, its handovers, and nothing secret', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 8);
  const notes = artifact.knownLimitations.join('\n');
  // The limitations a reader would otherwise mistake for defects.
  assert.match(notes, /标识/);
  assert.match(notes, /并发/);
  assert.match(notes, /轮转|保留期/);
  assert.match(notes, /身份认证/);
  // The measured boundary has to be recorded *as* a boundary, and it must be
  // recorded without spelling the value: the input stays in the rig's source, and
  // the record points at it by index and fingerprint.
  assert.match(notes, /粘在一起|边界/);
  // Work handed to later boards must be named rather than left implicit.
  for (const token of ['T08.3', 'T05.5', '界面与 IPC 未接'])
    assert.ok(notes.includes(token), token);
  // Three of the four clauses are re-derivations, so the consequence - a
  // self-consistent but wrong input still passes - has to be written down.
  assert.match(notes, /重算|重新算|自洽/);
  // Evidence is counts, fingerprints and check ids: no absolute path, no
  // environment path, no record text, no value the screen removed.  The needles are
  // the plaintext spellings the screen is supposed to remove - a needle that is a
  // long hex string would be a substring of any artifact full of digests, the same
  // trap as an empty `Buffer` in the vault rig.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules|AppData/);
  assert.equal(serialized.includes('13800138000'), false, '被清洗的手机号不得进产物');
  assert.equal(serialized.includes('110101198503050039'), false, '被清洗的身份证号不得进产物');
  assert.equal(serialized.includes('张三'), false, '被清洗的姓名不得进产物');
  // The control that makes the four clauses above non-vacuous.  A length floor is
  // not enough: a needle that no longer appears *anywhere* the guard is protecting
  // would make the search pass by finding nothing, which is the same trap as a
  // `Buffer` built from a non-hex string.  The vectors live in the rig's source, so
  // that is where the needles have to be shown to still be live.
  const rig = await readFile(join(root, 'tools/sensitive/run-signature-acceptance.mjs'), 'utf8');
  ['13800138000', '110101198503050039', '张三'].forEach((needle, index) =>
    assert.ok(rig.includes(needle), `第 ${index + 1} 根针已不在被保护的语料里，泄漏检查因此恒真`));
  assert.equal(artifact.checks.find((check) =>
    check.id === 'the-artifact-records-no-scrubbed-value-and-no-absolute-path').ok, true);
});

test('the mutation record declares before it breaks, equals its measurement, and has one control', async () => {
  const artifact = await load();
  const rows = artifact.mutations;
  assert.ok(Array.isArray(rows) && rows.length >= 10, '变异记录至少 10 处');
  const ids = new Set(artifact.checks.map((check) => check.id));
  for (const row of rows) {
    assert.match(row.id, /^M\d+$/);
    assert.ok(row.file.length > 0 && row.change.length > 0, `${row.id} 必须点名文件与改法`);
    assert.ok(row.note.length > 0, `${row.id} 必须说明为什么恰好是这几条`);
    assert.ok(Array.isArray(row.declared) && Array.isArray(row.observed));
    assert.deepEqual([...row.observed].sort(), [...row.declared].sort(),
      `${row.id} 的失败集必须恰好等于声明集`);
    // Every declared check id must be a real check, or a row could declare a
    // failure that nothing could ever report.
    for (const id of row.declared) assert.ok(ids.has(id), `${row.id} 声明了不存在的检查 ${id}`);
  }
  // A control is what separates "the checks can fail" from "the rig is fragile":
  // one row must declare an empty failure set and be measured as green.
  const control = rows.filter((row) => row.declared.length === 0 && row.observed.length === 0);
  assert.equal(control.length, 1, '恰好一处对照，声明与实测都是空集');
  assert.equal(control[0].id, 'M11');
  assert.equal(rows.filter((row) => row.declared.length > 0).length, rows.length - 1);
  // The record must be graded by checks of its own, or it is prose in a JSON file -
  // and those checks must not appear inside any row's failure set, or every row
  // would be red while the measurement said otherwise.
  const graded = artifact.checks.filter((check) => SELF_REFERENTIAL.includes(check.id));
  assert.equal(graded.length, 3);
  assert.ok(graded.every((check) => check.ok === true));
  for (const row of rows)
    for (const id of SELF_REFERENTIAL)
      assert.equal(row.observed.includes(id), false, `${row.id} 的失败集含自指检查 ${id}`);
  // Every clause of the task must have a break aimed at it, or a clause is carried
  // by checks that nobody ever tried to break.
  assert.deepEqual(Object.keys(artifact.clauseCoverage).sort(), Object.keys(CLAUSES).sort());
  for (const [clause, covered] of Object.entries(artifact.clauseCoverage))
    assert.ok(covered.length >= 1, `${clause} 没有任何变异瞄过它`);
  // And the clause map must be derivable from the record itself: a clause claimed
  // as covered by M4 has to be covered by M4's own failure set.  This is what makes
  // "the break was aimed at that clause" a measurement rather than an aim recorded
  // in a comment.
  for (const [clause, covered] of Object.entries(artifact.clauseCoverage)) {
    const wanted = new Set(CLAUSES[clause]);
    for (const id of covered) {
      const row = rows.find((entry) => entry.id === id);
      assert.ok(row, `${clause} 声称由 ${id} 覆盖，但记录里没有这一行`);
      assert.ok(row.observed.some((check) => wanted.has(check)),
        `${clause} 声称由 ${id} 覆盖，但该行的失败集里没有本条款的检查`);
    }
  }
  // The control must not be aimed at a clause, or "every clause has a break aimed
  // at it" could be satisfied by the row that changes nothing.
  for (const covered of Object.values(artifact.clauseCoverage))
    assert.equal(covered.includes(control[0].id), false, '对照不得充当某条款的覆盖证据');
});
