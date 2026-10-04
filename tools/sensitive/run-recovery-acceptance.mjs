// T08.2 acceptance: the dedicated recovery flow - an explicit warning, a lawyer's
// confirmation, output that stays internal, and a safe shutdown when it fails.
//
// Why this is a separate artifact from `artifacts/T05.5/` and `artifacts/T08.1/`.
// The vault seals a mapping and the verifier asks whether a stored one can be
// trusted.  Neither produces a plaintext, and this layer does - so what has to be
// graded here is not arithmetic but *permission*: who may ask, what they must be
// told first, where the answer may land, and what is left behind when it fails.
//
// Four grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The harness returns each
//   case's declaration and its observation **side by side and uncompared**, and
//   the comparison below is this file's - a battery that graded itself would be
//   reporting its own arithmetic as a measurement of the engine;
// * every count that decides a check is taken by wrapping the engine's seams
//   (`reopenCalls`, `unsealCalls`) rather than by reading a flag the layer sets,
//   because "it failed safely" and "it never tried" leave the world in exactly
//   the same state and only the counters tell them apart;
// * the artifact carries counts, fingerprints and check ids, never key material,
//   never a restored value and never an absolute path.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitiveRecoveryContract, sensitiveRecoveryContractSchema,
  sensitiveRecoveryCodeSchema, sensitiveRecoveryMessages, sensitiveRecoveryWarningTemplates,
  renderRecoveryWarning, classifyRecoveryTarget, SENSITIVE_RECOVERY_CODES,
  SENSITIVE_RECOVERY_STEPS, SENSITIVE_RECOVERY_WARNING_FACTS, SENSITIVE_RECOVERY_SECTION,
  SENSITIVE_RECOVERED_NAME, SENSITIVE_RECOVERY_VERSION, SENSITIVE_VAULT_VERSION,
  sensitiveVaultMessages, sensitiveCategoryCatalog } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
// Every source the measured behaviour passes through.  The flow delegates the
// cipher, the key derivation and the destination rule to the vault, so its source
// is bound too: a change there would change what this layer permits as surely as
// a change here.
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/vault.py',
  'python-core/desensitizer_core/sensitive/recovery.py',
];
const unitSuites = ['test_sensitive_recovery.py', 'test_sensitive_vault.py'];
const artifactPath = join(root, 'artifacts/T08.2/recovery-flow-acceptance.json');
const contractPinPath = 'contracts/sensitive/recovery-flow-v1.json';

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
// Eight deliberate breaks: seven that change behaviour and one control that does
// not.  Each row carries the file it touched, the change, the failure set it was
// *declared* to produce before the edit, and the failure set that was actually
// observed.  The project's rule since T06.3 is that those two sets must be equal:
// a superset means a check nobody predicted fired (and a reader cannot tell which
// of the two was wrong), a subset means a check slept through the break it exists
// to catch.  The control is the row that makes the other seven meaningful - a
// battery that reported every run as broken would also produce seven equal sets.
//
// The rows are aimed rather than merely numerous: every clause of the task has to
// have at least one break aimed at it.  A clause whose named checks no mutation
// can turn red is a clause nobody has tested - so the map below is graded against
// the observed sets instead of the aim being asserted in this comment, where it
// would rot the moment a row was re-pointed.
//
// These are recorded rather than re-applied: a check that mutated the sources
// while grading them would be grading a tree it had just changed.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'M1',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: 'confirm 里删掉「所附警示内容必须与其摘要相符」这一步，'
      + '于是被改动过的警示不再被 WARNING_DRIFT 拦下',
    declared: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised', 'a-tampered-warning-is-refused'],
    observed: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised', 'a-tampered-warning-is-refused'],
    note: '警示的完整性只由这一处保证。声明四条的理由：篡改体能通过了，所以用例自身那条红'
      + '（a-tampered-warning-is-refused）；电池里该用例声明它会被拒，实得 null，声明值对不上'
      + '（every-case-observed-…）；这一删使 WARNING_DRIFT 在整个电池里不再被任何用例触发'
      + '（every-named-refusal-…，「定义了却到不了」正是本项目的老毛病）；单测也覆盖此点。'
      + '未声明的那些检查都不看确认体，故不在集合里。' },
  { id: 'M2',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: '把落点判定挪到密钥派生之后（先 reopen 再 classify_target），'
      + '结果相同、代价不同',
    declared: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-forbidden-destination-is-refused-before-any-key-exists',
      'a-target-outside-the-internal-section-is-refused-unnamed',
      'a-recovered-file-under-another-name-is-refused',
      'a-failed-attempt-consumes-the-confirmation'],
    observed: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'every-named-refusal-was-actually-raised',
      'a-forbidden-destination-is-refused-before-any-key-exists',
      'a-target-outside-the-internal-section-is-refused-unnamed',
      'a-recovered-file-under-another-name-is-refused',
      'a-failed-attempt-consumes-the-confirmation'],
    note: '本例量的正是「代价」：拒绝码一模一样，但此时案件密钥已经存在。三条「落点」检查各自'
      + '盯着一个用例的 reopen/unseal 计数，电池则盯住声明里的 0；GRANT_SPENT 之所以也不再'
      + '出现，是因为设 spent 的那一行被挪到了解密尝试之后 —— 解密先失败并关掉会话，重试'
      + '于是撞上 SESSION_CLOSED 而不是 GRANT_SPENT。一条赋值语句的位置，把「凭据已被消费」'
      + '降级成了「会话已关」。' },
  { id: 'M3',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: '中断路径上不再丢弃暂存文件',
    declared: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'an-interrupted-write-leaves-the-destination-untouched-and-no-residue'],
    observed: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'an-interrupted-write-leaves-the-destination-untouched-and-no-residue'],
    note: '目标文件两种写法都不会出现，唯一能分辨的就是目录里有没有留下半份明文。'
      + '声明三条：中断检查（残留里出现了 .staging）、电池声明（residue 期望 [] 实得一项）、'
      + '单测同名用例。落点类检查不变红，因为拒绝确实发生了、密钥也确实没派生。' },
  { id: 'M4',
    file: 'desktop/shared/sensitive-contract.ts',
    change: 'classifyRecoveryTarget 里把分节检查提到发布区检查之前',
    declared: ['both-languages-answer-the-destination-question-the-same-way',
      'the-publish-refusal-takes-precedence-over-the-section-refusal'],
    observed: ['both-languages-answer-the-destination-question-the-same-way',
      'the-publish-refusal-takes-precedence-over-the-section-refusal'],
    note: '改的是 TS 孪生，Python 侧不动，所以只有对照表两条能抓住：一条看两种语言给的码是否'
      + '相同，一条专门盯「两处都错」的路径该报哪个码。单测与电池都是 Python 侧，因此不在'
      + '集合里 —— 这也正说明这一处必须由跨语言对照来钉，而不是靠引擎自己的测试。' },
  { id: 'M5',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: '凭据编号改成由案件与警示确定性派生（去掉随机数）',
    declared: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'a-grant-issued-to-one-session-is-not-accepted-by-another'],
    observed: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'a-grant-issued-to-one-session-is-not-accepted-by-another'],
    note: '确定性编号是可复现的，因而可移植：另一会话持有同一案件、同一警示的凭据不再被'
      + 'GRANT_UNKNOWN 拒（reopen 计数也从 0 变成 1，密钥真的被派生了）。声明单测与电池'
      + '两条是因为它们同样覆盖此点；「同案两个凭据不同」那条检查仍绿，它只比两个凭据，'
      + '不比它们是否可跨会话。' },
  { id: 'M6',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: 'close() 不再丢弃密钥（只置标志位）',
    declared: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'a-failed-decryption-terminates-with-the-world-untouched',
      'an-interrupted-write-leaves-the-destination-untouched-and-no-residue',
      'the-recovered-plaintext-is-the-one-that-was-sealed'],
    observed: ['unit-test_sensitive_recovery', 'every-case-observed-exactly-what-it-declared',
      'a-failed-decryption-terminates-with-the-world-untouched',
      'an-interrupted-write-leaves-the-destination-untouched-and-no-residue',
      'the-recovered-plaintext-is-the-one-that-was-sealed'],
    note: '关闭于是变成一个布尔量而不是一件事：会话说自己关了，密钥还在。声明五条 = 三条'
      + '分别读 keyLoaded 的检查（失败、中断、成功路径各一），加上电池对三个用例 keyLoaded 的'
      + '声明，加上单测。值得注意的是它没有触发 a-write-that-cannot-complete-…：那条只看'
      + 'closed 标志，而标志位照旧为真 —— 抓得住它的是量「密钥」的那些检查。'
      + '（本轮这条变异还抓出了本文件自己的一个缺陷：上面三条里的两条，失败分支曾把成功'
      + '句子照抄出来，被 the-artifact-explains-… 这条元检查逮到，已改为逐条读出实测值。）' },
  { id: 'M7',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: 'warning_payload 里把句子用调用方给的计数渲染（改成 warning_lines(0, 0)），'
      + '信封里的计数照旧写在字段上——于是「单据对得上、律师读到的是另一回事」',
    declared: ['unit-test_sensitive_recovery',
      'the-warning-counts-come-from-the-envelope-rather-than-the-caller',
      'both-languages-render-the-warning-the-same-way'],
    observed: ['unit-test_sensitive_recovery',
      'the-warning-counts-come-from-the-envelope-rather-than-the-caller',
      'both-languages-render-the-warning-the-same-way'],
    note: '这是唯一一处专打「明确警示」这一条交付要求的变异：在此之前，四项要求里只有这一项'
      + '没有任何变异瞄过它，而没有变异瞄过的检查等于没人测过。声明三条的理由：句子里的计数'
      + '不再与信封一致（the-warning-counts-…）；TypeScript 用回执里的真实计数渲染，'
      + '两种语言于是逐字不同（both-languages-render-…）——这正是「摘要描述的是没人看过的'
      + '文本」那类故障；单测两条同名用例也红。注意 the-warning-is-a-function-of-the-case-… '
      + '仍然绿：它只比两个会话是否得到同一份警示，两个会话都错成 0 项照样稳定。' },
  { id: 'M8',
    file: 'python-core/desensitizer_core/sensitive/recovery.py',
    change: '对照：在模块注释里加一行字，不改任何行为',
    declared: [], observed: [],
    note: '对照必须全绿。它证明这些检查响应的是行为，而不是「文件被动过」这件事本身：'
      + '加注释也改动了源码摘要，但失败集是空的。' },
];

// ---------------------------------------------------------------------------
// The unit suites, run first so a broken engine stops the rig early.
// ---------------------------------------------------------------------------
let unitTestCount = 0;
// The failing suite's traceback is deliberately *not* copied into the artifact:
// it spells out absolute source paths, and a failure is exactly when the artifact
// travels.  Only the verdict and the count cross the boundary.
const firstFailures = (text) => [...(text ?? '').matchAll(/^(?:FAIL|ERROR): (\S+)/gm)]
  .slice(0, 3).map((match) => match[1]).join(', ');
for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  const passed = result.status === 0 && /\bOK\b/.test(result.stderr);
  const ran = Number(/Ran (\d+) tests?/.exec(result.stderr)?.[1] ?? 0);
  if (passed) unitTestCount += ran;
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
  const result = run(['tools/sensitive/sensitive_harness.py', 'recovery'],
    JSON.stringify({ op: 'battery', label: 'acceptance',
      scratch: join(root, '.runtime/tmp-recovery-acceptance') }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const records = battery?.records ?? [];
const control = battery?.control ?? {};

record('the-battery-runs', battery !== null && records.length >= 18,
  battery === null
    ? '电池未产出可解析的 JSON（扫描台故障而非引擎失败）'
    : `电池跑出 ${records.length} 个用例，每个都带声明与实测`);

// The comparison is made here rather than in the harness, and it is a comparison
// of *every* key the case declared - not only the refusal code.  A case that
// declared `reopenCalls: 0` and observed 1 is a failure even when the code
// matched, which is the whole point of binding expectations to measurements.
const disagreements = records.flatMap((entry) => Object.entries(entry.declared)
  .filter(([key, want]) => JSON.stringify(entry.observed[key]) !== JSON.stringify(want))
  .map(([key, want]) => `${entry.caseId}.${key}: 期望 ${JSON.stringify(want)} 实得 `
    + `${JSON.stringify(entry.observed[key])}`));
const silentCases = records.filter((entry) => Object.keys(entry.declared).length === 0);
record('every-case-observed-exactly-what-it-declared', disagreements.length === 0
  && silentCases.length === 0 && records.length > 0,
  disagreements.length === 0 && silentCases.length === 0
    ? `${records.length} 个用例的实测与事前声明逐键相等（含调用计数与失败码）`
    : `不符的用例：${disagreements.slice(0, 4).join('; ') || '无'}`
      + `${silentCases.length ? `；${silentCases.length} 个用例没有声明任何期望` : ''}`);

// The control that makes the battery discriminating: a battery in which every
// case refuses would agree with declarations that all say "refused", so at least
// one case has to succeed and to have left a file behind.
const honestCases = records.filter((entry) => entry.declared.refused === null
  && entry.observed.fileWritten === true && entry.observed.refused === null);
record('the-battery-contains-a-case-that-succeeds', honestCases.length >= 2,
  honestCases.length >= 2
    ? `${honestCases.length} 个用例真的写成了（${honestCases.map((e) => e.caseId).join('、')}），`
      + '因此「都被拒绝」不是本电池的普遍答案'
    : `只有 ${honestCases.length} 个用例写成，电池无法区分「全拒绝」与「按名拒绝」`);

// Every code in the vocabulary has a case that raises it.  Without this the set of
// named refusals is a list with no implementation behind part of it, which is this
// project's recurring "defined but never reached" fault.
const observedCodes = new Set(records.map((entry) => entry.observed.refused).filter(Boolean));
const unexercised = SENSITIVE_RECOVERY_CODES.filter((code) => !observedCodes.has(code));
record('every-named-refusal-was-actually-raised', unexercised.length === 0,
  unexercised.length === 0
    ? `${SENSITIVE_RECOVERY_CODES.length} 个失败码各有用例真的触发过`
    : `以下失败码在电池中从未触发：${unexercised.join('、')}`);

const caseById = new Map(records.map((entry) => [entry.caseId, entry]));
const observedFor = (id) => caseById.get(id)?.observed ?? null;

// ---------------------------------------------------------------------------
// Criterion 1 - an explicit warning, composed by the engine.
// ---------------------------------------------------------------------------
const facts = control.warningFacts ?? [];
const lines = control.warningLines ?? {};
record('the-warning-says-every-fact-it-declares-and-nothing-else',
  JSON.stringify([...facts].sort()) === JSON.stringify([...SENSITIVE_RECOVERY_WARNING_FACTS].sort())
  && JSON.stringify(Object.keys(lines).sort()) === JSON.stringify([...facts].sort())
  && facts.every((fact) => typeof lines[fact] === 'string' && lines[fact].trim().length > 0),
  facts.length === SENSITIVE_RECOVERY_WARNING_FACTS.length
    && Object.keys(lines).length === facts.length
    ? `警示覆盖 ${facts.length} 项事实且每项都有非空句子：${facts.join('、')}`
    : `警示的事实与句子不对应（事实 ${facts.length} 项、句子 ${Object.keys(lines).length} 条），`
      + '或某条句子为空');

// The warning is a function of the case and the envelope, not of the session: two
// sessions over the same case must compose the same warning, or "I acknowledged
// this warning" would not identify what was acknowledged.
record('the-warning-is-a-function-of-the-case-and-not-of-the-session',
  control.warningStable === true,
  control.warningStable === true
    ? '同一案件的两个会话得出同一个警示摘要，确认因此指向确定的对象'
    : '两个会话对同一案件给出了不同的警示摘要，确认所指的对象无法确定');

// The warning must be *composed* rather than accepted, so the counts in it come
// from the stored envelope.  A caller that could pass the text could pass a
// smaller number than it is about to reveal.
record('the-warning-counts-come-from-the-envelope-rather-than-the-caller',
  (control.warningLines?.['identity-count'] ?? '').includes('2 项')
  && (control.warningLines?.['identity-count'] ?? '').includes('2 个取值'),
  (control.warningLines?.['identity-count'] ?? '').includes('2 项')
    ? `条目数与取值数取自信封（${(control.warningLines['identity-count'] ?? '').slice(0, 40)}…），非调用方提供`
    : '警示中的计数未与信封一致，说明它可以由调用方决定');

record('the-warning-names-the-internal-destination-it-will-use',
  (control.warningLines?.['stays-internal'] ?? '').includes(SENSITIVE_RECOVERY_SECTION),
  (control.warningLines?.['stays-internal'] ?? '').includes(SENSITIVE_RECOVERY_SECTION)
    ? `警示点名了实际写入的内部区「${SENSITIVE_RECOVERY_SECTION}」`
    : '警示未点名内部区，或点名的不是实际写入的那一个');

// ---------------------------------------------------------------------------
// Criterion 2 - the lawyer's confirmation, in each way it can be wrong.
// ---------------------------------------------------------------------------
const CONFIRMATION_CASES = {
  'a-confirmation-with-no-warning-is-refused': ['warning-absent', 'SENSITIVE_RECOVERY_WARNING_ABSENT'],
  'a-tampered-warning-is-refused': ['warning-drift', 'SENSITIVE_RECOVERY_WARNING_DRIFT'],
  'a-foreign-warning-is-refused': ['acknowledgement-mismatch',
    'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH'],
  'a-missing-confirmation-is-refused': ['confirmation-required',
    'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED'],
  'a-challenge-confirms-only-once': ['confirmation-replay',
    'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY'],
};
for (const [checkId, [caseId, code]] of Object.entries(CONFIRMATION_CASES)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

// ---------------------------------------------------------------------------
// Criterion 3 - the output stays internal, and the destination is judged before
// any key exists.  The second half is the one this layer owns: refusing a
// forbidden path after decrypting produces the same code at a higher price.
// ---------------------------------------------------------------------------
const publish = observedFor('publish-forbidden');
record('the-publish-area-is-refused-by-its-own-code',
  publish?.refused === 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN'
  && control.publishTargetFile === false,
  publish?.refused === 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN' && control.publishTargetFile === false
    ? `发布区目标被 ${publish.refused} 拒绝，且发布目录里没有出现 ${SENSITIVE_RECOVERED_NAME}`
    : `发布区目标未被按名拒绝或留下了文件（code=${publish?.refused}，file=${control.publishTargetFile}）`);

const forbidden = [
  ['a-forbidden-destination-is-refused-before-any-key-exists', 'publish-forbidden'],
  ['a-target-outside-the-internal-section-is-refused-unnamed', 'target-forbidden'],
  ['a-recovered-file-under-another-name-is-refused', 'target-name-forbidden'],
];
for (const [checkId, caseId] of forbidden) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.reopenCalls === 0 && observed.unsealCalls === 0
    && observed.fileWritten === false && observed.keyLoaded === false;
  record(checkId, passed, passed
    ? `用例 ${caseId}：key 未派生（reopen ${observed.reopenCalls} 次、解密 ${observed.unsealCalls} 次）、`
      + '未落盘、会话无密钥'
    : `用例 ${caseId} 在拒绝前已产生密钥或已落盘（reopen=${observed?.reopenCalls} `
      + `unseal=${observed?.unsealCalls} file=${observed?.fileWritten}）`);
}

// A forbidden destination must not cost the lawyer their confirmation: nothing
// secret was produced, so the attempt is not a use.  This separates "refused
// cheaply" from "spent and refused", which read the same from outside.
record('a-refusal-that-produced-nothing-does-not-spend-the-confirmation',
  publish?.spent === false && observedFor('target-forbidden')?.spent === false
  && observedFor('publish-forbidden')?.closed === false,
  publish?.spent === false
    ? '发布区与错误分节的拒绝都未消费确认凭据，会话仍开着（未产生任何密文）'
    : `被拒绝的尝试消费了凭据（spent=${publish?.spent}），说明拒绝发生在密钥之后——`
      + '代价与本条要证明的相反');

const namesake = records.filter((entry) => entry.observed.refused
  && entry.observed.refused !== 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN'
  && entry.caseId.startsWith('target-'));
const toldApart = observedFor('target-forbidden')?.refused === 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN'
  && observedFor('target-name-forbidden')?.refused === 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN'
  && namesake.length === 0;
record('the-two-forbidden-target-cases-are-told-apart', toldApart, toldApart
  ? `「不在分节」与「文件名不符」都以 SENSITIVE_RECOVERY_TARGET_FORBIDDEN 报出`
    + '（同一句话：目标不是一个合法的恢复落点），而发布区另有其名'
  : `两类内部区目标未被归入同一句话（分节 ${JSON.stringify(observedFor('target-forbidden')?.refused)}、`
    + `文件名 ${JSON.stringify(observedFor('target-name-forbidden')?.refused)}、`
    + `越名 ${namesake.length} 条），落点判定不再是一件事`);

// ---------------------------------------------------------------------------
// Criterion 4 - fail-safe closure, in the state it leaves behind.
// ---------------------------------------------------------------------------
const failure = observedFor('decrypt-failed');
// The gaps are computed from the readings rather than written into one sentence
// with a "did we get a reading at all" test in front of it.  The earlier version
// printed 「会话关闭、密钥已丢」 whenever the case merely ran, so a mutation that
// stopped dropping the key failed the check while the check announced success -
// caught by this file's own silent-failure scan (M6), which is exactly its job.
const failureGaps = failure === null ? ['解密失败用例未产生读数'] : [
  failure.closed !== true ? `会话未关闭（closed=${failure.closed}）` : null,
  failure.keyLoaded !== false ? `密钥未被丢弃（keyLoaded=${failure.keyLoaded}）` : null,
  failure.fileWritten !== false ? `目标被写出（file=${failure.fileWritten}）` : null,
  JSON.stringify(failure.residue) !== '[]'
    ? `目录留有残留（${JSON.stringify(failure.residue)}）` : null,
  failure.cause !== 'SENSITIVE_VAULT_AUTH_FAILED'
    ? `底层原因未被保留（cause=${JSON.stringify(failure.cause)}）` : null,
].filter(Boolean);
record('a-failed-decryption-terminates-with-the-world-untouched', failureGaps.length === 0,
  failureGaps.length === 0
    ? `解密失败后：会话关闭、密钥已丢、目标未创建、目录为空（${JSON.stringify(failure.residue)}），`
      + `底层原因保留为 ${failure.cause}`
    : `解密失败后未做到「世界原样」：${failureGaps.join('；')}`);

// The check above is satisfied by "refused before trying" as well as by "tried and
// cleaned up".  The counter is what makes it a measurement of the failure.
record('the-decryption-really-was-attempted-before-it-failed',
  failure?.unsealCalls === 1 && failure?.reopenCalls === 1,
  failure?.unsealCalls === 1
    ? '该用例确实派生了一次密钥并打开了一次信封，因此「未写出内容」是失败路径清理的结果，'
      + '而不是在更早一步就退出了'
    : `解密未被真正尝试（reopen=${failure?.reopenCalls} unseal=${failure?.unsealCalls}），`
      + '「未落盘」于是无法归因于安全关闭');

const spent = observedFor('grant-spent');
record('a-failed-attempt-consumes-the-confirmation', spent?.refused === 'SENSITIVE_RECOVERY_GRANT_SPENT',
  spent?.refused === 'SENSITIVE_RECOVERY_GRANT_SPENT'
    ? '同一会话再试（即使主密钥正确）被 GRANT_SPENT 拒绝：失败即关闭，需重新确认'
    : `失败后重试未被拒绝（实得 ${JSON.stringify(spent?.refused ?? null)}）`);

const interrupted = observedFor('interrupted-before-publish');
const interruptedGaps = interrupted === null ? ['中断用例未产生读数'] : [
  interrupted.witnessed?.interrupted !== true ? '中断未被真正注入（用例其实跑完了）' : null,
  interrupted.fileWritten !== false ? `目标文件被写出（file=${interrupted.fileWritten}）` : null,
  JSON.stringify(interrupted.residue) !== '[]'
    ? `目录里留下了暂存残留（${JSON.stringify(interrupted.residue)}）` : null,
  interrupted.closed !== true ? `会话未关闭（closed=${interrupted.closed}）` : null,
  interrupted.keyLoaded !== false ? `密钥未被丢弃（keyLoaded=${interrupted.keyLoaded}）` : null,
].filter(Boolean);
record('an-interrupted-write-leaves-the-destination-untouched-and-no-residue',
  interruptedGaps.length === 0,
  interruptedGaps.length === 0
    ? '明文已写入暂存文件后被中断：目标文件未出现，目录里也没有留下暂存残留'
    : `中断后未做到「目标不存在、目录为空、会话已关」：${interruptedGaps.join('；')}`);

record('the-interrupted-write-really-had-staged-its-plaintext',
  interrupted?.unsealCalls === 1,
  interrupted?.unsealCalls === 1
    ? '该用例确实解密并写下了明文才被中断，「目录为空」因此是清理的结果而不是从未开始'
    : `中断用例未真正走到明文落盘（unseal=${interrupted?.unsealCalls}），该检查不成立`);

const writeFailed = observedFor('write-failed');
const writeGaps = writeFailed === null ? ['写入失败用例未产生读数'] : [
  writeFailed.refused !== 'SENSITIVE_RECOVERY_WRITE_FAILED'
    ? `未被按名处理（code=${JSON.stringify(writeFailed.refused)}）` : null,
  writeFailed.fileWritten !== false ? `留下了部分文件（file=${writeFailed.fileWritten}）` : null,
  writeFailed.closed !== true ? `会话未关闭（closed=${writeFailed.closed}）` : null,
].filter(Boolean);
record('a-write-that-cannot-complete-is-named-and-closes-the-session', writeGaps.length === 0,
  writeGaps.length === 0
    ? '写入失败被命名为 WRITE_FAILED、未留下部分文件，且会话随即关闭'
    : `写入失败未被安全关闭：${writeGaps.join('；')}`);

// ---------------------------------------------------------------------------
// Authorisation tokens: not portable, not retargetable.
// ---------------------------------------------------------------------------
const tokenCases = {
  'a-grant-this-session-never-issued-is-refused': ['grant-unknown',
    'SENSITIVE_RECOVERY_GRANT_UNKNOWN'],
  'a-grant-retargeted-to-another-case-is-refused': ['realm-mismatch',
    'SENSITIVE_RECOVERY_REALM_MISMATCH'],
  'a-grant-retargeted-to-another-warning-is-refused': ['grant-retargeted',
    'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH'],
  'a-closed-session-refuses-further-work': ['session-closed',
    'SENSITIVE_RECOVERY_SESSION_CLOSED'],
  'an-invalid-argument-is-refused-rather-than-guessed': ['short-master',
    'SENSITIVE_RECOVERY_INPUT_INVALID'],
  'an-invalid-callback-is-refused-rather-than-ignored': ['callback-invalid',
    'SENSITIVE_RECOVERY_INPUT_INVALID'],
};
for (const [checkId, [caseId, code]] of Object.entries(tokenCases)) {
  const observed = observedFor(caseId);
  const passed = observed !== null && observed.refused === code;
  record(checkId, passed, passed
    ? `用例 ${caseId} 被具名拒绝为 ${code}`
    : `用例 ${caseId} 未按声明失败（实得 ${JSON.stringify(observed?.refused ?? null)}，期望 ${code}）`);
}

const notPortable = observedFor('grant-not-portable');
const portableRefused = notPortable?.refused === 'SENSITIVE_RECOVERY_GRANT_UNKNOWN';
record('a-grant-issued-to-one-session-is-not-accepted-by-another',
  portableRefused && notPortable?.reopenCalls === 0,
  portableRefused && notPortable?.reopenCalls === 0
    ? '另一会话持有同一案件、同一警示的凭据仍被 GRANT_UNKNOWN 拒绝：'
      + '凭据标识的是一次授权而不是一个问句'
    : `凭据未被另一会话拒绝（实得 ${JSON.stringify(notPortable?.refused ?? null)}，`
      + `期望 GRANT_UNKNOWN；reopen=${notPortable?.reopenCalls}）——授权可以跨会话搬运`);

// ---------------------------------------------------------------------------
// The golden path, measured against the bytes that reached the disk rather than
// against the layer's own receipt.
// ---------------------------------------------------------------------------
const flow = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'recovery'],
    JSON.stringify({ op: 'flow', label: 'acceptance',
      scratch: join(root, '.runtime/tmp-recovery-flow-acceptance') }));
  try { return JSON.parse(result.stdout); } catch { return null; }
})();
const onDiskSha = flow === null ? null
  : createHash('sha256').update(await readFile(join(root, '.runtime/tmp-recovery-flow-acceptance',
    SENSITIVE_RECOVERY_SECTION, SENSITIVE_RECOVERED_NAME))).digest('hex');
record('the-receipt-describes-the-bytes-that-are-actually-on-disk',
  flow !== null && onDiskSha === flow.receipt?.plaintextSha256
  && flow.receipt?.plaintextBytes === flow.onDiskBytes,
  flow !== null && onDiskSha === flow.receipt?.plaintextSha256
    ? `回执的摘要与本台独立重算的落盘摘要一致（${String(onDiskSha).slice(0, 16)}…，`
      + `${flow.onDiskBytes} 字节）`
    : `回执摘要与落盘不符（回执 ${flow?.receipt?.plaintextSha256?.slice(0, 16)}，`
      + `实算 ${String(onDiskSha).slice(0, 16)}）`);

// The clause after the comma is the success path's own closing: the failure path
// is covered above, and an engine that only tidies up when it fails would still
// be holding the key after handing the file over.  Same treatment as the check
// above - every clause reads its value rather than being asserted in a sentence.
const sealedGaps = flow === null ? ['恢复流程未产出读数'] : [
  flow.unsealed?.payload?.records?.length !== 2
    ? `复原出的记录数为 ${flow.unsealed?.payload?.records?.length} 条，与封印时的 2 条不符` : null,
  Array.isArray(flow.unsealed?.payload?.records)
    && flow.unsealed.payload.records.every((record) => Array.isArray(record.values) && record.values.length > 0)
    ? null : '有记录不带取值',
  flow.closed !== true ? `成功路径上会话未关闭（closed=${flow.closed}）` : null,
  flow.keyLoaded !== false ? `成功路径上仍持有密钥（keyLoaded=${flow.keyLoaded}）` : null,
].filter(Boolean);
record('the-recovered-plaintext-is-the-one-that-was-sealed', sealedGaps.length === 0,
  sealedGaps.length === 0
    ? `复原出的 ${flow.unsealed.payload.records.length} 条记录各带取值，写完即关闭且不再持有密钥`
    : `复原结果与封印时不一致：${sealedGaps.join('；')}`);

record('the-workspace-holds-only-the-recovered-file-after-a-successful-run',
  flow !== null && JSON.stringify(flow.directory) === JSON.stringify([SENSITIVE_RECOVERED_NAME]),
  flow !== null
    ? `内部区目录内容为 ${JSON.stringify(flow.directory)}，暂存文件未留下`
    : '成功用例未产生目录读数');

// ---------------------------------------------------------------------------
// The destination rule, in both languages.  The publish-first ordering is the one
// judgement a renderer must be able to make without a round trip, so the table
// below is a measurement rather than two paragraphs that look alike.
// ---------------------------------------------------------------------------
const TARGET_PATHS = [
  `内部/案件A/${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`,
  `${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`,
  `内部/案件A/03_实体与映射/${SENSITIVE_RECOVERED_NAME}`,
  // The separator this machine actually uses.  This project has already shipped a
  // `_parts()` bug once (T07.3) where a backslash path was split into a single
  // segment, so "the two languages agree" has to be measured on the form the
  // caller will really pass, not only on the form that is convenient to write.
  `内部\\案件A\\${SENSITIVE_RECOVERY_SECTION}\\${SENSITIVE_RECOVERED_NAME}`,
  `内部/案件A\\${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`,
  // A drive-qualified path is deliberately *not* a vector: the leak guard above
  // refuses to let an absolute path into this artifact, and a vector has to be
  // recordable.  The separator question is settled by the relative forms.
  // A leading `.` is a segment the guard refuses: the same path with the dot
  // dropped is accepted above, so this row pins the guard rather than the split.
  `.\\内部\\${SENSITIVE_RECOVERY_SECTION}\\${SENSITIVE_RECOVERED_NAME}`,
  `内部\\案件A\\03_实体与映射\\${SENSITIVE_RECOVERED_NAME}`,
  `内部\\案件A\\${SENSITIVE_RECOVERY_SECTION}`,
  `内部/案件A/${SENSITIVE_RECOVERY_SECTION}/recovered.json`,
  `内部/案件A/${SENSITIVE_RECOVERY_SECTION}`,
  `内部/案件A/${SENSITIVE_RECOVERY_SECTION}/sub/${SENSITIVE_RECOVERED_NAME}`,
  `发布/02_Agent脱敏材料/${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`,
  '02_Agent脱敏材料/documents/x.md',
  // Wrong in both ways at once: the ordering claim is only about this one.
  `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_RECOVERED_NAME}`,
  '内部/../etc/recovered-mapping.json',
  '',
];
const targetRows = (() => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'recovery'],
    JSON.stringify({ op: 'targets', paths: TARGET_PATHS }));
  try { return JSON.parse(result.stdout).rows ?? []; } catch { return []; }
})();
const pythonVerdict = (path) => {
  const row = targetRows.find((entry) => entry.path === path);
  return row === undefined ? null : (row.ok ? 'ok' : row.code);
};
const tsVerdict = (path) => {
  const verdict = classifyRecoveryTarget(path);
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
// a list that the classifier refuses wholesale would agree with itself.
const verdictsInTable = new Set(TARGET_PATHS.map((path) => pythonVerdict(path)));
record('the-destination-table-contains-both-acceptances-and-refusals',
  verdictsInTable.size >= 3 && verdictsInTable.has('ok'),
  verdictsInTable.size >= 3 && verdictsInTable.has('ok')
    ? `该表包含 ${verdictsInTable.size} 种不同判定（含「接受」），不是一个只会说「不行」的分类器`
    : `判定种类只有 ${[...verdictsInTable].join('、')}，该表区分不出接受与拒绝`);

// The publish area is refused *before* the section is looked for, so a path wrong
// in both ways names the one that would have leaked.  Ordering is part of the
// contract, and this is the path that measures it.
const BOTH_WRONG = `02_Agent脱敏材料/03_实体与映射/${SENSITIVE_RECOVERED_NAME}`;
const bothWrongVerdicts = [pythonVerdict(BOTH_WRONG), tsVerdict(BOTH_WRONG)];
record('the-publish-refusal-takes-precedence-over-the-section-refusal',
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN'),
  bothWrongVerdicts.every((verdict) => verdict === 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN')
    ? `一条既在发布区、分节也错的路径，两种语言都报发布区（${bothWrongVerdicts[0]}）——`
      + '先问会不会泄漏，再问落点合不合规'
    : `两种语言对「两处都错」的路径判断为 ${bothWrongVerdicts.join(' / ')}，`
      + `未统一优先报发布区（期望 SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN）`);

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

const schemaResult = sensitiveRecoveryContractSchema.safeParse(pinned);
record('the-pin-passes-its-own-schema', schemaResult.success,
  schemaResult.success
    ? 'pin 通过 TypeScript 侧 schema（含 superRefine 的各项一致性检查）'
    : `pin 未通过自身 schema：${schemaResult.error.issues.slice(0, 2)
      .map((issue) => issue.message).join('; ')}`);

// A tampered pin must be refused by the schema, or the schema is decoration.
const tampered = { ...pinned, recoverySection: '02_Agent脱敏材料' };
const tamperedRejected = !sensitiveRecoveryContractSchema.safeParse(tampered).success;
const droppedStep = { ...pinned, steps: pinned.steps.filter((step) => step !== 'internal-output') };
const stepRejected = !sensitiveRecoveryContractSchema.safeParse(droppedStep).success;
record('a-pin-that-lost-a-step-or-moved-the-destination-is-refused',
  tamperedRejected && stepRejected,
  tamperedRejected && stepRejected
    ? '把发布区写成落点、或删掉 internal-output 一步的 pin 都被 schema 拒绝'
    : `被篡改的 pin 未被拒绝（落点 ${tamperedRejected}、步骤 ${stepRejected}）`);

const asDeclared = sameData(pinned, sensitiveRecoveryContract);
record('the-pin-and-the-typescript-document-are-the-same-document', asDeclared,
  asDeclared
    ? 'pin 与 desktop/shared/sensitive-contract.ts 的声明逐字段相等（含警告模板与四步），'
      + '按数据比较以避开 Python 的键序与 TS 声明序之差'
    : 'pin 与 TypeScript 声明不一致，两语言已分叉');

record('every-refusal-code-has-a-sentence-and-no-sentence-is-orphaned', (() => {
  const codes = new Set(SENSITIVE_RECOVERY_CODES);
  const messages = Object.keys(sensitiveRecoveryMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    && sensitiveRecoveryCodeSchema.options.length === codes.size
    && SENSITIVE_RECOVERY_CODES.every((code) => sensitiveRecoveryMessages[code].trim().length > 0);
})(), (() => {
  const codes = new Set(SENSITIVE_RECOVERY_CODES);
  const messages = Object.keys(sensitiveRecoveryMessages);
  return messages.length === codes.size && messages.every((code) => codes.has(code))
    ? `${SENSITIVE_RECOVERY_CODES.length} 个失败码各有中文自述，且没有多余的句子`
    : `失败码 ${codes.size} 个、句子 ${messages.length} 条，两侧不对应`;
})());

// The contract declares the four clauses of the task as four steps; a pin that
// quietly dropped one would leave the document claiming less than the task asked.
const stepsDeclared = SENSITIVE_RECOVERY_STEPS.length === 4
  && ['warning', 'confirmation', 'internal-output', 'fail-safe-close']
    .every((step) => pinned.steps.includes(step));
record('the-contract-declares-the-four-clauses-of-the-task-as-four-steps', stepsDeclared,
  stepsDeclared
    ? `契约声明四步：${SENSITIVE_RECOVERY_STEPS.join('、')}`
    : `契约未声明本任务四步（实得 ${JSON.stringify(pinned.steps)}）`);

// The warning sentences are mirrored in both languages and must be the same
// sentences: a renderer showing different text from the one whose digest the
// lawyer acknowledged is the exact failure the digest exists to prevent.
const templateDifferences = SENSITIVE_RECOVERY_WARNING_FACTS.filter((fact) =>
  pinned.warningTemplates[fact] !== sensitiveRecoveryWarningTemplates[fact]);
record('the-warning-templates-are-the-same-in-both-languages', templateDifferences.length === 0,
  templateDifferences.length === 0
    ? `${SENSITIVE_RECOVERY_WARNING_FACTS.length} 条警示模板两语言逐字相同（含 %d 占位符）`
    : `模板未在两语言间保持一致的事实：${templateDifferences.join('、')}`);

// Pinning a template is not the same as pinning what the lawyer reads.  This
// drives the TypeScript renderer with the *same* counts the engine used and
// compares the finished sentences character by character - the substitution is
// where the two could still diverge, and a divergence here would mean the digest
// describes text nobody was shown.
const renderedByTs = flow === null ? null
  : renderRecoveryWarning(flow.receipt?.recordCount ?? 0, flow.receipt?.valueCount ?? 0);
const renderedDifferences = flow === null || renderedByTs === null ? ['（未取得引擎渲染结果）']
  : SENSITIVE_RECOVERY_WARNING_FACTS.filter((fact) =>
    renderedByTs[fact] !== flow.warning?.lines?.[fact]);
record('both-languages-render-the-warning-the-same-way', renderedDifferences.length === 0,
  renderedDifferences.length === 0
    ? `以引擎实际使用的计数（${flow?.receipt?.recordCount} 项／${flow?.receipt?.valueCount} 个取值）`
      + `渲染，两语言 ${SENSITIVE_RECOVERY_WARNING_FACTS.length} 条句子逐字相同`
    : `渲染结果未保持一致的事实：${renderedDifferences.map((fact) =>
      `${fact}（ts=${JSON.stringify(renderedByTs?.[fact])} py=${JSON.stringify(flow?.warning?.lines?.[fact])}）`)
      .join('; ')}`);

// The destination section has to be one the workspace actually has.  Read as text
// rather than imported: this rig is a plain Node program and layout.ts reaches for
// the native broker, so the check below is a pin on the literal, which is what a
// rename would change.
const layoutText = await readFile(join(root, 'desktop/electron/workspace/layout.ts'), 'utf8');
const internalSections = (/internalDirectories = Object\.freeze\(\[([^\]]*)\]/.exec(layoutText)?.[1] ?? '')
  .split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
record('the-recovery-section-is-one-the-workspace-actually-has',
  internalSections.includes(SENSITIVE_RECOVERY_SECTION)
  && !internalSections.includes('02_Agent脱敏材料'),
  internalSections.includes(SENSITIVE_RECOVERY_SECTION)
    ? `落点分节「${SENSITIVE_RECOVERY_SECTION}」是工作区声明的内部目录之一`
      + `（共 ${internalSections.length} 个；发布区不在其中，故写入发布区必然是越界）`
    : `落点分节「${SENSITIVE_RECOVERY_SECTION}」未被 layout.ts 声明为内部目录`
      + `（实得 ${internalSections.join('、') || '未解析出任何分节'}）`);

// A pin that has drifted from the engine must be *refused* by the generator's own
// `--check`, not merely noticed by this rig - that is what makes it usable in CI.
const pinCheck = spawnSync(process.execPath, ['tools/sensitive/export-recovery-contract.mjs', '--check'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
record('the-boards-own-generator-refuses-a-stale-pin', pinCheck.status === 0,
  pinCheck.status === 0
    ? `export-recovery-contract.mjs --check 认为 pin 与引擎一致（${SENSITIVE_RECOVERY_VERSION}）`
    : `生成器的 --check 未通过，说明 pin 已陈旧：`
      + `${(pinCheck.stderr ?? '').trim().slice(0, 120)}`);

// ---------------------------------------------------------------------------
// Hygiene and the meta-checks, recorded here because they inspect the artifact.
// ---------------------------------------------------------------------------
const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));
sourceSha256['tools/sensitive/sensitive_harness.py'] =
  sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['tools/sensitive/export-recovery-contract.mjs'] =
  sha256(await readFile(join(root, 'tools/sensitive/export-recovery-contract.mjs'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_recovery.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_recovery.py'), 'utf8'));
// The TypeScript half of the destination rule.  Bound for the same reason as the
// Python half: this rig grades both languages, so a change to the second copy of
// the publish-first ordering has to move the evidence rather than slip past it.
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
  mutationControl.length === 1 && mutationControl[0].id === 'M8'
  && MUTATIONS.filter((row) => row.declared.length > 0).length === MUTATIONS.length - 1,
  mutationControl.length === 1
    ? `恰有一处对照（${mutationControl[0].id}：加注释不改行为），其声明与实得都是空集——`
      + `因此另 ${MUTATIONS.length - 1} 处的命中不是「随便改点什么都会红」`
    : `对照数量为 ${mutationControl.length}，无法排除「改动即报错」`);

const artifact = {
  schemaVersion: 1,
  task: 'T08.2',
  generatedAt: new Date().toISOString(),
  recoveryVersion: SENSITIVE_RECOVERY_VERSION,
  warningVersion: pinned.warningVersion,
  grantVersion: pinned.grantVersion,
  vaultVersion: SENSITIVE_VAULT_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    unitSuites: unitSuites.length,
    unitTestCount,
    batteryCaseCount: records.length,
    batteryDisagreementCount: disagreements.length,
    namedRefusalCount: SENSITIVE_RECOVERY_CODES.length,
    observedRefusalCount: observedCodes.size,
    warningFactCount: SENSITIVE_RECOVERY_WARNING_FACTS.length,
    stepCount: SENSITIVE_RECOVERY_STEPS.length,
    targetVectorCount: TARGET_PATHS.length,
    targetVerdictKinds: verdictsInTable.size,
    contractKeyCount: Object.keys(pinned).length,
    categoryCount: sensitiveCategoryCatalog.categories.length,
  },
  // One record per case: what it declared before the call and what was measured
  // after it.  No key material, no restored value, no absolute path - the sealed
  // records themselves never travel into the artifact.
  cases: records.map((entry) => ({ caseId: entry.caseId, declared: entry.declared,
    observed: entry.observed, watch: entry.watch ?? [] })),
  control: { warningFacts: control.warningFacts, warningStable: control.warningStable,
    publishTargetFile: control.publishTargetFile,
    plaintextSha256: control.plaintextSha256 },
  targets: targetRows.map((row) => ({ path: row.path, python: row.ok ? 'ok' : row.code,
    typescript: tsVerdict(row.path) })),
  contract: {
    path: contractPinPath,
    sha256: sha256(pinnedText),
    schemaVersion: pinned.schemaVersion,
    recoverySection: pinned.recoverySection,
    recoveredName: pinned.recoveredName,
    steps: [...SENSITIVE_RECOVERY_STEPS],
    warningFacts: [...SENSITIVE_RECOVERY_WARNING_FACTS],
    codes: [...SENSITIVE_RECOVERY_CODES],
  },
  sourceSha256,
  // Each row is one deliberate break, the failure set it was declared to produce
  // *before* it was applied, and what was observed.  A row is trustworthy only
  // when the two sets are equal: a superset means a check nobody predicted fired,
  // a subset means a check slept through the break.
  mutations: MUTATIONS,
  checks,
  knownLimitations: [
    `本产物是 T08.2 的交付证据：恢复流程版本 ${SENSITIVE_RECOVERY_VERSION}，`
    + `站在 ${SENSITIVE_VAULT_VERSION} 与 T08.1 的完整性校验之上。`
    + '金库自身验收是 artifacts/T05.5/，完整性校验是 artifacts/T08.1/。',
    '本层保证的是「谁能恢复、必须先被告知什么、结果落在哪里、失败后留下什么」，'
    + '不保证「这份映射是否可信」——后者是 T08.1 的问题，两条问题各自有产物。'
    + '一个解密成功、但代称重复或实体归属错误的映射，在本层看起来与正常映射没有区别。',
    '确认人与时间只作为字段记录在回执与凭据里，本层不做身份认证：'
    + '「确认人是刘律师」是调用方说的，产品如何确认这个身份属界面与会话层。'
    + '持久化的审计记录属 T08.3，本层不写日志。',
    '凭据的「一次性」是会话内的：一个凭据在本会话被用掉后即失效且会话关闭，'
    + '另一会话持有同一案件、同一警示的凭据会被拒（凭据带随机数、不可复现），'
    + '但本层不维护跨进程的已用凭据表——那需要持久状态，属 T08.3 的审计日志。',
    '写入的原子性依赖「暂存文件与目标同目录、因而同卷」这一前提；'
    + 'os.replace 在同卷上是原子的。跨卷写入未被测试，也未被支持：'
    + '暂存文件永远建在目标目录里，调用方无法把它指到别处。',
    '目标分节的存在性由调用方保证（本层只检查该目录是否为目录）；'
    + '不自动创建内部区目录，因为「替调用方造出一个落点」会掩盖它指错了地方。',
    '本层持有调用方传入的主密钥并在写入期间派生出案件密钥；密钥用完即丢，不缓存、不落盘、不写日志，'
    + '但「谁可以持有主密钥」仍是宿主的供给问题，与 artifacts/T05.5/ 的已知限制同源。',
    '变异表是「记录」而不是「施加」：本台不做变异，声明集与实测集由一次离线测量得出后写进源码。'
    + '记录本身无法证明被变异过的源文件已被逐字节还原——读一棵自己正在评分的树，证明不了这件事'
    + '（留在原处的变异就是那棵树）——还原由「同一版本已提交」与交付时 git status 干净来认证。',
    '界面与 IPC 未接：本层是 main 进程可调用的库，没有面板、没有对话框，'
    + '「律师主动进入专用流程」在界面上长什么样属 P06 的延伸；'
    + '隐私审计日志属 T08.3，律师发布签署属 T08.4。语料全部合成，productionReady=false，'
    + '正式案件门禁保持关闭。',
  ],
};
// Recorded last, because it counts the checks: a check that counted itself would
// change its own answer, which is this project's known attribution trap.
const serialized = JSON.stringify(artifact);
const secrets = battery?.secrets ?? flow?.secrets ?? {};
const needles = [secrets.master]
  // A needle shorter than a digest is a substring of any artifact full of hex; the
  // same trap as an empty `Buffer` in the vault rig, in a different place.  The
  // restored values are searched for by their plaintext spelling instead, which is
  // what would actually travel if the artifact kept a record.
  .filter((needle) => typeof needle === 'string' && needle.length >= 32);
// Per clause, and naming the kind rather than quoting it: a detail that printed the
// offending path would put into the artifact the very thing the check exists to
// keep out - the same trap as a failure message that repeats a secret.
const leakGaps = needles.length < 1 ? ['可作针的密钥材料不足，该检查不成立'] : [
  needles.some((needle) => serialized.includes(needle)) ? '里面出现了主密钥' : null,
  serialized.includes('110101198503050039') ? '里面出现了被还原的取值' : null,
  /[A-Za-z]:[\\/]/.test(serialized) ? '里面出现了绝对路径' : null,
  /\.runtime|node_modules|AppData/.test(serialized) ? '里面出现了构建路径（.runtime／node_modules／AppData）' : null,
].filter(Boolean);
record('the-artifact-records-no-key-material-no-value-and-no-absolute-path',
  leakGaps.length === 0,
  leakGaps.length === 0
    ? `产物中不含主密钥，也不含被还原的取值与绝对路径、构建路径（针 ${needles.length} 项，均 ≥32 字符）`
    : `产物本不该记录这些东西却记录了：${leakGaps.join('；')}`);

const FAILURE_MARKERS = ['未达标', '失败', '未按声明', '退出码', '未观测到', '不一致', '缺少',
  '不含', '不足', '拒绝', '未通过', '未收敛', '未出现', '不符', '无法', '从未',
  '未与', '未', '无', '非'];
const silentFailures = checks.filter((check) => !check.ok
  && !FAILURE_MARKERS.some((marker) => check.detail.includes(marker)));
record('the-artifact-explains-every-check-and-records-its-limits',
  artifact.knownLimitations.length >= 6
  && checks.every((check) => typeof check.detail === 'string' && /\S/.test(check.detail))
  && new Set(checks.map((check) => check.id)).size === checks.length
  && silentFailures.length === 0,
  silentFailures.length === 0
    ? `${checks.length} 条检查各有自述且标识唯一，${artifact.knownLimitations.length} 条已知限制已记录，`
      + '无失败检查在自述中报成功'
    : `有 ${silentFailures.length} 条检查已失败却在自述中报成功：`
      + silentFailures.map((check) => check.id).join('、'));

// The four clauses of the task, each pinned by named checks.  Written as a map so
// that "we still test all four" is a statement about a list rather than about a
// paragraph, and so that dropping one is a named absence rather than a silence.
const PROMISED = {
  明确警示: ['the-warning-says-every-fact-it-declares-and-nothing-else',
    'the-warning-is-a-function-of-the-case-and-not-of-the-session',
    'the-warning-counts-come-from-the-envelope-rather-than-the-caller',
    'the-warning-names-the-internal-destination-it-will-use',
    'the-warning-templates-are-the-same-in-both-languages',
    'both-languages-render-the-warning-the-same-way'],
  律师确认: ['a-confirmation-with-no-warning-is-refused', 'a-tampered-warning-is-refused',
    'a-foreign-warning-is-refused', 'a-missing-confirmation-is-refused',
    'a-challenge-confirms-only-once', 'a-grant-issued-to-one-session-is-not-accepted-by-another',
    'a-grant-this-session-never-issued-is-refused',
    'a-grant-retargeted-to-another-case-is-refused',
    'a-grant-retargeted-to-another-warning-is-refused'],
  内部输出: ['the-publish-area-is-refused-by-its-own-code',
    'a-forbidden-destination-is-refused-before-any-key-exists',
    'a-target-outside-the-internal-section-is-refused-unnamed',
    'a-recovered-file-under-another-name-is-refused',
    'a-refusal-that-produced-nothing-does-not-spend-the-confirmation',
    'both-languages-answer-the-destination-question-the-same-way',
    'the-publish-refusal-takes-precedence-over-the-section-refusal',
    'the-recovery-section-is-one-the-workspace-actually-has'],
  失败安全关闭: ['a-failed-decryption-terminates-with-the-world-untouched',
    'the-decryption-really-was-attempted-before-it-failed',
    'a-failed-attempt-consumes-the-confirmation',
    'an-interrupted-write-leaves-the-destination-untouched-and-no-residue',
    'the-interrupted-write-really-had-staged-its-plaintext',
    'a-write-that-cannot-complete-is-named-and-closes-the-session',
    'a-closed-session-refuses-further-work'],
};
record('the-four-clauses-of-the-task-are-each-pinned-by-named-checks', (() => {
  const ids = new Set(checks.map((check) => check.id));
  return Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)))
    .length === 0;
})(), (() => {
  const ids = new Set(checks.map((check) => check.id));
  const absent = Object.values(PROMISED).flatMap((wanted) => wanted.filter((id) => !ids.has(id)));
  return absent.length === 0
    ? `四项交付要求各由 ${Object.values(PROMISED).map((list) => list.length).join('/')} 条具名检查钉住`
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
    ? `四项交付要求各有变异瞄准：`
      + Object.entries(clauseCoverage).map(([clause, rows]) => `${clause}=${rows.join('/')}`).join('，')
    : `以下交付要求没有任何变异瞄过它，其检查等于没人测过：${uncoveredClauses.join('、')}`);

// The clause map travels with the evidence: a reader can then ask which break was
// aimed at which clause without re-deriving it from this file's source.
artifact.clauses = PROMISED;
artifact.clauseCoverage = clauseCoverage;
artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T08.2 recovery acceptance: ${artifact.status} `
  + `(${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
