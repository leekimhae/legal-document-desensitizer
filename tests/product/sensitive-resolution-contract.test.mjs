// T05.4 contract tests: the resolution receipt, the decision validator and the
// cross-language pin.
//
// The base fixture is not hand-written.  It is a real receipt produced by the
// engine for two documents that describe one person, so every mutation below is
// measured against output the engine actually emits - a hand-written fixture would
// only prove the fixture author and the schema author agreed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decideSensitiveDecisions, sensitiveCategoryIdSchema, sensitiveResolutionCodeSchema,
  sensitiveResolutionContract, sensitiveResolutionContractSchema, sensitiveResolutionMessages,
  sensitiveResolutionReceiptSchema, SENSITIVE_AMBIGUOUS_CATEGORY_IDS, SENSITIVE_ANCHOR_CATEGORY_IDS,
  SENSITIVE_IDENTITY_CATEGORY_IDS, SENSITIVE_NORMALIZATION_VERSION, SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP,
  SENSITIVE_RESOLUTION_SEGMENT_BREAKS, SENSITIVE_RESOLUTION_VERSION,
  SENSITIVE_RULE_SET_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const contract = async (name) => JSON.parse(await readFile(join(root, 'contracts/sensitive', name), 'utf8'));
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));
const harness = (command, input) => spawnSync(python, ['-B', `tools/sensitive/sensitive_harness.py`, command],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000, input });
const resolveCase = (request) => JSON.parse(harness('resolve', JSON.stringify(request)).stdout);

// One person across two documents: a name in each, the same resident ID in each.
const ONE_PERSON = [
  { documentId: 'k1', text: '原告张三，身份证号 110101198503050039，到庭。' },
  { documentId: 'k2', text: '委托诉讼代理人张三，身份证号 110101198503050039。' },
];
// One name, two people: their identifiers differ, so the engine must split them.
const TWO_PEOPLE = [
  { documentId: 'm1', text: '被告人张三，身份证号 110101198503050039。' },
  { documentId: 'm2', text: '审判长张三，身份证号 110101199003070011。' },
];
// A name no identifier speaks for, compatible with both of the above.
const UNDECIDED = [
  ...TWO_PEOPLE,
  { documentId: 'm3', text: '另有证人张三到庭陈述。' },
];

const base = resolveCase({ documents: ONE_PERSON }).receipt;
const clone = (overrides = {}) => ({ ...structuredClone(base), ...overrides });
const mentionOf = (receipt, documentId, text) => receipt.documents
  .find((document) => document.documentId === documentId).findings.find((finding) => finding.text === text);

test('the checked-in resolution contracts are regenerated from the contract, not hand-edited', () => {
  const result = spawnSync(process.execPath, ['tools/sensitive/export-contracts.mjs', '--check'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  // The count is parsed, not pinned.  It used to be pinned to the number of
  // contracts the generator happened to export at the time, which meant every
  // later board whose contract was added to the same generator broke *this*
  // board's test - a coupling that says nothing about the resolution layer.
  // That the inventory is exactly the right size is asserted once, by
  // `sensitive-contract.test.mjs`, which owns the shared generator; what this
  // test needs to know is that regenerating succeeds.
  const verified = Number((result.stdout.match(/verified: (\d+)/) ?? [])[1] ?? 0);
  assert.ok(verified > 0, `生成器没有校验任何契约：${result.stdout}`);
});

test('every declared category is either value-identified or ambiguous, and only a resident ID anchors', () => {
  const declared = [...sensitiveCategoryIdSchema.options].sort();
  const identity = [...SENSITIVE_IDENTITY_CATEGORY_IDS].sort();
  const ambiguous = [...SENSITIVE_AMBIGUOUS_CATEGORY_IDS].sort();
  // The partition is the layer's premise: a category in neither list would be
  // resolved by no rule, and one in both would be resolved two ways at once.
  assert.deepEqual([...identity, ...ambiguous].sort(), declared);
  assert.deepEqual(SENSITIVE_IDENTITY_CATEGORY_IDS.filter((id) => SENSITIVE_AMBIGUOUS_CATEGORY_IDS.includes(id)), []);
  // `name` is the only surface-identified category, and a person has exactly one
  // resident ID - hence exactly one anchor category.  Widening this list would
  // split one person across their own ID card and their own bank account.
  assert.deepEqual([...SENSITIVE_AMBIGUOUS_CATEGORY_IDS], ['name']);
  assert.deepEqual([...SENSITIVE_ANCHOR_CATEGORY_IDS], ['id_card']);
  assert.ok(SENSITIVE_ANCHOR_CATEGORY_IDS.every((id) => SENSITIVE_IDENTITY_CATEGORY_IDS.includes(id)));
  // The sentence scope is what makes an anchor evidence rather than proximity: a
  // comma is deliberately absent, because one legal sentence lists a person's
  // identifiers comma-separated.
  assert.equal(SENSITIVE_RESOLUTION_SEGMENT_BREAKS.includes(','), false);
  assert.deepEqual([...SENSITIVE_RESOLUTION_SEGMENT_BREAKS].sort(), ['\n', '\r', '。', '！', '？', '；'].sort());
  assert.ok(SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP > 0);
});

test('the resolution contract agrees across all three languages and passes its own schema', async () => {
  const pinned = await contract('entity-resolution-v1.json');
  assert.equal(canonical(sensitiveResolutionContract), canonical(pinned), 'the TypeScript copy drifted from the pin');
  const live = JSON.parse(harness('resolution').stdout);
  assert.equal(canonical(live), canonical(pinned), 'the Python engine drifted from the pin the renderer is tested against');
  assert.equal(sensitiveResolutionContractSchema.safeParse(pinned).success, true);
  assert.deepEqual(sensitiveResolutionContract.bases, [...sensitiveResolutionContract.bases].sort());
  assert.deepEqual(sensitiveResolutionContract.outcomes, [...sensitiveResolutionContract.outcomes].sort());
  assert.equal(sensitiveResolutionContract.ruleSetVersion, SENSITIVE_RULE_SET_VERSION);
  // The two version strings are the identity of the rules that produced any
  // evidence quoting them, so their shape is part of the pin.
  assert.equal(SENSITIVE_RESOLUTION_VERSION, 'sensitive-resolution-v1');
  assert.equal(SENSITIVE_NORMALIZATION_VERSION, 'resolution-normalization-v1');
  // Every refusal code the engine can raise is in the shared vocabulary and has a
  // message, so the interface never has to render a bare constant.
  assert.equal(sensitiveResolutionContract.codes.length, sensitiveResolutionCodeSchema.options.length);
  assert.equal(sensitiveResolutionCodeSchema.options.length, 6);
  for (const code of sensitiveResolutionCodeSchema.options) assert.match(sensitiveResolutionMessages[code], /\S/);
  // Mutations that the schema itself must reject: a dropped category, a category on
  // both sides, an anchor that is not a value-identified category, a missing code.
  const broken = [
    { ...pinned, ambiguousCategoryIds: ['name', 'address'] },
    { ...pinned, identityCategoryIds: pinned.identityCategoryIds.slice(0, -1) },
    { ...pinned, ambiguousCategoryIds: [] },
    { ...pinned, anchorCategoryIds: ['phone'] },
    { ...pinned, codes: pinned.codes.slice(0, -1) },
    { ...pinned, bases: pinned.bases.slice(0, -1) },
    { ...pinned, segmentBreaks: ['。'] },
    { ...pinned, resolutionVersion: 'sensitive-resolution-v0' },
  ];
  for (const value of broken) assert.equal(sensitiveResolutionContractSchema.safeParse(value).success, false, JSON.stringify(value).slice(0, 90));
});

test('the receipt contract accepts what the engine really produces', () => {
  const parsed = sensitiveResolutionReceiptSchema.safeParse(base);
  assert.equal(parsed.success, true, parsed.error?.issues[0]?.message);
  // Two documents, four mentions, two entities of which both span the case.
  assert.equal(base.stats.documentCount, 2);
  assert.equal(base.stats.entityCount, 2);
  assert.equal(base.stats.unifiedEntityCount, 2);
  assert.equal(base.resolved, true);
  // The whole case: one person, one token, in both documents.
  assert.equal(mentionOf(base, 'k1', '张三').suggestedToken, mentionOf(base, 'k2', '张三').suggestedToken);
  assert.equal(mentionOf(base, 'k1', '张三').entityId, mentionOf(base, 'k2', '张三').entityId);
  // An empty case is refused rather than reported as resolved, so no receipt can
  // be valid with no documents.
  assert.equal(sensitiveResolutionReceiptSchema.safeParse(clone({ documents: [] })).success, false);
});

test('the receipt contract rejects a receipt that would misplace or merge a person', () => {
  const nameEntity = base.entities.find((entity) => entity.categoryId === 'name');
  const cardEntity = base.entities.find((entity) => entity.categoryId === 'id_card');
  const nameFinding = mentionOf(base, 'k1', '张三');
  const cardFinding = mentionOf(base, 'k1', '110101198503050039');
  const withEntities = (entities, overrides = {}) => clone({ entities, ...overrides });
  const broken = [
    // Two entities printing one token is the single thing this layer exists to
    // prevent, so it must be unrepresentable.
    ['两个实体共用一个代称', withEntities([nameEntity, { ...cardEntity, token: nameEntity.token }])],
    ['代称与序号不符', withEntities([nameEntity, { ...cardEntity, token: '【账户9】' }])],
    ['代称与类别不符', withEntities([{ ...nameEntity, token: '【姓名2】' }, cardEntity])],
    ['实体编号与类别序号不符', withEntities([nameEntity, { ...cardEntity, entityId: 'id_card-7' }])],
    ['值识别类别用了字形依据', withEntities([nameEntity, { ...cardEntity, basis: 'surface' }])],
    ['含糊类别用了身份依据', withEntities([{ ...nameEntity, basis: 'identity' }, cardEntity])],
    ['同一发现在一个实体里出现两次', withEntities([{ ...nameEntity, mentionIds: [nameEntity.mentionIds[0], nameEntity.mentionIds[0]] }, cardEntity])],
    // A finding that points somewhere other than where it was placed.
    ['发现指向不拥有它的实体', clone({ documents: base.documents.map((document) => ({
      ...document, findings: document.findings.map((finding) => (finding.mentionId === nameFinding.mentionId
        ? { ...finding, entityId: cardEntity.entityId } : finding)) })) })],
    // The abstention: an entity id and a token are present or absent together, so
    // there is no way to write "unplaced but still printed".
    ['有实体编号却没有代称', clone({ documents: base.documents.map((document) => ({ ...document,
      findings: document.findings.map((finding) => (finding.mentionId === nameFinding.mentionId
        ? { ...finding, suggestedToken: null } : finding)) })) })],
    ['未安置却仍印出代称', clone({ documents: base.documents.map((document) => ({ ...document,
      findings: document.findings.map((finding) => (finding.mentionId === nameFinding.mentionId ? { ...finding, entityId: null } : finding)) })) })],
    // A token the finding claims is not the token its entity carries.
    ['发现印出的代称不属于它的实体', clone({ documents: base.documents.map((document) => ({ ...document,
      findings: document.findings.map((finding) => (finding.mentionId === nameFinding.mentionId
        ? { ...finding, suggestedToken: '【姓名9】' } : finding)) })) })],
    ['同一发现被安置到两个实体', withEntities([{ ...nameEntity, mentionIds: [...nameEntity.mentionIds, cardEntity.mentionIds[0]] }, cardEntity])],
    ['发现既未被安置也未被报为未决', clone({ stats: { ...base.stats, entityCount: 1 },
      entities: [cardEntity] })],
    // The summary must agree with the lists it summarises.
    ['已解析却又存在冲突', clone({ resolved: false })],
    ['未决计数与冲突清单不符', clone({ stats: { ...base.stats, unresolvedMentionCount: 3 } })],
    ['实体计数与清单不符', clone({ stats: { ...base.stats, entityCount: 3 } })],
    ['文书记数与清单不符', clone({ stats: { ...base.stats, documentCount: 3 } })],
    ['发现计数与清单不符', clone({ stats: { ...base.stats, mentionCount: 5 } })],
    ['跨文书统一计数与清单不符', clone({ stats: { ...base.stats, unifiedEntityCount: 0 } })],
    ['分类计数与清单不符', clone({ stats: { ...base.stats, byCategory: { name: 1 } } })],
    ['依据计数与清单不符', clone({ stats: { ...base.stats, basisCounts: { identity: 2 } } })],
    ['类别未启用却报出实体', clone({ enabled: ['bank_card'] })],
    // Groups are the questions a lawyer is asked, so they must add up.
    ['分组遗漏了发现', clone({ groups: [base.groups[0]] })],
    ['单实体分组却带两个实体', clone({ groups: [base.groups[0], { ...base.groups[1], entityIds: [nameEntity.entityId, cardEntity.entityId] }] })],
    ['拆分分组却只带一个实体', clone({ groups: [base.groups[0], { ...base.groups[1], outcome: 'split' }] })],
    ['冲突结局却没有未决发现', clone({ groups: [base.groups[0], { ...base.groups[1], outcome: 'conflict' }] })],
    // Identity categories cannot be decided; only a name can conflict.
    ['对值识别类别记录了律师决定', clone({ decisions: [{ kind: 'partition', categoryId: 'id_card', mentionIds: [cardFinding.mentionId] }] })],
    ['同一类别记录了两份决定', clone({ decisions: [{ kind: 'partition', categoryId: 'name', mentionIds: [nameFinding.mentionId] },
      { kind: 'partition', categoryId: 'name', mentionIds: [nameFinding.mentionId] }] })],
    ['文书编号重复', clone({ documents: [base.documents[0], base.documents[0]] })],
    ['多余的顶层字段', clone({ extra: 1 })],
    ['发现多余字段', clone({ documents: base.documents.map((document) => ({ ...document,
      findings: document.findings.map((finding) => ({ ...finding, extra: 1 })) })) })],
    ['实体多余字段', withEntities([{ ...nameEntity, extra: 1 }, cardEntity])],
  ];
  for (const [note, value] of broken)
    assert.equal(sensitiveResolutionReceiptSchema.safeParse(value).success, false, note);
  assert.equal(sensitiveResolutionReceiptSchema.safeParse(cardFinding).success, false, '发现不是一份回执');
});

test('a conflicted case is represented as a question, never as a guessed token', async () => {
  const answer = resolveCase({ documents: UNDECIDED });
  assert.equal(answer.receipt.resolved, false);
  assert.equal(answer.receipt.conflicts.length, 1);
  assert.equal(answer.redactionRefusal, 'SENSITIVE_RESOLUTION_INCOMPLETE');
  assert.equal(answer.redacted, null);
  const conflict = answer.receipt.conflicts[0];
  assert.equal(conflict.kind, 'ambiguous-name');
  assert.equal(conflict.categoryId, 'name');
  // Two candidate groupings, because one candidate would not be a question.
  assert.equal(conflict.candidateGroups.length, 2);
  // The reason is quotable: it must not name any surface string.
  for (const entity of answer.receipt.entities)
    for (const surface of entity.surfaceForms) assert.equal(conflict.reason.includes(surface), false);
  const open = answer.receipt.documents.flatMap((document) => document.findings)
    .filter((finding) => finding.entityId === null);
  assert.equal(open.length, 1);
  // The abstention is where the scanner's per-document token must *not* reappear.
  assert.equal(open[0].suggestedToken, null);
  assert.equal(conflict.mentionIds.includes(open[0].mentionId), true);
  // And the receipt only stays valid while the token stays absent.
  assert.equal(sensitiveResolutionReceiptSchema.safeParse({ ...answer.receipt,
    documents: answer.receipt.documents.map((document) => ({ ...document,
      findings: document.findings.map((finding) => (finding.mentionId === open[0].mentionId
        ? { ...finding, suggestedToken: '【姓名1】' } : finding)) })) }).success, false,
    '未决发现被补上一个代称后仍被接受，等于允许把两个候选之一猜成答案');
});

test('a decision is the smallest vocabulary that can state every answer, and every misuse is refused', () => {
  const receipt = resolveCase({ documents: UNDECIDED }).receipt;
  const refs = receipt.documents.flatMap((document) => document.findings
    .map((finding) => ({ mentionId: finding.mentionId, categoryId: finding.categoryId })));
  const nameIds = refs.filter((ref) => ref.categoryId === 'name').map((ref) => ref.mentionId);
  const cardId = refs.find((ref) => ref.categoryId === 'id_card').mentionId;
  // Splitting is listing the parts; merging is listing them together; completing an
  // abstention is placing what it left open.  One operation covers all three.
  assert.deepEqual(decideSensitiveDecisions([{ kind: 'partition', clusters: [[nameIds[0]], nameIds.slice(1)] }], refs),
    { ok: true, partitions: { name: [[nameIds[0]], nameIds.slice(1)] } });
  assert.deepEqual(decideSensitiveDecisions([{ kind: 'partition', clusters: [nameIds] }], refs),
    { ok: true, partitions: { name: [nameIds] } });
  // No decision at all is not a decision to change anything.
  assert.deepEqual(decideSensitiveDecisions([], refs), { ok: true, partitions: {} });
  const refused = [
    ['未知指称', [{ kind: 'partition', clusters: [['nope:1']] }], 'SENSITIVE_RESOLUTION_DECISION_UNKNOWN'],
    ['非字符串指称', [{ kind: 'partition', clusters: [[7]] }], 'SENSITIVE_RESOLUTION_DECISION_UNKNOWN'],
    ['跨类别的决定', [{ kind: 'partition', clusters: [[nameIds[0], cardId]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['对值识别类别的决定', [{ kind: 'partition', clusters: [[cardId]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['同一发现出现两次', [{ kind: 'partition', clusters: [[nameIds[0]], [nameIds[0]]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['同一类别的第二份决定', [{ kind: 'partition', clusters: [[nameIds[0]]] },
      { kind: 'partition', clusters: [[nameIds[1]]] }], 'SENSITIVE_RESOLUTION_DECISION_CONFLICT'],
    ['未知操作', [{ kind: 'merge', clusters: [[nameIds[0]]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['空分组清单', [{ kind: 'partition', clusters: [] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['空分组', [{ kind: 'partition', clusters: [[]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['缺少分组', [{ kind: 'partition' }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['缺少操作', [{ clusters: [[nameIds[0]]] }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['多余字段', [{ kind: 'partition', clusters: [[nameIds[0]]], note: 'x' }], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['不是序列', { kind: 'partition', clusters: [[nameIds[0]]] }, 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
    ['元素不是对象', ['partition'], 'SENSITIVE_RESOLUTION_DECISION_INVALID'],
  ];
  for (const [note, decisions, code] of refused) {
    const outcome = decideSensitiveDecisions(decisions, refs);
    assert.equal(outcome.ok, false, note);
    assert.equal(outcome.code, code, note);
  }
});

test('the engine refuses a decision it cannot honour rather than applying part of it', () => {
  const receipt = resolveCase({ documents: UNDECIDED }).receipt;
  const cardId = receipt.documents.flatMap((document) => document.findings)
    .find((finding) => finding.categoryId === 'id_card').mentionId;
  const refused = resolveCase({ documents: UNDECIDED,
    decisions: [{ kind: 'partition', clusters: [[cardId]] }] });
  assert.equal(refused.refused, 'SENSITIVE_RESOLUTION_DECISION_INVALID');
  assert.equal(refused.receipt, null);
  // A partial decision does not resolve the case: a decision refines the engine's
  // placement rather than erasing it, so the mentions it did not list stay exactly
  // as open as they were.
  const nameIds = receipt.documents.flatMap((document) => document.findings)
    .filter((finding) => finding.categoryId === 'name').map((finding) => finding.mentionId);
  const partial = resolveCase({ documents: UNDECIDED,
    decisions: [{ kind: 'partition', clusters: [[nameIds[0]]] }] });
  assert.equal(partial.receipt.resolved, false);
  assert.equal(partial.receipt.stats.unresolvedMentionCount, 1);
  assert.equal(partial.receipt.stats.decisionCount, 1);
  // Naming every occurrence is what resolves it, and the answer is then recorded on
  // the receipt rather than left to be inferred from the entities.
  const complete = resolveCase({ documents: UNDECIDED,
    decisions: [{ kind: 'partition', clusters: [[nameIds[0]], nameIds.slice(1)] }] });
  assert.equal(complete.receipt.resolved, true);
  assert.equal(complete.receipt.stats.unresolvedMentionCount, 0);
  assert.deepEqual(complete.receipt.decisions, [{ kind: 'partition', categoryId: 'name', mentionIds: nameIds }]);
  assert.equal(complete.redactionRefusal, null);
  assert.equal(typeof complete.redacted[0], 'string');
});
