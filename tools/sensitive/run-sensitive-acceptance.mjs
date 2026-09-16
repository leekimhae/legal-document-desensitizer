// Sensitive-engine acceptance over the synthetic corpus.  Established by T05.1;
// re-run under `sensitive-rules-v3` after T05.3 added the six legal entities and
// under `sensitive-rules-v4` after T05.6 put the shape fold in front of the
// rules, because the evidence is bound to the engine sources.
//
// Every check is measured; `status` is aggregated from the checks and is never
// written by hand.  The artifact is bound to the SHA-256 of the engine sources
// and of the corpus, so a later source change makes the evidence visibly stale
// instead of quietly passing.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitiveCategoryCatalog, sensitivePolicyCodeSchema, sensitiveRuleVariants,
  sensitiveScanCodeSchema, sensitiveScanReceiptSchema, decideSensitivePolicy } from '../../desktop/shared/sensitive-contract.ts';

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
const artifactPath = join(root, 'artifacts/T05.1/sensitive-engine-acceptance.json');

// Line endings are normalised before hashing: a checkout with CRLF must produce
// the same binding hash as one with LF, so the evidence is about content.
const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const run = (args) => spawnSync(python, ['-B', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
// Local scratch inside the ignored runtime tree: the artifact carries measurements,
// not the per-document receipts that were needed to validate them.
const scratch = join(root, '.runtime/t05.3-corpus.json');

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  record(`unit-${suite.replace('.py', '')}`, result.status === 0 && /\bOK\b/.test(result.stderr),
    result.status === 0 ? `${suite} 通过` : `${suite} 退出码 ${result.status}：${(result.stderr ?? result.stdout ?? '').slice(0, 400)}`);
}

// JSON object key order is not part of any of these contracts (the Python side
// serialises sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));
const same = (left, right) => canonical(left) === canonical(right);

const catalog = run(['tools/sensitive/sensitive_harness.py', 'catalog']);
const pinned = JSON.parse(await readFile(join(root, 'contracts/sensitive/category-catalog-v1.json'), 'utf8'));
let liveCatalog = null;
try { liveCatalog = JSON.parse(catalog.stdout); } catch { liveCatalog = null; }
record('catalogue-three-way-agreement',
  catalog.status === 0 && liveCatalog !== null && same(liveCatalog.catalog, pinned)
  && same(sensitiveCategoryCatalog, pinned),
  'Python 目录、TypeScript 目录与 contracts/sensitive/category-catalog-v1.json 三方一致');
record('refusal-vocabulary-agrees',
  same([...(liveCatalog?.policyCodes ?? [])].sort(), [...sensitivePolicyCodeSchema.options].sort())
  && same([...(liveCatalog?.scanCodes ?? [])].sort(), [...sensitiveScanCodeSchema.options].sort()),
  '策略与扫描的拒绝码在两个语言间同名同集合（集合语义，不含顺序）');

// T05.2: the variant table is the third pinned cross-language contract.  A
// renderer that does not know a variant would show an unexplained category, and
// one that invents a variant would promise behaviour the engine lacks.
const pinnedVariants = JSON.parse(await readFile(join(root, 'contracts/sensitive/rule-variants-v1.json'), 'utf8'));
const variantsProbe = run(['tools/sensitive/sensitive_harness.py', 'variants']);
let liveVariants = null;
try { liveVariants = JSON.parse(variantsProbe.stdout); } catch { liveVariants = null; }
const sortVariants = (table) => [...(table?.variants ?? [])]
  .sort((left, right) => `${left.categoryId}:${left.variant}`.localeCompare(`${right.categoryId}:${right.variant}`));
record('rule-variant-table-three-way-agreement',
  variantsProbe.status === 0 && liveVariants !== null
  && same(sortVariants(liveVariants), sortVariants(pinnedVariants))
  && same(sortVariants(sensitiveRuleVariants), sortVariants(pinnedVariants))
  && same([...liveVariants.evidence].sort(), [...pinnedVariants.evidence].sort())
  && same([...liveVariants.contextStates].sort(), [...pinnedVariants.contextStates].sort()),
  'Python 变体表、TypeScript 变体表与 contracts/sensitive/rule-variants-v1.json 三方一致');

const corpus = JSON.parse(await readFile(join(root, corpusPath), 'utf8'));
const harness = run(['tools/sensitive/sensitive_harness.py', 'corpus']);
if (harness.status !== 0) record('harness-runs', false, (harness.stderr ?? '').slice(0, 400));
await mkdir(dirname(scratch), { recursive: true });
await writeFile(scratch, harness.stdout ?? '', 'utf8');
const report = harness.status === 0 ? JSON.parse(harness.stdout) : null;

// Independent recount in the offline contract: the harness must not report more
// labels or documents than the corpus file actually contains.
const corpusLabels = corpus.documents.reduce((sum, document) => sum + document.labels.length, 0);
const corpusMustMatch = corpus.documents.reduce((sum, document) => sum + document.mustMatch.length, 0);
record('totals-match-the-corpus-file',
  Boolean(report) && report.totals.documents === corpus.documents.length
  && report.totals.labelCount === corpusLabels && report.totals.mustMatchCount === corpusMustMatch,
  report ? `材料 ${report.totals.documents}/${corpus.documents.length}、标注 ${report.totals.labelCount}/${corpusLabels}、必须命中 ${report.totals.mustMatchCount}/${corpusMustMatch}` : '无报告');

for (const check of report?.checks ?? []) record(`corpus-${check.id}`, check.ok, check.detail);

let receiptsValid = 0;
const receiptErrors = [];
for (const document of report?.documents ?? []) {
  const parsed = sensitiveScanReceiptSchema.safeParse(document.receipt);
  if (parsed.success) receiptsValid += 1; else receiptErrors.push(`${document.id}: ${parsed.error.issues[0]?.message}`);
}
record('engine-receipts-satisfy-the-offline-contract',
  receiptsValid === (report?.documents.length ?? 0) && receiptsValid > 0,
  receiptsValid ? `${receiptsValid} 份真实回执通过离线契约校验` : `回执校验失败：${receiptErrors.slice(0, 3).join('; ')}`);

const refusalContract = JSON.parse(await readFile(join(root, 'contracts/sensitive/policy-refusals-v1.json'), 'utf8'));
let refusalsAgree = true;
for (const item of refusalContract.refused) {
  const decision = decideSensitivePolicy(item.input);
  if (decision.ok || decision.code !== item.code) refusalsAgree = false;
}
for (const item of refusalContract.accepted) {
  const decision = decideSensitivePolicy(item.input);
  if (!decision.ok || decision.enabled.join() !== item.enabled.join() || decision.disabled.join() !== item.disabled.join())
    refusalsAgree = false;
}
record('offline-policy-decisions-match-the-shared-cases', refusalsAgree,
  `${refusalContract.refused.length} 条拒绝用例与 ${refusalContract.accepted.length} 条接受用例一致`);

const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T05.1',
  generatedAt: new Date().toISOString(),
  ruleSetVersion: report?.ruleSetVersion ?? null,
  policyVersion: report?.policyVersion ?? null,
  productionReady: false,
  syntheticOnly: true,
  measurements: report ? { ...report.totals, corpus: report.corpusVersion } : null,
  corpusSha256: sha256(await readFile(join(root, corpusPath), 'utf8')),
  sourceSha256,
  checks,
  knownLimitations: [
    `本产物是 T05.1 验收台在规则集 ${report?.ruleSetVersion ?? '未知'}、策略 ${report?.policyVersion ?? '未知'} 下的实测；规则集在此后由 T05.3（六类法律实体）与 T05.6（形态折叠）扩充，T05.1 与 T05.2 交付当时的数字见操作日志与 git 历史。`,
    '残余误报 1 条：18 位内部编号的 MOD 31-2 校验位偶然成立（随机命中率约 1/31），规则层无法与统一社会信用代码区分；形状级误报已归零。',
    '上下文否决只作用于同一形态组内的未验证候选；已验证号码不会被邻近词组否决，代价是上一条残余误报无法用上下文消除。',
    'T05.3 已补齐姓名、企业、法院、案号、地址、账户六类法律实体。其中姓名与账户以「候选前标签」为定义性条件：没有标签即丢弃候选，因此这两类不存在被否决的候选，扫描器的 vetoed 计数对其恒为零（见 rules/name.py 与 rules/account.py 中 PATTERNS = () 的显式声明）。',
    '真实文档的误报率与召回率仍未测量：875‰→979‰ 只对合成语料成立，红队语料与真实文书由 T05.6 覆盖。',
    '本轮未接入 IPC/渲染进程；律师端选择、发现清单展示与二次确认属于 P06。',
  ],
};
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`Sensitive-engine acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
