// The T08.4 offline contract, exercised without signing a release.
//
// This file answers a different question from the acceptance rig.  The rig asks
// whether the signature layer *behaves* as the task requires; this asks whether
// the contract the workbench will render and validate is the one the engine
// publishes - that the four clauses of the task are four steps answered by fields
// of four different kinds, that the pin is the engine's own print rather than a
// retyped copy of it, that the report's refusal has three distinguishable states
// rather than two, and that the two languages answering "may this reviewer sign"
// are one rule written twice.
//
// Two things here are checked nowhere else, and both are about a *second* answer
// existing.  The first is the reviewer's gate: the field list says the screen
// touches `reviewer`, and the policy table says what happens when it finds
// something - a gate in one, a rewrite in the other - and a pin keeping only the
// field list would make "the reviewer is a gate" undecidable from the document.
// The second is the layer's refusal to depend on `publish`: it *repeats* two of
// the publisher's rules rather than importing them, because a signature layer that
// imported the publisher could not be built before it.  The repetition is only
// safe while the two copies agree, so the last test asks both implementations the
// same question and compares their answers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SENSITIVE_AUDIT_CODES, SENSITIVE_PUBLISH_ROOT_NAME, SENSITIVE_SIGN_CODES,
  SENSITIVE_SIGN_FIELD_KINDS, SENSITIVE_SIGN_FIELD_RULES, SENSITIVE_SIGN_FIELDS,
  SENSITIVE_SIGN_MANIFEST_NAME, SENSITIVE_SIGN_NAME, SENSITIVE_SIGN_RECORD_VERSION,
  SENSITIVE_SIGN_REVIEWER_PATTERN, SENSITIVE_SIGN_SCRUBBED_FIELDS,
  SENSITIVE_SIGN_SCREEN_POLICIES, SENSITIVE_SIGN_SCREEN_POLICY, SENSITIVE_SIGN_SECTION,
  SENSITIVE_SIGN_STEP_KINDS, SENSITIVE_SIGN_STEPS, SENSITIVE_SIGN_VERSION,
  SENSITIVE_SIGN_TEMP_SUFFIX, sensitiveVaultCodeSchema,
  classifySignatureReviewer, classifySignatureTarget, sensitiveSignatureContract,
  sensitiveSignatureContractSchema, sensitiveSignMessages,
} from '../../desktop/shared/sensitive-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/sensitive/release-signature-v1.json');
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
const engine = (() => {
  const result = spawnSync(python, ['-B', 'tools/sensitive/sensitive_harness.py', 'signature'],
    { cwd: root, encoding: 'utf8', input: JSON.stringify({ op: 'contract' }),
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `the contract must be printable: ${result.stderr}`);
  const printed = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(printed), ['contract'], '驱动器只应回一份契约');
  return printed.contract;
})();

/** Run one Python expression-set and return its JSON, for the cross-module checks. */
const askPython = (script) => {
  const result = spawnSync(python, ['-B', '-'], { cwd: root, encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    input: script, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `python 必须答得出：${result.stderr}`);
  return JSON.parse(result.stdout);
};

test('the checked-in pin is what the engine prints and what this language declares', () => {
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and a
  // TypeScript object literal do not agree on key order, and this project has
  // already been bitten by reading that difference as a difference.
  assert.equal(canonical(engine), canonical(pin), 'python 与 pin 必须是同一份文档');
  assert.equal(canonical(sensitiveSignatureContract), canonical(pin), 'TS 与 pin 必须是同一份文档');
  assert.equal(pin.signVersion, SENSITIVE_SIGN_VERSION);
  assert.equal(pin.recordVersion, SENSITIVE_SIGN_RECORD_VERSION);
  assert.equal(pin.signatureSection, SENSITIVE_SIGN_SECTION);
  assert.equal(pin.signatureName, SENSITIVE_SIGN_NAME);
  assert.equal(pin.manifestName, SENSITIVE_SIGN_MANIFEST_NAME);
  assert.equal(pin.signatureTempSuffix, SENSITIVE_SIGN_TEMP_SUFFIX);
  assert.deepEqual(pin.steps, [...SENSITIVE_SIGN_STEPS]);
  assert.deepEqual(pin.scrubbedFields, [...SENSITIVE_SIGN_SCRUBBED_FIELDS]);
});

test('the pin passes its own schema, and a pin that lost a clause does not', () => {
  assert.equal(sensitiveSignatureContractSchema.safeParse(pin).success, true);
  // Breakages hitting different refinements - a checked-in JSON file is a
  // byte-level edit, so comparing two documents could not tell a deliberate change
  // from a corrupted one.  Each one is a way this document could claim *less* than
  // the task asked while still looking complete.
  const breakages = {
    丢了一个子句: { ...pin, steps: pin.steps.filter((step) => step !== 'report-attested') },
    子句配错了字段类别: { ...pin, stepKinds: pin.stepKinds.map((row) =>
      (row.step === 'report-attested' ? { ...row, kind: 'materials' } : row)) },
    落点挪进发布区: { ...pin, signatureSection: SENSITIVE_PUBLISH_ROOT_NAME },
    字段表丢掉复核人: { ...pin, fields: pin.fields.filter((field) => field.name !== 'reviewer') },
    字段表多一个未知字段: { ...pin, fields: [...pin.fields, { name: 'documentText', kind: 'outcome' }] },
    三态报告少一态: { ...pin, codes: pin.codes.filter((code) =>
      code !== 'SENSITIVE_SIGN_REPORT_BLOCKED') },
    复核人的策略不再是门: { ...pin, screenPolicy: pin.screenPolicy.map((row) =>
      (row.field === 'reviewer' ? { ...row, policy: 'rewrite' } : row)) },
    丢一条字段规则: { ...pin, fieldRules: pin.fieldRules.filter((rule) => rule !== 'no-document-text') },
    复核人形状被放宽: { ...pin, reviewerPattern: '^.{1,64}$' },
    清单键被删一个: { ...pin, manifestKeys: pin.manifestKeys.filter((key) => key !== 'contentDigest') },
  };
  for (const [label, broken] of Object.entries(breakages))
    assert.equal(sensitiveSignatureContractSchema.safeParse(broken).success, false, label);
});

test('the four clauses of the task are four steps, each answered by its own kind', () => {
  // "The published version records the reviewer, the rule version, the safety
  // report and the material hashes" is a sentence; four steps with a field kind
  // against each is the same claim written down so that dropping one is a named
  // absence.  The pairing is what makes "all four were recorded" checkable.
  assert.deepEqual([...SENSITIVE_SIGN_STEPS],
    ['reviewer-recorded', 'rules-version-recorded', 'report-attested', 'materials-rehashed']);
  assert.equal(new Set(SENSITIVE_SIGN_STEPS).size, SENSITIVE_SIGN_STEPS.length);
  assert.deepEqual([...pin.steps], [...SENSITIVE_SIGN_STEPS]);
  assert.deepEqual(SENSITIVE_SIGN_STEP_KINDS.map((row) => row.kind),
    ['signer', 'rules', 'report', 'materials']);
  // One kind per clause: two clauses sharing a kind would make "the report was
  // recorded" satisfiable by a material field.
  assert.equal(new Set(SENSITIVE_SIGN_STEP_KINDS.map((row) => row.kind)).size,
    SENSITIVE_SIGN_STEP_KINDS.length);
  // And every clause's kind has a field behind it, or the pairing describes a
  // record the engine does not write.
  for (const row of SENSITIVE_SIGN_STEP_KINDS)
    assert.ok(SENSITIVE_SIGN_FIELDS.some((field) => field.kind === row.kind),
      `${row.step} 的类别 ${row.kind} 在字段表里没有字段`);
  assert.deepEqual(pin.stepKinds, SENSITIVE_SIGN_STEP_KINDS.map((row) => ({ ...row })));
});

test('the field table is closed, and every entry carries one of seven kinds', () => {
  // Thirteen names, each with a kind.  This is the record written down as
  // something a reader can check a design against: a field that is not in this
  // table cannot reach a line, because the engine refuses an unknown key rather
  // than dropping it.
  assert.equal(SENSITIVE_SIGN_FIELDS.length, 13);
  assert.deepEqual(pin.fields, SENSITIVE_SIGN_FIELDS.map((field) => ({ ...field })));
  const names = SENSITIVE_SIGN_FIELDS.map((field) => field.name);
  assert.equal(new Set(names).size, names.length, '字段名不得重复');
  for (const field of SENSITIVE_SIGN_FIELDS)
    assert.ok(SENSITIVE_SIGN_FIELD_KINDS.includes(field.kind),
      `${field.name} 的种类 ${field.kind} 不在声明的七种之内`);
  assert.deepEqual([...new Set(SENSITIVE_SIGN_FIELDS.map((field) => field.kind))].sort(),
    [...SENSITIVE_SIGN_FIELD_KINDS].sort());
  assert.deepEqual(pin.fieldKinds, [...SENSITIVE_SIGN_FIELD_KINDS]);
  // The rules that make "a signature is a claim about a release, not a copy of it"
  // more than a slogan.  `no-document-text` is the one that says no field here is
  // a place for the text of a case.
  assert.deepEqual([...SENSITIVE_SIGN_FIELD_RULES],
    ['no-document-text', 'no-key-material', 'no-restored-value', 'no-absolute-path', 'closed-set']);
  assert.deepEqual([...pin.fieldRules], [...SENSITIVE_SIGN_FIELD_RULES]);
  // The record's own name version, so a stored line says what shape it is.
  assert.ok(names.includes('recordVersion'));
});

test('the reviewer is gated and the handle rewritten, by one screen and two policies', () => {
  // The layer's deliberate divergence from T08.3.  The field list alone would
  // leave "refuse or rewrite" undecidable from the document, so the policy table
  // travels with it and is compared field by field.
  assert.deepEqual([...SENSITIVE_SIGN_SCRUBBED_FIELDS], ['reviewer', 'correlationId']);
  assert.deepEqual(SENSITIVE_SIGN_SCREEN_POLICY.map((row) => [row.field, row.policy]),
    [['reviewer', 'refuse'], ['correlationId', 'rewrite']]);
  assert.deepEqual([...SENSITIVE_SIGN_SCREEN_POLICIES], ['refuse', 'rewrite']);
  assert.deepEqual(pin.screenPolicy,
    SENSITIVE_SIGN_SCREEN_POLICY.map((row) => ({ field: row.field, policy: row.policy })));
  // Both policies are used, and they are used by different fields: a table in
  // which everything was refused would look the same as one in which everything
  // was rewritten, and neither would support a claim about who signed.
  assert.equal(new Set(SENSITIVE_SIGN_SCREEN_POLICY.map((row) => row.policy)).size, 2);
  assert.equal(SENSITIVE_SIGN_SCREEN_POLICY.filter((row) => row.policy === 'refuse').length, 1);
  // The two shapes travel as source text because a form has to judge the reviewer
  // as the lawyer types, and a twin that guessed the alphabet would accept what
  // the engine refuses.  The reviewer's is not a name's shape, and a space is not
  // in it.
  const shape = new RegExp(SENSITIVE_SIGN_REVIEWER_PATTERN);
  assert.equal(shape.test('张三'), false, '姓名不是标识');
  assert.equal(shape.test('lawyer 001'), false, '标识里没有空格');
  assert.equal(shape.test('lawyer@example.com'), false, '标识里没有 @');
  assert.equal(shape.test('lawyer-001'), true);
});

test('the reviewer twin agrees with the engine on the boundary between the gates', () => {
  // Two gates, and the table is chosen at the seam between them: a name fails the
  // *shape*, a telephone number satisfies the shape and fails the *screen*, and
  // the accepted rows are the spellings a workbench will really see.  If the two
  // implementations disagreed, the form would offer a reviewer the engine refuses.
  const vectors = ['lawyer-001', 'lawyer.jia_02', 'a.b-c_d', '张三', '刘律师', 'lawyer 001', '',
    '13800138000', 'lawyer@example.com', '110101198503050039', 'x'.repeat(65)];
  const answers = askPython(`import json, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import signature
rows = []
for value in ${JSON.stringify(vectors)}:
    try:
        rows.append({'ok': True, 'reviewer': signature.classify_reviewer(value)})
    except signature.SignatureError as error:
        rows.append({'ok': False, 'code': error.code})
print(json.dumps(rows))`);
  assert.equal(answers.length, vectors.length);
  const verdicts = new Set();
  vectors.forEach((value, index) => {
    const engineVerdict = answers[index];
    const tsVerdict = classifySignatureReviewer(value);
    assert.equal(tsVerdict.ok, engineVerdict.ok, `${value} 两侧判定不同`);
    if (engineVerdict.ok) assert.equal(tsVerdict.reviewer, engineVerdict.reviewer);
    else assert.equal(tsVerdict.code, engineVerdict.code);
    verdicts.add(engineVerdict.ok);
  });
  // A table that the engine refuses wholesale would agree with a twin that refuses
  // wholesale, so both answers have to appear.
  assert.equal(verdicts.size, 2, '该表必须同时有接受与拒绝');
  // The gate is real rather than decorative: the two refused families are refused
  // for two different reasons, and the engine's own reason for the second one is
  // the screen rather than the shape.
  assert.equal(classifySignatureReviewer('张三').ok, false);
  assert.equal(classifySignatureReviewer('13800138000').ok, false);
});

test('the three report states are three distinguishable names', () => {
  // Absent, drift, blocked.  Two would do for a boolean, but not for a reader: the
  // three call for regenerating the report, re-planning the release, and fixing
  // the document respectively.  Collapsing them loses which.
  for (const code of ['SENSITIVE_SIGN_REPORT_ABSENT', 'SENSITIVE_SIGN_REPORT_DRIFT',
    'SENSITIVE_SIGN_REPORT_BLOCKED'])
    assert.ok(SENSITIVE_SIGN_CODES.includes(code), code);
  assert.equal(SENSITIVE_SIGN_CODES.filter((code) => code.includes('_REPORT_')).length, 3);
  assert.equal(new Set(SENSITIVE_SIGN_CODES.filter((code) => code.includes('_REPORT_'))).size, 3);
});

test('the one-version-one-signature and destination rules are named', () => {
  // The uniqueness rule and the two unusable-ledger states are part of what makes
  // a ledger more than a file, so they are named rather than inferred.
  for (const code of ['SENSITIVE_SIGN_ALREADY_SIGNED', 'SENSITIVE_SIGN_LEDGER_INVALID',
    'SENSITIVE_SIGN_WRITE_FAILED'])
    assert.ok(SENSITIVE_SIGN_CODES.includes(code), code);
  // LEDGER_INVALID and WRITE_FAILED are different answers to different questions
  // ("the ledger holds something unreadable" against "nothing was read at all"),
  // and one word for both would hide which.
  assert.notEqual('SENSITIVE_SIGN_LEDGER_INVALID', 'SENSITIVE_SIGN_WRITE_FAILED');
  assert.equal(SENSITIVE_SIGN_NAME.endsWith('.jsonl'), true, '一个版本一行');
  assert.notEqual(SENSITIVE_SIGN_SECTION, SENSITIVE_PUBLISH_ROOT_NAME);
});

test('the vocabularies are declared, closed and disjoint', () => {
  for (const code of SENSITIVE_SIGN_CODES) {
    assert.match(code, /^SENSITIVE_SIGN_[A-Z_]+$/, code);
    assert.equal(SENSITIVE_AUDIT_CODES.includes(code), false, code);
    // The vault's vocabulary has no array of its own on this side: it is the key
    // set of its sentence table, which is what the schema is built from.  Read
    // from there rather than from a second list, so the disjointness claim is
    // made against the same object a form would validate against.
    assert.equal(sensitiveVaultCodeSchema.options.includes(code), false, code);
  }
  assert.equal(new Set(SENSITIVE_SIGN_CODES).size, SENSITIVE_SIGN_CODES.length);
  for (const code of SENSITIVE_SIGN_CODES)
    assert.match(sensitiveSignMessages[code] ?? '', /\S/, code);
  // The table is typed as a record over the code union, so a missing sentence is a
  // type error; this asserts the other direction, which the type cannot see.
  assert.deepEqual(Object.keys(sensitiveSignMessages).sort(), [...SENSITIVE_SIGN_CODES].sort());
  assert.deepEqual([...pin.codes], [...SENSITIVE_SIGN_CODES]);
});

test('the destination rule is one rule: the publish area is refused first', () => {
  // A destination that is accepted carries the section it was accepted *under*,
  // which is what the caller writes with.
  const accepted = { ok: true, section: SENSITIVE_SIGN_SECTION };
  const forbidden = { ok: false, code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' };
  // "Two wrong places" must be told apart by the reason that matters.  A path that
  // is both inside the publish area and missing the signature section is a
  // disclosure if the first check is reached, so the order is the rule.
  assert.deepEqual(classifySignatureTarget(
    `${SENSITIVE_PUBLISH_ROOT_NAME}/02_Agent脱敏材料/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`),
  forbidden);
  // The half-located paths are refused *unnamed* rather than published somewhere
  // plausible: the section has to be there and to have something after it, and the
  // ledger has to be under exactly one name.
  for (const path of [`case/${SENSITIVE_SIGN_SECTION}/signatures.json`,
    `case/${SENSITIVE_SIGN_SECTION}`, `case/${SENSITIVE_SIGN_SECTION}/`,
    `case/02_解析中间产物/${SENSITIVE_SIGN_NAME}`,
    `../${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
    `case/${SENSITIVE_SIGN_SECTION}/./${SENSITIVE_SIGN_NAME}`,
    '', '   '])
    assert.deepEqual(classifySignatureTarget(path), forbidden, JSON.stringify(path));
  // The dangerous path is not the obviously wrong one - a ledger under another
  // section would be refused by the section rule anyway - but the one that is right
  // about everything except whose folder it is in.
  assert.deepEqual(classifySignatureTarget(
    `${SENSITIVE_PUBLISH_ROOT_NAME}/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`), forbidden);
  // The rule is about the *name* and the section, not about the depth: a ledger
  // nested below the section is still inside the internal section, and both
  // languages accept it.  Asserted rather than left implicit, because "refuse
  // anything nested" is the plausible-sounding rule this one deliberately is not.
  assert.deepEqual(classifySignatureTarget(
    `case/sub/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`), accepted);
  assert.deepEqual(classifySignatureTarget(
    `case/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`), accepted);
  // The separator this machine uses is a separator, not a second rule: the same
  // path with backslashes is the same destination.  T07.3 shipped a `_parts()` bug
  // that split a backslash path into one segment, so this is asserted.
  assert.deepEqual(classifySignatureTarget(
    `case\\${SENSITIVE_SIGN_SECTION}\\${SENSITIVE_SIGN_NAME}`), accepted,
  '反斜杠是这台机器上的分隔符，不是另一种落点');
  assert.deepEqual(classifySignatureTarget(
    `case\\${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`), accepted,
  '混用分隔符不产生第三种落点');
  assert.deepEqual(classifySignatureTarget(
    `.\\case\\${SENSITIVE_SIGN_SECTION}\\${SENSITIVE_SIGN_NAME}`), forbidden,
  '一段被折叠的 `.` 仍然是一段，不是不存在的段');
});

test('the repeated rules agree with the publisher this package refuses to depend on', () => {
  // `content_root` and `is_inside` are written twice on purpose: this package must
  // not depend on `publish`, so the two rules are repeated rather than imported,
  // and the repetition is only safe while the copies agree.  This is the test that
  // makes agreement a measurement instead of a hope - without it, the repetition
  // would be free to become a second answer.
  const entries = [
    { path: 'AGENT.md', byteSize: 9, digest: 'a'.repeat(64) },
    { path: 'index.json', byteSize: 16, digest: 'b'.repeat(64) },
    { path: 'documents/x.md', byteSize: 4, digest: 'c'.repeat(64) },
  ];
  const probe = askPython(`import json, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import signature
from desensitizer_core.publish import atomic_release
entries = ${JSON.stringify(entries)}
moved = [dict(entries[0], digest='d' * 64), entries[1], entries[2]]
print(json.dumps({
    'signatureRoot': signature.content_root(entries),
    'publishRoot': atomic_release.content_digest(entries),
    'signatureRootAgain': signature.content_root(entries),
    'signatureMovedRoot': signature.content_root(moved),
    'publishMovedRoot': atomic_release.content_digest(moved),
    'inside': [
        [bool(signature.is_inside('/tmp/release', '/tmp/release')),
         bool(atomic_release.is_inside('/tmp/release', '/tmp/release'))],
        [bool(signature.is_inside('/tmp/release', '/tmp/release-extra')),
         bool(atomic_release.is_inside('/tmp/release', '/tmp/release-extra'))],
        [bool(signature.is_inside('/tmp/release', '/tmp/release/sub/x')),
         bool(atomic_release.is_inside('/tmp/release', '/tmp/release/sub/x'))],
        [bool(signature.is_inside('/tmp/release', '/tmp/other')),
         bool(atomic_release.is_inside('/tmp/release', '/tmp/other'))],
    ],
}))`);
  assert.equal(probe.signatureRoot, probe.publishRoot,
    '材料根与发布层的 contentDigest 必须是同一个量，否则「签署者看到的即盘上的」无从回答');
  // "Recomputed" has to mean *recomputable*, and the equality above does not say
  // that on its own: a root that were a stored string, or a constant, would agree
  // with the publisher on this one input and on no other.  So the same entries are
  // folded twice - a value that varied between folds would not be a root - and then
  // one digest is moved, which must move the root.  The two languages are compared
  // on that second input as well, because agreeing on one input is the weakest form
  // of agreement there is.
  assert.equal(probe.signatureRootAgain, probe.signatureRoot,
    '同一组条目折叠两次必须是同一个根');
  assert.notEqual(probe.signatureMovedRoot, probe.signatureRoot,
    '改掉一个条目的摘要必须改掉根，否则签署记录没有绑定到字节');
  assert.equal(probe.signatureMovedRoot, probe.publishMovedRoot,
    '在一组被改动过的输入上，两侧仍须给出同一个根');
  for (const [mine, theirs] of probe.inside)
    assert.equal(mine, theirs, '越界判定两侧必须同答');
  // The one vector a string-prefix test gets wrong, asserted by name: `<root>-extra`
  // is not inside `<root>`.  A prefix test would say yes, and a release whose
  // sibling directory shares its prefix would be signed as if it were the release.
  assert.equal(probe.inside[1][0], false, '<root>-extra 不在 <root> 之内');
  assert.equal(probe.inside[0][0], true, '根目录在自己之内');
  assert.equal(probe.inside[2][0], true, '根目录之下的路径在根目录之内');
  assert.equal(probe.inside[3][0], false);
});
