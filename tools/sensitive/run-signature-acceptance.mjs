// T08.4 acceptance: the lawyer's release signature - the reviewer, the rule
// version, the safety report and the material hashes, recorded against one
// published version.
//
// Why this is a separate artifact from `artifacts/T08.1/` through
// `artifacts/T08.3/`.  The verifier asks whether a stored mapping can be
// trusted, the recovery flow hands a plaintext back under confirmation, and the
// audit log records what happened.  None of them answers the question a release
// actually turns on: *who put their name to this version, under which rules,
// having seen which safety report, over which bytes*.  That is a claim about
// four other documents at once, and three of the four are claims this layer must
// **re-derive rather than copy**:
//
//   * the rule version is read out of the engine's own catalogue - there is no
//     parameter through which a caller could assert it;
//   * the safety report is *attested*: its digest is recomputed, and its body
//     never enters the record;
//   * the material root is recomputed from the bytes on disk, never taken from
//     the manifest it is checking.
//
// The one clause that is not a re-derivation is the reviewer, and it is the
// clause where this layer deliberately diverges from T08.3.  The audit log
// screens and *rewrites*; a signature screens and *refuses*.  A signature
// asserts who, so laundering a reviewer would leave a record naming a person the
// screen had to edit to make storable.  The same screen, the same input, two
// policies - and that pairing is what makes "the reviewer is a gate" a
// measurement rather than a word.
//
// Seven grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The harness returns each
//   case's declaration and its observation **side by side and uncompared**, and
//   the comparison below is this file's - a battery that graded itself would be
//   reporting its own arithmetic as a measurement of the engine;
// * every count that decides a check is taken from the disk or from the engine's
//   own counters rather than from a flag the layer sets, because "it wrote
//   nothing" and "it never tried" leave the world in exactly the same state;
// * the artifact carries counts, fingerprints and check ids, never a record's
//   text and never a value the screen removed.  A vector's input travels as a
//   fingerprint for exactly this reason: a vector's input is raw text by
//   definition;
// * a check must not count itself;
// * the mutation record is graded, and the control is what makes it meaningful;
// * a clause is covered only when some mutation's failure set contains one of the
//   clause's named checks.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitiveSignatureContract, sensitiveSignatureContractSchema,
  sensitiveSignCodeSchema, sensitiveSignMessages, classifySignatureTarget,
  classifySignatureReviewer, scrubAuditText, SENSITIVE_SIGN_CODES,
  SENSITIVE_SIGN_STEPS, SENSITIVE_SIGN_FIELDS, SENSITIVE_SIGN_FIELD_KINDS,
  SENSITIVE_SIGN_STEP_KINDS, SENSITIVE_SIGN_SCRUBBED_FIELDS,
  SENSITIVE_SIGN_SCREEN_POLICY, SENSITIVE_SIGN_SCREEN_POLICIES,
  SENSITIVE_SIGN_FIELD_RULES, SENSITIVE_SIGN_SECTION, SENSITIVE_SIGN_NAME,
  SENSITIVE_SIGN_MANIFEST_NAME, SENSITIVE_SIGN_VERSION, SENSITIVE_SIGN_RECORD_VERSION,
  SENSITIVE_SIGN_MANIFEST_KEYS, SENSITIVE_SIGN_PROVENANCE_KEYS,
  SENSITIVE_SIGN_MATERIAL_KEYS, SENSITIVE_SIGN_REPORT_KEYS,
  SENSITIVE_SIGN_REPORT_STATS_KEYS, SENSITIVE_SIGN_REVIEWER_PATTERN,
  SENSITIVE_SIGN_CORRELATION_PATTERN, SENSITIVE_PUBLISH_ROOT_NAME,
  SENSITIVE_VAULT_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
// Every source the measured behaviour passes through.  This layer stands on the
// screen and on the destination classifier, so those two are bound as surely as
// this layer's own file: a change to `audit.scrub` would change which reviewers
// are refusable, and a change to the vault's classifier would change where the
// ledger may land.  The harness and the pin generator are bound because the
// readings were taken through them, and the unit suite because this rig runs it
// and reports its count.
//
// `publish/atomic_release.py` is deliberately *not* here.  This layer repeats two
// of that module's rules rather than importing them (`content_root`, `is_inside`),
// and what certifies that the repetition has not become a second answer is a
// product test, not this artifact - so binding the publisher here would claim a
// dependency the package does not have.
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/vault.py',
  'python-core/desensitizer_core/sensitive/audit.py',
  'python-core/desensitizer_core/sensitive/signature.py',
];
const unitSuites = ['test_sensitive_signature.py'];
const artifactPath = join(root, 'artifacts/T08.4/release-signature-acceptance.json');
const contractPinPath = 'contracts/sensitive/release-signature-v1.json';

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
// Deliberate breaks, each with the failure set it was *declared* to produce
// before the edit and the failure set that was actually observed.  The project's
// rule since T06.3 is that those two sets must be equal: a superset means a check
// nobody predicted fired (and a reader cannot tell which of the two was wrong), a
// subset means a check slept through the break it exists to catch.  At least one
// row is a control - a change that must turn nothing red - because a battery that
// reported every run as broken would also produce equal sets.
//
// The rows are aimed rather than merely numerous: each of the five clause groups
// has to have at least one break aimed at it, and the map near the foot of this
// file is graded against the observed sets instead of the aim being asserted in
// this comment, where it would rot the moment a row was re-pointed.
//
// These are recorded rather than re-applied: a check that mutated the sources
// while grading them would be grading a tree it had just changed.
//
// The table below is one offline measurement typed in.  `declared` is the set the
// break was *aimed* at and `observed` is what the run reported, and the two are
// kept as separate fields rather than one so that "they are equal" remains a
// comparison the file performs instead of a claim the file makes.  Each `note`
// has to answer "why exactly these, and not one more or one fewer": that is the
// question that separates a measured failure set from a plausible-looking list,
// and the one the project has been burned by answering with "the measurement says
// so" when the probe itself was broken.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'M1',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '复核人的策略由 refuse 改成 rewrite（门变成改写）',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'an-identifier-shaped-telephone-number-is-caught-by-the-screen',
      'the-same-screen-gates-the-reviewer-and-rewrites-the-handle',
      'both-languages-classify-the-reviewer-the-same-way',
      'the-pin-is-the-python-engines-own-contract',
      'the-boards-own-generator-refuses-a-stale-pin'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'an-identifier-shaped-telephone-number-is-caught-by-the-screen',
      'the-same-screen-gates-the-reviewer-and-rewrites-the-handle',
      'both-languages-classify-the-reviewer-the-same-way',
      'the-pin-is-the-python-engines-own-contract',
      'the-boards-own-generator-refuses-a-stale-pin'],
    note: '这一条把本层与 T08.3 的**有意分叉**撤销：门变回改写，于是一个签名会记录一个'
      + '被过筛编辑过的人。声明七条的理由：单测里「手机号形状的标识必须被拒」那条红；'
      + '电池里该用例声明 REVIEWER_INVALID 而实得 null（every-case-observed-…）；'
      + '两条具名检查直接读复核人这一侧（an-identifier-shaped-… 以及 the-same-screen-…——'
      + '**后者正是本轮发现并修掉的一个洞**：它原先只比对策略表，不比对该字段的实测，'
      + '因此这条变异第一次施加时它是绿的，而它的自述却在宣称复核人被拒。'
      + '把复核人的拒绝从「表里写的」变成「用例测到的」之后它才红，'
      + '这也是它现在出现在本行、而不是像上一轮那样缺席的原因）；'
      + '两个语言的对表在同一个向量上分叉（both-languages-…）；'
      + '策略表是契约的一部分，改了它 pin 不再等于引擎自己的打印（the-pin-is-…），'
      + '而本板块自带的生成器 --check 也因此拒绝（the-boards-own-generator-…）。'
      + '**这条变异改的是策略而不是字段表**：把 reviewer 从过筛字段里删掉会让包在导入时'
      + '就断言失败、整套东西变成崩溃级联，那是「一个无效的变异不是一条检查失败」。' },
  { id: 'M2',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '规则版本变成调用方可以传入的参数',
    declared: ['unit-test_sensitive_signature',
      'the-rule-version-is-read-out-of-the-engine-rather-than-taken-from-the-caller'],
    observed: ['unit-test_sensitive_signature',
      'the-rule-version-is-read-out-of-the-engine-rather-than-taken-from-the-caller'],
    note: '**这条变异的行为对任何不传该参数的调用方毫无影响**——默认路径一字未改，'
      + '因此 33 个电池用例、全部产物读数与其余单测断言都不动，'
      + 'every-case-observed-… 仍然绿。能看见它的只有两处「读形状而不读结果」的地方：'
      + '单测里用内省读出记录函数参数表的那条，和本台同名的具名检查。'
      + '这在别处是缺点，在这里恰恰是全部要点：一个「规则版本读自引擎目录」的主张，'
      + '若只能靠行为来测，就永远测不出「有人给它开了一个入口」——'
      + '而入口的后果不是某次签署出错，是此后每一次签署都可以由调用方声明规则版本。'
      + '「恰好两条」是实测结果：第三条检查（记录里确实有这两个规则字段）在入口被打开时'
      + '仍然成立，因为它测的是记录的内容而不是入口的存在。' },
  { id: 'M3',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '被阻断的报告改报「漂移」（三态塌成两态）',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-self-consistent-report-that-says-no-is-refused-as-blocked',
      'a-report-that-has-not-converged-is-refused-as-blocked',
      'the-three-report-states-are-three-distinguishable-names'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-self-consistent-report-that-says-no-is-refused-as-blocked',
      'a-report-that-has-not-converged-is-refused-as-blocked',
      'the-three-report-states-are-three-distinguishable-names'],
    note: '三态塌成两态。声明六条：单测里 BLOCKED 那两条断言；'
      + '电池里两个 BLOCKED 用例（自洽但说不、以及未收敛）声明 REPORT_BLOCKED 而实得 REPORT_DRIFT'
      + '（every-case-observed-…）；REPORT_BLOCKED 于是在整个电池里不再被任何用例触发'
      + '（every-named-refusal-…，「定义了却到不了」）；两条具名检查各自盯住一个 BLOCKED 用例；'
      + '以及那条只断言三个名字互不相同的检查——它红在「数量从三变二」上。'
      + '**ABSENT 那一态不受影响**：它由「清单没有绑定报告」决定，与报告内容无关，'
      + '所以塌的正好是「文档自相矛盾」与「文档自洽但说不」这两种需要不同下一步的处置。' },
  { id: 'M4',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '报告摘要改为信任清单绑定的值，不再重算',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'a-report-whose-body-was-edited-after-its-digest-is-refused'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'a-report-whose-body-was-edited-after-its-digest-is-refused'],
    note: '只有一条用例能看见它，而这不是覆盖不足：在诚实的发布上，「按正文重算」与'
      + '「抄清单绑定的值」得到的是同一个字符串，因此其余 32 个用例、全部产物读数与'
      + '「报告以摘要加两个计数与会」那条检查都不动。唯一能分开两种做法的是'
      + '**正文在摘要写定之后被改过**的那个用例——单测里有它的同名断言，'
      + '电池里它声明 DRIFT 而实得 null（every-case-observed-…），具名检查直接读它。'
      + '这正是「重算而不是比对」这条设计要求能被测量的全部理由：'
      + '一份存下来的校验和，如果只被拿来比较而不被重算，它证明的是**存储**，不是**内容**。' },
  { id: 'M5',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '材料根改为从清单抄写，不再从盘上重算',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'the-material-root-is-recomputed-rather-than-taken-from-the-manifest'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'the-material-root-is-recomputed-rather-than-taken-from-the-manifest'],
    note: '与 M4 同形：诚实发布上抄来的根与算出来的根相等，于是只有'
      + '「清单里的 contentDigest 与盘上不一致」那个用例能看见它——'
      + '单测同名断言、电池里该用例声明 REFUSED 而实得 null、具名检查各一。'
      + '**注意另一条同名的具名检查仍然绿**：它盯的是（一）本层源码里没有一行引用发布层，'
      + '（二）诚实记录里的材料根等于本台在产物侧独立算出的值。'
      + '在 M5 之下这两条都成立——本层仍然没有依赖发布层，而清单里的值与盘上仍然一致。'
      + '两条检查因此测的是**不同的东西**：一条测这个数**是谁给的**，一条测它**此刻是否还成立**，'
      + '而这条变异只打红后者。这也是「两条名字相近的检查」不算冗余的一个实例。' },
  { id: 'M6',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '写入前不再读台账（一个版本可以被签第二次）',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-version-that-already-has-a-signature-cannot-be-signed-again',
      'a-ledger-that-cannot-be-read-is-not-the-same-as-one-that-cannot-be-written'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-version-that-already-has-a-signature-cannot-be-signed-again',
      'a-ledger-that-cannot-be-read-is-not-the-same-as-one-that-cannot-be-written'],
    note: '不读台账，唯一性规则随之消失。声明五条：单测；电池里已经签过的版本那个用例声明'
      + 'ALREADY_SIGNED 而实得 null（every-case-observed-…）；ALREADY_SIGNED 不再被任何用例触发'
      + '（every-named-refusal-…）；具名检查直接读它。**第五条是这条变异最值钱的读数**：'
      + '不读台账之后，一份损坏的台账也能被追加成功，于是「读到了但读不懂」'
      + '与「根本没读」两种状态塌成一态，而区分这两种状态的那条检查正是为此存在——'
      + '它证明那条检查测的是**读台账这件事**，不是台账的内容。' },
  { id: 'M7',
    file: 'python-core/desensitizer_core/sensitive/vault.py',
    change: '落点判定不再拒绝发布区（本层是委托金库的）',
    declared: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'the-publish-area-is-refused-even-with-the-right-section',
      'a-forbidden-destination-leaves-no-half-written-file',
      'both-languages-answer-the-destination-question-the-same-way',
      'a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code'],
    observed: ['unit-test_sensitive_signature', 'every-case-observed-exactly-what-it-declared',
      'the-publish-area-is-refused-even-with-the-right-section',
      'a-forbidden-destination-leaves-no-half-written-file',
      'both-languages-answer-the-destination-question-the-same-way',
      'a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code'],
    note: '**这条变异改的是金库，不是本层**，而它照样打红本台六条检查——'
      + '这就是「本层把落点判定的次序委托给金库」为真的实测证据：'
      + '若本层自己实现了一遍判定，改金库不会动这里分毫；'
      + '若本层只是**照抄**了一遍判定，那么两侧会在同一处一起错，对表反而是绿的。'
      + '六条：单测；电池里发布区用例声明 TARGET_FORBIDDEN 而实得 null；'
      + '具名检查「发布区即便带着正确的分区也被拒」；'
      + '「被拒的落点不留半个文件」——它现在不再被拒，于是文件**真的落在了发布区**，'
      + '这是这条变异最坏的后果；两语言落点对表分叉（both-languages-…）；'
      + '以及「两种错法都错」的用例现在按另一个原因被拒（a-destination-wrong-in-both-ways-…）。' },
  { id: 'M8',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '台账以覆盖方式打开而不是追加',
    declared: ['the-ledger-accumulates-across-signatures'],
    observed: ['the-ledger-accumulates-across-signatures'],
    note: '这是全表唯一的单元素失败集，**而它只能是单元素**：'
      + '诚实的第一次写入、以及「已签过的版本再签一次被拒」那条路径，'
      + '在追加与覆盖两种写法下留下的是同一份文件；'
      + '唯一能分开它们的是往同一份台账里签进**两个不同版本**之后数行数，'
      + '而「一个版本签一次」这条规则恰恰排除了用同一版本做这件事，'
      + '所以这份两行的台账只存在于本台的开头读数里，电池里根本造不出来。'
      + '失败集很小不等于覆盖不足，它是「唯一性规则把可观察面收窄到这个程度」的读数。'
      + '（这条失败自述第一稿写的是「两次签署后台账为 2 行」，'
      + '措辞里没有一个失败标记词，元检查因此把这条**通过**的检查判红——'
      + '**元检查是有效的，不是装饰**；改成「未累积，只有 N 行：第二次写入覆盖了第一次」后两处都绿。）' },
  { id: 'M9',
    file: 'desktop/shared/sensitive-contract.ts',
    change: 'TS 孪生去掉复核人的门（只改 TS）',
    declared: ['both-languages-classify-the-reviewer-the-same-way'],
    observed: ['both-languages-classify-the-reviewer-the-same-way'],
    note: '只改 TS，Python 一字未动，因此电池、单测、产物读数与 pin 全都不动。'
      + '唯一能看见它的是那条把同一批向量同时交给两种语言的对表。'
      + '**这一条是「两语言是一份规则写了两遍」这个主张的实测下限**：'
      + '它诚实地说明该主张的全部证据集中在一条检查上——'
      + '删掉那条检查，这个主张就没有证据了。'
      + '这也正是它必须留在表里的原因：一个只有一个读数的断言，'
      + '如果没人给它施加一次变异，就没人知道那个读数是否真的盯着它。' },
  { id: 'M10',
    file: 'desktop/shared/sensitive-contract.ts',
    change: 'TS 字段表里删掉 ruleSetVersion（只改 TS 声明）',
    declared: ['the-field-table-is-closed-and-every-kind-is-represented',
      'the-record-digest-covers-every-field-but-itself', 'the-pin-passes-its-own-schema',
      'a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
      'the-pin-and-the-typescript-document-are-the-same-document'],
    observed: ['the-field-table-is-closed-and-every-kind-is-represented',
      'the-record-digest-covers-every-field-but-itself', 'the-pin-passes-its-own-schema',
      'a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
      'the-pin-and-the-typescript-document-are-the-same-document'],
    note: '删掉**一个**声明项，五条检查变红，这就是「字段表被三向绑定」的意思：'
      + 'TS 声明对引擎自述（the-field-table-…）、摘要字段的覆盖面（the-record-digest-…）、'
      + 'pin 对 TS schema（the-pin-passes-its-own-schema）、'
      + 'schema 的 superRefine 对字段缺失的拒绝（a-pin-that-moved-…）、'
      + '以及两份文档的逐字段相等（the-pin-and-the-typescript-document-…）。'
      + '**注意 the-rule-version-is-read-out-of-the-engine-… 仍然绿**：'
      + '它测的是引擎构造函数里没有入口，删掉一份声明不会给它开入口。'
      + '同一个交付要求的两半各归各管：M2 打的是引擎那个入口，'
      + '而声明表这一半由字段表的三向绑定盯着（本行就是打向那里的一记），'
      + '两半都不是靠对方那条检查顺带证明的。' },
  { id: 'M11',
    file: 'python-core/desensitizer_core/sensitive/signature.py',
    change: '对照：只加一行注释，不改任何行为',
    declared: [],
    observed: [],
    note: '对照行。声明与实测都是空集，因此上表十处非空命中不是「随便改点什么都会红」。'
      + '它放在表末且**不瞄准任何交付要求**——否则「每项交付要求都有变异瞄准」'
      + '就可能被对照这条凑数满足，那条检查也就失去了意义。' },
];

// ---------------------------------------------------------------------------
// The unit suite, run first so a broken engine stops the rig early.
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
  const result = run(['tools/sensitive/sensitive_harness.py', 'signature'],
    JSON.stringify({ op: 'battery', label: 'acceptance',
      scratch: join(root, '.runtime/tmp-signature-acceptance') }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const records = battery?.records ?? [];
const control = battery?.control ?? {};

record('the-battery-runs', battery !== null && records.length >= 25,
  battery === null
    ? '电池未产出可解析的 JSON（扫描台故障而非引擎失败）'
    : `电池跑出 ${records.length} 个用例，每个都带声明与实测`);

// The comparison is made here rather than in the harness, and it is a comparison
// of *every* key the case declared.  The harness echoes each declaration back as
// a resolved reading (`observed.declared`), so a key that names nothing is a
// harness fault rather than an agreement - and each key is read out of the
// observation it names (``record.reviewer`` from the record, ``residue`` from the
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
    ? `${records.length} 个用例的实测与事前声明逐键相等（含记录内容、落盘残留清单与失败码）`
    : `不符的用例：${disagreements.slice(0, 4).join('; ') || '无'}`
      + `${missingReadings.length ? `；${missingReadings.length} 个声明没有对应的读数：`
        + `${missingReadings.slice(0, 3).join('、')}` : ''}`
      + `${silentCases.length ? `；${silentCases.length} 个用例没有声明任何期望` : ''}`);

// The control that makes the battery discriminating: a battery in which every
// case refuses would agree with declarations that all say "refused", so at least
// one case has to succeed and to have produced a record.  The threshold is the
// count this battery actually has rather than a round number: the three cases that
// build a record are the honest one and the two halves of the screen-policy pair,
// and a fourth would mean a case was added without deciding what it measures.
const honestCases = records.filter((entry) => entry.declared.refused === null
  && entry.observed.refused === null && entry.observed.record !== null);
record('the-battery-contains-a-case-that-succeeds', honestCases.length >= 3,
  honestCases.length >= 3
    ? `${honestCases.length} 个用例真的造出了记录（${honestCases.map((e) => e.caseId).join('、')}），`
      + `而 ${records.length - honestCases.length} 个用例按名拒绝——`
      + '「都被拒绝」因此不是本电池的普遍答案'
    : `只有 ${honestCases.length} 个用例造出记录，电池无法区分「全拒绝」与「按名拒绝」`);

// Every code in the vocabulary has a case that raises it.  Without this the set of
// named refusals is a list with no implementation behind part of it, which is this
// project's recurring "defined but never reached" fault.
const observedCodes = new Set(records.map((entry) => entry.observed.refused).filter(Boolean));
const unexercised = SENSITIVE_SIGN_CODES.filter((code) => !observedCodes.has(code));
record('every-named-refusal-was-actually-raised', unexercised.length === 0,
  unexercised.length === 0
    ? `${SENSITIVE_SIGN_CODES.length} 个失败码各有用例真的触发过`
    : `以下失败码在电池中从未触发：${unexercised.join('、')}`);

const caseById = new Map(records.map((entry) => [entry.caseId, entry]));
const observedFor = (id) => caseById.get(id)?.observed ?? null;

// The four clauses and the ledger they are written to, as the pin declares them.
// Read from the pin rather than restated, so a re-arranged vocabulary is a
// boundary change that this file has to follow rather than a string that can
// drift away from the engine.
const declaredFields = SENSITIVE_SIGN_FIELDS.map((field) => field.name);
const honestRecord = observedFor('honest')?.record ?? null;

// ---------------------------------------------------------------------------
// Clause 1 - 复核人: the reviewer is an identifier, and the screen gates it.
//
// The layer's divergence from T08.3 lives here.  The audit log rewrites what the
// screen touches; a signature refuses, because a signature asserts *who*.
// ---------------------------------------------------------------------------
const REVIEWER_REFUSALS = {
  'a-name-is-refused-because-a-signature-names-an-identifier': 'reviewer-name-refused',
  'an-identifier-shaped-telephone-number-is-caught-by-the-screen': 'reviewer-phone-refused',
  'an-empty-reviewer-is-refused': 'reviewer-empty-refused',
  'a-reviewer-outside-the-permitted-alphabet-is-refused': 'reviewer-space-refused',
};
for (const [checkId, caseId] of Object.entries(REVIEWER_REFUSALS)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === 'SENSITIVE_SIGN_REVIEWER_INVALID';
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 REVIEWER_INVALID`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，`
      + '期望 SENSITIVE_SIGN_REVIEWER_INVALID）');
}

const tooLongReviewer = observedFor('reviewer-too-long-refused');
record('an-oversized-reviewer-is-refused-by-the-length-bound',
  tooLongReviewer?.refused === 'SENSITIVE_SIGN_REVIEWER_INVALID'
  && (control.limits?.reviewerChars ?? 0) > 0,
  tooLongReviewer?.refused === 'SENSITIVE_SIGN_REVIEWER_INVALID'
    ? `一个超过 ${control.limits?.reviewerChars} 字符的复核人被拒绝——`
      + '长度上限不是装饰，它挡住的是「用一整段说明当复核人」'
    : `超长复核人未被拒绝（实得 ${JSON.stringify(tooLongReviewer?.refused ?? null)}）`);

// The pairing that makes "the reviewer is a gate" measurable rather than a word.
// One screen, one input shape, two policies: the identifier survives because
// nothing was found in it, the handle is laundered because its policy is
// `rewrite`, and a telephone number in the reviewer's place is refused outright.
// Without this pair, a layer that refused everything the screen touched would look
// identical to one with two policies.
const rewritten = observedFor('correlation-rewritten-not-refused');
const untouched = observedFor('reviewer-identifier-not-rewritten');
const gated = observedFor('reviewer-phone-refused');
const rewrittenTo = rewritten?.record?.correlationId ?? null;
// All three readings are needed, and the third is the one this check used to
// *assert in prose* without measuring: the pairing is "the same screen, the same
// input, two answers", so the reviewer's answer has to be read off a case rather
// than inferred from the policy table.  A table comparison says which policy was
// declared; only the case says which policy was applied - and a rig that reported
// the first as the second would go green on a layer that gated nothing at all.
record('the-same-screen-gates-the-reviewer-and-rewrites-the-handle',
  rewritten?.refused === null && rewrittenTo === control.redaction
  && untouched?.refused === null && untouched?.record?.reviewer === 'lawyer-001'
  && gated?.refused === 'SENSITIVE_SIGN_REVIEWER_INVALID'
  && sameData(SENSITIVE_SIGN_SCREEN_POLICY,
    [{ field: 'reviewer', policy: 'refuse' }, { field: 'correlationId', policy: 'rewrite' }]),
  rewritten?.refused === null && rewrittenTo === control.redaction
    && gated?.refused === 'SENSITIVE_SIGN_REVIEWER_INVALID'
    ? `同一段手机号放进关联编号被改写为「${control.redaction}」，`
      + `同一段手机号放进复核人则被拒绝为 ${gated.refused}`
      + '——同一个过筛，两种策略，一次输入，且两侧都是实测的'
    : `两种策略未被区分（关联编号实得 ${JSON.stringify(rewrittenTo)}，`
      + `复核人实得 ${JSON.stringify(gated?.refused ?? null)}，`
      + `合规标识实得 ${JSON.stringify(untouched?.record?.reviewer ?? null)}）`);

record('the-reviewer-reaches-the-record-unmangled',
  honestRecord?.reviewer === 'lawyer-001'
  && observedFor('reviewer-identifier-not-rewritten')?.record?.reviewer === 'lawyer-001',
  honestRecord?.reviewer === 'lawyer-001'
    ? '合规的复核人标识原样进入记录，没有被过筛改动——「门」不是「改写」'
    : `复核人未被原样落盘（实得 ${JSON.stringify(honestRecord?.reviewer ?? null)}）：`
      + '一个签名断言的是「谁」，被清洗过的复核人等于记录了一个经过编辑的人');

const HANDLE_CASES = {
  'a-handle-outside-its-alphabet-is-refused-rather-than-screened': 'correlation-bad-char',
  'an-empty-handle-is-refused': 'correlation-empty',
};
for (const [checkId, caseId] of Object.entries(HANDLE_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === 'SENSITIVE_SIGN_CORRELATION_INVALID';
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 CORRELATION_INVALID`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}）`);
}

const malformedTime = observedFor('time-malformed');
record('a-timestamp-off-its-declared-format-is-refused',
  malformedTime?.refused === 'SENSITIVE_SIGN_TIME_INVALID',
  malformedTime?.refused === 'SENSITIVE_SIGN_TIME_INVALID'
    ? '一个不是 UTC ISO-8601 的签署时间被拒绝，而不是被规范化成另一个时刻'
    : `非约定格式的时间未被拒绝（实得 ${JSON.stringify(malformedTime?.refused ?? null)}）`);

const unknownField = observedFor('unknown-field-refused');
record('an-unknown-field-is-refused-rather-than-ignored',
  unknownField?.refused === 'SENSITIVE_SIGN_FIELD_UNKNOWN',
  unknownField?.refused === 'SENSITIVE_SIGN_FIELD_UNKNOWN'
    ? '一个带 documentText（整篇原文）的记录被 FIELD_UNKNOWN 拒绝：多余键不是可以顺手丢掉的装饰'
    : `带未知字段的记录未被拒绝（实得 ${JSON.stringify(unknownField?.refused ?? null)}）`);

// ---------------------------------------------------------------------------
// Clause 2 - 规则版本: the rules are read out of the engine, not supplied.
//
// The claim "there is no way to tell the engine which rules you signed under" is
// a claim about the constructor's *signature*.  It is therefore read off the
// signature instead of being asserted in prose, and the two recorded values are
// compared against the engine's own catalogue rather than against a literal
// written here - a literal would attest this file, not the engine.
// ---------------------------------------------------------------------------
const parameters = control.recordParameters ?? null;
const ruleParameters = (parameters ?? []).filter((name) =>
  ['version', 'rule', 'policy'].some((word) => name.toLowerCase().includes(word)));
record('the-rule-version-is-read-out-of-the-engine-rather-than-taken-from-the-caller',
  parameters !== null && ruleParameters.length === 0
  && honestRecord?.ruleSetVersion === control.engineRuleSetVersion
  && honestRecord?.policyVersion === control.enginePolicyVersion,
  parameters === null
    ? '未取到构造器的参数表读数'
    : ruleParameters.length === 0
      ? `构造器 ${parameters.length} 个参数（${parameters.join('、')}）里没有一个名为版本／规则／策略，`
        + `而记录里的 ${honestRecord?.ruleSetVersion} 与 ${honestRecord?.policyVersion} `
        + '正是引擎自己的目录值——调用方无从声明自己签的是哪一套规则'
      : `构造器带有可以传入规则版本的参数，未把规则锁在引擎内：${ruleParameters.join('、')}`);

record('the-two-rule-fields-are-recorded-in-the-record-itself',
  typeof honestRecord?.ruleSetVersion === 'string'
  && typeof honestRecord?.policyVersion === 'string'
  && honestRecord.ruleSetVersion.length > 0
  && honestRecord.policyVersion !== honestRecord.ruleSetVersion,
  typeof honestRecord?.ruleSetVersion === 'string'
    ? `规则版本与策略版本都随记录落盘（${honestRecord?.ruleSetVersion}／`
      + `${honestRecord?.policyVersion}）——读者不必去问一个可能已经变了的目录`
    : '规则版本没有被写进记录本身');

// ---------------------------------------------------------------------------
// Clause 3 - 安全报告: three distinguishable states, and a digest rather than a copy.
// ---------------------------------------------------------------------------
const REPORT_STATES = {
  'a-release-without-a-safety-report-cannot-be-signed': ['report-absent',
    'SENSITIVE_SIGN_REPORT_ABSENT'],
  'a-report-that-contradicts-the-manifest-is-refused-as-drift': ['report-digest-tampered',
    'SENSITIVE_SIGN_REPORT_DRIFT'],
  'a-report-naming-another-release-is-refused-as-drift': ['report-wrong-release',
    'SENSITIVE_SIGN_REPORT_DRIFT'],
  'a-report-of-an-unrecognised-shape-is-refused-as-drift': ['report-extra-key',
    'SENSITIVE_SIGN_REPORT_DRIFT'],
  // The case that separates "the digest is recomputed" from "the digest is
  // compared": the body was edited and the claimed digest left alone, so the two
  // stored values still agree with each other and only a recomputation notices.
  'a-report-whose-body-was-edited-after-its-digest-is-refused': ['report-body-edited',
    'SENSITIVE_SIGN_REPORT_DRIFT'],
  'a-self-consistent-report-that-says-no-is-refused-as-blocked': ['report-blocked-refused-references',
    'SENSITIVE_SIGN_REPORT_BLOCKED'],
  'a-report-that-has-not-converged-is-refused-as-blocked': ['report-blocked-unconverged',
    'SENSITIVE_SIGN_REPORT_BLOCKED'],
};
for (const [checkId, [caseId, code]] of Object.entries(REPORT_STATES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

// The three states have to be three *different* names, or a reader cannot tell
// whether to regenerate the report, re-plan the release, or fix the document.
// The check reads the vocabulary and the observed codes together: a vocabulary of
// three names with only two reachable is a list with a hole in it.
const reportCodes = SENSITIVE_SIGN_CODES.filter((code) => code.includes('_REPORT_'));
record('the-three-report-states-are-three-distinguishable-names',
  reportCodes.length === 3 && reportCodes.every((code) => observedCodes.has(code))
  && new Set(reportCodes).size === 3
  && !sameData(observedFor('report-absent')?.refused, observedFor('report-digest-tampered')?.refused)
  && !sameData(observedFor('report-digest-tampered')?.refused,
    observedFor('report-blocked-refused-references')?.refused),
  reportCodes.length === 3 && reportCodes.every((code) => observedCodes.has(code))
    ? `报告的三种状态各有其名（${reportCodes.map((code) => code.replace('SENSITIVE_SIGN_REPORT_', ''))
      .join('／')}），三种都在电池里真的触发过——合并任意两种都会丢掉`
      + '「该重生成报告、该重做发布、还是该修文档」这个区别'
    : `报告状态不是三种可分辨的名字：声明 ${JSON.stringify(reportCodes)}，`
      + `其中在电池里触发过的是 ${JSON.stringify([...observedCodes].filter((c) => c.includes('REPORT'))) }`);

// The report is attested, not attached: what the record carries is the report's
// digest and two counts.  If the body travelled too, the signature would be a
// second copy of a document this layer has no business duplicating - and the
// digest is the thing the manifest already binds, so the two can be compared.
record('the-report-is-attested-as-a-digest-and-two-counts-rather-than-attached',
  honestRecord !== null
  && honestRecord.reportDigest === control.reportDigestFromManifest
  && ['documents', 'findings', 'byKind', 'byFamily', 'stats', 'publishVersion']
    .every((key) => !(key in honestRecord))
  && honestRecord.reportDocumentCount === 1 && honestRecord.reportRefusedCount === 0,
  honestRecord !== null
    ? `记录只带报告的摘要与两个计数（文档 ${honestRecord.reportDocumentCount}、`
      + `被拒引用 ${honestRecord.reportRefusedCount}），且摘要与清单绑定的一致——`
      + '签名是一份**关于**报告的主张，不是报告的第二份拷贝'
    : '未取到诚实记录');

// ---------------------------------------------------------------------------
// Clause 4 - 材料哈希: recomputed from the bytes, never copied from the manifest.
// ---------------------------------------------------------------------------
const MATERIAL_CASES = {
  'a-material-whose-bytes-moved-is-refused': ['material-bytes-moved',
    'SENSITIVE_SIGN_MATERIAL_MISMATCH'],
  'a-material-that-is-gone-is-refused': ['material-missing',
    'SENSITIVE_SIGN_MATERIAL_MISSING'],
  'a-count-that-disagrees-with-the-entries-is-refused': ['material-count-disagrees',
    'SENSITIVE_SIGN_MATERIAL_MISMATCH'],
  // Every material present and each one's own bytes matching, while the manifest's
  // *summary* of the tree is wrong.  Without this case a layer that copied
  // `contentDigest` into the record would pass every other material reading: on an
  // honest release the copied value and the recomputed one are the same string.
  'the-material-root-is-recomputed-rather-than-taken-from-the-manifest':
    ['material-root-disagrees', 'SENSITIVE_SIGN_MATERIAL_MISMATCH'],
  'a-path-that-climbs-out-of-the-release-is-refused-before-the-filesystem-is-asked':
    ['material-path-escapes', 'SENSITIVE_SIGN_MATERIAL_MISMATCH'],
};
for (const [checkId, [caseId, code]] of Object.entries(MATERIAL_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

record('the-material-root-is-recomputed-from-the-bytes-rather-than-copied',
  (control.materialRootMatchesManifest ?? false) === true
  && (honestRecord?.materialRoot ?? null) !== null
  && honestRecord.materialRoot === control.materialDigestFromManifest
  && honestRecord.materialCount === control.materialEntryCount,
  control.materialRootMatchesManifest
    ? `诚实用例的材料根（${String(honestRecord?.materialRoot).slice(0, 16)}…，`
      + `${honestRecord?.materialCount} 项材料）等于清单自己的 contentDigest——`
      + '但它是从盘上逐字节重算出来的，不是从清单抄来的：清单是被检验的主张，'
      + '记录主张的签名只会证明文档而不是发布'
    : '记录里的材料根与清单的 contentDigest 不一致');

record('the-manifest-digest-is-the-digest-of-the-file-on-disk',
  (control.manifestDigestMatchesFile ?? false) === true
  && (honestRecord?.manifestDigest ?? '').length === 64,
  control.manifestDigestMatchesFile
    ? '记录的 manifestDigest 是目录里 manifest.json 的**原始字节**摘要——'
      + '与 T07.4 指针记的量同一个，因此两者可比'
    : '记录的 manifestDigest 不是盘上那份 manifest.json 的原始字节摘要');

const MANIFEST_CASES = {
  'a-manifest-carrying-a-field-this-layer-does-not-know-is-refused': ['manifest-extra-key',
    'SENSITIVE_SIGN_MANIFEST_INVALID'],
  'a-manifest-whose-release-id-is-not-a-release-id-is-refused': ['manifest-bad-release-id',
    'SENSITIVE_SIGN_MANIFEST_INVALID'],
};
for (const [checkId, [caseId, code]] of Object.entries(MANIFEST_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

// ---------------------------------------------------------------------------
// The record and the ledger: a closed field table, four answered clauses, and one
// version signed once.
// ---------------------------------------------------------------------------
record('the-field-table-is-closed-and-every-kind-is-represented',
  new Set(declaredFields).size === declaredFields.length
  && declaredFields.length === (control.fields ?? []).length
  && JSON.stringify([...declaredFields].sort())
    === JSON.stringify([...(control.fields ?? [])].sort())
  && JSON.stringify([...new Set(SENSITIVE_SIGN_FIELDS.map((field) => field.kind))].sort())
    === JSON.stringify([...SENSITIVE_SIGN_FIELD_KINDS].sort()),
  declaredFields.length === (control.fields ?? []).length
    ? `字段表 ${declaredFields.length} 项，两语言逐个同名，`
      + `${SENSITIVE_SIGN_FIELD_KINDS.length} 种类别都有人`
    : `字段表不一致（TS ${declaredFields.length} 项、引擎 ${(control.fields ?? []).length} 项）`);

// "All four were recorded" is checkable only if each clause has a field that
// answers for it.  The pairing travels in the pin, and the check reads it against
// the field table rather than against a list written here.
const clauseKinds = SENSITIVE_SIGN_STEP_KINDS.map((row) => row.kind);
record('each-of-the-four-clauses-is-answered-by-a-field-of-its-own-kind',
  SENSITIVE_SIGN_STEPS.length === 4 && SENSITIVE_SIGN_STEP_KINDS.length === 4
  && new Set(clauseKinds).size === 4
  && clauseKinds.every((kind) => SENSITIVE_SIGN_FIELD_KINDS.includes(kind))
  && sameData(control.stepKinds ?? [], SENSITIVE_SIGN_STEP_KINDS)
  && ['signer', 'rules', 'report', 'materials'].every((kind) => clauseKinds.includes(kind)),
  sameData(control.stepKinds ?? [], SENSITIVE_SIGN_STEP_KINDS)
    ? `四项交付要求各有其字段类别（${SENSITIVE_SIGN_STEP_KINDS
      .map((row) => `${row.step}=${row.kind}`).join('、')}），`
      + '因此「四项都记了」是一条可核对的清单而不是一句话'
    : `步骤与类别的配对不一致（引擎 ${JSON.stringify(control.stepKinds ?? [])}、`
      + `声明 ${JSON.stringify([...SENSITIVE_SIGN_STEP_KINDS])}）`);

// The digest covers every field but itself: a record digest that covered only part
// of the record would let a stored line be edited without detection, which is the
// one property that makes a signed record worth keeping.  The check reads the
// field list off the honest record rather than trusting the layer's claim about
// its own coverage.
record('the-record-digest-covers-every-field-but-itself', (() => {
  if (honestRecord === null) return false;
  const covered = Object.keys(honestRecord).filter((key) => key !== 'recordDigest');
  return covered.length === declaredFields.length
    && covered.every((key) => declaredFields.includes(key))
    && declaredFields.every((key) => covered.includes(key));
})(), (() => {
  if (honestRecord === null) return '未取到诚实记录';
  const covered = Object.keys(honestRecord).filter((key) => key !== 'recordDigest');
  return covered.length === declaredFields.length
    ? `记录带 ${covered.length} 个字段加一个摘要，${covered.length} 与字段表一一对应——`
      + '改了任何一个被记录的字段，摘要都会变'
    : `摘要覆盖范围与字段表不符（覆盖 ${covered.length} 项、字段表 ${declaredFields.length} 项）`;
})());

record('a-version-that-already-has-a-signature-cannot-be-signed-again',
  observedFor('already-signed-refused')?.refused === 'SENSITIVE_SIGN_ALREADY_SIGNED'
  && (control.sealed ?? 0) === 1 && (control.afterRefusedSecondSeal ?? 0) === 1,
  observedFor('already-signed-refused')?.refused === 'SENSITIVE_SIGN_ALREADY_SIGNED'
    ? `第一次签署写入 ${control.sealed} 行，第二次被拒绝后仍是 ${control.afterRefusedSecondSeal} 行——`
      + '「一个版本签一次」是台账的不变量，不是调用方的约定'
    : `第二次签署未被拒绝（实得 ${JSON.stringify(observedFor('already-signed-refused')?.refused ?? null)}，`
      + `台账 ${control.sealed}→${control.afterRefusedSecondSeal} 行）`);

// The ledger accumulates rather than replacing itself, and the count is read off
// the disk rather than from a value the layer returns: "it appended" and "it
// rewrote" produce the same return value and different files.  Two *different*
// releases are needed, because the uniqueness rule makes two signatures for one
// release impossible - so a second write for another release is the only way to
// ask the question at all.
record('the-ledger-accumulates-across-signatures',
  (control.accumulated ?? 0) === 2 && new Set(control.accumulatedReleases ?? []).size === 2,
  (control.accumulated ?? 0) === 2 && new Set(control.accumulatedReleases ?? []).size === 2
    ? `两次签署（两个不同版本）之后，读回台账得到 ${control.accumulated} 行、`
      + `${new Set(control.accumulatedReleases).size} 个不同版本——台账是累加而不是覆盖`
    : `两次签署后台账未累积，只有 ${control.accumulated} 行、`
      + `${new Set(control.accumulatedReleases ?? []).size} 个版本：第二次写入覆盖了第一次`);

// Two states that look alike and must not share a name.  A file that was read and
// could not be parsed means "this version's status is unknowable"; a destination
// where nothing was read at all means "nothing was appended and nothing was
// claimed".  A vocabulary with two names for one condition, or one name for two,
// is the fault this pair exists to catch.
record('a-ledger-that-cannot-be-read-is-not-the-same-as-one-that-cannot-be-written',
  observedFor('ledger-invalid-refused')?.refused === 'SENSITIVE_SIGN_LEDGER_INVALID'
  && observedFor('write-failed')?.refused === 'SENSITIVE_SIGN_WRITE_FAILED'
  && observedFor('write-failed')?.fileWritten === false,
  observedFor('ledger-invalid-refused')?.refused === 'SENSITIVE_SIGN_LEDGER_INVALID'
    && observedFor('write-failed')?.refused === 'SENSITIVE_SIGN_WRITE_FAILED'
    ? '读得出来但解析不了的台账报 LEDGER_INVALID，写入无法完成报 WRITE_FAILED，'
      + '两者都在电池里真的触发过——同一个名字会掩盖「台账里到底有没有东西」这个问题'
    : `两个状态未被分开（台账实得 ${JSON.stringify(observedFor('ledger-invalid-refused')?.refused ?? null)}、`
      + `写入实得 ${JSON.stringify(observedFor('write-failed')?.refused ?? null)}）`);

// ---------------------------------------------------------------------------
// The destination rule, in both languages.  A signature names the reviewer, the
// rules and a release, so leaving one inside the folder prepared for someone
// outside the firm is the disclosure this rule exists to prevent - and the
// dangerous path is not the obviously wrong one, but the one that is right about
// everything except whose folder it is in.
// ---------------------------------------------------------------------------
const PUBLISH_CASES = {
  'the-publish-area-is-refused-even-with-the-right-section': 'publish-forbidden',
  'a-ledger-under-another-name-is-refused': 'wrong-name-forbidden',
  'a-ledger-in-another-internal-section-is-refused': 'wrong-section-forbidden',
};
for (const [checkId, caseId] of Object.entries(PUBLISH_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === 'SENSITIVE_SIGN_TARGET_FORBIDDEN'
    && observed.fileWritten === false;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 TARGET_FORBIDDEN，且目标位置没有出现文件`
    : `用例 ${caseId} 未按声明失败或留下了文件（实得 ${JSON.stringify(observed?.refused ?? null)}，`
      + `file=${observed?.fileWritten}）`);
}

// A refusal that left the ledger behind is not a refusal.  The three cases above
// read `fileWritten`; this reads the *directory*, because a half-written line
// under a different name is exactly what a partial write leaves and exactly what
// `fileWritten` cannot see.
const forbiddenResidue = ['publish-forbidden', 'wrong-name-forbidden', 'wrong-section-forbidden']
  .flatMap((caseId) => (observedFor(caseId)?.residue ?? ['（未取到读数）'])
    .map((name) => `${caseId}:${name}`))
  .filter((text) => !text.endsWith(':'));
record('a-forbidden-destination-leaves-no-half-written-file',
  forbiddenResidue.length === 0 && observedFor('empty-batch-refused') !== null,
  forbiddenResidue.length === 0
    ? `三个被拒绝的落点，目录里都没有留下任何文件——拒绝发生在写入之前，`
      + '而不是写入之后被撤销；空批次同样被拒绝且没有造出一个空文件'
    : `被拒绝的落点仍留下了文件，说明拒绝不是发生在写入之前：${forbiddenResidue.join('、')}`);

const emptyBatch = observedFor('empty-batch-refused');
record('an-empty-batch-is-refused-by-the-vocabularies-default-code',
  emptyBatch?.refused === 'SENSITIVE_SIGN_INPUT_INVALID',
  emptyBatch?.refused === 'SENSITIVE_SIGN_INPUT_INVALID'
    ? '空批次报 INPUT_INVALID——一个词汇表里的默认码，因此它不是「定义了却到不了」'
    : `空批次未被按默认码拒绝（实得 ${JSON.stringify(emptyBatch?.refused ?? null)}）`);

// A destination that cannot be opened at all is still named, and nothing is left
// behind under a different name: the failure happens at the open, before the
// payload exists - which is the fact worth recording, not the failure itself.
const writeFailed = observedFor('write-failed');
record('a-write-that-cannot-complete-is-named-and-leaves-no-half-file',
  writeFailed?.refused === 'SENSITIVE_SIGN_WRITE_FAILED'
  && writeFailed?.fileWritten === false
  && JSON.stringify(writeFailed?.residue ?? []) === JSON.stringify([SENSITIVE_SIGN_NAME]),
  writeFailed?.refused === 'SENSITIVE_SIGN_WRITE_FAILED'
    ? `一个目录占用了台账自己的文件名，写入被命名为 WRITE_FAILED；`
      + `该位置仍只有那一项（${JSON.stringify(writeFailed?.residue)}），没有留下半行内容`
    : `不可完成的写入未被按名处理（实得 ${JSON.stringify(writeFailed?.refused ?? null)}）`);

// The destination question is answered by both languages, and the answer includes
// the ordering: a path wrong in both ways names the one that would have leaked.
// The table is deliberately mostly refusals, because the dangerous paths outnumber
// the legal ones - a shortened authority is the interesting shape here.
const DESTINATION_PATHS = [
  `case/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `sub/case/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `case/${SENSITIVE_SIGN_SECTION}/signatures.json`,
  `case/02_Agent脱敏材料/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `02_Agent脱敏材料/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `case/${SENSITIVE_SIGN_SECTION}/`,
  `case/${SENSITIVE_SIGN_SECTION}`,
  `../${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  `case/${SENSITIVE_SIGN_SECTION}/./${SENSITIVE_SIGN_NAME}`,
  `case\\${SENSITIVE_SIGN_SECTION}\\${SENSITIVE_SIGN_NAME}`,
  `case/02_审计与恢复/${SENSITIVE_SIGN_NAME}`,
  `${SENSITIVE_PUBLISH_ROOT_NAME}/02_Agent脱敏材料/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`,
  '',
];
const targetRows = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'signature'],
    JSON.stringify({ op: 'targets', paths: DESTINATION_PATHS }));
  try { return JSON.parse(result.stdout).rows ?? []; } catch { return []; }
})();
const pythonVerdict = (path) => {
  const row = targetRows.find((entry) => entry.path === path);
  return row === undefined ? null : (row.ok ? 'ok' : row.code);
};
const tsVerdict = (path) => {
  const verdict = classifySignatureTarget(path);
  return verdict.ok ? 'ok' : verdict.code;
};
const pathDisagreements = DESTINATION_PATHS.filter((path) => pythonVerdict(path) !== tsVerdict(path))
  .map((path) => `${path || '(空路径)'}: py=${pythonVerdict(path)} ts=${tsVerdict(path)}`);
record('both-languages-answer-the-destination-question-the-same-way',
  targetRows.length === DESTINATION_PATHS.length && pathDisagreements.length === 0,
  targetRows.length !== DESTINATION_PATHS.length
    ? `Python 分类器未答满，只回答了 ${targetRows.length}/${DESTINATION_PATHS.length} 条路径`
    : pathDisagreements.length === 0
      ? `${DESTINATION_PATHS.length} 条路径上两种语言逐条同答（含正确的内部落点、发布区、越界、`
        + '错误分节、错误文件名、被折叠的点段、反斜杠分隔与空路径）'
      : `两种语言对落点判断不一致：${pathDisagreements.slice(0, 3).join('; ')}`);

// The table is only worth something if the paths in it produce different answers:
// a list that the classifier refuses wholesale would agree with itself.  This
// layer's refusal vocabulary is deliberately narrower than the vault's - every bad
// destination reports the same code - so what has to vary here is the verdict
// itself, not the name of the refusal.
const verdictsInTable = new Set(DESTINATION_PATHS.map((path) => pythonVerdict(path)));
record('the-destination-table-contains-both-acceptances-and-refusals',
  verdictsInTable.size >= 2 && verdictsInTable.has('ok'),
  verdictsInTable.size >= 2 && verdictsInTable.has('ok')
    ? `该表包含 ${verdictsInTable.size} 种不同判定（含「接受」），不是一个只会说「不行」的分类器`
    : `判定种类只有 ${[...verdictsInTable].join('、')}，该表区分不出接受与拒绝`);

// The publish area is refused *before* the section is looked for, so a path wrong
// in both ways names the one that would have leaked.  Ordering is part of the
// contract, and this is the path that measures it.  The check is about the
// *ordering* rather than about the code, because this layer maps both vault
// refusals onto its own single code: what distinguishes the two orders is that the
// section-first version would accept nothing, and the table's accepted rows pin it.
const BOTH_WRONG = `${SENSITIVE_PUBLISH_ROOT_NAME}/02_Agent脱敏材料/${SENSITIVE_SIGN_SECTION}/${SENSITIVE_SIGN_NAME}`;
const bothWrongVerdicts = [pythonVerdict(BOTH_WRONG), tsVerdict(BOTH_WRONG)];
record('a-destination-wrong-in-both-ways-is-refused-under-the-layers-own-code',
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_SIGN_TARGET_FORBIDDEN'),
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
    ? `一条既在发布区、分节也错的路径，两种语言都报本层自己的码（${bothWrongVerdicts[0]}）——`
      + '发布区的拒绝没有把金库的码漏出去，也没有被分节检查抢先'
    : `两种语言对「两处都错」的路径判断为 ${bothWrongVerdicts.join(' / ')}，`
      + '未统一报本层的 TARGET_FORBIDDEN');

// ---------------------------------------------------------------------------
// The reviewer question, in both languages.  Whether a candidate reviewer is
// acceptable is a judgement a form has to make as the lawyer types, and a twin
// that disagreed with the engine would ship a field that accepts what the engine
// refuses.
//
// The table is chosen at the boundary between the two gates: a name fails the
// *shape*, a telephone number satisfies the shape and fails the *screen*, and the
// accepted rows are the spellings a workbench will really see.
// ---------------------------------------------------------------------------
const REVIEWER_VECTORS = [
  'lawyer-001', 'lawyer.jia_02', 'a.b-c_d',
  '张三', '刘律师', 'lawyer 001', '',
  '13800138000', 'lawyer@example.com', '110101198503050039', 'x'.repeat(65),
  // The honest edge of a shape-based screen: a number glued to digits is not
  // recognised as a mobile number, because the rule needs a boundary.  Recorded as
  // a vector rather than left implicit, so the limitation is visible in the
  // measured table instead of only in the prose at the foot of this file.
  'lawyer-00113800138000',
];
const reviewerRows = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'signature'],
    JSON.stringify({ op: 'reviewers', values: REVIEWER_VECTORS }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const reviewerRowFor = (value) => (reviewerRows?.rows ?? [])[REVIEWER_VECTORS.indexOf(value)];
const pythonReviewer = (value) => {
  const row = reviewerRowFor(value);
  return row === undefined ? null : (row.ok ? 'ok' : row.code);
};
const tsReviewer = (value) => {
  const verdict = classifySignatureReviewer(value);
  return verdict.ok ? 'ok' : verdict.code;
};
const reviewerDisagreements = REVIEWER_VECTORS
  .filter((value) => pythonReviewer(value) !== tsReviewer(value))
  .map((value) => `${fingerprint(value)}: py=${pythonReviewer(value)} ts=${tsReviewer(value)}`);
record('both-languages-classify-the-reviewer-the-same-way',
  (reviewerRows?.rows ?? []).length === REVIEWER_VECTORS.length
  && reviewerDisagreements.length === 0
  && SENSITIVE_SIGN_REVIEWER_PATTERN === SENSITIVE_SIGN_CORRELATION_PATTERN,
  (reviewerRows?.rows ?? []).length !== REVIEWER_VECTORS.length
    ? `Python 侧未答满，只回答了 ${(reviewerRows?.rows ?? []).length}/${REVIEWER_VECTORS.length} 个复核人`
    : reviewerDisagreements.length === 0
      ? `${REVIEWER_VECTORS.length} 个复核人向量上两种语言逐条同答（含姓名、合规标识、`
        + '合规形状的手机号、超长串与空串）；两语言共用同一个形状表达式 '
        + `「${SENSITIVE_SIGN_REVIEWER_PATTERN}」，因此不可能一边收一边拒`
      : `两种语言对复核人判断不一致：${reviewerDisagreements.slice(0, 3).join('; ')}`);

// The vector table has to contain both answers, or "the two languages agree" is a
// sentence about a table that only ever says no.
const acceptedReviewers = REVIEWER_VECTORS.filter((value) => pythonReviewer(value) === 'ok');
const reviewerVerdicts = new Set(REVIEWER_VECTORS.map((value) => pythonReviewer(value)));
record('the-reviewer-table-contains-both-acceptances-and-refusals',
  reviewerVerdicts.size === 2 && reviewerVerdicts.has('ok'),
  reviewerVerdicts.size === 2 && reviewerVerdicts.has('ok')
    ? `该表包含接受与拒绝两种判定（${acceptedReviewers.length} 个接受、`
      + `${REVIEWER_VECTORS.length - acceptedReviewers.length} 个拒绝）——`
      + '「两侧一致」不是因为两侧都只会说「不行」'
    : `判定种类为 ${[...reviewerVerdicts].join('、')}，该表区分不出接受与拒绝`);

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

const schemaResult = sensitiveSignatureContractSchema.safeParse(pinned);
record('the-pin-passes-its-own-schema', schemaResult.success,
  schemaResult.success
    ? 'pin 通过 TypeScript 侧 schema（含 superRefine 的各项一致性检查）'
    : `pin 未通过自身 schema：${schemaResult.error.issues.slice(0, 2)
      .map((issue) => issue.message).join('; ')}`);

// A tampered pin must be refused by the schema, or the schema is decoration.  The
// three tamperings below are the three ways this document could claim less than the
// task asked: move the destination into the publish area, drop one of the four
// clauses, and drop a field from the closed list.
const tampered = { ...pinned, signatureSection: SENSITIVE_PUBLISH_ROOT_NAME };
const tamperedRejected = !sensitiveSignatureContractSchema.safeParse(tampered).success;
const droppedStep = { ...pinned, steps: pinned.steps.filter((step) => step !== 'report-attested') };
const stepRejected = !sensitiveSignatureContractSchema.safeParse(droppedStep).success;
const droppedField = { ...pinned, fields: pinned.fields.filter((field) => field.name !== 'ruleSetVersion') };
const fieldRejected = !sensitiveSignatureContractSchema.safeParse(droppedField).success;
record('a-pin-that-moved-the-destination-or-lost-a-step-or-a-field-is-refused',
  tamperedRejected && stepRejected && fieldRejected,
  tamperedRejected && stepRejected && fieldRejected
    ? '把落点写成发布区、删掉 report-attested 一步、删掉 ruleSetVersion 一个字段的 pin 都被 schema 拒绝'
    : `被篡改的 pin 未被拒绝（落点 ${tamperedRejected}、步骤 ${stepRejected}、字段 ${fieldRejected}）`);

const asDeclared = sameData(pinned, sensitiveSignatureContract);
record('the-pin-and-the-typescript-document-are-the-same-document', asDeclared,
  asDeclared
    ? 'pin 与 desktop/shared/sensitive-contract.ts 的声明逐字段相等（含字段表、四项交付要求与'
      + '其字段类别的配对、两种过筛策略与两个形状），按数据比较以避开 Python 的键序与 TS 声明序之差'
    : 'pin 与 TypeScript 声明不一致，两语言已分叉');

// The policy declared twice over: which fields the screen touches, and what it does
// with each.  A field list without a policy would leave "refuse or rewrite"
// undecidable from the pin alone, which is exactly the divergence from T08.3.
record('the-pin-declares-the-four-clauses-and-the-two-policies',
  sameData(SENSITIVE_SIGN_SCRUBBED_FIELDS, ['reviewer', 'correlationId'])
  && sameData(SENSITIVE_SIGN_SCREEN_POLICY.map((row) => row.policy), ['refuse', 'rewrite'])
  && sameData(control.scrubbedFields ?? [], SENSITIVE_SIGN_SCRUBBED_FIELDS)
  && sameData([...SENSITIVE_SIGN_SCREEN_POLICIES], ['refuse', 'rewrite'])
  && SENSITIVE_SIGN_STEPS.length === 4
  && sameData(pinned.scrubbedFields, SENSITIVE_SIGN_SCRUBBED_FIELDS)
  && SENSITIVE_SIGN_STEP_KINDS.every((row) => SENSITIVE_SIGN_FIELDS
    .some((field) => field.kind === row.kind)),
  sameData(control.scrubbedFields ?? [], SENSITIVE_SIGN_SCRUBBED_FIELDS)
    ? `被过筛的两个字段（${SENSITIVE_SIGN_SCRUBBED_FIELDS.join('、')}）与两种策略`
      + `（复核人 refuse、关联编号 rewrite）两语言同字，四项交付要求声明为四步`
    : `过筛字段集不一致（引擎 ${JSON.stringify(control.scrubbedFields ?? [])}、`
      + `声明 ${JSON.stringify([...SENSITIVE_SIGN_SCRUBBED_FIELDS])}）`);

// The four shapes this layer accepts and the one it produces are declared rather
// than described: a manifest, a provenance block, a material entry, a report and a
// report's stats.  Each is a closed key set, and the pin is where a reader can see
// them without reading the implementation.
record('the-shapes-this-layer-accepts-are-the-declared-ones',
  sameData(pinned.manifestKeys, SENSITIVE_SIGN_MANIFEST_KEYS)
  && sameData(pinned.provenanceKeys, SENSITIVE_SIGN_PROVENANCE_KEYS)
  && sameData(pinned.materialKeys, SENSITIVE_SIGN_MATERIAL_KEYS)
  && sameData(pinned.reportKeys, SENSITIVE_SIGN_REPORT_KEYS)
  && sameData(pinned.reportStatsKeys, SENSITIVE_SIGN_REPORT_STATS_KEYS)
  && pinned.manifestName === SENSITIVE_SIGN_MANIFEST_NAME
  && SENSITIVE_SIGN_MANIFEST_KEYS.includes('contentDigest')
  && SENSITIVE_SIGN_MATERIAL_KEYS.includes('digest'),
  sameData(pinned.manifestKeys, SENSITIVE_SIGN_MANIFEST_KEYS)
    ? `本层认识的五种形状都是封闭键集（清单 ${pinned.manifestKeys.length} 键、来源 `
      + `${pinned.provenanceKeys.length} 键、材料条目 ${pinned.materialKeys.length} 键、`
      + `报告 ${pinned.reportKeys.length} 键、报告统计 ${pinned.reportStatsKeys.length} 键），`
      + `且清单固定叫「${pinned.manifestName}」`
    : `形状声明不一致（清单键 ${JSON.stringify(pinned.manifestKeys)} 对 `
      + `${JSON.stringify([...SENSITIVE_SIGN_MANIFEST_KEYS])}）`);

record('every-refusal-code-has-a-sentence-and-no-sentence-is-orphaned', (() => {
  const codes = new Set(SENSITIVE_SIGN_CODES);
  const messages = Object.keys(sensitiveSignMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    && sensitiveSignCodeSchema.options.length === codes.size
    && SENSITIVE_SIGN_CODES.every((code) => sensitiveSignMessages[code].trim().length > 0);
})(), (() => {
  const codes = new Set(SENSITIVE_SIGN_CODES);
  const messages = Object.keys(sensitiveSignMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    ? `${SENSITIVE_SIGN_CODES.length} 个失败码各有中文自述，且没有多余的句子`
    : `失败码 ${codes.size} 个、句子 ${messages.length} 条，两侧不对应`;
})());

// The four field rules are what "a record is a claim, not a copy" means once it is
// written down as something a reader can check a design against.
record('the-contract-declares-the-five-field-rules',
  SENSITIVE_SIGN_FIELD_RULES.length === 5
  && ['no-document-text', 'no-key-material', 'no-restored-value', 'no-absolute-path', 'closed-set']
    .every((rule) => pinned.fieldRules.includes(rule)),
  SENSITIVE_SIGN_FIELD_RULES.length === 5
    ? `契约声明五条字段规则：${SENSITIVE_SIGN_FIELD_RULES.join('、')}`
    : `契约未声明五条字段规则（实得 ${JSON.stringify(pinned.fieldRules)}）`);

// The signature section has to be a section the workspace actually has, and the
// publish area must not be one of them.  Read as text rather than imported: this
// rig is a plain Node program and layout.ts reaches for the native broker, so the
// check below is a pin on the literal, which is what a rename would change.
const layoutText = await readFile(join(root, 'desktop/electron/workspace/layout.ts'), 'utf8');
const internalSections = (/internalDirectories = Object\.freeze\(\[([^\]]*)\]/.exec(layoutText)?.[1] ?? '')
  .split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
record('the-signature-section-is-one-the-workspace-actually-has',
  internalSections.includes(SENSITIVE_SIGN_SECTION)
  && !internalSections.includes(SENSITIVE_PUBLISH_ROOT_NAME),
  internalSections.includes(SENSITIVE_SIGN_SECTION)
    ? `台账落点分节「${SENSITIVE_SIGN_SECTION}」是工作区声明的内部目录之一`
      + `（共 ${internalSections.length} 个；发布区不在其中，故写入发布区必然是越界）`
    : `台账落点分节「${SENSITIVE_SIGN_SECTION}」未被 layout.ts 声明为内部目录`
      + `（实得 ${internalSections.join('、') || '未解析出任何分节'}）`);

// A pin that has drifted from the engine must be *refused* by the generator's own
// `--check`, not merely noticed by this rig - that is what makes it usable in CI.
const pinCheck = spawnSync(process.execPath, ['tools/sensitive/export-signature-contract.mjs', '--check'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
record('the-boards-own-generator-refuses-a-stale-pin', pinCheck.status === 0,
  pinCheck.status === 0
    ? `export-signature-contract.mjs --check 认为 pin 与引擎一致（${SENSITIVE_SIGN_VERSION}）`
    : `生成器的 --check 未通过，说明 pin 已陈旧：`
      + `${(pinCheck.stderr ?? '').trim().slice(0, 120)}`);

// ---------------------------------------------------------------------------
// Hygiene and the meta-checks, recorded here because they inspect the artifact.
// ---------------------------------------------------------------------------
const sourceSha256 = {};
const publishedSources = {};
for (const path of engineSources) {
  const text = await readFile(join(root, path), 'utf8');
  publishedSources[path] = text;
  sourceSha256[path] = sha256(text);
}
sourceSha256['tools/sensitive/sensitive_harness.py'] =
  sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['tools/sensitive/export-signature-contract.mjs'] =
  sha256(await readFile(join(root, 'tools/sensitive/export-signature-contract.mjs'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_signature.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_signature.py'), 'utf8'));
// The TypeScript half of the screen and of both classifiers.  Bound for the same
// reason as the Python half: this rig grades both languages, so a change to the
// second copy has to move the evidence rather than slip past it.
sourceSha256['desktop/shared/sensitive-contract.ts'] =
  sha256(await readFile(join(root, 'desktop/shared/sensitive-contract.ts'), 'utf8'));

// This package deliberately does not depend on `publish`: it repeats two of the
// publisher's rules rather than importing them, and what certifies that the
// repetition has not become a second answer is a product test.  Read as text,
// because the claim is about what the module *imports*.
const publishImports = engineSources.flatMap((path) => (publishedSources[path] ?? '').split('\n')
  .map((line, index) => ({ path, line: line.trim(), number: index + 1 }))
  .filter((row) => /^(?:import|from)\b/.test(row.line) && row.line.includes('publish')));
record('the-layer-that-records-a-signature-does-not-reach-into-the-publisher',
  publishImports.length === 0,
  publishImports.length === 0
    ? '签署层没有一行 import 指向发布层——它重复了两条规则（材料根与越界判定）而不是依赖它们，'
      + '而「重复没有变成第二个答案」由产品测试负责证明，不由这份产物'
    : `签署层未保持对发布层的独立，引用了：${publishImports
      .map((row) => `${row.path}:${row.number}`).join('、')}`);

// ---------------------------------------------------------------------------
// The mutation record, graded.  Two sets are compared per row - the one declared
// before the break and the one observed - and they must be equal.  The third check
// is the one that keeps a change from slipping past the evidence: every file a
// mutation touched has to be bound above, or "the sources are as they were" would
// be a sentence about files this artifact never looked at.
//
// Byte-for-byte restoration is deliberately *not* claimed here.  A rig cannot
// verify it by reading the tree it is grading, because a mutation left in place
// would simply be the tree.  What certifies restoration is outside this file: the
// committed sources, and a clean `git status` at the moment of delivery.
// ---------------------------------------------------------------------------
const mutationDisagreements = MUTATIONS.filter((row) =>
  JSON.stringify([...row.declared].sort()) !== JSON.stringify([...row.observed].sort()));

// The checks that report on this table cannot be part of what the table reports.
// They fire while the table is being filled - an unfilled row looks exactly like a
// control - so leaving them in every failure set would say something about this
// file's stage rather than about the mutation.  This is the same rule as "a check
// must not count itself", and it is asserted below rather than left as a
// convention that a future edit could quietly break.
const SELF_REFERENTIAL = ['each-mutation-failed-exactly-where-it-was-declared-to',
  'the-mutation-record-carries-exactly-one-control',
  'every-source-a-mutation-touched-is-bound-by-this-artifact'];
const contaminatedRows = MUTATIONS.filter((row) =>
  [...row.declared, ...row.observed].some((id) => SELF_REFERENTIAL.includes(id)));
record('each-mutation-failed-exactly-where-it-was-declared-to', mutationDisagreements.length === 0
  && MUTATIONS.length > 0
  && MUTATIONS.every((row) => row.change.length > 0 && row.note.length > 0)
  && contaminatedRows.length === 0,
  mutationDisagreements.length === 0 && contaminatedRows.length === 0 && MUTATIONS.length > 0
    ? `${MUTATIONS.length} 处变异逐条命中：失败集恰好等于事前声明的集合（多一条＝有未预料的检查被触发，`
      + '少一条＝该检查没被测到），且没有一行的集合里含自指的记录检查'
    : `${MUTATIONS.length === 0 ? '变异表为空；' : ''}`
      + `${mutationDisagreements.length} 处变异的失败集与声明不符：`
      + `${mutationDisagreements.map((row) => `${row.id}（声明 ${row.declared.length} 条、`
        + `实得 ${row.observed.length} 条）`).join('、')}`
      + `${contaminatedRows.length ? `；${contaminatedRows.map((row) => row.id).join('、')}`
        + ` 的集合里含自指检查（${SELF_REFERENTIAL.join('、')}）` : ''}`);

const unboundMutations = [...new Set(MUTATIONS.map((row) => row.file))]
  .filter((file) => !(file in sourceSha256));
record('every-source-a-mutation-touched-is-bound-by-this-artifact',
  MUTATIONS.length > 0 && unboundMutations.length === 0,
  MUTATIONS.length > 0 && unboundMutations.length === 0
    ? `变异触动的 ${new Set(MUTATIONS.map((row) => row.file)).size} 份源码全部在 sourceSha256 里，`
      + '「源没被动过」因此有对象可查'
    : `以下被变异过的文件未受摘要绑定，改动可绕过证据：${unboundMutations.join('、')}`);

const mutationControl = MUTATIONS.filter((row) => row.declared.length === 0
  && row.observed.length === 0);
record('the-mutation-record-carries-exactly-one-control',
  mutationControl.length === 1
  && MUTATIONS.filter((row) => row.declared.length > 0).length === MUTATIONS.length - 1,
  mutationControl.length === 1
    ? `恰有一处对照（${mutationControl[0].id}：只改注释不改行为），其声明与实得都是空集——`
      + `因此另 ${MUTATIONS.length - 1} 处的命中不是「随便改点什么都会红」`
    : `对照数量为 ${mutationControl.length}，无法排除「改动即报错」`);

const artifact = {
  schemaVersion: 1,
  task: 'T08.4',
  generatedAt: new Date().toISOString(),
  signVersion: SENSITIVE_SIGN_VERSION,
  recordVersion: SENSITIVE_SIGN_RECORD_VERSION,
  vaultVersion: SENSITIVE_VAULT_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    unitSuites: unitSuites.length,
    unitTestCount,
    batteryCaseCount: records.length,
    batteryDisagreementCount: disagreements.length,
    namedRefusalCount: SENSITIVE_SIGN_CODES.length,
    observedRefusalCount: observedCodes.size,
    fieldCount: SENSITIVE_SIGN_FIELDS.length,
    fieldKindCount: SENSITIVE_SIGN_FIELD_KINDS.length,
    clauseCount: SENSITIVE_SIGN_STEPS.length,
    scrubbedFieldCount: SENSITIVE_SIGN_SCRUBBED_FIELDS.length,
    screenPolicyCount: SENSITIVE_SIGN_SCREEN_POLICY.length,
    reportStateCount: reportCodes.length,
    destinationVectorCount: DESTINATION_PATHS.length,
    reviewerVectorCount: REVIEWER_VECTORS.length,
    contractKeyCount: Object.keys(pinned).length,
    materialCount: control.materialEntryCount ?? 0,
    sealedLineCount: control.sealed ?? 0,
  },
  // One record per case: what it declared before the call and what was measured
  // after it.  The records travel in the `observed` half because the reading of a
  // signature *is* the record it would store - and every record in this battery is
  // built from synthetic material whose screening has already been measured, so no
  // value crosses the boundary.  No key material, no absolute path: a signature
  // carries digests, counts and identifiers by construction.
  cases: records.map((entry) => ({ caseId: entry.caseId, declared: entry.declared,
    observed: entry.observed, watch: entry.watch ?? [] })),
  control: { honestRecordDigest: control.honestRecordDigest, sealed: control.sealed,
    afterRefusedSecondSeal: control.afterRefusedSecondSeal,
    accumulated: control.accumulated, accumulatedReleases: control.accumulatedReleases,
    directory: control.directory,
    redaction: control.redaction, scrubbedFields: control.scrubbedFields,
    fields: control.fields, fieldKinds: control.fieldKinds, steps: control.steps,
    stepKinds: control.stepKinds, limits: control.limits,
    engineRuleSetVersion: control.engineRuleSetVersion,
    enginePolicyVersion: control.enginePolicyVersion,
    recordParameters: control.recordParameters,
    materialRootMatchesManifest: control.materialRootMatchesManifest,
    materialDigestFromManifest: control.materialDigestFromManifest,
    reportDigestFromManifest: control.reportDigestFromManifest,
    manifestDigestMatchesFile: control.manifestDigestMatchesFile },
  // The vectors travel as the *results* of both languages plus a fingerprint of the
  // input, never as the input itself.  A vector's input is raw text by definition -
  // that is what makes it a vector - so recording it would put a telephone number
  // into the artifact, which is the one thing this instrument exists to keep out.
  // The fingerprint is enough to tell two vectors apart, and the inputs are in this
  // file's source where a reader can see them in context.
  destinationVectors: DESTINATION_PATHS.map((path) => ({ path,
    python: pythonVerdict(path), typescript: tsVerdict(path), accepted: pythonVerdict(path) === 'ok' })),
  reviewerVectors: REVIEWER_VECTORS.map((value, index) => ({ inputSha256: fingerprint(value),
    inputChars: value.length, python: pythonReviewer(value), typescript: tsReviewer(value),
    pythonScreenCount: reviewerRows?.rows?.[index]?.screenCount ?? null,
    typescriptScreenCount: scrubAuditText(value).count })),
  contract: {
    path: contractPinPath,
    sha256: sha256(pinnedText),
    schemaVersion: pinned.schemaVersion,
    signatureSection: pinned.signatureSection,
    signatureName: pinned.signatureName,
    ruleSetVersion: pinned.ruleSetVersion,
    policyVersion: pinned.policyVersion,
    steps: [...SENSITIVE_SIGN_STEPS],
    stepKinds: SENSITIVE_SIGN_STEP_KINDS.map((row) => `${row.step}:${row.kind}`),
    fieldRules: [...SENSITIVE_SIGN_FIELD_RULES],
    fields: SENSITIVE_SIGN_FIELDS.map((field) => `${field.name}:${field.kind}`),
    scrubbedFields: [...SENSITIVE_SIGN_SCRUBBED_FIELDS],
    screenPolicy: SENSITIVE_SIGN_SCREEN_POLICY.map((row) => `${row.field}:${row.policy}`),
    codes: [...SENSITIVE_SIGN_CODES],
  },
  sourceSha256,
  // Each row is one deliberate break, the failure set it was declared to produce
  // *before* it was applied, and what was observed.  A row is trustworthy only when
  // the two sets are equal: a superset means a check nobody predicted fired, a
  // subset means a check slept through the break.
  mutations: MUTATIONS,
  checks,
  knownLimitations: [
    `本产物是 T08.4 的交付证据：发布签署版本 ${SENSITIVE_SIGN_VERSION}（记录 `
    + `${SENSITIVE_SIGN_RECORD_VERSION}），站在 T08.3 的过筛与 T05.5 的落点判定之上。`,
    '本层保证的是「一份签署记录里可以出现什么，以及它是**关于**哪四份东西的主张」。'
    + '它**不保证**「这份签署是人真的看过后按下的」：本层不做身份认证，无法区分'
    + '「律师本人复核」与「有人拿着他的标识代签」。产品如何确认按下的人属界面与会话层；'
    + '本层能保证的是记录里留的是谁、哪套规则、哪份报告、哪些字节。',
    '三条主张靠**重算**而不是靠比对：规则版本读自引擎目录，报告摘要按报告正文重算，'
    + '材料根从盘上逐字节重算。因此一份**一致但错误**的输入仍会通过——'
    + '例如清单与报告被同一只手改得自洽，或发布目录整体被换成另一份自洽的发布。'
    + '本层判的是「这四份文件彼此一致」，不是「这四份文件是对的」。',
    '复核人是**标识**且带形状约束（`' + SENSITIVE_SIGN_REVIEWER_PATTERN
    + '`，1–64 字符，不含空格与 `@`），因此中文姓名会被形状规则直接拒绝——这是有意的：'
    + '姓名字段无法被工作台可靠地键入与比对。过筛是**形状识别**而不是语义判断，'
    + '有一条已量出的边界：一个与数字**粘在一起**的手机号不满足手机号规则要求的边界，'
    + '因而会被接受——这一点与 T08.3 的过筛同源，已在复核人向量表里如实记为一个「接受」行'
    + '（第 ' + (REVIEWER_VECTORS.indexOf('lawyer-00113800138000') + 1) + ' 条，按指纹可取）。'
    + '要收窄它需要给过筛加语义判断，那会让两层的过筛分叉，因此本轮不改。'
    + '本段刻意不写出那个拼接示例：产物里不得出现被清洗的值，'
    + '而那条向量的输入留在本台源码里。',
    '关联编号与复核人走**同一个过筛、两种策略**：复核人被拒（refuse），关联编号被改写'
    + '（rewrite）。这是一处**有意与 T08.3 分叉**的设计：日志可以改写一段文本，'
    + '而签名断言的是「谁」，把复核人洗掉再落盘等于记录了一个经过编辑的人。'
    + '两者的一致性由「同一段手机号在两处得到不同处置」这条用例来测，而不是由注释保证。',
    '落点固定在内部区「审计与恢复」下的固定文件名。台账是**跨案件累积**的：'
    + '一份长跑的台账会一直长下去，本层不做轮转、不做保留期清理、不做归档，'
    + '也不做跨进程并发写入的协调（两个进程同时追加同一份台账未被测试也未被支持）。'
    + '写入用追加并 fsync 文件，但不 fsync 目录，因此崩溃后的可见性依赖文件系统。',
    '「一个版本签一次」的判定读的是台账**当前**的内容。若台账被换掉或删掉，'
    + '同一版本可以再签一次而本层不会察觉——本层不持有账本之外的任何状态，'
    + '也没有把签署写进版本目录本身。要抵抗这一点需要台账之外的锚'
    + '（例如把台账摘要也纳入发布），属后续工作。',
    '发布目录整体替换（把 `release/` 换成另一份内容、摘要、清单、报告四者自洽的目录）'
    + '不会被本层发现，因为本层所有的读数都来自那个目录自身。本层能保证的是'
    + '「记录里的材料根等于**当前目录**的字节」，不是「等于想签的那一次」。',
    '报告三态（ABSENT／DRIFT／BLOCKED）中，BLOCKED 只在清单**绑定了**那份被阻断的报告时才可达，'
    + '现实中这意味着一次「报告说不行、发布还是发了」的发布。被阻断的报告若未被清单绑定，'
    + '落到的是 DRIFT 而不是 BLOCKED——这是刻意的：前一问是「这份报告是不是这个版本的」，'
    + '后一问才是「它说了什么」。',
    '变异表是「记录」而不是「施加」：本台不做变异，声明集与实测集由一次离线测量得出后写进源码。'
    + '记录本身无法证明被变异过的源文件已被逐字节还原——读一棵自己正在评分的树证明不了这件事'
    + '（留在原处的变异就是那棵树）——还原由「同一版本已提交」与交付时 git status 干净来认证。',
    '界面与 IPC 未接：本层是 main 进程可调用的库，没有面板、没有会话视图，'
    + '也没有「让律师按下签署」的那个按钮。语料全部合成，productionReady=false，'
    + '正式案件门禁保持关闭。',
    '本产物绑定 desktop/shared/sensitive-contract.ts，而该文件同时被 T06.1、T06.2、T08.1、'
    + 'T08.2、T08.3 的验收台绑定（此即「同一文件被多块绑定 ⇒ 改一次要重跑所有绑它的验收台」'
    + '那条老规矩）。同理，python-core/desensitizer_core/sensitive/__init__.py 与 '
    + 'tools/sensitive/sensitive_harness.py 各被 T05.1–T05.6、T08.1–T08.3 中的多份产物绑定。'
    + '本轮为 T08.4 向这三份共享文件都做了增补，因此那几份产物记录的是**改动前**的哈希，'
    + '它们的自检会红——重跑那几份验收台是本轮的收尾工作，而不是本层的缺陷。',
  ],
};
// Recorded last, because it counts the checks: a check that counted itself would
// change its own answer, which is this project's known attribution trap.
const serialized = JSON.stringify(artifact);
// The search is made on the *plaintext spellings* the screen is supposed to
// remove, and on the shapes a build path leaves - not on the master key.  The key
// travels as sixty-four hex characters, and any needle that long is a substring of
// any artifact full of digests or of a bound source hash: the same trap as an empty
// `Buffer` in the vault rig, arriving from the other direction.  A check built that
// way could never fail, so it would be evidence of nothing.
const NEEDLES = ['13800138000', '110101198503050039'];
// Per clause, and naming the kind rather than quoting it: a detail that printed the
// offending string would put into the artifact the very thing the check exists to
// keep out - the same trap as a failure message that repeats a secret.
const leakGaps = [
  NEEDLES.some((needle) => serialized.includes(needle)) ? '里面出现了被清洗的手机号或身份证号' : null,
  serialized.includes('张三') ? '里面出现了被清洗的姓名' : null,
  /[A-Za-z]:[\\/]/.test(serialized) ? '里面出现了绝对路径' : null,
  /\.runtime|node_modules|AppData/.test(serialized) ? '里面出现了构建路径（.runtime／node_modules／AppData）' : null,
].filter(Boolean);
// The two needles have to be a length the artifact can actually carry evidence
// about, or the clauses above are vacuous.  Asserted rather than assumed: a needle
// that no longer appears in the vectors would quietly stop searching.
const needlesAreLive = NEEDLES.every((needle) => needle.length >= 8);
record('the-artifact-records-no-scrubbed-value-and-no-absolute-path',
  leakGaps.length === 0 && needlesAreLive,
  leakGaps.length === 0 && needlesAreLive
    ? '产物中不含被清洗的手机号、身份证号与姓名，也不含绝对路径、构建路径'
      + `（按明文拼写搜 ${NEEDLES.length} 项，均 ≥8 字符；主密钥不以十六进制串为针——`
      + '任何 64 位十六进制串都是满篇摘要的子串，那样的检查恒真）。'
      + `复核人向量只以指纹与两语言判定进入产物（${REVIEWER_VECTORS.length} 条），输入留在源码里`
    : `产物未按约定只带计数与指纹，出现了：${leakGaps.join('；')}`);

const FAILURE_MARKERS = ['未达标', '失败', '未按声明', '退出码', '未观测到', '不一致', '缺少',
  '不含', '不足', '拒绝', '未通过', '未收敛', '未出现', '不符', '无法', '从未', '不匹配',
  '不是', '不同', '仍', '未与', '未', '无', '非'];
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
// "we still test all four" is a statement about a list rather than about a
// paragraph, and so that dropping one is a named absence rather than a silence.
// The first four keys are the four nouns of the task-book cell; the fifth collects
// what "records" implies - the ledger, and the destination it may land at.
const PROMISED = {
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
record('every-clause-of-the-task-is-pinned-by-named-checks', (() => {
  const ids = new Set(checks.map((check) => check.id));
  return Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)))
    .length === 0;
})(), (() => {
  const ids = new Set(checks.map((check) => check.id));
  const absent = Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)));
  return absent.length === 0
    ? `${Object.keys(PROMISED).length} 项交付要求各由 `
      + `${Object.values(PROMISED).map((list) => list.length).join('/')} 条具名检查钉住`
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
    ? `${Object.keys(PROMISED).length} 项交付要求各有变异瞄准：`
      + Object.entries(clauseCoverage).map(([clause, rows]) => `${clause}=${rows.join('/')}`).join('，')
    : `以下交付要求没有任何变异瞄过它，其检查等于没人测过：${uncoveredClauses.join('、')}`);

// The clause map travels with the evidence: a reader can then ask which break was
// aimed at which clause without re-deriving it from this file's source.
artifact.clauses = PROMISED;
artifact.clauseCoverage = clauseCoverage;
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T08.4 release-signature acceptance: ${artifact.status} `
  + `(${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
