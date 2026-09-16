// T05.4 acceptance: cross-file entity resolution - one entity, one token; two
// people who share a name, two tokens; a name no identifier speaks for, a
// question for the lawyer rather than a guess.
//
// Why this is a separate artifact from `artifacts/T05.3/`.  That one answers
// "can the entity be recognised inside one document".  This one answers the
// question recognition cannot: given several documents, is the thing in this
// document the same thing as the thing in that one - and when the evidence does
// not settle it, does the engine say so or does it invent an answer?
//
// Three grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  Corpus declarations are
//   recomputed from the corpus file, the probe vectors are read back from the
//   engine's real entry point, and a probe locates an occurrence by the passage
//   it appears in rather than by an offset, so re-flowing the corpus cannot make
//   an expectation silently vacuous;
// * the engine's own receipts are put through the offline contract, so the
//   TypeScript package is measured against real output rather than against a
//   shape the harness described.
//
// The artifact carries counts, fingerprints and check ids, never the synthetic
// strings: a probe failure is recorded by fingerprint and by counting, not by
// quoting the run that failed.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { decideSensitiveDecisions, sensitiveResolutionContract, sensitiveResolutionContractSchema,
  sensitiveResolutionCodeSchema, sensitiveResolutionMessages, sensitiveResolutionReceiptSchema,
  SENSITIVE_NORMALIZATION_VERSION, SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const caseCorpusPath = 'python-core/tests/fixtures/sensitive-case-corpus-v1.json';
// Every source the measured behaviour passes through.  The resolution layer
// delegates to the scanner, so the scanner's sources are bound too: a rule change
// there would change what a name is anchored to just as surely as a change here.
const engineSources = [
  'python-core/desensitizer_core/sensitive/source_binding.py',
  'python-core/tests/test_sensitive_source_binding.py',
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/context.py',
  'python-core/desensitizer_core/sensitive/resolution.py',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/rules/__init__.py',
  'python-core/desensitizer_core/sensitive/rules/_claim.py',
  'python-core/desensitizer_core/sensitive/rules/_checks.py',
  'python-core/desensitizer_core/sensitive/rules/_entity.py',
  'python-core/desensitizer_core/sensitive/rules/_evidence.py',
  'python-core/desensitizer_core/sensitive/rules/_lexicon.py',
  ...['id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email',
    'name', 'organization', 'court', 'case_number', 'address', 'account']
    .map((name) => `python-core/desensitizer_core/sensitive/rules/${name}.py`),
];
const unitSuites = ['test_sensitive_categories.py', 'test_sensitive_checks.py', 'test_sensitive_context.py',
  'test_sensitive_entities.py', 'test_sensitive_resolution.py', 'test_sensitive_rules.py',
  'test_sensitive_scan.py'];
const artifactPath = join(root, 'artifacts/T05.4/sensitive-resolution-acceptance.json');

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const fingerprint = (text) => sha256(text).slice(0, 16);
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000, input });

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  record(`unit-${suite.replace('.py', '')}`, result.status === 0 && /\bOK\b/.test(result.stderr),
    result.status === 0 ? `${suite} 通过` : `${suite} 退出码 ${result.status}：${(result.stderr ?? result.stdout ?? '').slice(0, 400)}`);
}

// JSON object key order is not part of these contracts (the Python side
// serialises sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

const corpus = JSON.parse(await readFile(join(root, caseCorpusPath), 'utf8'));
const harness = run(['tools/sensitive/sensitive_harness.py', 'cases']);
let report = null;
try { report = JSON.parse(harness.stdout); } catch { report = null; }
if (harness.status !== 0) record('harness-runs', false, (harness.stderr ?? '').slice(0, 400));

// Corpus-wide checks come from the harness, which owns the measurement.
const HARNESS_IDS = ['case-corpus-shape', 'case-corpus-covers-both-outcomes', 'case-anchors-are-unambiguous',
  'every-case-matches-its-declared-expectation', 'resolution-receipt-keeps-one-shape-per-layer',
  'case-invariants-hold', 'distinct-entities-never-share-a-token', 'a-conflicted-case-refuses-to-be-redacted',
  'a-resolved-case-redacts-without-residue', 'lawyer-decisions-resolve-the-conflict',
  'an-insufficient-decision-leaves-the-case-unresolved', 'invalid-decisions-are-refused-by-name',
  'unusable-case-input-is-refused-by-name'];
for (const check of report?.checks ?? []) record(`case-report-${check.id}`, check.ok, check.detail);
record('the-case-report-checks-are-actually-present',
  HARNESS_IDS.every((id) => (report?.checks ?? []).some((check) => check.id === id)),
  `跨文件解析的 ${HARNESS_IDS.length} 项检查都出现在报告里`);

// The three-way contract pin, the same shape as the catalogue and the variant
// table: the Python engine's own answer, the checked-in document, and this
// package's copy must all be one thing.
const liveContractProbe = run(['tools/sensitive/sensitive_harness.py', 'resolution']);
let liveContract = null;
try { liveContract = JSON.parse(liveContractProbe.stdout); } catch { liveContract = null; }
const pinnedContract = JSON.parse(await readFile(join(root, 'contracts/sensitive/entity-resolution-v1.json'), 'utf8'));
record('the-resolution-contract-agrees-across-three-languages',
  liveContract !== null && canonical(liveContract) === canonical(pinnedContract)
  && canonical(sensitiveResolutionContract) === canonical(pinnedContract),
  'Python 引擎、contracts/sensitive/entity-resolution-v1.json 与 TypeScript 副本三方一致（含 '
  + `${(liveContract?.codes ?? []).length} 类拒绝码、${(liveContract?.identityCategoryIds ?? []).length} 类值识别类别）`);

// The contract document is not merely compared, it is validated: a hand-edit that
// dropped a category from the partition would pass a byte comparison of two files
// that were both edited, but not this.
const pinnedParsed = sensitiveResolutionContractSchema.safeParse(pinnedContract);
record('the-pinned-contract-is-valid-under-its-own-schema', pinnedParsed.success,
  pinnedParsed.success ? '入库契约通过其自身 schema 的校验'
    : String(pinnedParsed.error.issues[0]?.message));

// A vocabulary of six refusal codes is a promise; three of them come from the
// decision validator, so that validator must really be able to produce them.  The
// other three are produced by the engine and were measured on it above.
const mentionRefs = [{ mentionId: 'd1:0', categoryId: 'name' }, { mentionId: 'd1:4', categoryId: 'name' },
  { mentionId: 'd1:8', categoryId: 'id_card' }];
const tsRefusals = [
  decideSensitiveDecisions([{ kind: 'partition', clusters: [['d1:0', 'nope:1']] }], mentionRefs),
  decideSensitiveDecisions([{ kind: 'partition', clusters: [['d1:0', 'd1:8']] }], mentionRefs),
  decideSensitiveDecisions([{ kind: 'partition', clusters: [['d1:0']] }, { kind: 'partition', clusters: [['d1:4']] }], mentionRefs),
];
const tsCodes = new Set(tsRefusals.map((outcome) => (outcome.ok ? 'accepted' : outcome.code)));
record('the-decision-validator-can-produce-its-own-refusals',
  tsCodes.size === 3 && tsCodes.has('SENSITIVE_RESOLUTION_DECISION_UNKNOWN')
  && tsCodes.has('SENSITIVE_RESOLUTION_DECISION_INVALID') && tsCodes.has('SENSITIVE_RESOLUTION_DECISION_CONFLICT')
  && decideSensitiveDecisions([], mentionRefs).ok === true,
  `决定校验器逐条产出了 ${[...tsCodes].filter((code) => code !== 'accepted').sort().join('、')}，并接受空决定`);
record('every-resolution-refusal-code-has-a-message',
  sensitiveResolutionCodeSchema.options.length === Object.keys(sensitiveResolutionMessages).length
  && sensitiveResolutionCodeSchema.options.every((code) => /\S/.test(sensitiveResolutionMessages[code])),
  `${sensitiveResolutionCodeSchema.options.length} 类拒绝码各有中文说明，可供界面逐条呈现`);

// The engine's own receipts, put through the offline contract.  This is what makes
// the TypeScript schema a contract rather than a description: a field the engine
// adds and the package does not know about fails here.
let receiptsValid = 0, receiptsSeen = 0;
const receiptErrors = [];
for (const entry of report?.cases ?? []) {
  for (const [label, receipt] of [['自动', entry.receipt], ['决定后', entry.afterReceipt]]) {
    if (receipt === null || receipt === undefined) continue;
    receiptsSeen += 1;
    const parsed = sensitiveResolutionReceiptSchema.safeParse(receipt);
    if (parsed.success) receiptsValid += 1;
    else receiptErrors.push(`${entry.caseId}/${label}: ${parsed.error.issues[0]?.message}`);
  }
}
record('engine-receipts-satisfy-the-offline-contract',
  receiptsValid === receiptsSeen && receiptsValid > 0,
  receiptsValid ? `${receiptsValid} 份真实回执通过离线契约校验` : `回执校验失败：${receiptErrors.slice(0, 3).join('; ')}`);

// The corpus declares, per case, how many entities and how many conflicts it
// expects.  Those declarations are summed here and required to equal what the
// engine produced, so "four cases, fourteen entities" is a measured total rather
// than a number someone typed into the artifact.
const declared = corpus.cases.reduce((sum, item) => ({
  documents: sum.documents + item.documents.length,
  entityCount: sum.entityCount + item.expect.entityCount,
  unifiedEntityCount: sum.unifiedEntityCount + item.expect.unifiedEntityCount,
  conflictCount: sum.conflictCount + item.expect.conflictCount,
  unresolvedMentionCount: sum.unresolvedMentionCount + item.expect.unresolvedMentionCount,
}), { documents: 0, entityCount: 0, unifiedEntityCount: 0, conflictCount: 0, unresolvedMentionCount: 0 });
const totals = report?.totals ?? {};
record('the-corpus-declared-totals-match-what-the-engine-produced',
  totals.cases === corpus.cases.length && totals.documents === declared.documents
  && totals.entityCount === declared.entityCount && totals.conflictCount === declared.conflictCount
  && totals.unifiedEntityCount === declared.unifiedEntityCount
  && totals.unresolvedMentionCount === declared.unresolvedMentionCount,
  `${corpus.cases.length} 个案件共声明 ${declared.entityCount} 个实体、${declared.conflictCount} 条冲突，`
  + `引擎产出 ${totals.entityCount} 个实体、${totals.conflictCount} 条冲突；其中 `
  + `${totals.unifiedEntityCount} 个实体跨文书统一，${totals.unresolvedMentionCount} 处发现待律师决定`);

// ---------------------------------------------------------------------------
// Probes: vectors the corpus does not carry, driven through the engine's real
// entry point.  A probe names an occurrence by the passage it appears in, the same
// way the corpus does, so nothing here depends on a character offset.
// ---------------------------------------------------------------------------
const locate = (receipt, reference) => {
  for (const document of receipt.documents ?? [])
    for (const finding of document.findings ?? [])
      if (document.documentId === reference.documentId && finding.text === reference.text) return finding;
  return null;
};
const owners = (receipt, token) => (receipt.documents ?? []).flatMap((document) =>
  (document.findings ?? []).filter((finding) => finding.suggestedToken === token)
    .map((finding) => `${document.documentId}#${finding.text}`)).sort();
const keysOf = (receipt, references) => references
  .map((reference) => `${reference.documentId}#${reference.text}`).sort();

// A decision is expressed as passages too; the mention ids are read back from the
// engine's own output rather than written down here.
const clustersFrom = (receipt, groups) => ({ kind: 'partition',
  clusters: groups.map((group) => group.map((reference) => {
    const finding = locate(receipt, reference);
    if (finding === null) throw new Error(`probe passage is not a finding: ${reference.documentId}/${reference.text}`);
    return finding.mentionId;
  })) });

const tallyOf = (receipt, pick) => {
  const tally = {};
  for (const entity of receipt.entities ?? []) tally[pick(entity)] = (tally[pick(entity)] ?? 0) + 1;
  return tally;
};
const sameTally = (tally, expected) => [...new Set([...Object.keys(tally), ...Object.keys(expected)])]
  .every((key) => (tally[key] ?? 0) === (expected[key] ?? 0));

// `null` in an expectation means "the engine must offer nothing here": an
// occurrence left without an entity, and a token that must not be printed.
const inspectReceipt = (receipt, expected) => {
  const unmet = [];
  const compare = (label, actual, want) => { if (actual !== want) unmet.push(`${label} ${JSON.stringify(actual)} != ${JSON.stringify(want)}`); };
  if (expected.resolved !== undefined) compare('resolved', receipt.resolved, expected.resolved);
  for (const [field, want] of [['conflictCount', expected.conflictCount], ['unresolvedMentionCount', expected.unresolvedMentionCount],
    ['decisionCount', expected.decisionCount], ['unifiedEntityCount', expected.unifiedEntityCount]])
    if (want !== undefined) compare(field, receipt.stats[field], want);
  if (expected.entityCounts !== undefined && !sameTally(tallyOf(receipt, (entity) => entity.categoryId), expected.entityCounts))
    unmet.push(`entityCounts ${JSON.stringify(tallyOf(receipt, (entity) => entity.categoryId))} != ${JSON.stringify(expected.entityCounts)}`);
  if (expected.basisCounts !== undefined && !sameTally(tallyOf(receipt, (entity) => entity.basis), expected.basisCounts))
    unmet.push(`basisCounts ${JSON.stringify(tallyOf(receipt, (entity) => entity.basis))} != ${JSON.stringify(expected.basisCounts)}`);
  for (const group of expected.sameToken ?? []) {
    const tokens = group.map((reference) => {
      const finding = locate(receipt, reference);
      return finding === null ? undefined : finding.suggestedToken;
    });
    if (tokens.some((token) => token === undefined)) { unmet.push('sameToken: 期望的发现不存在'); continue; }
    if (new Set(tokens).size !== 1 || tokens[0] === null) { unmet.push(`sameToken: ${JSON.stringify(tokens)} 不是同一个非空代称`); continue; }
    // The sharp end of the claim: nobody *else* may print that token either, so
    // "one token" cannot be satisfied by one token for two people.
    if (owners(receipt, tokens[0]).join() !== keysOf(receipt, group).join())
      unmet.push(`sameToken: ${JSON.stringify(owners(receipt, tokens[0]))} 指向了分组之外的发现`);
  }
  for (const pair of expected.distinctToken ?? []) {
    const tokens = pair.map((reference) => locate(receipt, reference)?.suggestedToken);
    if (new Set(tokens).size !== pair.length || tokens.includes(null) || tokens.includes(undefined))
      unmet.push(`distinctToken: ${JSON.stringify(tokens)} 不是互不相同的非空代称`);
  }
  for (const reference of expected.unplaced ?? []) {
    const finding = locate(receipt, reference);
    if (finding === null) unmet.push('unplaced: 期望的发现不存在');
    else if (finding.entityId !== null || finding.suggestedToken !== null)
      unmet.push(`unplaced: ${reference.documentId} 的发现被指派了 ${JSON.stringify([finding.entityId, finding.suggestedToken])}`);
  }
  if (expected.candidateGroupCounts !== undefined
    && receipt.conflicts.map((conflict) => conflict.candidateGroups.length).join() !== expected.candidateGroupCounts.join())
    unmet.push(`candidateGroupCounts ${receipt.conflicts.map((conflict) => conflict.candidateGroups.length).join()} != ${expected.candidateGroupCounts.join()}`);
  if (expected.conflictKinds !== undefined
    && receipt.conflicts.map((conflict) => conflict.kind).sort().join() !== [...expected.conflictKinds].sort().join())
    unmet.push(`conflictKinds ${receipt.conflicts.map((conflict) => conflict.kind).sort().join()} != ${expected.conflictKinds.join()}`);
  if (expected.decisionCategories !== undefined
    && receipt.decisions.map((decision) => decision.categoryId).sort().join() !== [...expected.decisionCategories].sort().join())
    unmet.push(`decisionCategories 不一致`);
  return unmet;
};

// Three documents, one natural person.  The name in the third document carries the
// scanner's known over-capture, which is exactly why the relation has to be decided
// by the identifier and not by comparing strings.
const ONE_PERSON = [
  { documentId: 'p1', text: '原告张三，男，身份证号 110101198503050039，到庭。' },
  { documentId: 'p2', text: '委托诉讼代理人张三，其身份证号为 110101198503050039。' },
  { documentId: 'p3', text: '证人张三出庭作证，确认上述身份证号 110101198503050039 无误。' },
];
// Two people, one name, neither needing a lawyer: their identifiers already differ.
const TWO_PEOPLE = [
  { documentId: 'q1', text: '被告人张三，身份证号 110101198503050039。' },
  { documentId: 'q2', text: '审判长张三，身份证号 110101199003070011。' },
];
// A third occurrence no identifier speaks for, compatible with both candidates.
const UNDECIDED = [
  { documentId: 'r1', text: '被告人张三，身份证号 110101198503050039。' },
  { documentId: 'r2', text: '被害人张三，身份证号为 110101199003070011。' },
  { documentId: 'r3', text: '另有证人张三到庭陈述。' },
];
const CONFLICT_EXPECT = { resolved: false, conflictCount: 1, unresolvedMentionCount: 1, decisionCount: 0,
  entityCounts: { name: 2, id_card: 2 }, basisCounts: { anchor: 2, identity: 2 },
  conflictKinds: ['ambiguous-name'], candidateGroupCounts: [2],
  unplaced: [{ documentId: 'r3', text: '张三到' }] };

const probes = [
  { id: 'one-person-three-documents', kind: '交付要求',
    note: '同一自然人在三份文书里出现，代称必须全案唯一且不是每份文书各自编号',
    documents: ONE_PERSON,
    expect: { resolved: true, conflictCount: 0, unresolvedMentionCount: 0, decisionCount: 0, unifiedEntityCount: 2,
      entityCounts: { name: 1, id_card: 1 }, basisCounts: { anchor: 1, identity: 1 },
      sameToken: [[{ documentId: 'p1', text: '张三' }, { documentId: 'p2', text: '张三' }, { documentId: 'p3', text: '张三出' }]] } },
  { id: 'two-people-one-name', kind: '交付要求',
    note: '同名异人：身份标识不同，自动拆成两个实体、两个代称，不需要律师介入',
    documents: TWO_PEOPLE,
    expect: { resolved: true, conflictCount: 0, unresolvedMentionCount: 0, unifiedEntityCount: 0,
      entityCounts: { name: 2, id_card: 2 }, basisCounts: { anchor: 2, identity: 2 },
      distinctToken: [[{ documentId: 'q1', text: '张三' }, { documentId: 'q2', text: '张三' }]] } },
  { id: 'a-name-no-identifier-speaks-for', kind: '交付要求',
    note: '无标识可依的同名者：引擎拒绝分配代称、案件记为未完成，等律师决定',
    documents: UNDECIDED, expect: CONFLICT_EXPECT },
  { id: 'a-lawyer-decision-completes-the-case', kind: '决定校验',
    note: '律师给出分组后案件才解析，决定逐条记录在回执里',
    documents: UNDECIDED, expect: CONFLICT_EXPECT,
    decisionGroups: [[{ documentId: 'r1', text: '张三' }],
      [{ documentId: 'r2', text: '张三' }, { documentId: 'r3', text: '张三到' }]],
    expectAfter: { resolved: true, conflictCount: 0, unresolvedMentionCount: 0, decisionCount: 1, unifiedEntityCount: 1,
      entityCounts: { name: 2, id_card: 2 }, basisCounts: { decision: 2, identity: 2 },
      decisionCategories: ['name'],
      sameToken: [[{ documentId: 'r2', text: '张三' }, { documentId: 'r3', text: '张三到' }]],
      distinctToken: [[{ documentId: 'r1', text: '张三' }, { documentId: 'r2', text: '张三' }]] } },
  { id: 'a-decision-cannot-touch-an-identity-category', kind: '决定校验',
    note: '值识别类别由数值本身分开，对它的决定与类别赖以成立的东西相矛盾，必须具名拒绝',
    documents: UNDECIDED, expect: CONFLICT_EXPECT,
    decisionGroups: [[{ documentId: 'r1', text: '110101198503050039' }]],
    refusedByDecision: 'SENSITIVE_RESOLUTION_DECISION_INVALID' },
  { id: 'only-a-verified-identifier-anchors-a-name', kind: '定义性条件',
    note: '校验位不成立的号码不会成为人名归属的依据：姓名只能退回「仅有字形」',
    documents: [{ documentId: 's1', text: '原告张三，身份证号 110101198503050040，到庭。' }],
    expect: { resolved: true, conflictCount: 0, unifiedEntityCount: 0,
      entityCounts: { name: 1, id_card: 1 }, basisCounts: { surface: 1, identity: 1 } } },
  { id: 'whitespace-carries-no-identity', kind: '归一化',
    note: '同一张卡带空格与不带空格是同一张卡，靠的是「空白不携带身份信息」而不是相似度',
    documents: [{ documentId: 't1', text: '卡号 6222 0202 0000 1234 562，开户行为某支行。' },
      { documentId: 't2', text: '同一张卡 6222020200001234562 出现在第二份文书里。' }],
    expect: { resolved: true, conflictCount: 0, unifiedEntityCount: 1,
      entityCounts: { bank_card: 1 }, basisCounts: { identity: 1 },
      sameToken: [[{ documentId: 't1', text: '6222 0202 0000 1234 562' }, { documentId: 't2', text: '6222020200001234562' }]] } },
  { id: 'full-width-and-half-width-are-one-case', kind: '归一化',
    note: '全角括号与半角括号是同一个案号：折叠的是字体差异，不是猜测',
    documents: [{ documentId: 'u1', text: '本院受理（2023）粤0305民初1号案件。' },
      { documentId: 'u2', text: '同一案件 (2023)粤0305民初1号 另行开庭。' }],
    expect: { resolved: true, conflictCount: 0, unifiedEntityCount: 1, entityCounts: { case_number: 1 },
      sameToken: [[{ documentId: 'u1', text: '（2023）粤0305民初1号' }, { documentId: 'u2', text: '(2023)粤0305民初1号' }]] } },
];

const probeResults = [];
const probeMismatches = [];
let probeReceiptsValid = 0, probeReceiptsSeen = 0;
for (const probe of probes) {
  const entry = { id: probe.id, kind: probe.kind,
    fingerprint: fingerprint(JSON.stringify([probe.documents, probe.decisionGroups ?? null])), ok: false,
    resolved: null, entityCount: null, conflictCount: null, refusal: null,
    afterResolved: null, afterEntityCount: null, afterConflictCount: null };
  const auto = run(['tools/sensitive/sensitive_harness.py', 'resolve'], JSON.stringify({ documents: probe.documents }));
  let receipt = null;
  try { receipt = JSON.parse(auto.stdout); } catch { receipt = null; }
  if (auto.status !== 0 || receipt === null) {
    probeMismatches.push(`${entry.fingerprint}: 解析失败 ${auto.status}`);
    probeResults.push(entry);
    continue;
  }
  const unmet = inspectReceipt(receipt.receipt, probe.expect);
  entry.resolved = receipt.receipt.resolved;
  entry.entityCount = receipt.receipt.stats.entityCount;
  entry.conflictCount = receipt.receipt.stats.conflictCount;
  entry.refusal = receipt.redactionRefusal;
  // An unresolved case must refuse to be redacted: falling back to the scanner's
  // per-document token would print one token for two people.
  if (probe.expect.resolved !== undefined && probe.expect.resolved === false
    && receipt.redactionRefusal !== 'SENSITIVE_RESOLUTION_INCOMPLETE')
    unmet.push(`未决案件应当拒绝产出脱敏稿，实际 redactionRefusal=${JSON.stringify(receipt.redactionRefusal)}`);
  if (probe.expect.resolved === true && (receipt.redactionRefusal !== null || receipt.redacted === null))
    unmet.push('已解析案件应当产出脱敏稿');
  probeReceiptsSeen += 1;
  if (sensitiveResolutionReceiptSchema.safeParse(receipt.receipt).success) probeReceiptsValid += 1;
  if (probe.decisionGroups) {
    let clusters;
    try { clusters = clustersFrom(receipt.receipt, probe.decisionGroups); }
    catch (error) { unmet.push(String(error.message)); clusters = null; }
    if (clusters !== null) {
      const decided = run(['tools/sensitive/sensitive_harness.py', 'resolve'],
        JSON.stringify({ documents: probe.documents, decisions: [clusters] }));
      let answer = null;
      try { answer = JSON.parse(decided.stdout); } catch { answer = null; }
      if (decided.status !== 0 || answer === null) unmet.push(`决定后的解析失败 ${decided.status}`);
      else if (probe.refusedByDecision !== undefined) {
        if (answer.refused !== probe.refusedByDecision)
          unmet.push(`应当拒绝 ${probe.refusedByDecision}，实际 ${JSON.stringify(answer.refused)}`);
      } else {
        unmet.push(...inspectReceipt(answer.receipt, probe.expectAfter ?? {}));
        // Recorded so the artifact states the decided outcome itself, rather than
        // leaving the reader with the auto run's "unresolved" next to a probe whose
        // whole claim is that a decision resolves it.
        entry.afterResolved = answer.receipt.resolved;
        entry.afterEntityCount = answer.receipt.stats.entityCount;
        entry.afterConflictCount = answer.receipt.stats.conflictCount;
        probeReceiptsSeen += 1;
        if (sensitiveResolutionReceiptSchema.safeParse(answer.receipt).success) probeReceiptsValid += 1;
      }
    }
  }
  entry.ok = unmet.length === 0;
  if (!entry.ok) probeMismatches.push(`${entry.fingerprint}: ${unmet.slice(0, 2).join('; ')}`);
  probeResults.push(entry);
}
record('every-probe-holds', probeMismatches.length === 0,
  probeMismatches.length === 0
    ? `${probes.length} 条向量在引擎入口处表现符合设计（含 ${probes.filter((p) => p.kind === '交付要求').length} 条交付要求）`
    : probeMismatches.slice(0, 3).join('; '));
record('probe-receipts-satisfy-the-offline-contract', probeReceiptsValid === probeReceiptsSeen && probeReceiptsSeen > 0,
  `${probeReceiptsValid}/${probeReceiptsSeen} 份探针回执通过离线契约校验`);

const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));
sourceSha256['tools/sensitive/sensitive_harness.py'] = sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_resolution.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_resolution.py'), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T05.4',
  generatedAt: new Date().toISOString(),
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  normalizationVersion: SENSITIVE_NORMALIZATION_VERSION,
  ruleSetVersion: report?.ruleSetVersion ?? null,
  policyVersion: report?.policyVersion ?? null,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    caseCorpus: report?.caseCorpusVersion ?? null,
    caseCorpusPath,
    cases: totals.cases ?? null,
    documents: totals.documents ?? null,
    textLength: (report?.cases ?? []).reduce((sum, entry) => sum + entry.textLength, 0),
    mentionCount: totals.mentionCount ?? null,
    entityCount: totals.entityCount ?? null,
    unifiedEntityCount: totals.unifiedEntityCount ?? null,
    conflictCount: totals.conflictCount ?? null,
    unresolvedMentionCount: totals.unresolvedMentionCount ?? null,
    decidedCaseCount: totals.decidedCaseCount ?? null,
    decisionRefusalCodeCount: totals.decisionRefusalCodeCount ?? null,
    inputRefusalEntryCount: report?.inputRefusals?.entries ?? null,
    inputRefusalCodeCount: totals.inputRefusalCodeCount ?? null,
    probeCount: probes.length,
    probeMismatchCount: probeMismatches.length,
    byCase: (report?.cases ?? []).map((entry) => ({ caseId: entry.caseId, kind: entry.kind,
      documents: entry.documentCount, entityCount: entry.stats.entityCount,
      unifiedEntityCount: entry.stats.unifiedEntityCount, conflictCount: entry.stats.conflictCount,
      unresolvedMentionCount: entry.stats.unresolvedMentionCount,
      decisionCount: entry.afterStats === null ? entry.stats.decisionCount : entry.afterStats.decisionCount,
      groupOutcomes: entry.groupOutcomes })),
  },
  probes: probeResults,
  sourceSha256,
  caseCorpusSha256: { [caseCorpusPath]: sha256(await readFile(join(root, caseCorpusPath), 'utf8')) },
  checks,
  knownLimitations: [
    `本产物是 T05.4 的交付证据：解析版本 ${SENSITIVE_RESOLUTION_VERSION}、归一化版本 ${SENSITIVE_NORMALIZATION_VERSION}、规则集 ${report?.ruleSetVersion ?? '未知'}、策略 ${report?.policyVersion ?? '未知'}。引擎整体验收仍是 artifacts/T05.1/，实体识别移交账目是 artifacts/T05.3/。`,
    '只有身份证能锚定姓名：一个人只有一张身份证，却可能有多个电话、卡号、账户与住址。用通用个人标识锚定会把同一个人拆到自己的身份证与自己的账户两边，与本题目标相反。企业与法院类别本身就是值识别，另按登记名称归并。',
    '姓名相容判定要求姓氏之后仍然一致（共同前缀长于姓氏长度），因此「张三／张四」「欧阳锋／欧阳明」不会被认作同一人；这是姓名规则的已知多取所要求的，收紧到只比前缀会把同姓不同人合并。',
    '锚点必须在同一句内（句读为。！？；与换行，逗号不算，因为法律句子里一个人的多个标识用逗号连写），且必须校验位成立。跨句、跨段落的姓名与号码不会被关联——宁可留给律师，也不猜。',
    '未决冲突只报为冲突，不分配代称；案件记为未完成并拒绝产出脱敏稿。引擎不在「并为一个」与「拆为数个」之间替律师猜：两种错法都是虚假陈述，且错误的代称比一份写着「待决定」的案件更糟。',
    '归一化只做空白、全角半角、连字符与括号变体、拉丁字母大小写。繁简体折叠、OCR 混淆修复、地址简称都会在猜测的前提下合并实体，属 T05.6 的红队语料范围。',
    '跨文书解析只按文书编号与正文工作，不接触文件系统、不读路径，因此同一份材料的两条录入（不同编号、同一内容）会被当作两份文书；识别重复录入属导入层职责。',
    '本轮未接入 IPC 与渲染进程，律师面对冲突时的选择界面、决定的下发与留痕属 P06。密钥与凭证类信息属 T05.5。真实文书的误报率与召回率仍未测量。',
  ],
};
// The last two checks are recorded here rather than above because one of them
// inspects the artifact itself; `checks` is the same array as `artifact.checks`, so
// they are part of the aggregate.  `status` is therefore computed only once, after
// every check exists.
const serialized = JSON.stringify(artifact);
const leaked = [];
for (const item of corpus.cases)
  for (const document of item.documents) if (serialized.includes(document.text)) leaked.push(item.caseId);
for (const probe of probes) for (const document of probe.documents)
  if (serialized.includes(document.text)) leaked.push(probe.id);
record('the-artifact-records-no-corpus-content',
  leaked.length === 0 && !/[A-Za-z]:[\\/]/.test(serialized) && !/\.runtime|node_modules/.test(serialized)
  && artifact.knownLimitations.length >= 5,
  leaked.length ? `产物泄露了语料内容：${[...new Set(leaked)].join('、')}`
    : `产物只含计数、指纹与校验和；${artifact.knownLimitations.length} 条已知限制已记录`);
record('the-handover-to-later-boards-is-named',
  ['T05.5', 'T05.6', 'P06', 'artifacts/T05.3/'].every((token) => artifact.knownLimitations.some((note) => note.includes(token))),
  '移交账目点名了 T05.5、T05.6、P06 与 artifacts/T05.3/，不留隐含工作');

artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T05.4 resolution acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
