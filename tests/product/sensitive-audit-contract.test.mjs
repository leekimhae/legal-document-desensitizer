// The T08.3 offline contract, exercised without writing a log.
//
// This file answers a different question from the acceptance rig.  The rig asks
// whether the audit log *behaves* as the task requires; this asks whether the
// contract the workbench will render and validate is the one the engine
// publishes - that the two clauses of the task are three steps in the shared
// vocabulary, that the pin is the engine's own print rather than a retyped copy
// of it, that the field table is a closed set with a rule behind each entry, and
// that the two languages answering "may this line be written here" are one rule
// written twice rather than two rules that happen to agree on today's paths.
//
// The field table is the part a reader would most easily take on trust.  "Only
// identifiers, actions and outcomes" is a sentence; a table of twelve names with
// a kind against each is a claim that can be checked, and the five field rules
// are what makes it more than a list - `no-document-text` is the rule that says
// no field in this table is allowed to be a place for the text of a case, which
// is the whole reason the layer exists.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SENSITIVE_AUDIT_ACTIONS, SENSITIVE_AUDIT_CODES, SENSITIVE_AUDIT_FIELD_RULES,
  SENSITIVE_AUDIT_FIELDS, SENSITIVE_AUDIT_NAME, SENSITIVE_AUDIT_OUTCOMES,
  SENSITIVE_AUDIT_POLICY_FIELDS, SENSITIVE_AUDIT_REDACTION, SENSITIVE_AUDIT_SECTION,
  SENSITIVE_AUDIT_SCRUBBED_FIELDS, SENSITIVE_AUDIT_STEPS, SENSITIVE_AUDIT_STRUCTURAL_LABELS,
  SENSITIVE_AUDIT_VERSION, SENSITIVE_VAULT_SECRET_LABELS, SENSITIVE_VAULT_VERSION,
  classifyAuditTarget, scrubAuditText, sensitiveAuditContract, sensitiveAuditContractSchema,
  sensitiveAuditMessages, sensitiveVaultMessages,
} from '../../desktop/shared/sensitive-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/sensitive/audit-log-v1.json');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};

const pin = JSON.parse(await readFile(pinPath, 'utf8'));
// The engine's print, taken from the engine: the pin is compared with what
// Python says, not with a second file this repository also wrote.
const engineContract = (() => {
  const result = spawnSync(python,
    ['-B', 'tools/sensitive/sensitive_harness.py', 'audit'],
    { cwd: root, encoding: 'utf8', input: JSON.stringify({ op: 'contract' }),
      maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `the contract must be printable: ${result.stderr}`);
  // The harness answers with `{contract: ...}` rather than the document itself,
  // so an unwrapped read would compare a wrapper with a pin and report a
  // difference that is not one.
  const printed = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(printed), ['contract'], '驱动器只应回一份契约');
  return printed.contract;
})();

test('the checked-in pin is what the engine prints and what this language declares', () => {
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and a
  // TypeScript object literal do not agree on key order, and this project has
  // already been bitten by reading that difference as a difference.
  assert.equal(canonical(engineContract), canonical(pin), 'python 与 pin 必须是同一份文档');
  assert.equal(canonical(sensitiveAuditContract), canonical(pin), 'TS 与 pin 必须是同一份文档');
  assert.equal(pin.auditVersion, SENSITIVE_AUDIT_VERSION);
  assert.equal(pin.auditSection, SENSITIVE_AUDIT_SECTION);
  assert.equal(pin.auditName, SENSITIVE_AUDIT_NAME);
  assert.equal(pin.redaction, SENSITIVE_AUDIT_REDACTION);
  assert.deepEqual(pin.steps, [...SENSITIVE_AUDIT_STEPS]);
  assert.deepEqual(pin.scrubbedFields, [...SENSITIVE_AUDIT_SCRUBBED_FIELDS]);
});

test('the pin passes its own schema, and a pin that lost a clause does not', () => {
  assert.equal(sensitiveAuditContractSchema.safeParse(pin).success, true);
  // Breakages hitting different refinements - a checked-in JSON file is a
  // byte-level edit, so comparing two documents could not tell a deliberate
  // change from a corrupted one.
  const breakages = {
    丢了一步: { ...pin, steps: pin.steps.filter((step) => step !== 'scrub-before-write') },
    落点挪进发布区: { ...pin, auditSection: '02_Agent脱敏材料' },
    少一个失败码: { ...pin, codes: pin.codes.slice(1) },
    少一条字段规则: { ...pin, fieldRules: pin.fieldRules.filter((rule) => rule !== 'no-document-text') },
    字段表里多一个未知字段: { ...pin, fields: [...pin.fields, { name: 'documentText', kind: 'outcome' }] },
    字段表丢掉一个被清洗字段: { ...pin, fields: pin.fields.filter((field) => field.name !== 'actor') },
    替换标记被改: { ...pin, redaction: '[REDACTED]' },
  };
  for (const [label, broken] of Object.entries(breakages))
    assert.equal(sensitiveAuditContractSchema.safeParse(broken).success, false, label);
});

test('the two clauses of the task are three steps of one vocabulary', () => {
  // The order is the flow, and the first two steps are the two clauses: the
  // fields are restricted to identifiers, actions and outcomes *before* the
  // text inside them is screened, and the screen happens *before* the write
  // rather than after it.  Written as a list rather than as a paragraph, so
  // that dropping one is a named absence.
  assert.deepEqual([...SENSITIVE_AUDIT_STEPS],
    ['identifiers-only', 'scrub-before-write', 'append-internally']);
  assert.deepEqual([...pin.steps], [...SENSITIVE_AUDIT_STEPS]);
  assert.equal(new Set(SENSITIVE_AUDIT_STEPS).size, SENSITIVE_AUDIT_STEPS.length);
  // Step 2 is the second clause, and its position is the claim: a screen that
  // ran last would be a screen on a file that already held the text.
  assert.equal(SENSITIVE_AUDIT_STEPS[1], 'scrub-before-write');
  assert.ok(SENSITIVE_AUDIT_STEPS.indexOf('scrub-before-write')
    < SENSITIVE_AUDIT_STEPS.indexOf('append-internally'));
});

test('the field table is closed, and every entry carries a kind and a rule behind it', () => {
  // Twelve names, each with a kind.  This is the first clause written down as
  // something a reader can check a design against: a field that is not in this
  // table cannot reach a line, because the engine refuses an unknown key rather
  // than dropping it.
  assert.equal(SENSITIVE_AUDIT_FIELDS.length, 12);
  assert.deepEqual(pin.fields, SENSITIVE_AUDIT_FIELDS.map((field) => ({ ...field })));
  const names = SENSITIVE_AUDIT_FIELDS.map((field) => field.name);
  assert.equal(new Set(names).size, names.length, '字段名不得重复');
  // Every field is one of the three permitted kinds - that is the clause, and a
  // fourth kind arriving would be a field the rule does not cover.
  for (const field of SENSITIVE_AUDIT_FIELDS)
    assert.ok(['identifier', 'action', 'outcome'].includes(field.kind),
      `${field.name} 的种类 ${field.kind} 不在允许的三种之内`);
  assert.deepEqual([...new Set(SENSITIVE_AUDIT_FIELDS.map((f) => f.kind))].sort(),
    ['action', 'identifier', 'outcome']);
  // The rule that makes "only identifiers" mean more than a naming convention:
  // none of the twelve is a place for the text of a case.
  assert.ok(SENSITIVE_AUDIT_FIELD_RULES.includes('no-document-text'));
  assert.deepEqual([...SENSITIVE_AUDIT_FIELD_RULES],
    ['no-document-text', 'no-key-material', 'no-restored-value', 'no-absolute-path', 'closed-set']);
  assert.deepEqual([...pin.fieldRules], [...SENSITIVE_AUDIT_FIELD_RULES]);
  // And the three fields the screen actually touches are the three that carry
  // caller text - not a fourth, and not all twelve.
  assert.deepEqual([...SENSITIVE_AUDIT_SCRUBBED_FIELDS], ['actor', 'objectId', 'correlationId']);
  for (const name of SENSITIVE_AUDIT_SCRUBBED_FIELDS)
    assert.ok(names.includes(name), `${name} 必须在字段表里，否则「过筛这个字段」无从谈起`);
  // The policy fields are recorded as settings rather than as inputs: they are
  // written down for a reader, but a caller cannot pass one in through the same
  // route as an identifier, or `mode` would become an unscrubbed text field.
  for (const name of SENSITIVE_AUDIT_POLICY_FIELDS)
    assert.equal(names.includes(name), false, `${name} 是设置而不是条目的输入字段`);
  assert.ok(SENSITIVE_AUDIT_POLICY_FIELDS.length >= 3);
});

test('the vocabularies are declared, closed and disjoint', () => {
  assert.equal(SENSITIVE_AUDIT_ACTIONS.length, 10);
  assert.equal(SENSITIVE_AUDIT_OUTCOMES.length, 4);
  assert.deepEqual([...pin.actions], [...SENSITIVE_AUDIT_ACTIONS]);
  assert.deepEqual([...pin.outcomes], [...SENSITIVE_AUDIT_OUTCOMES]);
  for (const list of [SENSITIVE_AUDIT_ACTIONS, SENSITIVE_AUDIT_OUTCOMES])
    assert.equal(new Set(list).size, list.length, '同一词表内不得重复');
  // An action is not an outcome: the two are different questions ("what was
  // done" and "how did it end"), and a word appearing in both would make a
  // record ambiguous about which question it was answering.
  const actions = new Set(SENSITIVE_AUDIT_ACTIONS);
  for (const outcome of SENSITIVE_AUDIT_OUTCOMES)
    assert.equal(actions.has(outcome), false, `${outcome} 不应同时是动作与结果`);
  // The refusal vocabulary is the layer's own, and it must not be spelled like
  // the vault's: an audit code that happened to be a vault code would make
  // "the cause was forwarded rather than paraphrased" untestable.
  for (const code of SENSITIVE_AUDIT_CODES) {
    assert.match(code, /^SENSITIVE_AUDIT_[A-Z_]+$/, code);
    assert.equal(Object.keys(sensitiveVaultMessages).includes(code), false, code);
  }
  assert.equal(new Set(SENSITIVE_AUDIT_CODES).size, SENSITIVE_AUDIT_CODES.length);
});

test('every refusal code has a sentence, and no sentence is orphaned', () => {
  for (const code of SENSITIVE_AUDIT_CODES)
    assert.match(sensitiveAuditMessages[code] ?? '', /\S/, code);
  // The table is typed as a record over the code union, so a missing sentence is
  // a type error; this asserts the other direction, which the type cannot see.
  assert.deepEqual(Object.keys(sensitiveAuditMessages).sort(), [...SENSITIVE_AUDIT_CODES].sort());
  assert.deepEqual([...pin.codes], [...SENSITIVE_AUDIT_CODES]);
});

test('the secret and structural vocabularies are the vault\'s, not a second copy', () => {
  // A log that invented its own list of secret labels would drift from the thing
  // it is screening for.  The screen recognises key material under whichever
  // name it arrives, so the names have to be the vault's names.
  assert.deepEqual(pin.secretLabels, [...SENSITIVE_VAULT_SECRET_LABELS]);
  assert.equal(pin.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.ok(SENSITIVE_VAULT_SECRET_LABELS.includes('master'));
  assert.ok(SENSITIVE_VAULT_SECRET_LABELS.includes('ciphertext'));
  // The structural labels are this layer's own shapes - the forms of text that a
  // log might otherwise carry - and each has to be one the screen can report.
  assert.equal(SENSITIVE_AUDIT_STRUCTURAL_LABELS.length, 7);
  assert.deepEqual([...pin.structuralLabels], [...SENSITIVE_AUDIT_STRUCTURAL_LABELS]);
  assert.equal(new Set(SENSITIVE_AUDIT_STRUCTURAL_LABELS).size,
    SENSITIVE_AUDIT_STRUCTURAL_LABELS.length);
});

test('the screen reports kinds and positions rather than values', () => {
  const text = '律师13800138000提交';
  const scrubbed = scrubAuditText(text);
  // The standing fact about this layer's readings: what comes back names the
  // kind and where it was, and the value itself is gone.
  assert.ok(scrubbed.text.includes(SENSITIVE_AUDIT_REDACTION), scrubbed.text);
  assert.equal(scrubbed.text.includes('13800138000'), false);
  assert.equal(scrubbed.text, `律师${SENSITIVE_AUDIT_REDACTION}提交`);
  assert.ok(scrubbed.labels.includes('mobile'));
  // `count` is the number of *merged* spans, and every merged span carries at
  // least one label - so a count with no label, or a label with no count, would
  // be a reading that describes a replacement nobody can name.
  assert.equal(scrubbed.count, 1);
  assert.ok(scrubbed.count <= scrubbed.labels.length);
  // The same text again: the marker is not itself a shape the screen looks for,
  // so a second pass is a no-op rather than a second marker.  A screen that ate
  // its own output would grow the line on every write.
  const twice = scrubAuditText(scrubbed.text);
  assert.equal(twice.text, scrubbed.text, '已替换的位置不应再被替换一次');
  assert.equal(twice.count, 0);
  // Plain text with nothing to find comes back untouched, which is what makes
  // the hits above a measurement rather than a screen that always rewrites.
  const clean = scrubAuditText('律师提交了材料');
  assert.equal(clean.text, '律师提交了材料');
  assert.deepEqual([...clean.labels], []);
  assert.equal(clean.count, 0);
});

test('the screen finds every shape the vocabulary declares', () => {
  // Each declared label must be reachable from real text, or the vocabulary is
  // a list of names nothing has ever seen fire.  The vectors are written as a
  // table so that a label with no vector is a named absence.
  const vectors = {
    'id-card': '身份证110101198503050039',
    'bank-card': '卡号6222021234567890123',
    mobile: '电话13800138000',
    telephone: '座机010-12345678',
    'e-mail': '邮箱liu@example.com',
    'case-number': '案号（2026）粤0305民初1234号',
    'unified-code': '代码91440300MA5DA1234X',
  };
  assert.deepEqual(Object.keys(vectors).sort(), [...SENSITIVE_AUDIT_STRUCTURAL_LABELS].sort());
  const reached = new Set();
  for (const [label, text] of Object.entries(vectors)) {
    const scrubbed = scrubAuditText(text);
    assert.ok(scrubbed.labels.includes(label), `${label} 的向量未被识别（实得 ${scrubbed.labels}）`);
    assert.equal(scrubbed.text.includes(SENSITIVE_AUDIT_REDACTION), true, label);
    reached.add(label);
  }
  assert.equal(reached.size, SENSITIVE_AUDIT_STRUCTURAL_LABELS.length);
});

test('the destination rule is one rule: the publish area is refused first', () => {
  // A destination that is accepted carries the section it was accepted *under*,
  // which is what the caller writes with: "ok" alone would leave the writer to
  // re-derive the place it was just told about.
  const accepted = { ok: true, section: SENSITIVE_AUDIT_SECTION };
  // "Two wrong places" must be told apart by the reason that matters.  A path
  // that is both inside the publish area and missing the audit section is a leak
  // if the first check is reached, so the order is the rule and not a comment.
  const both = `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_AUDIT_NAME}`;
  assert.deepEqual(classifyAuditTarget(both),
    { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' });
  // The half-located paths are refused *unnamed* rather than published
  // somewhere plausible: the section has to be there and has to have something
  // after it, and the file has to be under exactly one name.
  for (const path of [`内部/案件A/03_实体与映射/${SENSITIVE_AUDIT_NAME}`,
    `内部/案件A/${SENSITIVE_AUDIT_SECTION}`,
    `内部/案件A/${SENSITIVE_AUDIT_SECTION}/audit.json`,
    `内部/案件A/${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME} `,
    '内部/../etc/audit-log.jsonl', '', '   '])
    assert.deepEqual(classifyAuditTarget(path),
      { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' }, JSON.stringify(path));
  // The rule is about the *name*, not about the depth: a log one directory below
  // the audit section carries the one name the rule demands, and both languages
  // accept it.  Asserted rather than left implicit, because "refuse anything
  // nested" is the plausible-sounding rule that this one deliberately is not -
  // the destination is pinned so a reader can find the record, and a subdirectory
  // inside the internal section is still inside the internal section.
  assert.deepEqual(
    classifyAuditTarget(`内部/案件A/${SENSITIVE_AUDIT_SECTION}/sub/${SENSITIVE_AUDIT_NAME}`),
    accepted, '判据是名字不是层数：内部区之下的子目录仍是内部区');
  // And the one destination that is allowed is allowed under exactly one name.
  assert.deepEqual(
    classifyAuditTarget(`内部/案件A/${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`), accepted);
  // The separator this machine uses is a separator, not a second rule: the same
  // path with backslashes - and a path mixing both - is the same destination.
  // T07.3 shipped a `_parts()` bug that split a backslash path into one segment,
  // so this is asserted rather than assumed.
  assert.deepEqual(
    classifyAuditTarget(`内部\\案件A\\${SENSITIVE_AUDIT_SECTION}\\${SENSITIVE_AUDIT_NAME}`),
    accepted, '反斜杠是这台机器上的分隔符，不是另一种落点');
  assert.deepEqual(
    classifyAuditTarget(`内部/案件A\\${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`),
    accepted, '混用分隔符不产生第三种落点');
  // A leading `.` is its own segment and is refused - the guard, not the split,
  // which is why the same path without the dot is accepted one line above.
  assert.deepEqual(
    classifyAuditTarget(`.\\内部\\${SENSITIVE_AUDIT_SECTION}\\${SENSITIVE_AUDIT_NAME}`),
    { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' });
});
