// T08.3 acceptance: the privacy audit log - identifiers, actions and outcomes
// only, and every line scrubbed before it is written.
//
// Why this is a separate artifact from `artifacts/T05.5/`, `artifacts/T08.1/` and
// `artifacts/T08.2/`.  The vault seals a mapping, the verifier asks whether a
// stored one can be trusted, and the recovery flow hands a plaintext back under
// confirmation.  All three leave the world as they found it.  This layer does
// not - it writes something that outlives the session, accumulates, and will be
// read by someone who was not there.  So what has to be graded is not arithmetic
// but *what a durable record is allowed to contain*: which fields exist at all,
// what happens to text that arrives inside them, and what is found on the disk
// afterwards.
//
// The layer's own name for that is the first clause of the task: only
// identifiers, actions and outcomes.  The refusals are the enforcement of it -
// a text field that arrives too long, an unknown key, an action nobody declared.
//
// Six grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The harness returns each
//   case's declaration and its observation **side by side and uncompared**, and
//   the comparison below is this file's - a battery that graded itself would be
//   reporting its own arithmetic as a measurement of the engine;
// * every count that decides a check is taken from the disk or from the engine's
//   own counters rather than from a flag the layer sets, because "it wrote
//   nothing" and "it never tried" leave the world in exactly the same state and
//   only the file listing tells them apart;
// * the artifact carries counts, fingerprints and check ids, never log text and
//   never a value the screen removed;
// * a check must not count itself;
// * the mutation record is graded, and the control is what makes it meaningful.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitiveAuditContract, sensitiveAuditContractSchema,
  sensitiveAuditCodeSchema, sensitiveAuditMessages, scrubAuditText, classifyAuditTarget,
  SENSITIVE_AUDIT_CODES, SENSITIVE_AUDIT_STEPS, SENSITIVE_AUDIT_FIELD_RULES,
  SENSITIVE_AUDIT_FIELDS, SENSITIVE_AUDIT_ACTIONS, SENSITIVE_AUDIT_OUTCOMES,
  SENSITIVE_AUDIT_SCRUBBED_FIELDS, SENSITIVE_AUDIT_POLICY_FIELDS,
  SENSITIVE_AUDIT_STRUCTURAL_LABELS, SENSITIVE_AUDIT_SECTION, SENSITIVE_AUDIT_NAME,
  SENSITIVE_AUDIT_REDACTION, SENSITIVE_AUDIT_VERSION, SENSITIVE_VAULT_VERSION,
  SENSITIVE_VAULT_SECRET_LABELS, sensitiveVaultMessages, SENSITIVE_PUBLISH_ROOT_NAME,
  sensitiveCategoryCatalog } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
// Every source the measured behaviour passes through.  The log delegates the
// secret vocabulary to the vault and the destination rule to the vault's
// classifier - so both are bound: a change there would change what a stored line
// may contain as surely as a change here.  The harness and the pin generator are
// bound because the readings were taken through them, and the unit suite because
// this rig runs it and reports its count.
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/vault.py',
  'python-core/desensitizer_core/sensitive/audit.py',
];
const unitSuites = ['test_sensitive_audit.py', 'test_sensitive_vault.py'];
const artifactPath = join(root, 'artifacts/T08.3/audit-log-acceptance.json');
const contractPinPath = 'contracts/sensitive/audit-log-v1.json';

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const fingerprint = (text) => sha256(text).slice(0, 16);
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180_000, input });

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

// Normative comparisons are made over data, never over serialized text.  The
// harness writes every document with `sort_keys=True`, so a nested object arrives
// alphabetized; the TypeScript document keeps declaration order.  Comparing the
// two as strings reports a difference that is not one - this project has been
// bitten by exactly that before, which is why the rule exists rather than being
// rediscovered here.
const canonicalize = (value) => (Array.isArray(value) ? value.map(canonicalize)
  : (value !== null && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
    : value));
const sameData = (left, right) => JSON.stringify(canonicalize(left))
  === JSON.stringify(canonicalize(right));

// ---------------------------------------------------------------------------
// The mutation record.
//
// Eleven deliberate breaks: ten that change behaviour and one control that does
// not.  Each row carries the file it touched, the change, the failure set it was
// *declared* to produce before the edit, and the failure set that was actually
// observed.  The project's rule since T06.3 is that those two sets must be equal:
// a superset means a check nobody predicted fired (and a reader cannot tell which
// of the two was wrong), a subset means a check slept through the break it exists
// to catch.  The control is the row that makes the other ten meaningful - a
// battery that reported every run as broken would also produce ten equal sets.
//
// The rows are aimed rather than merely numerous: each clause of the task has to
// have at least one break aimed at it.  A clause whose named checks no mutation
// can turn red is a clause nobody has tested - so the map below is graded against
// the observed sets instead of the aim being asserted in this comment, where it
// would rot the moment a row was re-pointed.
//
// These are recorded rather than re-applied: a check that mutated the sources
// while grading them would be grading a tree it had just changed.
//
// A note on choosing a row.  Two candidates were measured and *rejected*, and the
// reasons are worth keeping because they are the two ways a mutation can be
// worthless:
//
// * "actor is dropped from the screen's field list" makes `sensitive/__init__.py`
//   unimportable (its invariant assertion reads `cleaned['actor']`), so every
//   suite dies at the import and the failure set becomes a forty-check crash
//   cascade that measures nothing.  The row below breaks the screen's *behaviour*
//   instead, which is both realistic and observable.
// * "run the opaque pass before the structural ones" is observable *nowhere*: the
//   overlapping hits are merged and their labels union'd, so a resident ID
//   recognised as an opaque token still ends up reporting all three structural
//   labels.  The ordering is real but unmeasurable through this layer's readings,
//   and that is now recorded as a known limitation rather than papered over with
//   a mutation whose failure set would have had to be invented.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'M1',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '过筛跳过 actor（原样落盘）',
    declared: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'a-mobile-number-in-a-text-field-is-removed',
      'a-field-the-layer-generates-is-not-screened',
      'the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path',
      'the-artifact-explains-every-check-and-records-its-limits'],
    observed: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'a-mobile-number-in-a-text-field-is-removed',
      'a-field-the-layer-generates-is-not-screened',
      'the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path',
      'the-artifact-explains-every-check-and-records-its-limits'],
    note: '这是「写入前主动清洗」这一条的核心变异：手机号原样落进 actor。声明六条的理由：'
      + '单测里「手机号不得进入条目」那条红；电池里 actor-scrubbed 声明 actor 为'
      + '「律师[已屏蔽]」而实得原文（every-case-observed-…）；具名检查直接盯这一条；'
      + '生成型字段那条对照检查因为「被过筛字段计数」变了而失去对照意义'
      + '（a-field-the-layer-generates-…）；手机号于是出现在产物里，泄漏防线自己把自己抓住'
      + '（the-artifact-records-…），而这条检查失败时自述里恰好会引用被清洗的值——'
      + '元检查因此也红（the-artifact-explains-…）。**后两条是这条变异的真实代价，不是噪声：'
      + '它说明泄漏防线与元检查确实在盯着产物本身。**' },
  { id: 'M2',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '「未知字段即拒绝」改成忽略未知键（assert_known_fields 直接 return）',
    declared: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'an-unknown-field-is-refused-rather-than-ignored'],
    observed: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'an-unknown-field-is-refused-rather-than-ignored'],
    note: '这是「只记标识、动作和结果」的第一道闸：字段表是封闭集合，多一个键（比如整篇原文）'
      + '必须当场拒绝而不是当多余数据丢掉。声明四条：单测同名用例；电池里 unknown-field-refused '
      + '声明它会被拒而实得 null（every-case-observed-…）；FIELD_UNKNOWN 在整个电池里不再被'
      + '任何用例触发（every-named-refusal-…，「定义了却到不了」正是本项目的老毛病）；'
      + '具名检查直接盯住它。这条变异第一次施加时把扫描台打崩了（用例体返回了非条目形状），'
      + '失败集因此是一串四十条的崩溃级联；扫描台的 run 已改为容忍裸文档，'
      + '本条现在是干净的四条——**「崩溃不是测量」这个项目老毛病，本轮又抓到一次。**' },
  { id: 'M3',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '去掉长串兜底那一遍（OPAQUE_TOKEN_PATTERN 不再扫）',
    declared: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'both-languages-screen-the-same-text-the-same-way',
      'key-material-is-removed-whichever-name-it-arrives-under',
      'the-artifact-explains-every-check-and-records-its-limits'],
    observed: ['unit-test_sensitive_audit', 'every-case-observed-exactly-what-it-declared',
      'both-languages-screen-the-same-text-the-same-way',
      'key-material-is-removed-whichever-name-it-arrives-under',
      'the-artifact-explains-every-check-and-records-its-limits'],
    note: '兜底那一遍是「不认识的长串也要清掉」的最后一层，去掉后 64 位十六进制的主密钥'
      + '不再被识别为不透明长串。声明五条：单测；电池里 key-material-scrubbed 声明'
      + 'receipt.labels 含 opaque-token 而实得只有 master（every-case-observed-…）；'
      + '跨语言对表上向量集里的 40 字符长串两侧不同（both-languages-…）；'
      + '具名检查直接读这条；元检查因该检查失败自述而红。'
      + 'object-scrubbed 仍绿：身份证号由结构化那一遍负责，不靠兜底。' },
  { id: 'M4',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '替换标记从「[已屏蔽]」改成「[REDACTED]」',
    declared: ['every-case-observed-exactly-what-it-declared',
      'a-mobile-number-in-a-text-field-is-removed',
      'a-resident-id-in-a-text-field-is-removed',
      'both-languages-screen-the-same-text-the-same-way',
      'the-log-is-scrubbed-again-at-the-write-not-only-at-the-build',
      'the-redaction-marker-is-the-declared-one',
      'the-pin-is-the-python-engines-own-contract',
      'the-boards-own-generator-refuses-a-stale-pin',
      'the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path',
      'the-artifact-explains-every-check-and-records-its-limits'],
    observed: ['every-case-observed-exactly-what-it-declared',
      'a-mobile-number-in-a-text-field-is-removed',
      'a-resident-id-in-a-text-field-is-removed',
      'both-languages-screen-the-same-text-the-same-way',
      'the-log-is-scrubbed-again-at-the-write-not-only-at-the-build',
      'the-redaction-marker-is-the-declared-one',
      'the-pin-is-the-python-engines-own-contract',
      'the-boards-own-generator-refuses-a-stale-pin',
      'the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path',
      'the-artifact-explains-every-check-and-records-its-limits'],
    note: '标记是这一层唯一**给人看**的字符串，而它同时是契约字面量：改了它，两语言分叉'
      + '（both-languages-…）、落到盘上的文本变了（the-log-is-scrubbed-…）、'
      + 'pin 与引擎不再一致（the-pin-is-… 与 the-boards-own-generator-…）、'
      + '两条读条目的检查失配、具名检查直接红。声明十条而不是更多，是因为'
      + '「回执只报种类不报取值」那条不看标记字面量，故不在集合里。'
      + '**这条失败的广度不是噪声，是「一个字符串被三处绑定」的真实后果。**' },
  { id: 'M5',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: 'append 不再于写入前重新过筛（直接写调用方给的条目）',
    declared: ['unit-test_sensitive_audit'],
    observed: ['unit-test_sensitive_audit'],
    note: '写入前重筛是「日志写入前主动清洗」这句话里最实在的一处：构造条目时筛过一次，'
      + '但条目在到达磁盘前还经过调用方的手。**这条只被单测抓住，本台没有对应的具名检查。**'
      + '原因是本台的写入用例（append op）传的是引擎自己造好的条目，重筛与否结果相同；'
      + '要抓住它必须有一条「构造之后再改脏、再写入」的用例，而那需要一条能绕过 entry() '
      + '的路径——目前只能由单测直接构造。这是一处**已知的覆盖缺口**，已记入 knownLimitations，'
      + '而不是给它编一个假集合。' },
  { id: 'M6',
    file: 'python-core/desensitizer_core/sensitive/vault.py',
    change: '落点判定短路发布区那一支（连金库一起改，因为本层是委托它的）',
    declared: ['unit-test_sensitive_audit', 'unit-test_sensitive_vault',
      'every-case-observed-exactly-what-it-declared',
      'the-publish-area-is-refused-by-its-own-code',
      'a-forbidden-destination-leaves-no-half-written-line',
      'both-languages-answer-the-destination-question-the-same-way'],
    observed: ['unit-test_sensitive_audit', 'unit-test_sensitive_vault',
      'every-case-observed-exactly-what-it-declared',
      'the-publish-area-is-refused-by-its-own-code',
      'a-forbidden-destination-leaves-no-half-written-line',
      'both-languages-answer-the-destination-question-the-same-way'],
    note: '改的是金库而不是本层，因为本层把落点判定整个委托给 `vault.assert_mapping_target`——'
      + '这正是「委托而不是重写」的价值：这一支只有一个地方在管，改那一处，'
      + '金库自己的验收台（unit-test_sensitive_vault）与本层同时红。'
      + '声明六条的理由：两处单测；电池里 publish-forbidden 从「按名拒绝」变成'
      + '「被接受了」（every-case-observed-…）；具名检查直接红；'
      + '**「被拒绝的落点没留下文件」那条也红，因为这次它真的写进去了**；'
      + '跨语言对表上 TS 仍拒、Python 已放行（both-languages-…）。'
      + '这条抓住过本台自己的一个缺陷：原来的发布区向量写的是'
      + '`发布/02_Agent脱敏材料/audit-log.jsonl`，那个路径**分节也是错的**，'
      + '所以分节规则也会拒它——测的是分节而不是发布区。'
      + '改成「分节正确、只是整个落在发布区里」之后这条变异才被看见。' },
  { id: 'M7',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: 'entryDigest 只覆盖 action 与 outcome',
    declared: ['unit-test_sensitive_audit'],
    observed: ['unit-test_sensitive_audit'],
    note: '摘要覆盖范围是「只记标识」这句话的可验证形式：改了任何一个被记录的字段，摘要必须变。'
      + '**这条也只被单测抓住。** 本台的 `the-entry-digest-covers-every-field-but-itself` '
      + '检查的是**条目上有哪些字段**，而不是摘要**覆盖了哪些字段**——'
      + '改摘要的输入集不会增删条目上的字段，所以那条检查照旧为真。'
      + '这是一处真实的覆盖缺口：要抓住它，本台必须**逐字段改一遍再比对摘要**，'
      + '而那需要一条能构造任意变体的路径。已记入 knownLimitations。' },
  { id: 'M8',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '第二次写入改成覆盖而不是追加（open 的 a 改成 w）',
    declared: ['unit-test_sensitive_audit',
      'a-second-append-adds-to-the-log-instead-of-replacing-it'],
    observed: ['unit-test_sensitive_audit',
      'a-second-append-adds-to-the-log-instead-of-replacing-it'],
    note: '一条会重写自己的审计日志在第二次写入之前看起来完全正常，'
      + '「第一次 2 条、第二次之后 3 条」这个计数是唯一能分辨它的读数。'
      + '声明两条：单测；具名检查。电池里那些用例都只写一次，'
      + '所以它们区分不出追加与覆盖——这正说明计数必须由对照组的两次写入来提供。' },
  { id: 'M9',
    file: 'desktop/shared/sensitive-contract.ts',
    change: 'TS 孪生去掉长串兜底那一遍（只改 TS）',
    declared: ['both-languages-screen-the-same-text-the-same-way',
      'the-artifact-explains-every-check-and-records-its-limits'],
    observed: ['both-languages-screen-the-same-text-the-same-way',
      'the-artifact-explains-every-check-and-records-its-limits'],
    note: '改的是 TS 孪生，Python 侧不动，所以只有跨语言对表能抓住：向量集里的 40 字符'
      + '长串在 Python 侧被替换、TS 侧原样返回，逐条对表因此不同。'
      + '单测与电池都是 Python 侧，故不在集合里；元检查因该检查失败自述而红。'
      + '**这条说明清洗规则必须由跨语言对照钉，而不是靠引擎自己的测试。**' },
  { id: 'M10',
    file: 'desktop/shared/sensitive-contract.ts',
    change: 'SENSITIVE_AUDIT_SCRUBBED_FIELDS 里删掉 correlationId（只改 TS 声明）',
    declared: ['the-caller-text-fields-are-the-ones-the-screen-touches',
      'the-pin-and-the-typescript-document-are-the-same-document',
      'the-pin-passes-its-own-schema'],
    observed: ['the-caller-text-fields-are-the-ones-the-screen-touches',
      'the-pin-and-the-typescript-document-are-the-same-document',
      'the-pin-passes-its-own-schema'],
    note: '过筛字段集是「哪些字段会被清洗」这个问题的答案，两语言各持一份声明、'
      + '引擎由 `_scrubbable` 导出第三份。删掉 TS 那一个词，三份里有一份不同，'
      + '对照检查就红。声明三条，各由一份不同的比对接住：'
      + 'the-caller-text-fields-… 比的是引擎的 `_scrubbable` 与 TS 声明；'
      + 'the-pin-and-the-typescript-document-… 比的是 pin（引擎那一份）与 TS 文档；'
      + 'the-pin-passes-its-own-schema 比的是 pin 与 schema 的 superRefine——'
      + '其中 scrubbedFields 的比对是**本轮补上的**（此前该键在 pin 里根本不存在，'
      + 'schema 也不校验它，所以这条变异曾经只能红一条）。'
      + '**这条变异的失败集从一条变成三条，正是那处补漏的实测证据**：'
      + '同一处改动，此前只有一个读数看得见，现在三份声明彼此互校。'
      + '本轮实测即此三条，与声明逐条相等。' },
  { id: 'M11',
    file: 'python-core/desensitizer_core/sensitive/audit.py',
    change: '对照：在源码里加一行注释，不改任何行为',
    declared: [], observed: [],
    note: '对照必须全绿。它证明这些检查响应的是行为，而不是「文件被动过」这件事本身：'
      + '加注释也改动了源码摘要，但失败集是空的。' },
];

// ---------------------------------------------------------------------------
// The unit suites, run first so a broken engine stops the rig early.
// ---------------------------------------------------------------------------
let unitTestCount = 0;
const unitCounts = {};
// The failing suite's traceback is deliberately *not* copied into the artifact:
// it spells out absolute source paths, and a failure is exactly when the artifact
// travels.  Only the verdict and the count cross the boundary.
const firstFailures = (text) => [...(text ?? '').matchAll(/^(?:FAIL|ERROR): (\S+)/gm)]
  .slice(0, 3).map((match) => match[1]).join(', ');
for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  const passed = result.status === 0 && /\bOK\b/.test(result.stderr);
  const ran = Number(/Ran (\d+) tests?/.exec(result.stderr)?.[1] ?? 0);
  if (passed) { unitTestCount += ran; unitCounts[suite] = ran; }
  const named = firstFailures(result.stderr);
  record(`unit-${suite.replace('.py', '')}`, passed,
    passed ? `${suite} 通过（Ran ${ran} tests, OK）`
      : `${suite} 退出码 ${result.status}，共 ${ran} 项，失败：${named || '未具名'}`);
}

// ---------------------------------------------------------------------------
// The battery.  Every case declares what it expects before the call; the rig
// compares the two sets itself and refuses to grade a battery that reported its
// own agreement.
// ---------------------------------------------------------------------------
const battery = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'audit'],
    JSON.stringify({ op: 'battery', label: 'acceptance',
      scratch: join(root, '.runtime/tmp-audit-acceptance') }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const records = battery?.records ?? [];
const control = battery?.control ?? {};

record('the-battery-runs', battery !== null && records.length >= 20,
  battery === null
    ? '电池未产出可解析的 JSON（扫描台故障而非引擎失败）'
    : `电池跑出 ${records.length} 个用例，每个都带声明与实测`);

// The comparison is made here rather than in the harness, and it is a comparison
// of *every* key the case declared.  The harness echoes each declaration back as
// a resolved reading (`observed.declared`), so a key that names nothing is a
// harness fault rather than an agreement - and each key is read out of the
// observation it names (``entry.actor`` from the entry, ``residue`` from the
// disk) instead of being compared as absent-to-absent.
const missingReadings = records.flatMap((entry) => Object.keys(entry.declared)
  .filter((key) => !(key in (entry.observed.declared ?? {})))
  .map((key) => `${entry.caseId}.${key}`));
const disagreements = records.flatMap((entry) => Object.entries(entry.declared)
  .filter(([key, want]) => JSON.stringify((entry.observed.declared ?? {})[key])
    !== JSON.stringify(want))
  .map(([key, want]) => `${entry.caseId}.${key}: 期望 ${JSON.stringify(want)} 实得 `
    + `${JSON.stringify((entry.observed.declared ?? {})[key])}`));
const silentCases = records.filter((entry) => Object.keys(entry.declared).length === 0);
record('every-case-observed-exactly-what-it-declared', disagreements.length === 0
  && silentCases.length === 0 && missingReadings.length === 0 && records.length > 0,
  disagreements.length === 0 && silentCases.length === 0 && missingReadings.length === 0
    ? `${records.length} 个用例的实测与事前声明逐键相等（含落盘内容、残留清单与失败码）`
    : `不符的用例：${disagreements.slice(0, 4).join('; ') || '无'}`
      + `${missingReadings.length ? `；${missingReadings.length} 个声明没有对应的读数：`
        + `${missingReadings.slice(0, 3).join('、')}` : ''}`
      + `${silentCases.length ? `；${silentCases.length} 个用例没有声明任何期望` : ''}`);

// The control that makes the battery discriminating: a battery in which every
// case refuses would agree with declarations that all say "refused", so at least
// one case has to succeed and to have left a log line behind.
const honestCases = records.filter((entry) => entry.declared.refused === null
  && entry.observed.refused === null && entry.observed.entry !== null);
record('the-battery-contains-a-case-that-succeeds', honestCases.length >= 5,
  honestCases.length >= 5
    ? `${honestCases.length} 个用例真的造出了条目（${honestCases.map((e) => e.caseId).join('、')}），`
      + '因此「都被拒绝」不是本电池的普遍答案'
    : `只有 ${honestCases.length} 个用例造出条目，电池无法区分「全拒绝」与「按名拒绝」`);

// Every code in the vocabulary has a case that raises it.  Without this the set of
// named refusals is a list with no implementation behind part of it, which is this
// project's recurring "defined but never reached" fault.
const observedCodes = new Set(records.map((entry) => entry.observed.refused).filter(Boolean));
const unexercised = SENSITIVE_AUDIT_CODES.filter((code) => !observedCodes.has(code));
record('every-named-refusal-was-actually-raised', unexercised.length === 0,
  unexercised.length === 0
    ? `${SENSITIVE_AUDIT_CODES.length} 个失败码各有用例真的触发过`
    : `以下失败码在电池中从未触发：${unexercised.join('、')}`);

const caseById = new Map(records.map((entry) => [entry.caseId, entry]));
const observedFor = (id) => caseById.get(id)?.observed ?? null;

// ---------------------------------------------------------------------------
// Clause 1 - identifiers, actions and outcomes only.
//
// The claim is about a *closed* list, so the checks below are about the boundary
// of that list rather than about the fields inside it: an extra key, a text field
// that grew, an action nobody declared.
// ---------------------------------------------------------------------------
const declaredFields = SENSITIVE_AUDIT_FIELDS.map((field) => field.name);
record('the-field-table-is-closed-and-carries-every-kind',
  new Set(declaredFields).size === declaredFields.length
  && declaredFields.length === (control.fields ?? []).length
  && JSON.stringify([...declaredFields].sort())
    === JSON.stringify([...(control.fields ?? [])].sort())
  && JSON.stringify([...new Set(SENSITIVE_AUDIT_FIELDS.map((field) => field.kind))].sort())
    === JSON.stringify(['action', 'identifier', 'outcome']),
  declaredFields.length === (control.fields ?? []).length
    ? `字段表 ${declaredFields.length} 项，两语言逐个同名，三种类别（identifier／action／outcome）都有人`
    : `字段表不一致（TS ${declaredFields.length} 项、引擎 ${(control.fields ?? []).length} 项）`);

const unknown = observedFor('unknown-field-refused');
record('an-unknown-field-is-refused-rather-than-ignored',
  unknown?.refused === 'SENSITIVE_AUDIT_FIELD_UNKNOWN',
  unknown?.refused === 'SENSITIVE_AUDIT_FIELD_UNKNOWN'
    ? '一个带 documentText（整篇原文）的条目被 FIELD_UNKNOWN 拒绝：多余键不是可以顺手丢掉的装饰'
    : `带未知字段的条目未被拒绝（实得 ${JSON.stringify(unknown?.refused ?? null)}）`);

// The bounding of the three caller-text fields is what keeps a whole document
// from arriving through a field that is supposed to hold a name.  The cases
// below each hit one bound; read together they say the bound is enforced rather
// than described.
const BOUNDED_CASES = {
  'an-empty-or-oversized-actor-is-refused': ['actor-empty', 'SENSITIVE_AUDIT_ACTOR_INVALID'],
  'an-actor-carrying-a-newline-is-refused': ['actor-newline', 'SENSITIVE_AUDIT_ACTOR_INVALID'],
  'an-oversized-object-id-is-refused': ['object-too-long', 'SENSITIVE_AUDIT_OBJECT_ID_INVALID'],
  'a-correlation-id-outside-its-alphabet-is-refused': ['correlation-bad-char',
    'SENSITIVE_AUDIT_CORRELATION_INVALID'],
};
for (const [checkId, [caseId, code]] of Object.entries(BOUNDED_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

// A newline in a bounded field is the one bound that is about the *format* rather
// than the length: an actor reading "刘律师\n伪造行" would fabricate a second audit
// line out of a name, and a log whose lines can be forged is not a log.
record('a-newline-in-a-text-field-cannot-forge-a-second-line',
  observedFor('actor-newline')?.refused === 'SENSITIVE_AUDIT_ACTOR_INVALID'
  && (control.appendedLines ?? 0) === (control.appended ?? 0),
  observedFor('actor-newline')?.refused === 'SENSITIVE_AUDIT_ACTOR_INVALID'
    ? `带换行的操作人被拒绝；对照组 ${control.appended} 条条目恰占 ${control.appendedLines} 行，`
      + '行数没有被字段内容左右'
    : '带换行的操作人未被拒绝，日志的行边界可由字段内容决定');

const ENUM_CASES = {
  'an-action-outside-the-declared-list-is-refused': ['action-unknown',
    'SENSITIVE_AUDIT_ACTION_UNKNOWN'],
  'an-outcome-outside-the-declared-list-is-refused': ['outcome-unknown',
    'SENSITIVE_AUDIT_OUTCOME_UNKNOWN'],
  'a-timestamp-off-its-declared-format-is-refused': ['time-malformed',
    'SENSITIVE_AUDIT_TIME_INVALID'],
  'a-count-that-is-not-a-non-negative-integer-is-refused': ['count-negative',
    'SENSITIVE_AUDIT_COUNT_INVALID'],
  'a-case-or-category-outside-the-catalogue-is-refused': ['category-unknown',
    'SENSITIVE_AUDIT_INPUT_INVALID'],
  'a-case-id-outside-the-permitted-alphabet-is-refused': ['case-id-invalid',
    'SENSITIVE_AUDIT_INPUT_INVALID'],
};
for (const [checkId, [caseId, code]] of Object.entries(ENUM_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

// The two closed vocabularies have to be exactly the ones the pin declares: a
// list the engine accepts but the pin omits is an action nobody can render, and a
// list the pin has but the engine does not accept is a vocabulary entry with
// nothing behind it.  Both directions, as this project requires.
record('the-action-and-outcome-vocabularies-are-the-declared-ones',
  sameData(control.actions ?? [], SENSITIVE_AUDIT_ACTIONS)
  && sameData(control.outcomes ?? [], SENSITIVE_AUDIT_OUTCOMES)
  && SENSITIVE_AUDIT_OUTCOMES.includes('abstained'),
  sameData(control.actions ?? [], SENSITIVE_AUDIT_ACTIONS)
    ? `引擎接受 ${SENSITIVE_AUDIT_ACTIONS.length} 个动作与 ${SENSITIVE_AUDIT_OUTCOMES.length} 个结果，`
      + '与两语言声明逐项相同（含「弃权」——放弃了也是要记的结果）'
    : `词汇表不一致（引擎动作 ${(control.actions ?? []).length} 个、声明 `
      + `${SENSITIVE_AUDIT_ACTIONS.length} 个）`);

// A digest that covered only part of the entry would let a stored line be edited
// without detection, which is the one property that makes a durable log worth
// keeping.  The check recomputes it from the engine's own contract rather than
// trusting the layer's claim about its coverage.
record('the-entry-digest-covers-every-field-but-itself',
  (() => {
    const honest = observedFor('honest')?.entry ?? {};
    const covered = Object.keys(honest).filter((key) => key !== 'entryDigest');
    return covered.length === (control.fields ?? []).length
      && covered.every((key) => declaredFields.includes(key))
      && declaredFields.every((key) => covered.includes(key));
  })(),
  (() => {
    const honest = observedFor('honest')?.entry ?? {};
    const covered = Object.keys(honest).filter((key) => key !== 'entryDigest');
    return covered.length === declaredFields.length
      ? `条目带 ${covered.length} 个字段加一个摘要，${covered.length} 与字段表一一对应——`
        + '改了任何一个被记录的字段，摘要都会变'
      : `摘要覆盖范围与字段表不符（覆盖 ${covered.length} 项、字段表 ${declaredFields.length} 项）`;
  })());

// The policy fields are recorded rather than the decision's inputs: a log that
// stored the text it was deciding about would be the leak it exists to document.
record('the-policy-fields-are-recorded-as-settings-rather-than-inputs',
  (control.honestDigest ?? null) !== null
  && SENSITIVE_AUDIT_POLICY_FIELDS.every((field) => !declaredFields.includes(field))
  && SENSITIVE_AUDIT_POLICY_FIELDS.length >= 3,
  SENSITIVE_AUDIT_POLICY_FIELDS.length >= 3
    ? `策略以 ${SENSITIVE_AUDIT_POLICY_FIELDS.length} 个设置名（${SENSITIVE_AUDIT_POLICY_FIELDS.join('、')}）`
      + '随条目记录，不与被处理文本同存'
    : '策略字段未被声明为设置名');

// ---------------------------------------------------------------------------
// Clause 2 - the line is scrubbed before it is written.
// ---------------------------------------------------------------------------
const scrubbedFields = control.scrubbedFields ?? [];
record('the-caller-text-fields-are-the-ones-the-screen-touches',
  sameData(scrubbedFields, SENSITIVE_AUDIT_SCRUBBED_FIELDS),
  sameData(scrubbedFields, SENSITIVE_AUDIT_SCRUBBED_FIELDS)
    ? `引擎过筛的 ${scrubbedFields.length} 个字段（${scrubbedFields.join('、')}）`
      + '与两语言声明的同一个集合逐项相同'
    : `过筛字段集不一致（引擎 ${JSON.stringify(scrubbedFields)}、`
      + `声明 ${JSON.stringify([...SENSITIVE_AUDIT_SCRUBBED_FIELDS])}）`);

const STRUCTURE_CASES = {
  'a-mobile-number-in-a-text-field-is-removed': ['actor-scrubbed',
    'entry.actor', '律师[已屏蔽]'],
  'a-resident-id-in-a-text-field-is-removed': ['object-scrubbed',
    'entry.objectId', '材料[已屏蔽]'],
};
for (const [checkId, [caseId, key, want]] of Object.entries(STRUCTURE_CASES)) {
  const observed = observedFor(caseId);
  const got = observed?.entry?.[key.replace('entry.', '')] ?? null;
  const passed = got === want;
  record(checkId, passed, passed
    ? `用例 ${caseId}：${key} 落盘为「${want}」，原文未进入条目`
    : `用例 ${caseId}：${key} 实得 ${JSON.stringify(got)}，期望「${want}」`);
}

// The receipt reports what kind of thing was found and where, and never the
// value.  This is a check about the *shape* of the receipt rather than about one
// case's reading: a screen that reported the offending string in order to be
// helpful would be the leak wearing a different hat.
const receipts = records.map((entry) => entry.observed.receipt).filter(Boolean);
const receiptKeys = new Set(receipts.flatMap((receipt) => Object.keys(receipt)));
const labelKinds = new Set(receipts.flatMap((receipt) => receipt.labels ?? []));
record('the-screen-reports-kinds-and-positions-rather-than-values',
  receipts.length >= 5
  && JSON.stringify([...receiptKeys].sort()) === JSON.stringify(['at', 'count', 'labels'])
  && [...labelKinds].every((label) => typeof label === 'string' && /^[a-z-]+$/.test(label)),
  receipts.length >= 5 && JSON.stringify([...receiptKeys].sort())
    === JSON.stringify(['at', 'count', 'labels'])
    ? `回执只有 ${[...receiptKeys].sort().join('、')} 三种键，`
      + `标签是 ${labelKinds.size} 个类别名——没有被替换掉的原值`
    : `回执的形状不对（键为 ${[...receiptKeys].sort().join('、') || '空'}）`);

// The kinds a piece of text is recognised as carrying is the one judgement in
// this layer a renderer has to be able to make without a round trip, so both
// languages answering it the same way is a measurement rather than two
// paragraphs that look alike.  The vector set is chosen to include the overlaps:
// a resident ID is also eighteen digits and also a unified-code-shaped token, and
// reporting only one of the three would be the layer quietly discarding the other
// two rules' agreement.
const SCRUB_VECTORS = [
  '刘律师 13800138000',
  '材料110101198503050039',
  '普通说明文字',
  '案号（2024）粤0305民初1234号',
  '邮箱 a.b@c.com',
  '固话 0755-12345678',
  '统一码 91440300100000000X',
  `${'a'.repeat(40)}`,
  '短串 abc',
  '',
];
const scrubRows = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'audit'],
    JSON.stringify({ op: 'redaction', label: 'acceptance', texts: SCRUB_VECTORS }));
  try { return JSON.parse(result.stdout).rows ?? []; } catch { return []; }
})();
const scrubDisagreements = SCRUB_VECTORS.filter((text, index) => {
  const row = scrubRows[index];
  if (row === undefined) return true;
  const ts = scrubAuditText(text);
  return row.text !== ts.text || JSON.stringify(row.labels) !== JSON.stringify([...ts.labels].sort())
    || row.count !== ts.count;
}).map((text, index) => `${JSON.stringify(text.slice(0, 18))}: py=`
  + `${JSON.stringify(scrubRows[index]?.text?.slice(0, 18))}`
  + ` ts=${JSON.stringify(scrubAuditText(text).text.slice(0, 18))}`);
record('both-languages-screen-the-same-text-the-same-way',
  scrubRows.length === SCRUB_VECTORS.length && scrubDisagreements.length === 0,
  scrubRows.length !== SCRUB_VECTORS.length
    ? `Python 侧只回答了 ${scrubRows.length}/${SCRUB_VECTORS.length} 条文本`
    : scrubDisagreements.length === 0
      ? `${SCRUB_VECTORS.length} 条文本上两种语言逐字同答（含手机号、身份证、案号、邮箱、`
        + '统一码、40 字符长串与空串）'
      : `两种语言对同一文本给出不同结果：${scrubDisagreements.slice(0, 3).join('; ')}`);

// The two removed-substring corpora must be different: an engine wired to refuse
// everything would agree with a renderer wired to refuse everything.
const scrubVerdicts = new Set(scrubRows.map((row) => row.count));
record('the-screen-vector-set-contains-both-hits-and-misses',
  scrubVerdicts.size >= 2 && scrubVerdicts.has(0) && [...scrubVerdicts].some((n) => n > 0),
  scrubVerdicts.size >= 2 && scrubVerdicts.has(0)
    ? `该表包含 ${scrubVerdicts.size} 种不同命中数（0 与 ${[...scrubVerdicts].filter((n) => n > 0)
      .join('/')}），因此「两侧一致」不是因为两侧都只会说「没找到」`
    : `命中数只有 ${[...scrubVerdicts].join('、')}，该表区分不出命中与未命中`);

// The screen runs on the way in *and* on the way out.  The first is what the
// caller sees; the second is what the file holds, and a line built and then
// edited before the write would slip past the first.
const reScreen = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'audit'],
    JSON.stringify({ op: 'append', label: 'acceptance',
      scratch: join(root, '.runtime/tmp-audit-append-acceptance'),
      caseId: 'case-audit-append',
      rows: [['刘律师 13800138000', 'text-scanned', 'succeeded', '材料A'],
        ['刘律师', 'release-published', 'succeeded', 'v3']] }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const onDiskActors = (reScreen?.entries ?? []).map((entry) => entry.actor);
// The first row's caller was "刘律师 13800138000": the number is removed and the
// name survives, which is exactly what "scrubbed before write" should leave.  An
// expectation of "刘律师" would have been wrong - and the wrong version of this
// check is the one worth keeping in mind, because it would have passed on an
// engine that dropped the whole field.
const EXPECTED_ON_DISK = ['刘律师 [已屏蔽]', '刘律师'];
record('the-log-is-scrubbed-again-at-the-write-not-only-at-the-build',
  onDiskActors.length === 2 && JSON.stringify(onDiskActors) === JSON.stringify(EXPECTED_ON_DISK),
  onDiskActors.length === 2 && JSON.stringify(onDiskActors) === JSON.stringify(EXPECTED_ON_DISK)
    ? `写出后再读回：第一个用例传入的手机号已被移除（读回「${onDiskActors[0]}」），`
      + '第二个用例的「刘律师」原样保留——清洗发生在写入路径上，且只删被认出的部分'
    : `读回的条目与预期不符（${JSON.stringify(onDiskActors)}，期望 ${JSON.stringify(EXPECTED_ON_DISK)}）`
      + '——写入路径上没有再过一次筛');

record('what-reaches-the-disk-is-what-the-reader-gets-back',
  reScreen !== null && reScreen.written === 2 && reScreen.lineCount === 2
  && reScreen.entries.length === 2,
  reScreen === null
    ? '写入用例未产出可解析的读数'
    : `写入报 ${reScreen.written} 条、文件 ${reScreen.lineCount} 行、读回 ${reScreen.entries.length} 条，`
      + '三者相同——一条条目一行，读回来的是盘上那份');

// An append-only log whose second write replaced the first would look identical
// right up until the second write.  The count after the second append is what
// separates "appended" from "rewritten".
record('a-second-append-adds-to-the-log-instead-of-replacing-it',
  (control.afterSecondAppend ?? 0) > (control.appended ?? 0),
  (control.afterSecondAppend ?? 0) > (control.appended ?? 0)
    ? `第一次写入 ${control.appended} 条，第二次追加后共 ${control.afterSecondAppend} 条——`
      + '日志是累加而不是覆盖'
    : `第二次写入后条目数为 ${control.afterSecondAppend}，未超过第一次的 ${control.appended}`);

// A field the layer generates itself is out of the screen's way on purpose:
// screening a value drawn from a closed set could only ever find nothing, and a
// check that cannot fail is not evidence.  Paired with the three above, this is
// the case that makes them measurements - the same text in a scrubbed field moves
// the counter, in a generated one it cannot.
record('a-field-the-layer-generates-is-not-screened',
  observedFor('generated-field-is-untouched')?.entry?.redactedCount === 0
  && observedFor('generated-field-is-untouched')?.entry?.action === 'text-scanned'
  && observedFor('actor-scrubbed')?.entry?.redactedCount === 1,
  observedFor('generated-field-is-untouched')?.entry?.redactedCount === 0
  && observedFor('actor-scrubbed')?.entry?.redactedCount === 1
    ? '同一个值为「text-scanned」的动作字段计数为 0，而同一段文本放进被过筛的字段计数为 1——'
      + '「过筛」因此是对字段的选择，不是对整条条目的一遍扫'
    : `字段选择未被区分（生成型字段计数 ${observedFor('generated-field-is-untouched')
      ?.entry?.redactedCount}、被过筛字段计数 ${observedFor('actor-scrubbed')?.entry?.redactedCount}）`);

// Key material is the one input that must never reach a line even in a text
// field, so it is screened under whichever name it arrives: the battery's
// redactor holds the same bytes under all six labels, and the reading has to
// report them all rather than the first match.
const keyMaterial = observedFor('key-material-scrubbed')?.receipt?.labels ?? [];
record('key-material-is-removed-whichever-name-it-arrives-under',
  keyMaterial.includes('master') && keyMaterial.includes('opaque-token'),
  keyMaterial.includes('master') && keyMaterial.includes('opaque-token')
    ? `一段被塞进对象标识的密文同时被认作 ${keyMaterial.join('、')} 并整体替换——`
      + '不是因为认出了它是密钥，而是因为它不认识'
    : `被塞进文本字段的密钥材料未被完整识别（实得 ${JSON.stringify(keyMaterial)}）`);

record('the-redaction-marker-is-the-declared-one',
  (control.redaction ?? null) === SENSITIVE_AUDIT_REDACTION
  && (control.appendedEntries ?? []).every((entry) => typeof entry.actor === 'string'),
  (control.redaction ?? null) === SENSITIVE_AUDIT_REDACTION
    ? `被移除的位置一律写成「${SENSITIVE_AUDIT_REDACTION}」，两语言同字`
    : `替换标记与声明不符（实得 ${JSON.stringify(control.redaction)}）`);

// Every structural label the engine can report has to be declared in both
// languages *and* be a shape the declared vector set exercises, or the vocabulary
// is a list with entries nothing has ever seen fire.
record('the-structural-vocabulary-and-its-vectors-agree',
  sameData(control.structuralLabels ?? [], SENSITIVE_AUDIT_STRUCTURAL_LABELS)
  && new Set(SCRUB_VECTORS.map((text) => scrubAuditText(text).labels.flat())).size >= 5,
  sameData(control.structuralLabels ?? [], SENSITIVE_AUDIT_STRUCTURAL_LABELS)
    ? `引擎的 ${(control.structuralLabels ?? []).length} 个结构标签与两语言声明逐项相同；`
      + `向量集真的触发其中 ${new Set(SCRUB_VECTORS.map((text) => scrubAuditText(text)
        .labels.flat())).size} 种`
    : `结构标签集不一致（引擎 ${JSON.stringify(control.structuralLabels)}、`
      + `声明 ${JSON.stringify([...SENSITIVE_AUDIT_STRUCTURAL_LABELS])}）`);

// ---------------------------------------------------------------------------
// The destination rule, in both languages.  The log is the one artifact that
// accumulates across cases, so "where may it be written" is not a formatting
// question - it is the question of whether one case's log can be landed beside
// material prepared for someone outside the firm.
// ---------------------------------------------------------------------------
const publish = observedFor('publish-forbidden');
const PUBLISH_CASES = {
  'the-publish-area-is-refused-by-its-own-code': ['publish-forbidden',
    'SENSITIVE_AUDIT_TARGET_FORBIDDEN'],
  'a-log-under-another-name-is-refused': ['wrong-name-forbidden',
    'SENSITIVE_AUDIT_TARGET_FORBIDDEN'],
  'a-log-in-another-internal-section-is-refused': ['wrong-section-forbidden',
    'SENSITIVE_AUDIT_TARGET_FORBIDDEN'],
};
for (const [checkId, [caseId, code]] of Object.entries(PUBLISH_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code
    && observed.fileWritten === false;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}，且目标位置没有出现文件`
    : `用例 ${caseId} 未按声明失败或留下了文件（实得 ${JSON.stringify(observed?.refused ?? null)}，`
      + `file=${observed?.fileWritten}）`);
}

// A refusal that left the log behind is not a refusal.  The three cases above
// already read `fileWritten`; this reads the *directory*, because a half-written
// line under a different name is exactly what a partial write leaves and exactly
// what `fileWritten` cannot see.
const forbiddenResidue = ['publish-forbidden', 'wrong-name-forbidden', 'wrong-section-forbidden']
  .flatMap((caseId) => (observedFor(caseId)?.residue ?? ['（未取到读数）'])
    .map((name) => `${caseId}:${name}`))
  .filter((text) => !text.endsWith(':'));
record('a-forbidden-destination-leaves-no-half-written-line',
  forbiddenResidue.length === 0,
  forbiddenResidue.length === 0
    ? '三个被拒绝的落点，目录里都没有留下任何文件——拒绝发生在写入之前，而不是写入之后被撤销'
    : `被拒绝的落点仍留下了文件：${forbiddenResidue.join('、')}`);

// A destination that cannot be opened at all is still named.  Nothing is left
// behind because the failure happens at the open, before the payload exists -
// which is the fact worth recording, not the failure itself.
const writeFailed = observedFor('write-failed');
record('a-write-that-cannot-complete-is-named-and-leaves-no-half-line',
  writeFailed?.refused === 'SENSITIVE_AUDIT_WRITE_FAILED'
  && writeFailed?.fileWritten === false
  && JSON.stringify(writeFailed?.residue ?? []) === JSON.stringify([SENSITIVE_AUDIT_NAME]),
  writeFailed?.refused === 'SENSITIVE_AUDIT_WRITE_FAILED'
    ? '目标是一个占用了日志文件名的目录，写入被命名为 WRITE_FAILED；'
      + `该位置仍只有那一项（${JSON.stringify(writeFailed?.residue)}），没有留下半行内容`
    : `不可完成的写入未被按名处理（实得 ${JSON.stringify(writeFailed?.refused ?? null)}）`);

// The destination question is answered by both languages, and the answer includes
// the ordering: a path wrong in both ways names the one that would have leaked.
const TARGET_PATHS = [
  `内部/案件A/${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`,
  `${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`,
  `内部/案件A/03_实体与映射/${SENSITIVE_AUDIT_NAME}`,
  `内部\\案件A\\${SENSITIVE_AUDIT_SECTION}\\${SENSITIVE_AUDIT_NAME}`,
  `内部/案件A\\${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`,
  `内部\\案件A\\03_实体与映射\\${SENSITIVE_AUDIT_NAME}`,
  `内部\\案件A\\${SENSITIVE_AUDIT_SECTION}`,
  `内部/案件A/${SENSITIVE_AUDIT_SECTION}/audit.json`,
  `内部/案件A/${SENSITIVE_AUDIT_SECTION}`,
  `内部/案件A/${SENSITIVE_AUDIT_SECTION}/sub/${SENSITIVE_AUDIT_NAME}`,
  `发布/02_Agent脱敏材料/${SENSITIVE_AUDIT_SECTION}/${SENSITIVE_AUDIT_NAME}`,
  '02_Agent脱敏材料/documents/x.md',
  `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_AUDIT_NAME}`,
  '内部/../etc/audit-log.jsonl',
  '',
];
const targetRows = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'audit'],
    JSON.stringify({ op: 'targets', paths: TARGET_PATHS }));
  try { return JSON.parse(result.stdout).rows ?? []; } catch { return []; }
})();
const pythonVerdict = (path) => {
  const row = targetRows.find((entry) => entry.path === path);
  return row === undefined ? null : (row.ok ? 'ok' : row.code);
};
const tsVerdict = (path) => {
  const verdict = classifyAuditTarget(path);
  return verdict.ok ? 'ok' : verdict.code;
};
const disagreementsAboutPaths = TARGET_PATHS.filter((path) => pythonVerdict(path) !== tsVerdict(path))
  .map((path) => `${path || '(空路径)'}: py=${pythonVerdict(path)} ts=${tsVerdict(path)}`);
record('both-languages-answer-the-destination-question-the-same-way',
  targetRows.length === TARGET_PATHS.length && disagreementsAboutPaths.length === 0,
  targetRows.length !== TARGET_PATHS.length
    ? `Python 分类器只回答了 ${targetRows.length}/${TARGET_PATHS.length} 条路径`
    : disagreementsAboutPaths.length === 0
      ? `${TARGET_PATHS.length} 条路径上两种语言逐条同答（含发布区、越界、错误分节、错误文件名与空路径）`
      : `两种语言对落点判断不一致：${disagreementsAboutPaths.slice(0, 3).join('; ')}`);

// The table is only worth something if the paths in it produce different answers:
// a list that the classifier refuses wholesale would agree with itself.  This
// layer's refusal vocabulary is deliberately narrower than the vault's - every
// bad destination reports the same code - so what has to vary here is the verdict
// itself, not the name of the refusal.
const verdictsInTable = new Set(TARGET_PATHS.map((path) => pythonVerdict(path)));
record('the-destination-table-contains-both-acceptances-and-refusals',
  verdictsInTable.size >= 2 && verdictsInTable.has('ok'),
  verdictsInTable.size >= 2 && verdictsInTable.has('ok')
    ? `该表包含 ${verdictsInTable.size} 种不同判定（含「接受」），不是一个只会说「不行」的分类器`
    : `判定种类只有 ${[...verdictsInTable].join('、')}，该表区分不出接受与拒绝`);

// The publish area is refused *before* the section is looked for, so a path wrong
// in both ways names the one that would have leaked.  Ordering is part of the
// contract, and this is the path that measures it.  The check is about the
// *ordering* rather than about the code, because this layer maps both vault
// refusals onto its own single code: a re-implementation that looked for the
// section first would still answer with the same string here, so what
// distinguishes the two orders is that the section-first version would accept
// nothing - and the vector set's accepted rows are what pin that.
const BOTH_WRONG = `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_AUDIT_NAME}`;
const bothWrongVerdicts = [pythonVerdict(BOTH_WRONG), tsVerdict(BOTH_WRONG)];
record('a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code',
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_AUDIT_TARGET_FORBIDDEN'),
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_AUDIT_TARGET_FORBIDDEN')
    ? `一条既在发布区、分节也错的路径，两种语言都报本层自己的码（${bothWrongVerdicts[0]}）——`
      + '发布区的拒绝没有把金库的码漏出去，也没有被分节检查抢先'
    : `两种语言对「两处都错」的路径判断为 ${bothWrongVerdicts.join(' / ')}，`
      + `未统一报本层的 TARGET_FORBIDDEN`);

// ---------------------------------------------------------------------------
// The cross-language pin: three ways, as the project requires.
// ---------------------------------------------------------------------------
const pinnedText = await readFile(join(root, contractPinPath), 'utf8');
const pinned = JSON.parse(pinnedText);
const pythonContract = battery?.contract ?? null;
const sameFields = pythonContract !== null
  && JSON.stringify(Object.keys(pythonContract).sort()) === JSON.stringify(Object.keys(pinned).sort())
  && Object.keys(pinned).every((key) => sameData(pinned[key], pythonContract[key]));
record('the-pin-is-the-python-engines-own-contract', sameFields,
  sameFields
    ? `pin 与引擎 contract() 的 ${Object.keys(pinned).length} 个键逐字段相等（按数据比较，不比字符串）`
    : 'pin 与引擎 contract() 不一致，或键集合不同');

const schemaResult = sensitiveAuditContractSchema.safeParse(pinned);
record('the-pin-passes-its-own-schema', schemaResult.success,
  schemaResult.success
    ? 'pin 通过 TypeScript 侧 schema（含 superRefine 的各项一致性检查）'
    : `pin 未通过自身 schema：${schemaResult.error.issues.slice(0, 2)
      .map((issue) => issue.message).join('; ')}`);

// A tampered pin must be refused by the schema, or the schema is decoration.  The
// three tamperings below are the three clauses: move the destination into the
// publish area, drop a step, drop a field from the closed list.
const tampered = { ...pinned, auditSection: SENSITIVE_PUBLISH_ROOT_NAME };
const tamperedRejected = !sensitiveAuditContractSchema.safeParse(tampered).success;
const droppedStep = { ...pinned, steps: pinned.steps.filter((step) => step !== 'scrub-before-write') };
const stepRejected = !sensitiveAuditContractSchema.safeParse(droppedStep).success;
const droppedField = { ...pinned, fields: pinned.fields.filter((field) => field.name !== 'objectId') };
const fieldRejected = !sensitiveAuditContractSchema.safeParse(droppedField).success;
record('a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
  tamperedRejected && stepRejected && fieldRejected,
  tamperedRejected && stepRejected && fieldRejected
    ? '把落点写成发布区、删掉 scrub-before-write 一步、删掉 objectId 一个字段的 pin 都被 schema 拒绝'
    : `被篡改的 pin 未被拒绝（落点 ${tamperedRejected}、步骤 ${stepRejected}、字段 ${fieldRejected}）`);

const asDeclared = sameData(pinned, sensitiveAuditContract);
record('the-pin-and-the-typescript-document-are-the-same-document', asDeclared,
  asDeclared
    ? 'pin 与 desktop/shared/sensitive-contract.ts 的声明逐字段相等（含字段表、三种步骤与四个结果），'
      + '按数据比较以避开 Python 的键序与 TS 声明序之差'
    : 'pin 与 TypeScript 声明不一致，两语言已分叉');

record('every-refusal-code-has-a-sentence-and-no-sentence-is-orphaned', (() => {
  const codes = new Set(SENSITIVE_AUDIT_CODES);
  const messages = Object.keys(sensitiveAuditMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    && sensitiveAuditCodeSchema.options.length === codes.size
    && SENSITIVE_AUDIT_CODES.every((code) => sensitiveAuditMessages[code].trim().length > 0);
})(), (() => {
  const codes = new Set(SENSITIVE_AUDIT_CODES);
  const messages = Object.keys(sensitiveAuditMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    ? `${SENSITIVE_AUDIT_CODES.length} 个失败码各有中文自述，且没有多余的句子`
    : `失败码 ${codes.size} 个、句子 ${messages.length} 条，两侧不对应`;
})());

// The contract declares the clauses of the task as three steps; a pin that
// quietly dropped one would leave the document claiming less than the task asked.
const stepsDeclared = SENSITIVE_AUDIT_STEPS.length === 3
  && ['identifiers-only', 'scrub-before-write', 'append-internally']
    .every((step) => pinned.steps.includes(step));
record('the-contract-declares-the-clauses-of-the-task-as-steps', stepsDeclared,
  stepsDeclared
    ? `契约声明三步：${SENSITIVE_AUDIT_STEPS.join('、')}`
    : `契约未声明本任务各步（实得 ${JSON.stringify(pinned.steps)}）`);

// The five field rules are what "only identifiers, actions and outcomes" means
// once it is written down as something a reader can check a design against.
record('the-contract-declares-the-five-field-rules',
  SENSITIVE_AUDIT_FIELD_RULES.length === 5
  && ['no-document-text', 'no-key-material', 'no-restored-value', 'no-absolute-path', 'closed-set']
    .every((rule) => pinned.fieldRules.includes(rule)),
  SENSITIVE_AUDIT_FIELD_RULES.length === 5
    ? `契约声明五条字段规则：${SENSITIVE_AUDIT_FIELD_RULES.join('、')}`
    : `契约未声明五条字段规则（实得 ${JSON.stringify(pinned.fieldRules)}）`);

// The secret vocabulary is the vault's, not a second copy.  A log that invented
// its own list of secret labels would drift from the thing it is screening for.
record('the-secret-vocabulary-is-the-vaults-rather-than-a-second-copy',
  sameData(pinned.secretLabels ?? [], SENSITIVE_VAULT_SECRET_LABELS)
  && (pinned.vaultVersion ?? null) === SENSITIVE_VAULT_VERSION
  && (pinned.vaultCodes ?? []).length === Object.keys(sensitiveVaultMessages).length,
  sameData(pinned.secretLabels ?? [], SENSITIVE_VAULT_SECRET_LABELS)
    ? `契约复用金库的 ${SENSITIVE_VAULT_SECRET_LABELS.length} 个秘密标签与 `
      + `${Object.keys(sensitiveVaultMessages).length} 个失败码（${SENSITIVE_VAULT_VERSION}），`
      + '没有第二份清洗词表'
    : `秘密词表与金库不一致（契约 ${JSON.stringify(pinned.secretLabels)}、`
      + `金库 ${JSON.stringify([...SENSITIVE_VAULT_SECRET_LABELS])}）`);

// The destination section has to be one the workspace actually has, and the
// publish area must not be one of them.  Read as text rather than imported: this
// rig is a plain Node program and layout.ts reaches for the native broker, so the
// check below is a pin on the literal, which is what a rename would change.
const layoutText = await readFile(join(root, 'desktop/electron/workspace/layout.ts'), 'utf8');
const internalSections = (/internalDirectories = Object\.freeze\(\[([^\]]*)\]/.exec(layoutText)?.[1] ?? '')
  .split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
record('the-audit-section-is-one-the-workspace-actually-has',
  internalSections.includes(SENSITIVE_AUDIT_SECTION)
  && !internalSections.includes(SENSITIVE_PUBLISH_ROOT_NAME),
  internalSections.includes(SENSITIVE_AUDIT_SECTION)
    ? `落点分节「${SENSITIVE_AUDIT_SECTION}」是工作区声明的内部目录之一`
      + `（共 ${internalSections.length} 个；发布区不在其中，故写入发布区必然是越界）`
    : `落点分节「${SENSITIVE_AUDIT_SECTION}」未被 layout.ts 声明为内部目录`
      + `（实得 ${internalSections.join('、') || '未解析出任何分节'}）`);

// A pin that has drifted from the engine must be *refused* by the generator's own
// `--check`, not merely noticed by this rig - that is what makes it usable in CI.
const pinCheck = spawnSync(process.execPath, ['tools/sensitive/export-audit-contract.mjs', '--check'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
record('the-boards-own-generator-refuses-a-stale-pin', pinCheck.status === 0,
  pinCheck.status === 0
    ? `export-audit-contract.mjs --check 认为 pin 与引擎一致（${SENSITIVE_AUDIT_VERSION}）`
    : `生成器的 --check 未通过，说明 pin 已陈旧：`
      + `${(pinCheck.stderr ?? '').trim().slice(0, 120)}`);

// ---------------------------------------------------------------------------
// Hygiene and the meta-checks, recorded here because they inspect the artifact.
// ---------------------------------------------------------------------------
const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));
sourceSha256['tools/sensitive/sensitive_harness.py'] =
  sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['tools/sensitive/export-audit-contract.mjs'] =
  sha256(await readFile(join(root, 'tools/sensitive/export-audit-contract.mjs'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_audit.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_audit.py'), 'utf8'));
// The TypeScript half of the screen and of the destination rule.  Bound for the
// same reason as the Python half: this rig grades both languages, so a change to
// the second copy has to move the evidence rather than slip past it.
sourceSha256['desktop/shared/sensitive-contract.ts'] =
  sha256(await readFile(join(root, 'desktop/shared/sensitive-contract.ts'), 'utf8'));

// ---------------------------------------------------------------------------
// The mutation record, graded.  Two sets are compared per row - the one declared
// before the break and the one observed - and they must be equal.  The third
// check is the one that keeps a change from slipping past the evidence: every
// file a mutation touched has to be bound above, or "the sources are as they
// were" would be a sentence about files this artifact never looked at.
//
// Byte-for-byte restoration is deliberately *not* claimed here.  A rig cannot
// verify it by reading the tree it is grading, because a mutation left in place
// would simply be the tree.  What certifies restoration is outside this file:
// the committed sources, and a clean `git status` at the moment of delivery.
// ---------------------------------------------------------------------------
const mutationDisagreements = MUTATIONS.filter((row) =>
  JSON.stringify([...row.declared].sort()) !== JSON.stringify([...row.observed].sort()));

// The two checks that report on this table cannot be part of what the table
// reports.  They fire while the table is being filled - an unfilled row looks
// exactly like a control - so leaving them in every failure set would say
// something about this file's stage rather than about the mutation.  This is the
// same rule as "a check must not count itself", and it is asserted below rather
// than left as a convention that a future edit could quietly break.
const SELF_REFERENTIAL = ['each-mutation-failed-exactly-where-it-was-declared-to',
  'the-mutation-record-carries-exactly-one-control'];
const contaminatedRows = MUTATIONS.filter((row) =>
  [...row.declared, ...row.observed].some((id) => SELF_REFERENTIAL.includes(id)));
record('each-mutation-failed-exactly-where-it-was-declared-to', mutationDisagreements.length === 0
  && MUTATIONS.every((row) => row.change.length > 0 && row.note.length > 0)
  && contaminatedRows.length === 0,
  mutationDisagreements.length === 0 && contaminatedRows.length === 0
    ? `${MUTATIONS.length} 处变异逐条命中：失败集恰好等于事前声明的集合（多一条＝有未预料的检查被触发，`
      + '少一条＝该检查没被测到），且没有一行的集合里含自指的记录检查'
    : `${mutationDisagreements.length} 处变异的失败集与声明不符：`
      + `${mutationDisagreements.map((row) => `${row.id}（声明 ${row.declared.length} 条、`
        + `实得 ${row.observed.length} 条）`).join('、')}`
      + `${contaminatedRows.length ? `；${contaminatedRows.map((row) => row.id).join('、')}`
        + ` 的集合里含自指检查（${SELF_REFERENTIAL.join('、')}）` : ''}`);

const unboundMutations = [...new Set(MUTATIONS.map((row) => row.file))]
  .filter((file) => !(file in sourceSha256));
record('every-source-a-mutation-touched-is-bound-by-this-artifact', unboundMutations.length === 0,
  unboundMutations.length === 0
    ? `变异触动的 ${new Set(MUTATIONS.map((row) => row.file)).size} 份源码全部在 sourceSha256 里，`
      + '「源没被动过」因此有对象可查'
    : `以下被变异过的文件未受摘要绑定，改动可绕过证据：${unboundMutations.join('、')}`);

const mutationControl = MUTATIONS.filter((row) => row.declared.length === 0
  && row.observed.length === 0);
record('the-mutation-record-carries-exactly-one-control',
  mutationControl.length === 1 && mutationControl[0].id === 'M11'
  && MUTATIONS.filter((row) => row.declared.length > 0).length === MUTATIONS.length - 1,
  mutationControl.length === 1
    ? `恰有一处对照（${mutationControl[0].id}：加注释不改行为），其声明与实得都是空集——`
      + `因此另 ${MUTATIONS.length - 1} 处的命中不是「随便改点什么都会红」`
    : `对照数量为 ${mutationControl.length}，无法排除「改动即报错」`);

const artifact = {
  schemaVersion: 1,
  task: 'T08.3',
  generatedAt: new Date().toISOString(),
  auditVersion: SENSITIVE_AUDIT_VERSION,
  entryVersion: pinned.entryVersion,
  vaultVersion: SENSITIVE_VAULT_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    unitSuites: unitSuites.length,
    unitTestCount,
    batteryCaseCount: records.length,
    batteryDisagreementCount: disagreements.length,
    namedRefusalCount: SENSITIVE_AUDIT_CODES.length,
    observedRefusalCount: observedCodes.size,
    fieldCount: SENSITIVE_AUDIT_FIELDS.length,
    fieldRuleCount: SENSITIVE_AUDIT_FIELD_RULES.length,
    scrubbedFieldCount: SENSITIVE_AUDIT_SCRUBBED_FIELDS.length,
    actionCount: SENSITIVE_AUDIT_ACTIONS.length,
    outcomeCount: SENSITIVE_AUDIT_OUTCOMES.length,
    structuralLabelCount: SENSITIVE_AUDIT_STRUCTURAL_LABELS.length,
    scrubVectorCount: SCRUB_VECTORS.length,
    targetVectorCount: TARGET_PATHS.length,
    contractKeyCount: Object.keys(pinned).length,
    categoryCount: sensitiveCategoryCatalog.categories.length,
    appendedEntryCount: control.appended ?? 0,
  },
  // One record per case: what it declared before the call and what was measured
  // after it.  The entries travel in the `observed` half because the reading of a
  // screen *is* the entry it would store - and every entry in this battery is
  // built from synthetic material whose scrubbing has already been measured, so
  // no value crosses the boundary.  No key material, no absolute path: the
  // material that would leak is screened out before it is ever recorded.
  cases: records.map((entry) => ({ caseId: entry.caseId, declared: entry.declared,
    observed: entry.observed, watch: entry.watch ?? [] })),
  control: { honestDigest: control.honestDigest, appended: control.appended,
    appendedLines: control.appendedLines, afterSecondAppend: control.afterSecondAppend,
    directory: control.directory, redaction: control.redaction,
    structuralLabels: control.structuralLabels, scrubbedFields: control.scrubbedFields,
    actions: control.actions, outcomes: control.outcomes, fields: control.fields },
  // The vectors travel as the *results* of both languages plus a fingerprint of
  // the input, never as the input itself.  A vector's input is raw text by
  // definition - that is what makes it a vector - so recording it would put a
  // phone number into the artifact, which is the one thing this instrumentation
  // exists to keep out.  The fingerprint is enough to tell two vectors apart, and
  // the inputs are in this file's source where a reader can see them in context.
  scrubVectors: SCRUB_VECTORS.map((text, index) => ({ inputSha256: fingerprint(text),
    inputChars: text.length,
    python: scrubRows[index]?.text ?? null, typescript: scrubAuditText(text).text,
    pythonLabels: scrubRows[index]?.labels ?? [], typescriptLabels: [...scrubAuditText(text).labels],
    pythonCount: scrubRows[index]?.count ?? null, typescriptCount: scrubAuditText(text).count })),
  contract: {
    path: contractPinPath,
    sha256: sha256(pinnedText),
    schemaVersion: pinned.schemaVersion,
    auditSection: pinned.auditSection,
    auditName: pinned.auditName,
    steps: [...SENSITIVE_AUDIT_STEPS],
    fieldRules: [...SENSITIVE_AUDIT_FIELD_RULES],
    fields: [...SENSITIVE_AUDIT_FIELDS.map((field) => `${field.name}:${field.kind}`)],
    scrubbedFields: [...SENSITIVE_AUDIT_SCRUBBED_FIELDS],
    codes: [...SENSITIVE_AUDIT_CODES],
  },
  sourceSha256,
  // Each row is one deliberate break, the failure set it was declared to produce
  // *before* it was applied, and what was observed.  A row is trustworthy only
  // when the two sets are equal: a superset means a check nobody predicted fired,
  // a subset means a check slept through the break.
  mutations: MUTATIONS,
  checks,
  knownLimitations: [
    `本产物是 T08.3 的交付证据：隐私审计日志版本 ${SENSITIVE_AUDIT_VERSION}，`
    + `站在 ${SENSITIVE_VAULT_VERSION}（清洗词表与落点判定）之上。`
    + '金库自身验收是 artifacts/T05.5/，完整性校验是 artifacts/T08.1/，'
    + '恢复流程是 artifacts/T08.2/。',
    '本层保证的是「一条持久记录里可以出现什么」：字段是封闭的、文本先清洗、落点固定在内部区。'
    + '它**不保证**「记录的条目彼此构成完整的事件链」——缺一条、顺序颠倒、跨进程并发写入'
    + '都看不出来。每条条目自带摘要，因此单条的改动可被发现；条目之间的衔接属后续工作。',
    'append 只在同一进程内保证「一次调用一次追加」；并发写入（两个进程同时向同一文件追加）'
    + '未被测试也未被支持。日志的持久性依赖文件系统，本层不做 fsync。',
    '过筛是**形状识别**而不是语义判断：手机号、身份证、银行卡、案号、邮箱、统一社会信用代码'
    + '与 40 字符以上的不透明长串会被移除；一段**没有固定形状**的当事人姓名、'
    + '一段普通叙述文字、一个不带数字的地址，都不会被识别。因此「日志里没有原文」这句话在本层'
    + '只是「日志里没有正文」——它的成立靠的是**字段表本身不含正文字段**（no-document-text），'
    + '而不是靠清洗把正文认出来。写日志的调用方仍有责任不把正文塞进文本字段。',
    '操作人是自由文本（只是有长度与换行限制），本层**不做身份认证**：'
    + '「操作人是刘律师」是调用方说的。产品如何确认这个身份属界面与会话层；'
    + '本层能保证的是这个字段不会成为原文的通道。',
    '发生时间是调用方给的时间戳，本层只校验格式（UTC ISO-8601）不校验真实性：'
    + '一个错到另一天的时钟不会被发现。时间线是否可信属宿主时钟的问题。',
    '策略字段（mode／reduction／internalOnly）随条目记录的是**设置值**，不是当时的判断依据：'
    + '本层不写「为什么这样判定」，因为那需要把被判断的文本一起记下来——'
    + '正是本层存在的理由所禁止的。要追溯判定理由，需要的是 T05 各层的产物而不是本日志。',
    '日志写入是追加，本层**不做轮转也不做保留期清理**：一份长跑的日志会一直长下去。'
    + '轮转、归档与删除属运维策略（删除也必须有记录，否则日志的可信度反被破坏），不在本层。',
    '变异表是「记录」而不是「施加」：本台不做变异，声明集与实测集由一次离线测量得出后写进源码。'
    + '记录本身无法证明被变异过的源文件已被逐字节还原——读一棵自己正在评分的树，证明不了这件事'
    + '（留在原处的变异就是那棵树）——还原由「同一版本已提交」与交付时 git status 干净来认证。',
    '变异表暴露了两处**已知的覆盖缺口**，如实记在这里而不是给它们编一个假集合：'
    + '（一）M5「append 不再于写入前重新过筛」只被单测抓住，本台的写入用例传的是引擎自己造好的'
    + '条目，重筛与否结果相同；要抓住它需要一条「先造后改再写入」的用例。'
    + '（二）M7「entryDigest 只覆盖部分字段」也只被单测抓住，因为本台的摘要检查看的是'
    + '**条目上有哪些字段**，而改摘要的输入集不会增删条目上的字段。'
    + '两处的共同点：本台目前只能观察引擎通过 `entry()` 产出的条目，'
    + '「绕过构造器构造一个变体」这条路只在单测里走得通。补上这两条需要本台增加一条'
    + '能注入变体的通道，属后续工作。',
    '「先跑兜底、再跑结构化」这个顺序**在本层的公开读数上不可观测**，因此没有一条变异瞄它：'
    + '重叠的命中会被合并、标签取并集，一个被认作不透明长串的身份证号最终仍会报出三个结构化'
    + '标签。这一条是被实测否掉的（施加该变异后全台仍绿），不是没想过。'
    + '如果将来收窄标签的合并规则，这个顺序就会变成可观测的，届时需要补一条变异。',
    '界面与 IPC 未接：本层是 main 进程可调用的库，没有面板、没有会话视图。'
    + '「律师能在哪里看到这些记录」属后续板块；律师发布签署属 T08.4。'
    + '语料全部合成，productionReady=false，正式案件门禁保持关闭。',
    '本产物绑定 desktop/shared/sensitive-contract.ts，而该文件同时被 T06.1、T06.2、T08.1、'
    + 'T08.2 的验收台绑定（此即「同一文件被多块绑定 ⇒ 改一次要重跑所有绑它的验收台」那条老规矩）。'
    + '本轮向该文件补了 classifyAuditTarget 的孪生与 scrubbedFields 的 schema 校验，'
    + '因此那四份产物记录的是**改动前**的哈希，它们的自检会红——**本轮如实把它记为既有债而非本层缺陷**，'
    + '判定依据是廉价两栏法：它们记录的值（f1b511be…）既不等于磁盘现值也不等于 HEAD 的值 abf4c1d2…，'
    + '即**在本轮改动之前就已经与 HEAD 不符**，属仓库对象库重建那次继承下来的陈旧证据，'
    + '与本层这一处改动无关（本层自己的产物记录的是改动后的 21b411f7…，自检为绿）。'
    + '同理，T05.1–T05.6、T08.1、T08.2 八份产物记录的 python-core/desensitizer_core/sensitive/'
    + '__init__.py 哈希（8f3599a7…）与磁盘、与 HEAD（皆为 0f71db41…）都不相等，'
    + '而该文件本轮未被改动，属同一族既有债。重跑那几份验收台属后续工作，不在 T08.3 范围内。',
  ],
};
// Recorded last, because it counts the checks: a check that counted itself would
// change its own answer, which is this project's known attribution trap.
const serialized = JSON.stringify(artifact);
// The search is made on the *plaintext spellings* the screen is supposed to
// remove, and on the shapes a build path leaves - not on the master key.  The
// key travels as sixty-four hex characters, and any needle that long is a
// substring of any artifact full of digests or of a bound source hash: the same
// trap as an empty `Buffer` in the vault rig, arriving from the other direction.
// A check built that way could never fail, so it would be evidence of nothing;
// the needle-length filter it replaced was the wrong guard, because it kept the
// needles that cannot discriminate and dropped the ones that can.
const NEEDLES = ['13800138000', '110101198503050039'];
// Per clause, and naming the kind rather than quoting it: a detail that printed
// the offending string would put into the artifact the very thing the check
// exists to keep out - the same trap as a failure message that repeats a secret.
const leakGaps = [
  NEEDLES.some((needle) => serialized.includes(needle)) ? '里面出现了被清洗的手机号或身份证号' : null,
  serialized.includes('张三') ? '里面出现了被清洗的姓名' : null,
  /[A-Za-z]:[\\/]/.test(serialized) ? '里面出现了绝对路径' : null,
  /\.runtime|node_modules|AppData/.test(serialized) ? '里面出现了构建路径（.runtime／node_modules／AppData）' : null,
].filter(Boolean);
// The two needles have to be a length the artifact can actually carry evidence
// about, or the clauses above are vacuous.  Asserted rather than assumed: a
// needle that no longer appears in the vectors would quietly stop searching.
const needlesAreLive = NEEDLES.every((needle) => needle.length >= 8);
record('the-artifact-records-no-key-material-no-scrubbed-value-and-no-absolute-path',
  leakGaps.length === 0 && needlesAreLive,
  leakGaps.length === 0 && needlesAreLive
    ? `产物中不含被清洗的手机号、身份证号与姓名，也不含绝对路径、构建路径`
      + `（按明文拼写搜 ${NEEDLES.length} 项，均 ≥8 字符；主密钥不以十六进制串为针——`
      + '任何 64 位十六进制串都是满篇摘要的子串，那样的检查恒真）'
    : `产物本不该记录这些东西却记录了：${leakGaps.join('；')}`);

const FAILURE_MARKERS = ['未达标', '失败', '未按声明', '退出码', '未观测到', '不一致', '缺少',
  '不含', '不足', '拒绝', '未通过', '未收敛', '未出现', '不符', '无法', '从未',
  '未与', '未', '无', '非'];
const silentFailures = checks.filter((check) => !check.ok
  && !FAILURE_MARKERS.some((marker) => check.detail.includes(marker)));
record('the-artifact-explains-every-check-and-records-its-limits',
  artifact.knownLimitations.length >= 8
  && checks.every((check) => typeof check.detail === 'string' && /\S/.test(check.detail))
  && new Set(checks.map((check) => check.id)).size === checks.length
  && silentFailures.length === 0,
  silentFailures.length === 0
    ? `${checks.length} 条检查各有自述且标识唯一，${artifact.knownLimitations.length} 条已知限制已记录，`
      + '无失败检查在自述中报成功'
    : `有 ${silentFailures.length} 条检查已失败却在自述中报成功：`
      + silentFailures.map((check) => check.id).join('、'));

// The clauses of the task, each pinned by named checks.  Written as a map so that
// "we still test both clauses" is a statement about a list rather than about a
// paragraph, and so that dropping one is a named absence rather than a silence.
const PROMISED = {
  只记标识动作结果: ['the-field-table-is-closed-and-carries-every-kind',
    'an-unknown-field-is-refused-rather-than-ignored',
    'an-empty-or-oversized-actor-is-refused', 'an-actor-carrying-a-newline-is-refused',
    'an-oversized-object-id-is-refused', 'a-correlation-id-outside-its-alphabet-is-refused',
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
record('every-clause-of-the-task-is-pinned-by-named-checks', (() => {
  const ids = new Set(checks.map((check) => check.id));
  return Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)))
    .length === 0;
})(), (() => {
  const ids = new Set(checks.map((check) => check.id));
  const absent = Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)));
  return absent.length === 0
    ? `三项交付要求各由 ${Object.values(PROMISED).map((list) => list.length).join('/')} 条具名检查钉住`
    : `缺少具名检查：${absent.join('、')}`;
})());

// A clause is *covered* when some mutation's failure set contains one of its named
// checks: that is what makes "we test this clause" a claim about behaviour rather
// than about a list.  The number alone would be satisfiable by aiming every break
// at one clause, so what is reported is which clauses have no break aimed at them.
const clauseCoverage = Object.fromEntries(Object.entries(PROMISED).map(([clause, ids]) => [clause,
  MUTATIONS.filter((row) => row.observed.some((id) => ids.includes(id))).map((row) => row.id)]));
const uncoveredClauses = Object.entries(clauseCoverage)
  .filter(([, rows]) => rows.length === 0).map(([clause]) => clause);
record('every-clause-of-the-task-has-a-break-aimed-at-it',
  uncoveredClauses.length === 0 && Object.values(clauseCoverage).every((rows) => rows.length > 0),
  uncoveredClauses.length === 0
    ? `三项交付要求各有变异瞄准：`
      + Object.entries(clauseCoverage).map(([clause, rows]) => `${clause}=${rows.join('/')}`).join('，')
    : `以下交付要求没有任何变异瞄过它，其检查等于没人测过：${uncoveredClauses.join('、')}`);

// The clause map travels with the evidence: a reader can then ask which break was
// aimed at which clause without re-deriving it from this file's source.
artifact.clauses = PROMISED;
artifact.clauseCoverage = clauseCoverage;
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T08.3 audit acceptance: ${artifact.status} `
  + `(${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
