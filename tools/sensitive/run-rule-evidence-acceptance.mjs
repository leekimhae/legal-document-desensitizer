// T05.2 acceptance: the check-character, date and context rules, and the
// false-positive reduction they were delivered for.
//
// Why this is a separate artifact from `artifacts/T05.1/`.  That one is the
// *engine* acceptance: it is re-run under each rule-set version because its
// evidence is bound to the engine sources.  This one answers a different and
// narrower question - did T05.2 do what T05.1 handed over? - and it reads the
// v1 corpus to do it.  The v1 corpus is never written to: it is the record of
// what was promised, and editing it would erase the baseline the improvement is
// measured against.
//
// It is, however, re-run under each rule-set version for the same reason the
// engine acceptance is: its probes go through the engine's real entry point and
// its sources are hashed, so a stale artifact has to be visible rather than
// quietly passing.  Its corpus-wide numbers are therefore the current ones,
// while the hand-over accounting always reads the v1 corpus.  All three corpora
// are hashed below, so a reader can tell which file each number came from.
//
// Two grading rules are inherited from T05.1:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The corpus-wide counts
//   are recomputed from the corpus files; only the check-character vectors are
//   written out here, and those are computed from the standards (ISO 7064
//   MOD 11-2, Luhn, GB 32100 MOD 31-2) exactly as the unit tests do.
//
// The artifact carries counts and fingerprints, never the synthetic strings.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitivePolicyCodeSchema, sensitiveRuleVariants,
  sensitiveScanCodeSchema, sensitiveScanReceiptSchema } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const handedOverCorpusPath = 'python-core/tests/fixtures/sensitive-corpus-v1.json';
// The corpus T05.2 was delivered on: its registered survivors are the record of
// what T05.2 left behind, so the hand-over accounting is read from here.
const deliveredCorpusPath = 'python-core/tests/fixtures/sensitive-corpus-v2.json';
// The corpus the harness currently measures.  The engine acceptance is re-run
// under each rule-set version, so the corpus-wide numbers below are the current
// ones rather than a frozen T05.2 figure - the limitations say so explicitly.
const currentCorpusPath = 'python-core/tests/fixtures/sensitive-corpus-v3.json';
// T05.1's delivered precision, recorded in `docs/verification/T05.1-敏感信息引擎验收.md`
// and in the artifact committed as b3135bf.  This acceptance exists to show the
// number moved, so the baseline it moved from has to be named somewhere.
const BASELINE_PRECISION_PERMILLE = 875;
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/context.py',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/rules/__init__.py',
  'python-core/desensitizer_core/sensitive/rules/_claim.py',
  'python-core/desensitizer_core/sensitive/rules/_checks.py',
  'python-core/desensitizer_core/sensitive/rules/_evidence.py',
  ...['id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email']
    .map((name) => `python-core/desensitizer_core/sensitive/rules/${name}.py`),
];
const unitSuites = ['test_sensitive_checks.py', 'test_sensitive_context.py'];
const artifactPath = join(root, 'artifacts/T05.2/sensitive-rule-evidence-acceptance.json');

// Line endings are normalised before hashing, as everywhere else in this repo:
// a CRLF checkout must bind to the same content as an LF one.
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

// The variant table is the third pinned cross-language contract, and T05.2 is
// what introduced it: the receipt can now name an `-unverified` variant, so the
// renderer has to be able to name it too.
const pinnedVariants = JSON.parse(await readFile(join(root, 'contracts/sensitive/rule-variants-v1.json'), 'utf8'));
const variantsProbe = run(['tools/sensitive/sensitive_harness.py', 'variants']);
// JSON object key order is not part of this contract: the Python side
// serialises sorted and the pinned file follows the TypeScript literal.  The
// variant *list* is sorted by name so a reordered literal is not a failure
// either; what must agree is the content.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));
const tableOf = (table) => (table === null ? null : { ...table,
  variants: [...table.variants].sort((left, right) => `${left.categoryId}:${left.variant}`.localeCompare(`${right.categoryId}:${right.variant}`)) });
let liveVariants = null;
try { liveVariants = JSON.parse(variantsProbe.stdout); } catch { liveVariants = null; }
record('rule-variant-table-three-way-agreement',
  variantsProbe.status === 0 && liveVariants !== null
  && canonical(tableOf(liveVariants)) === canonical(tableOf(pinnedVariants))
  && canonical(tableOf(sensitiveRuleVariants)) === canonical(tableOf(pinnedVariants)),
  'Python 变体表、TypeScript 变体表与 contracts/sensitive/rule-variants-v1.json 三方一致');

// Vectors the corpus does not carry, driven through the engine's real entry
// point.  `expect` names the one finding that must be present, or `null` when
// the run must not be reported; `absentCategory` narrows that to one category,
// because a definitional failure in one rule says nothing about another rule
// that may legitimately claim the same run.
const probes = [
  { text: '身份证号 110101198503050039',
    expect: { categoryId: 'id_card', variant: 'id18', checksum: 'valid', date: 'valid', context: 'confirmed', verified: true } },
  { text: '另一处 110101198503050040',
    expect: { categoryId: 'id_card', variant: 'id18-unverified', checksum: 'failed', date: 'valid', context: 'none', verified: false } },
  // A birth date that is not a date, and a province that is not one: the ID
  // candidate is not demoted, it is not an ID number at all.
  { text: '110101198502300039', expect: null, absentCategory: 'id_card' },
  { text: '000101198503050039', expect: null, absentCategory: 'id_card' },
  { text: '卡号 6222 0202 0000 1234 562',
    expect: { categoryId: 'bank_card', variant: 'grouped', checksum: 'valid', context: 'confirmed', verified: true } },
  { text: '卡号 6222 0202 0000 1234 567',
    expect: { categoryId: 'bank_card', variant: 'grouped-unverified', checksum: 'failed', context: 'confirmed', verified: false } },
  { text: '卡号 6222020200001235',
    expect: { categoryId: 'bank_card', variant: 'plain', checksum: 'valid', context: 'confirmed', verified: true } },
  // A bare digit run has nothing but Luhn, so this one is dropped - and that is
  // what removes the seventeen-digit false positive T05.1 registered.
  { text: '卡号 6222020200001234', expect: null },
  { text: '总机 010-1234567', expect: null },
  { text: '总机 01012345678',
    expect: { categoryId: 'phone', variant: 'landline', plan: 'valid', context: 'none', verified: true } },
  // Context is weaker than a check character: the label is a record descriptor,
  // but this number verified itself, so it is reported with `context: none`.
  { text: '编号 110101198503050039',
    expect: { categoryId: 'id_card', variant: 'id18', checksum: 'valid', context: 'none', verified: true } },
  // The same descriptor, on a candidate that could not verify itself, does
  // suppress it - the veto path.
  { text: '档案编号 110101198503050030', expect: null },
];

const probeResults = [];
const probeMismatches = [];
let probeReceiptsValid = 0;
for (const probe of probes) {
  const result = run(['tools/sensitive/sensitive_harness.py', 'scan'], probe.text);
  let receipt = null;
  try { receipt = JSON.parse(result.stdout); } catch { receipt = null; }
  const entry = { fingerprint: fingerprint(probe.text), findings: receipt?.findings?.length ?? null, ok: false };
  if (result.status === 0 && receipt !== null) {
    const expected = probe.expect;
    const found = expected === null
      ? (probe.absentCategory
        ? receipt.findings.filter((finding) => finding.categoryId === probe.absentCategory)
        : receipt.findings)
      : receipt.findings.filter((finding) => finding.categoryId === expected.categoryId);
    const matches = expected === null
      ? found.length === 0
      : found.length === 1 && Object.entries(expected).every(([key, value]) => (key === 'categoryId' || key === 'variant'
        ? found[0][key] === value : found[0].evidence[key] === value || found[0][key] === value));
    entry.ok = matches;
    if (!matches) probeMismatches.push(`${entry.fingerprint}: ${JSON.stringify(found.map((finding) => [finding.categoryId, finding.variant, finding.evidence]))}`);
    if (sensitiveScanReceiptSchema.safeParse(receipt).success) probeReceiptsValid += 1;
  } else probeMismatches.push(`${entry.fingerprint}: 扫描失败 ${result.status}`);
  probeResults.push(entry);
}
record('engine-reports-the-evidence-it-checked', probeMismatches.length === 0,
  probeMismatches.length === 0
    ? `${probes.length} 条校验位／日期／号段／上下文向量在引擎入口处表现符合标准`
    : probeMismatches.slice(0, 3).join('; '));
// The downstream contract is exercised on this second vector set as well, so
// "the receipt satisfies the offline schema" is not a fact about one corpus.
record('probe-receipts-satisfy-the-offline-contract', probeReceiptsValid === probes.length,
  `${probeReceiptsValid}/${probes.length} 份探针回执通过离线契约校验`);

// What T05.1 handed over.  T05.1 registered two false positives whose `owner`
// field literally said `T05.2`; this measures where each of them went.  The
// survivors are read from the corpus T05.2 was delivered on, not from the
// current one: the question here is what T05.2 left behind.
const handedOverCorpus = JSON.parse(await readFile(join(root, handedOverCorpusPath), 'utf8'));
const deliveredCorpus = JSON.parse(await readFile(join(root, deliveredCorpusPath), 'utf8'));
const handedOver = handedOverCorpus.documents.flatMap((document) => document.knownFalsePositive ?? [])
  .filter((entry) => entry.owner === 'T05.2');
const outcomes = [];
for (const entry of handedOver) {
  const result = run(['tools/sensitive/sensitive_harness.py', 'scan'], entry.text);
  let receipt = null;
  try { receipt = JSON.parse(result.stdout); } catch { receipt = null; }
  const now = receipt?.findings?.[0] ?? null;
  const outcome = receipt === null ? 'unmeasured' : (now === null ? 'eliminated'
    : (now.categoryId === entry.categoryId ? 'unresolved' : 'reclassified'));
  outcomes.push({ fingerprint: fingerprint(entry.text), was: entry.categoryId,
    now: now ? now.categoryId : null, nowVerified: now ? now.verified : null, outcome,
    reason: entry.note });
}
const eliminated = outcomes.filter((entry) => entry.outcome === 'eliminated').length;
const reclassified = outcomes.filter((entry) => entry.outcome === 'reclassified').length;
const unresolved = outcomes.filter((entry) => entry.outcome !== 'eliminated' && entry.outcome !== 'reclassified').length;
record('t05.2-handed-over-false-positives-are-resolved',
  handedOver.length > 0 && unresolved === 0 && eliminated >= 1,
  `T05.1 移交 ${handedOver.length} 条：消除 ${eliminated} 条、改判到别的类别 ${reclassified} 条、未处理 ${unresolved} 条`);
// A surviving false positive is allowed - a coincidentally valid check
// character cannot be argued away - but it must be itemised with its cause
// rather than absorbed into a rounded precision figure.  The count is tied to
// the hand-over measurement: every handed-over item that was not eliminated is
// still a false positive, and the corpus must register exactly that many.
const survivors = deliveredCorpus.documents.flatMap((document) => document.knownFalsePositive ?? []);
record('every-surviving-false-positive-is-itemised-with-a-cause',
  survivors.length === reclassified + unresolved
  && survivors.every((entry) => typeof entry.note === 'string' && entry.note.trim().length >= 20 && entry.owner),
  survivors.length ? `${survivors.length} 条残余误报均逐条写明成因与归属，且与移交结果一致` : '无残余误报');

// The corpus-wide numbers, recomputed from the corpus file rather than repeated.
// The harness measures the corpus that is current for this rule set; the file it
// read is echoed in the report and hashed below, so the numbers are traceable.
const corpusProbe = run(['tools/sensitive/sensitive_harness.py', 'corpus']);
let report = null;
try { report = JSON.parse(corpusProbe.stdout); } catch { report = null; }
const totals = report?.totals ?? null;
record('precision-improves-on-the-t05.1-baseline',
  corpusProbe.status === 0 && totals !== null && totals.precisionPermille > BASELINE_PRECISION_PERMILLE
  && totals.shapeOnlyFalsePositiveCount === 0,
  totals ? `精确率 ${totals.precisionPermille}‰（T05.1 基线 ${BASELINE_PRECISION_PERMILLE}‰），形状级误报 ${totals.shapeOnlyFalsePositiveCount} 条`
    : '无报告');
// The demotion path has to be *walked*, not merely implemented: a corpus in
// which nothing was ever demoted would not cover the branch that replaces
// "delete a mistyped digit" with "report it as doubtful".
record('the-demotion-path-is-exercised',
  totals !== null && totals.unverifiedCount > 0
  && totals.verifiedCount + totals.unverifiedCount === totals.findingCount,
  totals ? `已核实 ${totals.verifiedCount} 条、降级 ${totals.unverifiedCount} 条` : '无报告');
record('surviving-false-positives-are-integrity-only',
  totals !== null && totals.integrityOnlyFalsePositiveCount === totals.knownFalsePositiveCount
  && totals.integrityOnlyFalsePositiveCount + totals.shapeOnlyFalsePositiveCount === totals.knownFalsePositiveCount,
  totals ? `残余 ${totals.knownFalsePositiveCount} 条全部来自校验位的偶然成立` : '无报告');
// The refusal vocabulary is part of the contract this artifact names, so a
// renamed code would surface here rather than in the workbench.
const catalogProbe = run(['tools/sensitive/sensitive_harness.py', 'catalog']);
let catalog = null;
try { catalog = JSON.parse(catalogProbe.stdout); } catch { catalog = null; }
record('refusal-vocabulary-still-agrees',
  catalogProbe.status === 0 && catalog !== null
  && JSON.stringify([...catalog.policyCodes].sort()) === JSON.stringify([...sensitivePolicyCodeSchema.options].sort())
  && JSON.stringify([...catalog.scanCodes].sort()) === JSON.stringify([...sensitiveScanCodeSchema.options].sort()),
  '策略与扫描的拒绝码在两个语言间同名同集合');

const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T05.2',
  generatedAt: new Date().toISOString(),
  ruleSetVersion: liveVariants?.ruleSetVersion ?? null,
  policyVersion: report?.policyVersion ?? null,
  productionReady: false,
  syntheticOnly: true,
  baseline: {
    precisionPermille: BASELINE_PRECISION_PERMILLE,
    source: 'T05.1 交付时的实测值，见 docs/verification/T05.1-敏感信息引擎验收.md 与提交 b3135bf',
  },
  measurements: {
    corpus: report?.corpusVersion ?? null,
    corpusPath: report?.corpusPath ?? null,
    documents: totals?.documents ?? null,
    precisionPermille: totals?.precisionPermille ?? null,
    recallPermille: totals?.recallPermille ?? null,
    findingCount: totals?.findingCount ?? null,
    verifiedCount: totals?.verifiedCount ?? null,
    unverifiedCount: totals?.unverifiedCount ?? null,
    shapeOnlyFalsePositiveCount: totals?.shapeOnlyFalsePositiveCount ?? null,
    integrityOnlyFalsePositiveCount: totals?.integrityOnlyFalsePositiveCount ?? null,
    handedOverCount: handedOver.length,
    eliminatedCount: eliminated,
    reclassifiedCount: reclassified,
    unresolvedCount: unresolved,
    probeCount: probes.length,
    probeMismatchCount: probeMismatches.length,
  },
  handedOver: outcomes,
  probes: probeResults,
  sourceSha256,
  corpusSha256: {
    [handedOverCorpusPath]: sha256(await readFile(join(root, handedOverCorpusPath), 'utf8')),
    [deliveredCorpusPath]: sha256(await readFile(join(root, deliveredCorpusPath), 'utf8')),
    [currentCorpusPath]: sha256(await readFile(join(root, currentCorpusPath), 'utf8')),
  },
  checks,
  knownLimitations: [
    '本产物是 T05.2 的交付证据：它回答的是「T05.1 移交的误报去了哪里、校验位／日期／上下文向量在引擎入口处是否按标准表现」。移交账目读 sensitive-corpus-v1，残余误报登记读 T05.2 交付时的 sensitive-corpus-v2，语料级数字（精确率／召回率／降级条数）则来自当前规则集下的 sensitive-corpus-v3——三份语料的哈希都在 corpusSha256 里，读者据此可判断每个数字的来源；引擎整体验收仍是 artifacts/T05.1/sensitive-engine-acceptance.json。',
    '残余误报仍为 1 条：18 位内部编号的 MOD 31-2 校验位偶然成立（随机命中率约 1/31），规则层无法与统一社会信用代码区分。T05.1 移交的 17 位纯数字串已被 Luhn 门禁消除。',
    '上下文否决只作用于同一形态组内的未验证候选；已验证号码不会被邻近词组否决。代价正是上一条残余误报无法用上下文消除——若允许词组否决已验证号码，一个词就足以抑制一条真实身份信息。',
    '精确率与召回率只对合成语料成立；真实文书、空格／换行／OCR 混淆／繁简体／表格／图片文字与嵌套实体由 T05.6 覆盖。',
    '本产物不测量六类实体的识别质量：姓名、企业、法院、案号、地址、账户已由 T05.3 实现并成为合法选择，其召回率、精确率与统一 Finding 模型由 artifacts/T05.3/ 单独测量。这里的语料级数字会随规则集升高，正是因为同一份验收台在更完整的规则集下重跑。',
    '本轮未接入 IPC 与渲染进程，律师端的选择、发现清单与二次确认属 P06。',
  ],
};
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T05.2 rule-evidence acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
