import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decideSensitivePolicy, sensitiveCategoryCatalog, sensitiveCategoryCatalogSchema,
  sensitiveCategoryIdSchema, sensitiveFindingSchema, sensitivePolicyCodeSchema, sensitiveRuleVariants,
  sensitiveRuleVariantsSchema, sensitiveScanReceiptSchema,
  SENSITIVE_CONTEXT_STATES, SENSITIVE_EVIDENCE_KEYS, SENSITIVE_EVIDENCE_STATES,
  SENSITIVE_FOLDING_VERSION, SENSITIVE_FOLD_STATES,
  SENSITIVE_POLICY_VERSION, SENSITIVE_RULE_SET_VERSION,
  SENSITIVE_UNVERIFIED_SUFFIX } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const contract = async (name) => JSON.parse(await readFile(join(root, 'contracts/sensitive', name), 'utf8'));
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

test('the checked-in sensitive contracts are regenerated from the contract, not hand-edited', () => {
  const result = spawnSync(process.execPath, ['tools/sensitive/export-contracts.mjs', '--check'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  // Four when this task's generator was created, six after T05.4 added the
  // resolution receipt schema and the resolution contract, eight after T05.5
  // added the vault contract and the vault receipt schema, nine after WB-02
  // §5.3.2 added the case-level scan receipt.  The count is asserted
  // rather than merely parsed so a document silently dropped from the generator
  // cannot pass by exporting fewer files.
  assert.match(result.stdout, /verified: 9/);
});

// A verified email find, with the T05.2/T05.3 evidence record and the counts
// that must agree with it.  `email` carries no check character and makes no
// lexicon or structural claim, so all five checked properties are
// `not-applicable` and `verified` is true.  `fold` (T05.6) is the sixth
// scanner-appended property and is `none` for text that was written the way it
// is read; the nesting account is empty because nothing lost a claim.
const receipt = (overrides = {}) => ({ ruleSetVersion: SENSITIVE_RULE_SET_VERSION, policyVersion: SENSITIVE_POLICY_VERSION,
  foldingVersion: SENSITIVE_FOLDING_VERSION,
  textLength: 6, enabled: [...sensitiveCategoryIdSchema.options], disabled: [],
  findings: [{ categoryId: 'email', ruleId: 'email:email', variant: 'email', start: 0, end: 6, length: 6, text: 'a@b.cn',
    contextBefore: '', contextAfter: '', suggestedToken: '【邮箱1】', confidencePermille: 820, verified: true,
    evidence: { checksum: 'not-applicable', date: 'not-applicable', plan: 'not-applicable', lexicon: 'not-applicable',
      structure: 'not-applicable', context: 'none', fold: 'none' } }],
  stats: { findingCount: 1, verifiedCount: 1, unverifiedCount: 0, supersededCount: 0, supersededByCategory: {},
    vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0, nestedTruncated: false, overlapCount: 0,
    nestedCandidates: [], byCategory: { email: 1 } }, ...overrides });

// A demoted resident ID: the check character failed, so the candidate is still
// reported but as `-unverified`.  This is the T05.2 behaviour the receipt
// contract has to be able to express, or the engine could only choose between
// lying and dropping a real number that was merely mistyped.
const demoted = (overrides = {}) => receipt({
  findings: [{ ...receipt().findings[0], categoryId: 'id_card', ruleId: 'id_card:id18-unverified',
    variant: 'id18-unverified', confidencePermille: 380, verified: false,
    evidence: { checksum: 'failed', date: 'valid', plan: 'not-applicable', lexicon: 'not-applicable',
      structure: 'not-applicable', context: 'confirmed', fold: 'none' } }],
  stats: { findingCount: 1, verifiedCount: 0, unverifiedCount: 1, supersededCount: 0, supersededByCategory: {},
    vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0, nestedTruncated: false, overlapCount: 0,
    nestedCandidates: [], byCategory: { id_card: 1 } }, ...overrides });

test('the catalogue is valid, ordered by priority and agrees with the checked-in contract', async () => {
  const parsed = sensitiveCategoryCatalogSchema.parse(sensitiveCategoryCatalog);
  assert.deepEqual(parsed, sensitiveCategoryCatalog);
  const pinned = await contract('category-catalog-v1.json');
  assert.equal(canonical(sensitiveCategoryCatalog), canonical(pinned), 'the renderer copy drifted from the pinned catalogue');
  // T05.3 completed the catalogue: every declared category is implemented, so
  // the selectable set and the catalogue are now the same list.  The Python
  // source of truth pins the same invariant in `sensitive/__init__.py`, where
  // `IMPLEMENTED_IDS` is compared to the rule registry at import time.
  assert.equal(sensitiveCategoryCatalog.categories.length, sensitiveCategoryIdSchema.options.length);
  assert.ok(sensitiveCategoryCatalog.categories.every((entry) => entry.implemented === true),
    'T05.3 之后不应再存在「已声明但未实现」的类别');
  for (const broken of [
    { ...sensitiveCategoryCatalog, categories: sensitiveCategoryCatalog.categories.slice(0, -1) },
    { ...sensitiveCategoryCatalog, categories: [...sensitiveCategoryCatalog.categories].reverse() },
    { ...sensitiveCategoryCatalog, categories: [sensitiveCategoryCatalog.categories[0], sensitiveCategoryCatalog.categories[0]] },
    { ...sensitiveCategoryCatalog, schemaVersion: 2 },
    // Previous rule sets.  A v2 catalogue must not be readable as v3: the
    // variant table grew from 9 names to 25, so a v2 reader cannot name what a
    // v3 engine emits.  The original v1 even less so - a v1 finding carries no
    // evidence record at all.
    { ...sensitiveCategoryCatalog, ruleSetVersion: 'sensitive-rules-v2' },
    { ...sensitiveCategoryCatalog, ruleSetVersion: 'sensitive-rules-v1' },
  ]) assert.equal(sensitiveCategoryCatalogSchema.safeParse(broken).success, false);
});

test('the variant table is a pinned cross-language contract, not a local list', async () => {
  const parsed = sensitiveRuleVariantsSchema.parse(sensitiveRuleVariants);
  assert.deepEqual(parsed, sensitiveRuleVariants);
  assert.equal(canonical(sensitiveRuleVariants), canonical(await contract('rule-variants-v1.json')),
    'the renderer variant table drifted from the pin the Python side is also tested against');
  // The vocabulary the table advertises is the vocabulary the receipt accepts.
  // T05.3 added `lexicon` and `structure` for the open-set entities, which have
  // neither a check character nor a date plan; T05.6 added `fold`, which the
  // scanner appends and which says how the document was written.
  assert.deepEqual([...SENSITIVE_EVIDENCE_KEYS].sort(),
    ['checksum', 'context', 'date', 'fold', 'lexicon', 'plan', 'structure']);
  assert.deepEqual([...SENSITIVE_EVIDENCE_STATES].sort(), ['failed', 'not-applicable', 'valid']);
  assert.deepEqual([...SENSITIVE_CONTEXT_STATES].sort(), ['confirmed', 'none', 'vetoed']);
  // T05.6.  The renderer never folds; it names the fold a finding depended on.
  // A vocabulary that omitted a state would tell the workbench a fold never
  // happens, which is a different claim from "this document needed none".
  assert.deepEqual([...SENSITIVE_FOLD_STATES].sort(),
    ['newline', 'none', 'ocr', 'space', 'traditional']);
  const idCard = sensitiveRuleVariants.variants.filter((entry) => entry.categoryId === 'id_card');
  assert.deepEqual(idCard.map((entry) => [entry.variant, entry.verified]),
    [['id18', true], ['id18-unverified', false], ['id15', true]]);
  for (const broken of [
    // A name and a flag that disagree, in both directions.
    { ...sensitiveRuleVariants, variants: sensitiveRuleVariants.variants
      .map((entry, index) => (index === 0 ? { ...entry, verified: false } : entry)) },
    { ...sensitiveRuleVariants, variants: sensitiveRuleVariants.variants
      .map((entry) => (entry.variant === 'id15' ? { ...entry, variant: 'id15-unverified' } : entry)) },
    // A whole category left without a variant that can ever be verified.
    { ...sensitiveRuleVariants, variants: sensitiveRuleVariants.variants.filter((entry) => entry.categoryId !== 'id_card') },
    { ...sensitiveRuleVariants, variants: [sensitiveRuleVariants.variants[0], sensitiveRuleVariants.variants[0]] },
    { ...sensitiveRuleVariants, variants: [] },
    // Values outside the contract's own vocabulary.
    { ...sensitiveRuleVariants, ruleSetVersion: 'sensitive-rules-v2' },
    // Every checked property must be advertised; dropping one (here `context`)
    // is as broken as inventing one.
    { ...sensitiveRuleVariants, evidence: ['checksum', 'date', 'plan', 'lexicon', 'structure'] },
    { ...sensitiveRuleVariants, evidence: ['checksum', 'date', 'plan', 'context', 'ocr'] },
    { ...sensitiveRuleVariants, contextStates: ['confirmed', 'none'] },
    { ...sensitiveRuleVariants, foldStates: ['none', 'space', 'newline', 'ocr'] },
    { ...sensitiveRuleVariants, evidenceStates: ['valid', 'unknown'] },
  ]) assert.equal(sensitiveRuleVariantsSchema.safeParse(broken).success, false,
    JSON.stringify(broken.variants ?? broken.evidence ?? broken.contextStates));
  // The open-set entities cannot be demoted: they have no check character to
  // fail, so a candidate either meets its category's definition or is dropped.
  // Exactly the four check-character failures can carry `-unverified`, and
  // naming them keeps a silently added or removed variant visible.
  assert.equal(sensitiveRuleVariants.variants.length, 26);
  assert.equal(sensitiveRuleVariants.variants.filter((entry) => entry.verified).length, 22);
  assert.deepEqual(sensitiveRuleVariants.variants.filter(entry => entry.categoryId === 'organization')
    .map(entry => entry.variant), ['org-legal-form', 'org-declared-alias']);
  assert.deepEqual(sensitiveRuleVariants.variants.filter((entry) => !entry.verified)
    .map((entry) => `${entry.categoryId}:${entry.variant}`).sort(),
    ['bank_card:grouped-unverified', 'credit_code:credit-code-lower-unverified',
      'credit_code:credit-code-unverified', 'id_card:id18-unverified']);
  assert.ok(sensitiveRuleVariants.variants.every((entry) =>
    entry.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === !entry.verified));
});

test('a category with no rule is refused instead of scanned into a clean-looking result', async () => {
  const cases = await contract('policy-refusals-v1.json');
  const vocabulary = new Set(sensitivePolicyCodeSchema.options);
  for (const item of cases.refused) {
    assert.ok(vocabulary.has(item.code), `${item.code} is not part of the shared vocabulary`);
    const decision = decideSensitivePolicy(item.input);
    assert.equal(decision.ok, false, item.note);
    assert.equal(decision.code, item.code, item.note);
  }
  for (const item of cases.accepted) {
    const decision = decideSensitivePolicy(item.input);
    assert.equal(decision.ok, true, item.note);
    assert.deepEqual(decision.enabled, item.enabled, item.note);
    assert.deepEqual(decision.disabled, item.disabled, item.note);
  }
  // A category the front end can still describe but the engine has not
  // implemented must be a named refusal, not a silent pass.  T05.3 completed the
  // catalogue, so no shipped category can trigger this any more; the refusal is
  // exercised by handing `decideSensitivePolicy` a catalogue whose entry says
  // `implemented: false` - the same data-driven path the refusal always ran on,
  // and the same one the Python side pins with an injected directory.
  const withheld = { ...sensitiveCategoryCatalog, categories: sensitiveCategoryCatalog.categories
    .map((entry) => (entry.id === 'account' ? { ...entry, implemented: false } : entry)) };
  assert.deepEqual(decideSensitivePolicy({ enabled: ['id_card', 'account'] }, withheld),
    { ok: false, code: 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED' });
  // The identical request is legal against the shipped catalogue, so the
  // assertion above measures the injected flag rather than the word `account`.
  assert.equal(decideSensitivePolicy({ enabled: ['id_card', 'account'] }).ok, true);
});

test('the receipt contract accepts a complete engine receipt and every partial subset of it', () => {
  assert.equal(sensitiveScanReceiptSchema.safeParse(receipt()).success, true);
  const single = receipt({ enabled: ['email'], disabled: [...sensitiveCategoryIdSchema.options].filter((id) => id !== 'email') });
  assert.equal(sensitiveScanReceiptSchema.safeParse(single).success, true);
  const empty = receipt({ textLength: 0, findings: [], stats: { findingCount: 0, verifiedCount: 0, unverifiedCount: 0,
    supersededCount: 0, supersededByCategory: {}, vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0,
    nestedTruncated: false, overlapCount: 0, nestedCandidates: [], byCategory: {} } });
  assert.equal(sensitiveScanReceiptSchema.safeParse(empty).success, true);
  // A demoted candidate is a legal receipt: `-unverified` with `verified: false`
  // and a failed check character.  If this were rejected, the engine would have
  // to drop a real number that was merely mistyped.
  assert.equal(sensitiveScanReceiptSchema.safeParse(demoted()).success, true);
  // A confirmed context label is recorded but does not by itself verify anything.
  const confirmed = demoted({ findings: [{ ...demoted().findings[0],
    evidence: { ...demoted().findings[0].evidence, context: 'confirmed' } }] });
  assert.equal(sensitiveScanReceiptSchema.safeParse(confirmed).success, true);
});

test('the receipt contract rejects receipts that would hide or misplace a finding', () => {
  const finding = receipt().findings[0];
  const broken = [
    ['长度与正文不符', receipt({ findings: [{ ...finding, length: 5 }] })],
    ['区间长度不符', receipt({ findings: [{ ...finding, end: 5 }] })],
    ['计数与清单不符', receipt({ stats: { ...receipt().stats, findingCount: 2 } })],
    ['分类计数与清单不符', receipt({ stats: { ...receipt().stats, byCategory: { phone: 1 } } })],
    ['分类计数缺项', receipt({ stats: { ...receipt().stats, byCategory: {} } })],
    ['发现超出正文长度', receipt({ textLength: 5 })],
    ['发现重叠或逆序', receipt({ findings: [finding, { ...finding, start: 3, end: 9, length: 6 }],
      stats: { ...receipt().stats, findingCount: 2, byCategory: { email: 2 } } })],
    ['同一类别既启用又停用', receipt({ disabled: ['email'] })],
    ['类别未分类', receipt({ enabled: ['email', 'phone'], disabled: ['id_card'] })],
    ['计数上限为零', receipt({ stats: { ...receipt().stats, supersededByCategory: { credit_code: 0 } } })],
    ['代称格式不符', receipt({ findings: [{ ...finding, suggestedToken: '[邮箱1]' }] })],
    ['规则标识不符', receipt({ findings: [{ ...finding, ruleId: 'Email' }] })],
    ['置信度越界', receipt({ findings: [{ ...finding, confidencePermille: 1001 }] })],
    // T05.2 evidence invariants: `verified` is derived from the record, the
    // variant name must state the same claim, and a vetoed candidate can never
    // reach the list because the scanner drops it.
    ['已核实计数与清单不符', receipt({ stats: { ...receipt().stats, verifiedCount: 0 } })],
    ['未核实计数与清单不符', receipt({ stats: { ...receipt().stats, unverifiedCount: 1 } })],
    ['未核实计数与已核实计数之和不等', demoted({ stats: { ...demoted().stats, unverifiedCount: 0 } })],
    ['证据与已核实标志不符', receipt({ findings: [{ ...finding, evidence: { ...finding.evidence, checksum: 'failed' } }] })],
    ['已核实标志与证据不符', demoted({ findings: [{ ...demoted().findings[0], verified: true }] })],
    ['未核实变体却标为已核实', receipt({ findings: [{ ...finding, variant: 'email-unverified' }] })],
    ['已核实变体却标为未核实', demoted({ findings: [{ ...demoted().findings[0], variant: 'id18' }] })],
    ['被否决的候选不得出现在清单', receipt({ findings: [{ ...finding, evidence: { ...finding.evidence, context: 'vetoed' } }] })],
    ['证据缺项', receipt({ findings: [{ ...finding, evidence: { checksum: 'valid' } }] })],
    ['证据取自非契约词表', receipt({ findings: [{ ...finding, evidence: { ...finding.evidence, checksum: 'maybe' } }] })],
    ['证据指向未知属性', receipt({ findings: [{ ...finding, evidence: { ...finding.evidence, ocr: 'valid' } }] })],
    ['否决计数小于分类计提', receipt({ stats: { ...receipt().stats, vetoedByCategory: { id_card: 1 } } })],
    ['多余字段', receipt({ extra: 1 })],
    ['发现多余字段', receipt({ findings: [{ ...finding, extra: 1 }] })],
    ['未知类别', receipt({ enabled: ['passport'], disabled: [] })],
    // T05.6.  The fold a finding depended on comes from the contract's own
    // vocabulary, the nesting account has to add up, and a nested candidate has
    // to lie inside the finding that claimed it.
    ['折叠状态取自非契约词表', receipt({ findings: [{ ...finding,
      evidence: { ...finding.evidence, fold: 'spacing' } }] })],
    ['折叠证据缺项', receipt({ findings: [{ ...finding,
      evidence: { checksum: 'not-applicable', date: 'not-applicable', plan: 'not-applicable',
        lexicon: 'not-applicable', structure: 'not-applicable', context: 'none' } }] })],
    ['嵌套计数与清单不符', receipt({ stats: { ...receipt().stats, supersededCount: 1, nestedCount: 1,
      overlapCount: 0, supersededByCategory: { id_card: 1 } } })],
    ['落败候选既未嵌套也未重叠', receipt({ stats: { ...receipt().stats, supersededCount: 1,
      supersededByCategory: { id_card: 1 } } })],
    ['嵌套候选不在任何发现之内', receipt({ findings: [{ ...finding, end: 3, length: 3, text: 'a@b' }],
      stats: { ...receipt().stats, supersededCount: 1, nestedCount: 1,
        overlapCount: 0, supersededByCategory: { id_card: 1 },
        nestedCandidates: [{ categoryId: 'id_card', start: 4, end: 6, claimedByCategoryId: 'phone' }] } })],
    ['嵌套候选超出正文', receipt({ stats: { ...receipt().stats, supersededCount: 1, nestedCount: 1,
      overlapCount: 0, supersededByCategory: { id_card: 1 },
      nestedCandidates: [{ categoryId: 'id_card', start: 0, end: 99, claimedByCategoryId: 'email' }] } })],
    ['折叠版本取自非契约取值', receipt({ foldingVersion: 'sensitive-folding-v2' })],
  ];
  for (const [note, value] of broken) assert.equal(sensitiveScanReceiptSchema.safeParse(value).success, false, note);
  assert.equal(sensitiveFindingSchema.safeParse(receipt().findings[0]).success, true);
});

test('the folding contract is generated from the engine tables and pinned cross-language', async () => {
  // T05.6.  The fold tables live in Python, so the pin is written by the
  // engine's own tool rather than by `export-contracts.mjs`: a character added
  // to a fold then shows up as a changed pin instead of silently widening what
  // the engine recognises.
  const result = spawnSync(python, ['-B', 'tools/sensitive/export-folding-contract.py', '--check'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const pinned = await contract('folding-v1.json');
  // What both sides must agree on is the vocabulary: the workbench never folds,
  // it only names the fold a finding needed.
  assert.equal(pinned.foldingVersion, SENSITIVE_FOLDING_VERSION);
  assert.deepEqual([...pinned.states].sort(), [...SENSITIVE_FOLD_STATES].sort());
  assert.deepEqual([...pinned.kinds].sort(), ['newline', 'ocr', 'space', 'traditional']);
  assert.deepEqual([...pinned.defaultFolds].sort(), [...pinned.kinds].sort());
  // Every kind a receipt may name is a kind the projection can apply, and the
  // priority list orders exactly those kinds.
  assert.deepEqual([...pinned.priority].sort(), [...pinned.kinds].sort());
  // The table is the coverage claim, so it is checked structurally here: every
  // entry is one character becoming a different one, no character is claimed by
  // two folds, and the declared sizes match the lists.
  const entries = Object.entries(pinned.pairs);
  assert.deepEqual(Object.keys(pinned.pairs).sort(), ['fullwidth', 'ocrCjk', 'ocrDigit', 'traditional']);
  const owners = new Map();
  for (const [name, pairs] of entries) {
    assert.equal(pinned.tables[name], pairs.length, `${name} 的条数与声明不符`);
    assert.ok(pairs.length > 0, `${name} 不得为空`);
    for (const pair of pairs) {
      assert.equal([...pair].length, 2, `${name}: ${pair}`);
      const [from, to] = [...pair];
      assert.notEqual(from, to, `${name}: ${pair} 把字折叠成它自己`);
      assert.equal(owners.has(from), false, `${from} 同时出现在两处折叠表里`);
      owners.set(from, name);
    }
  }
  // The digit confusions are exactly the letters GB 32100 excludes from a credit
  // code.  Folding a legal code character would rewrite a verified code into a
  // demoted one, so the set is asserted rather than merely documented.
  assert.deepEqual(pinned.pairs.ocrDigit.join(' ').split(' '), ['I1', 'O0', 'S5', 'Z2', 'i1', 'l1', 'o0', 's5', 'z2']);
  assert.equal(pinned.minRunDigits, 4);
});
