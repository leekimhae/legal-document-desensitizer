// T05.3 acceptance: the six open-set legal entities (name, organization, court,
// case number, address, account) and the unified Finding model they share with
// T05.1's six structured categories.
//
// Why this is a separate artifact from `artifacts/T05.1/`.  That one is the
// *engine* acceptance: it measures recall, precision, receipts and the
// cross-language pins over the whole corpus.  This one answers the two
// questions T05.3 was delivered to answer and that a recall figure cannot:
//
// * can the six entities now be *selected*?  Before T05.3 they were declared and
//   then refused by name (`SENSITIVE_CATEGORY_NOT_IMPLEMENTED`); the refusal
//   vocabulary still ships, so what has to be measured is that these six became
//   ordinary legal choices;
// * do the six entities report through the *same* Finding model as the
//   structured six - same field set, same evidence record - or do they reach the
//   workbench through a second, parallel shape that the renderer would have to
//   know about separately?
//
// Two grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  Corpus-wide counts are
//   recomputed from the corpus file; the probe vectors are read back from the
//   engine's real entry point rather than assumed.
//
// The artifact carries counts, fingerprints and check ids, never the synthetic
// strings: a probe failure is recorded by fingerprint and by
// category/variant/context, not by quoting the run that failed.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { decideSensitivePolicy, sensitiveCategoryCatalog, sensitiveRuleVariants,
  sensitiveScanReceiptSchema } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const corpusPath = 'python-core/tests/fixtures/sensitive-corpus-v3.json';
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/context.py',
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
  'test_sensitive_entities.py', 'test_sensitive_rules.py', 'test_sensitive_scan.py'];
// The six categories T05.3 implements, and the two facts that distinguish them
// from the structured six: they are open sets (no check character), and they are
// nevertheless selectable like any other category.
const ENTITIES = ['name', 'organization', 'court', 'case_number', 'address', 'account'];
const STRUCTURED = ['id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email'];
const artifactPath = join(root, 'artifacts/T05.3/sensitive-entity-acceptance.json');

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
const tableOf = (table) => (table === null ? null : { ...table,
  variants: [...table.variants].sort((left, right) => `${left.categoryId}:${left.variant}`.localeCompare(`${right.categoryId}:${right.variant}`)) });

const variantsProbe = run(['tools/sensitive/sensitive_harness.py', 'variants']);
let liveVariants = null;
try { liveVariants = JSON.parse(variantsProbe.stdout); } catch { liveVariants = null; }
const pinnedVariants = JSON.parse(await readFile(join(root, 'contracts/sensitive/rule-variants-v1.json'), 'utf8'));

// The headline deliverable: the six entities are no longer refused by name.  The
// assertion is not "the decision is ok" but "the decision is the same legal shape
// every other selection produces" - catalogue-ordered enabled, complement
// disabled - so a partially-wired category would still fail here.
const entityOnly = decideSensitivePolicy({ enabled: ENTITIES });
record('the-six-entities-are-selectable-like-any-other-category',
  entityOnly.ok === true && canonical(entityOnly.enabled) === canonical(ENTITIES)
  && canonical(entityOnly.disabled) === canonical(STRUCTURED),
  entityOnly.ok ? `仅选择六类实体被接受：启用 ${entityOnly.enabled.join('、')}` : `选择六类实体被拒绝：${entityOnly.code}`);

// The catalogue is the pin the engine and the renderer share.  T05.3 completed
// it, so a durable "declared but not implemented" entry would be a regression,
// not a backlog item.
const pinnedCatalog = JSON.parse(await readFile(join(root, 'contracts/sensitive/category-catalog-v1.json'), 'utf8'));
record('every-catalogue-entry-is-implemented-in-both-languages',
  pinnedCatalog.categories.length === 12
  && pinnedCatalog.categories.every((entry) => entry.implemented === true)
  && canonical(sensitiveCategoryCatalog) === canonical(pinnedCatalog),
  `${pinnedCatalog.categories.length} 个类别条目全部 implemented，且渲染端副本与入库契约一致`);

// The variant table is the third pinned cross-language contract.  For the six
// entities it carries a second, sharper claim: none of them may have an
// `-unverified` variant.  A demoted finding is a real number that failed its own
// arithmetic; an open set has no arithmetic to fail, so a name either meets its
// category's definition or is dropped - there is no third state to offer.
const entityVariants = liveVariants === null ? [] : liveVariants.variants.filter((entry) => ENTITIES.includes(entry.categoryId));
const entityVariantCategories = new Set(entityVariants.map((entry) => entry.categoryId));
const demotableEntities = entityVariants.filter((entry) => !entry.verified);
record('open-set-entities-can-never-be-demoted',
  liveVariants !== null && ENTITIES.every((id) => entityVariantCategories.has(id)) && demotableEntities.length === 0,
  liveVariants === null ? '无变体表'
    : `六类实体各有至少一个变体、共 ${entityVariants.length} 条，其中可降级的 ${demotableEntities.length} 条：` +
      entityVariants.map((entry) => `${entry.categoryId}:${entry.variant}`).join('、'));
record('entity-variants-agree-across-both-languages',
  liveVariants !== null && canonical(tableOf(liveVariants)) === canonical(tableOf(pinnedVariants))
  && canonical(tableOf(sensitiveRuleVariants)) === canonical(tableOf(pinnedVariants)),
  'Python 变体表、TypeScript 变体表与 contracts/sensitive/rule-variants-v1.json 三方一致');

const corpus = JSON.parse(await readFile(join(root, corpusPath), 'utf8'));
const harness = run(['tools/sensitive/sensitive_harness.py', 'corpus']);
let report = null;
try { report = JSON.parse(harness.stdout); } catch { report = null; }
if (harness.status !== 0) record('harness-runs', false, (harness.stderr ?? '').slice(0, 400));

// Corpus-wide checks come from the harness, which owns the measurement; they are
// the four that express the unified Finding model and the coverage claim.
const HARNESS_IDS = ['finding-model-is-unified', 'evidence-record-is-uniform',
  'every-finding-records-a-checked-property', 'every-category-is-measured'];
for (const check of report?.checks ?? []) {
  if (HARNESS_IDS.includes(check.id)) record(`corpus-${check.id}`, check.ok, check.detail);
}
record('the-unified-model-checks-are-actually-present',
  HARNESS_IDS.every((id) => (report?.checks ?? []).some((check) => check.id === id)),
  `统一模型与覆盖度的 ${HARNESS_IDS.length} 项检查都出现在报告里`);

// Recomputed here from the corpus, so a corpus edit that quietly drops an
// expectation fails rather than shrinking the measurement.
const byCategory = report?.totals?.byCategory ?? {};
const entityLabels = corpus.documents.reduce((sum, document) =>
  sum + document.labels.filter((label) => ENTITIES.includes(label.categoryId)).length, 0);
const entityMatched = ENTITIES.reduce((sum, id) => sum + (byCategory[id]?.matched ?? 0), 0);
const entityFindings = ENTITIES.reduce((sum, id) => sum + (byCategory[id]?.findings ?? 0), 0);
record('every-entity-category-is-measured-with-its-own-counts',
  ENTITIES.every((id) => (byCategory[id]?.labels ?? 0) >= 1 && byCategory[id]?.matched === byCategory[id]?.labels
    && byCategory[id]?.findings >= byCategory[id]?.matched)
  && entityMatched === entityLabels,
  `六类实体的 ${entityLabels} 个标注全部命中，共报出 ${entityFindings} 条发现：` +
  ENTITIES.map((id) => `${id} ${byCategory[id]?.matched ?? 0}/${byCategory[id]?.labels ?? 0}`).join('、'));

// A named entity reaching the list with `-unverified` would contradict the
// variant table above; this measures it on real output rather than on the table.
const demotedEntities = (report?.documents ?? []).flatMap((document) =>
  (document.receipt?.findings ?? []).filter((finding) => ENTITIES.includes(finding.categoryId)
    && finding.variant.endsWith('-unverified')).map((finding) => `${finding.categoryId}:${finding.variant}`));
record('no-reported-entity-is-demoted',
  report !== null && demotedEntities.length === 0,
  demotedEntities.length ? `出现降级实体：${[...new Set(demotedEntities)].join('、')}` : '语料中的六类实体没有一条降级变体');

let receiptsValid = 0;
const receiptErrors = [];
for (const document of report?.documents ?? []) {
  const parsed = sensitiveScanReceiptSchema.safeParse(document.receipt);
  if (parsed.success) receiptsValid += 1; else receiptErrors.push(`${document.id}: ${parsed.error.issues[0]?.message}`);
}
record('engine-receipts-satisfy-the-offline-contract',
  receiptsValid === (report?.documents?.length ?? 0) && receiptsValid > 0,
  receiptsValid ? `${receiptsValid} 份真实回执通过离线契约校验` : `回执校验失败：${receiptErrors.slice(0, 3).join('; ')}`);

// Vectors the corpus does not carry, driven through the engine's real entry
// point.  The first two are the two defects T05.3's own delivery self-check
// found and fixed; `require` names findings that must be present, `forbid` names
// spans whose presence would mean the defect came back, and `forbidCategory` is
// used where the claim is that a candidate was never created at all.
const probes = [
  { id: 'clause-boundary-word', kind: '缺陷回归',
    text: '被告人王五系深圳市腾讯计算机系统有限公司员工。',
    require: [{ categoryId: 'organization', text: '深圳市腾讯计算机系统有限公司', variant: 'org-legal-form' },
      { categoryId: 'name', text: '王五', variant: 'name-role' }],
    forbid: ['来科技有限公司', '线通信设备有限公司', '统'],
    note: '边界字「系」也是「系统」的词首：不设词内例外会把整条企业名截成单字号而整条丢弃' },
  { id: 'country-prefix', kind: '缺陷回归',
    text: '该公司住所地为中华人民共和国广东省深圳市南山区科技园路 1 号。',
    require: [{ categoryId: 'address', text: '广东省深圳市南山区科技园路 1 号', variant: 'address-detail',
      context: 'confirmed' }],
    forbid: ['中华人民共和国广东省深圳市南山区科技园路 1 号', '民共和国广东省深圳市南山区科技园路 1 号'],
    note: '「人」是地址边界字，国名必须显式放行再由前缀表裁掉，否则只能从第三个字起报' },
  { id: 'boundary-word-list', kind: '缺陷回归',
    text: '本院由北京未来科技有限公司与深圳市无线通信设备有限公司承担。',
    require: [{ categoryId: 'organization', text: '北京未来科技有限公司' },
      { categoryId: 'organization', text: '深圳市无线通信设备有限公司' }],
    forbid: ['来科技有限公司', '线通信设备有限公司'],
    note: '「未来」「无线」同理：例外表按「边界字＋下一字」成词判定，而不是放宽边界字集合' },
  { id: 'unlabelled-name-boundary', kind: '定义性条件',
    text: '此后，崔丽丽被诊断。规定由公司实施。',
    require: [{ categoryId: 'name', text: '崔丽丽' }], forbid: ['规定', '公司', '实施'],
    note: '有叙事上下文的人名可单独命中，普通法律用语须保留' },
  { id: 'label-gated-account', kind: '定义性条件',
    text: '编号 6222020200001234567',
    require: [], forbidCategory: ['account'],
    note: '账户同理；且「编号」是记录描述符，两者都必须让候选不成立' },
  { id: 'long-label-window', kind: '标签窗口',
    text: '委托诉讼代理人张伟，男。',
    require: [{ categoryId: 'name', text: '张伟', variant: 'name-role', context: 'confirmed' }],
    note: '实体标签长于数字类别标签，标签窗口必须容得下「委托诉讼代理人」' },
  { id: 'court-name', kind: '闭合词表',
    text: '湖南省长沙市中级人民法院',
    require: [{ categoryId: 'court', text: '湖南省长沙市中级人民法院', variant: 'court-name' }],
    note: '法院后缀与限定语是闭合表：不在表内即不成立' },
];

const probeResults = [];
const probeMismatches = [];
let probeReceiptsValid = 0;
for (const probe of probes) {
  const result = run(['tools/sensitive/sensitive_harness.py', 'scan'], probe.text);
  let receipt = null;
  try { receipt = JSON.parse(result.stdout); } catch { receipt = null; }
  // Only the fingerprint and a structural summary are kept: a failure must say
  // what shape came back, never reproduce the run.
  const entry = { id: probe.id, kind: probe.kind, fingerprint: fingerprint(probe.text), ok: false,
    findings: receipt?.findings?.length ?? null };
  if (result.status === 0 && receipt !== null) {
    const found = receipt.findings;
    const present = (want) => found.some((finding) => finding.categoryId === want.categoryId
      && finding.text === want.text && (want.variant === undefined || finding.variant === want.variant)
      && (want.context === undefined || finding.evidence.context === want.context));
    const unmet = (probe.require ?? []).filter((want) => !present(want));
    const residue = found.filter((finding) => (probe.forbid ?? []).includes(finding.text));
    const leaked = found.filter((finding) => (probe.forbidCategory ?? []).includes(finding.categoryId));
    entry.ok = unmet.length === 0 && residue.length === 0 && leaked.length === 0;
    if (!entry.ok) probeMismatches.push(`${entry.fingerprint}: ` + JSON.stringify({ unmet: unmet.length,
      residue: residue.map((finding) => [finding.categoryId, finding.variant]),
      leaked: leaked.map((finding) => [finding.categoryId, finding.variant, finding.evidence.context]) }));
    if (sensitiveScanReceiptSchema.safeParse(receipt).success) probeReceiptsValid += 1;
  } else probeMismatches.push(`${entry.fingerprint}: 扫描失败 ${result.status}`);
  probeResults.push(entry);
}
record('the-defect-regressions-and-definitional-rules-hold',
  probeMismatches.length === 0,
  probeMismatches.length === 0
    ? `${probes.length} 条实体向量在引擎入口处表现符合设计（含 ${probes.filter((p) => p.kind === '缺陷回归').length} 条自检缺陷回归）`
    : probeMismatches.slice(0, 3).join('; '));
record('probe-receipts-satisfy-the-offline-contract', probeReceiptsValid === probes.length,
  `${probeReceiptsValid}/${probes.length} 份探针回执通过离线契约校验`);

const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T05.3',
  generatedAt: new Date().toISOString(),
  ruleSetVersion: liveVariants?.ruleSetVersion ?? null,
  policyVersion: report?.policyVersion ?? null,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    corpus: report?.corpusVersion ?? null,
    corpusPath: report?.corpusPath ?? null,
    documents: report?.totals?.documents ?? null,
    labelCount: report?.totals?.labelCount ?? null,
    findingCount: report?.totals?.findingCount ?? null,
    recallPermille: report?.totals?.recallPermille ?? null,
    precisionPermille: report?.totals?.precisionPermille ?? null,
    entityLabels,
    entityFindings,
    entityCategoryCount: ENTITIES.length,
    measuredCategoryCount: Object.keys(byCategory).length,
    demotedEntityCount: demotedEntities.length,
    probeCount: probes.length,
    probeMismatchCount: probeMismatches.length,
    byCategory,
  },
  probes: probeResults,
  sourceSha256,
  corpusSha256: { [corpusPath]: sha256(await readFile(join(root, corpusPath), 'utf8')) },
  checks,
  knownLimitations: [
    `规则集为 ${liveVariants?.ruleSetVersion ?? '未知'}、策略为 ${report?.policyVersion ?? '未知'}；本产物是 T05.3 的交付证据，引擎整体验收仍是 artifacts/T05.1/sensitive-engine-acceptance.json，T05.2 的移交账目仍是 artifacts/T05.2/。`,
    '六类实体是开放集合，没有校验位可判真伪：它们不能被降级为 -unverified，只能「具备类别要求的层次」或丢弃。账户需要前置标签。姓名也接受有上下文支持的叙事用名及姓加某的写法。',
    '姓名规则宁多脱一字也不切断真实姓名：称谓后的人名若直接跟动词而没有标点，可能多取一个字。多出的部分留待 P06 的发现清单让律师二次确认；收紧规则去赌会走向另一端，把以常用词开头的真姓名整条丢掉。',
    '企业、法院、地址依赖词表（组织形式后缀、法院后缀、行政区划层级与通名）。词表是穷举式白名单：表外的新组织形式、简称、境外法院或非行政区划地址不会被识别，属已知漏检方向。',
    '跨文件的代称与同一实体在不同文书间的指代归并属 T05.4；密钥、凭证类信息属 T05.5。本轮未接入 IPC 与渲染进程，律师端的选择、发现清单与二次确认属 P06。',
    '真实文书的误报率与召回率仍未测量：本产物的精确率与召回率只对合成语料 sensitive-corpus-v3 成立，空格／换行／OCR 混淆／繁简体／表格／图片文字与红队语料由 T05.6 覆盖。',
  ],
};
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T05.3 entity acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
