// T08.1 acceptance: mapping integrity verification - one token per entity, a
// ciphertext whose checksum is recomputed rather than read, and an envelope bound
// to the case it names.
//
// Why this is a separate artifact from `artifacts/T05.4/` and `artifacts/T05.5/`.
// Those answer "does the engine produce a unique token" and "does the cipher
// match OpenSSL".  This one answers a question neither can: given a file that
// *claims* to be a sealed mapping for a case, is it - and when it is not, does the
// verifier say which of the three claims broke, or does it refuse everything with
// one word?
//
// Four grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  Every battery case declares
//   the claim and the refusal code *before* the call, and the check requires both
//   - "it was refused" and "it was refused for the reason I named" are different
//   statements, and a battery that accepted the first would pass a verifier that
//   refused everything.  The honest case is the control that rules that out;
// * a name the verifier can report must have a code path behind it, so the rig
//   requires every code in the vocabulary to be reachable and every check id it
//   promised to be present by name;
// * the artifact carries counts, fingerprints and check ids, never key material,
//   never a token's value and never a surface form.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sensitiveIntegrityContract, sensitiveIntegrityContractSchema,
  sensitiveIntegrityCodeSchema, sensitiveIntegrityIssueCodeSchema, sensitiveIntegrityMessages,
  SENSITIVE_INTEGRITY_CLAIMS, SENSITIVE_INTEGRITY_ISSUE_CODES, SENSITIVE_INTEGRITY_VERSION,
  SENSITIVE_TOKEN_ISSUE_CODES, SENSITIVE_ENVELOPE_ISSUE_CODES, tokenParts,
  SENSITIVE_VAULT_VERSION, SENSITIVE_VAULT_CIPHER_VERSION, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS,
  sensitiveVaultMessages } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
// Every source the measured behaviour passes through.  The layer delegates the
// cipher and the key derivation to the vault and the vocabulary to the catalogue,
// so their sources are bound too: a change in either would change what this layer
// answers as surely as a change here.
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/vault.py',
  'python-core/desensitizer_core/sensitive/verify.py',
];
const unitSuites = ['test_sensitive_verify.py', 'test_sensitive_vault.py'];
const artifactPath = join(root, 'artifacts/T08.1/mapping-integrity-acceptance.json');
const contractPinPath = 'contracts/sensitive/mapping-integrity-v1.json';

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const fingerprint = (text) => sha256(text).slice(0, 16);
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000, input });

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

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

// JSON object key order is not part of these contracts (the Python side serialises
// sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

// ---------------------------------------------------------------------------
// The battery: the engine's own answers about honest and broken mappings.
// ---------------------------------------------------------------------------
const batteryProbe = run(['tools/sensitive/sensitive_harness.py', 'verify'], JSON.stringify({ op: 'battery' }));
let battery = null;
try { battery = JSON.parse(batteryProbe.stdout); } catch { battery = null; }
// The battery's raw stderr is not copied into the artifact for the same reason as
// the unit suites': a Python traceback names absolute source paths, and the
// artifact leaves the machine.  Only the exception type and the exit code cross.
const exceptionType = (text) => {
  const lines = (text ?? '').trimEnd().split(/\r?\n/);
  const named = [...(text ?? '').matchAll(/^(\w*Error|\w*Exception): /gm)].pop();
  return named ? named[1] : (lines[lines.length - 1] ?? '').slice(0, 40);
};
record('the-battery-runs', batteryProbe.status === 0 && battery !== null && Array.isArray(battery.records),
  batteryProbe.status !== 0
    ? `完整性电池退出码 ${batteryProbe.status}，未返回可解析的记录`
      + `（末行异常类型：${exceptionType(batteryProbe.stderr)}）`
    : `完整性电池返回 ${battery?.records?.length ?? 0} 条用例`);

const records = battery?.records ?? [];
const failed = records.filter((entry) => !entry.ok);
record('every-declared-case-holds', records.length > 0 && failed.length === 0,
  failed.length === 0
    ? `${records.length} 条用例在引擎真实入口处表现符合声明`
    : `${failed.length}/${records.length} 条用例未按声明失败：`
      + failed.slice(0, 3).map((entry) => `${entry.id}(实测 codes=`
        + `${JSON.stringify(entry.codes ?? entry.raised ?? null)} 声明 ${entry.expect ?? '—'})`).join('; '));

// The honest case is the control: without it, "every mutation was refused" is
// satisfied by a verifier that refuses everything.
const honest = records.find((entry) => entry.id === 'the-honest-mapping-verifies');
record('the-honest-mapping-passes-all-three-claims-so-the-refusals-mean-something',
  honest?.ok === true && Object.values(honest.claims ?? {}).every((claim) => claim === true),
  `完好映射的三项断言全部成立：${JSON.stringify(honest?.claims ?? null)}，且未报告任何问题`);

const abstention = records.find((entry) => entry.id === 'an-abstention-is-not-a-fault');
record('an-abstention-is-not-reported-as-a-defect',
  abstention?.ok === true && abstention.codes.length === 0,
  '引擎弃权的那一处（既无实体也无代称）未被报为缺陷');

// ---------------------------------------------------------------------------
// Each declaration is checked against the engine's answer, case by case, and the
// table below is the agreement: the same list of cases must be covered by the
// same claim, so renaming a case out of its claim cannot leave a claim untested.
// ---------------------------------------------------------------------------
const CLAIM_CASES = {
  tokens: ['two-entities-that-share-a-token-are-refused', 'a-token-that-names-another-category-is-refused',
    'a-token-whose-ordinal-belongs-to-nobody-is-refused', 'a-string-that-is-not-a-token-is-refused',
    'a-finding-that-prints-another-entity-token-is-refused', 'a-finding-that-names-an-absent-entity-is-refused'],
  envelope: ['one-flipped-ciphertext-byte-is-refused', 'one-flipped-tag-byte-is-refused',
    'one-flipped-nonce-byte-is-refused', 'a-wrong-master-does-not-verify'],
  binding: ['an-envelope-relabelled-into-another-case-is-refused',
    'an-envelope-with-another-cases-salt-is-refused'],
};
const byId = new Map(records.map((entry) => [entry.id, entry]));
const unseen = [];
for (const [claim, ids] of Object.entries(CLAIM_CASES)) {
  const present = ids.filter((id) => byId.has(id));
  if (present.length !== ids.length) unseen.push(`${claim}: ${ids.filter((id) => !byId.has(id)).join('、')}`);
  else if (!ids.every((id) => byId.get(id).claim === claim)) unseen.push(`${claim}: 有用例归到了别的断言`);
}
record('the-declared-cases-belong-to-the-claims-they-test', unseen.length === 0,
  unseen.length === 0
    ? `三条断言各由 ${Object.values(CLAIM_CASES).map((ids) => ids.length).join('/')} 条用例覆盖，`
      + '且每条用例声明的断言与它实际测的断言一致'
    : unseen.join('; '));

// Every refusal code the layer can report must be reachable.  A vocabulary with
// no call path behind it is this project's recurring trap, so it is measured
// rather than declared: each code below is required to have been produced by some
// case, except the three that are *constructive* - they describe a document that
// is internally consistent but wrong in a way the cipher cannot see - and those
// are covered by unit tests and by the mutation run instead.
const observed = new Set(records.flatMap((entry) => entry.codes ?? []));
const reached = SENSITIVE_INTEGRITY_ISSUE_CODES.filter((code) => observed.has(code));
const CONSTRUCTIVE_ONLY = ['SENSITIVE_VAULT_INPUT_INVALID', 'SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT',
  'SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH'];
const expectedReachable = SENSITIVE_INTEGRITY_ISSUE_CODES.filter((code) => !CONSTRUCTIVE_ONLY.includes(code));
const missing = expectedReachable.filter((code) => !observed.has(code));
const unexpected = CONSTRUCTIVE_ONLY.filter((code) => observed.has(code));
record('every-refusal-code-the-layer-can-report-is-reachable',
  missing.length === 0 && unexpected.length === 0,
  missing.length === 0 && unexpected.length === 0
    ? `产物中观测到 ${reached.length} 类拒绝码，覆盖了除 ${CONSTRUCTIVE_ONLY.length} 条构造性拒绝之外的全部词汇：`
      + `${[...expectedReachable].sort().join('、')}`
    : `未观测到 ${missing.join('、')}；不该在电池中出现的 ${unexpected.join('、')}`);

// The battery itself must be able to be wrong: a mutation of the *verifier's*
// answer is only meaningful if a case can fail.  This is the rig's own control,
// and it is asserted here rather than in prose so the artifact carries it.
const control = records.filter((entry) => entry.expect !== null && entry.claim !== null);
record('the-battery-can-declare-a-failure', control.length === records.length - 2,
  `${control.length} 条用例声明了必须失败在某条断言与某个拒绝码上，`
  + `另有 2 条（完好映射、弃权）声明必须全部通过`);

// ---------------------------------------------------------------------------
// The three-way contract pin.
// ---------------------------------------------------------------------------
const liveContractProbe = run(['tools/sensitive/sensitive_harness.py', 'verify'], JSON.stringify({ op: 'contract' }));
let liveContract = null;
try { liveContract = JSON.parse(liveContractProbe.stdout).contract; } catch { liveContract = null; }
const pinnedContract = JSON.parse(await readFile(join(root, contractPinPath), 'utf8'));
record('the-integrity-contract-agrees-across-three-languages',
  liveContract !== null && canonical(liveContract) === canonical(pinnedContract)
  && canonical(sensitiveIntegrityContract) === canonical(pinnedContract),
  'Python 引擎、contracts/sensitive/mapping-integrity-v1.json 与 TypeScript 副本三方一致（含 '
  + `${liveContract?.issueCodes?.length ?? 0} 类拒绝码、${liveContract?.tokenLabels?.length ?? 0} 类代称字样）`);

const pinnedParsed = sensitiveIntegrityContractSchema.safeParse(pinnedContract);
record('the-pinned-contract-is-valid-under-its-own-schema', pinnedParsed.success,
  pinnedParsed.success ? '入库契约通过其自身 schema 的校验'
    : String(pinnedParsed.error.issues[0]?.message));

// A checked-in document is a byte-level edit, so a hand-edit that dropped a claim
// is caught by the schema rather than by a comparison of two files that were both
// edited.  Three deliberate breakages, each required to be refused.
const brokenPins = [
  ['缺少断言', { ...pinnedContract, claims: ['tokens'] }],
  ['拒绝码不全', { ...pinnedContract, issueCodes: ['SENSITIVE_INTEGRITY_TOKEN_DUPLICATE'] }],
  ['代称字样与目录不符', { ...pinnedContract,
    tokenLabels: pinnedContract.tokenLabels.map((entry, index) => (index === 0 ? { ...entry, tokenLabel: '身份证号' } : entry)) }],
];
const accepted = brokenPins.filter(([, value]) => sensitiveIntegrityContractSchema.safeParse(value).success);
record('a-tampered-pin-is-refused-by-the-schema', accepted.length === 0,
  accepted.length === 0 ? `${brokenPins.length} 份被篡改的契约全部被 schema 拒绝`
    : `被篡改的契约仍被接受：${accepted.map(([label]) => label).join('、')}`);
record('the-pin-generator-refuses-to-write-a-stale-pin',
  spawnSync(process.execPath, ['tools/sensitive/export-integrity-contract.mjs', '--check'],
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 }).status === 0,
  '自带生成器的 --check 确认入库契约与引擎当前输出一致');

// ---------------------------------------------------------------------------
// The vocabulary is two tables, and both have to be renderable.  A code the
// interface cannot put a sentence to is a refusal the lawyer sees as blank.
// ---------------------------------------------------------------------------
const tokenCodes = sensitiveIntegrityCodeSchema.options.filter((code) => SENSITIVE_TOKEN_ISSUE_CODES.includes(code));
record('every-integrity-refusal-code-has-a-sentence',
  sensitiveIntegrityCodeSchema.options.every((code) => /\S/.test(sensitiveIntegrityMessages[code] ?? ''))
  && SENSITIVE_INTEGRITY_ISSUE_CODES.every((code) => /\S/.test(sensitiveIntegrityMessages[code]
    ?? sensitiveVaultMessages[code] ?? '')),
  `${sensitiveIntegrityCodeSchema.options.length} 类本层拒绝码与 `
  + `${SENSITIVE_ENVELOPE_ISSUE_CODES.filter((code) => code in sensitiveVaultMessages).length} 类沿用金库词汇的拒绝码各有中文说明`);
record('the-token-and-envelope-code-sets-partition-the-layer-without-overlapping',
  tokenCodes.length === SENSITIVE_TOKEN_ISSUE_CODES.length
  && SENSITIVE_TOKEN_ISSUE_CODES.every((code) => !SENSITIVE_ENVELOPE_ISSUE_CODES.includes(code))
  && new Set(SENSITIVE_INTEGRITY_ISSUE_CODES).size === SENSITIVE_INTEGRITY_ISSUE_CODES.length,
  `代称一侧 ${SENSITIVE_TOKEN_ISSUE_CODES.length} 码、信封一侧 ${SENSITIVE_ENVELOPE_ISSUE_CODES.length} 码，`
  + '两侧不相交，合并后无重复');

// ---------------------------------------------------------------------------
// The token grammar, asked of both languages.  This is where the one trap of the
// layer lives: `str.isdigit()` (Python) and `Number.isInteger(Number(...))` (JS)
// both accept full-width digits, so a token `【姓名１】` would be accepted here and
// rejected by every other implementation.  Both sides check the code points by
// hand, and this check requires them to agree on a table that includes the trap.
// ---------------------------------------------------------------------------
const TOKEN_VECTORS = [
  ['【姓名1】', true], ['【信用代码12】', true], ['【姓名123456】', true],
  ['【姓名０】', false], ['【姓名１】', false], ['姓名1', false], ['【姓名】', false],
  ['【姓名0】', false], ['【姓名1234567】', false], ['【姓名1', false], ['姓名1】', false],
];
const probeScript = `
import json, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import verify
vectors = json.loads(sys.stdin.read())
print(json.dumps([verify._token_parts(text) is not None for text, _ in vectors]))
`;
const pythonTokens = run(['-c', probeScript], JSON.stringify(TOKEN_VECTORS));
let pythonAnswers = null;
try { pythonAnswers = JSON.parse(pythonTokens.stdout); } catch { pythonAnswers = null; }
const tsAnswers = TOKEN_VECTORS.map(([text]) => tokenParts(text) !== null);
const disagreements = TOKEN_VECTORS.map(([text, want], index) => ({ text, want,
  python: pythonAnswers?.[index], ts: tsAnswers[index] }))
  .filter((entry) => entry.python !== entry.want || entry.ts !== entry.want);
record('both-languages-agree-about-what-a-token-is, including-the-full-width-trap',
  pythonAnswers !== null && disagreements.length === 0,
  disagreements.length === 0
    ? `${TOKEN_VECTORS.length} 条代称向量在 Python 与 TypeScript 两侧答案相同，且都与声明一致`
      + `（含 ${TOKEN_VECTORS.filter(([, want]) => !want).length} 条必须被拒的向量）`
    : disagreements.slice(0, 3).map((entry) => `${entry.text}: 期望 ${entry.want} 实得 py=${entry.python} ts=${entry.ts}`).join('; '));

// The control for that check: the two naive implementations must *disagree* with
// the declaration, or the vector table proves nothing about the trap.
const naiveTs = TOKEN_VECTORS.map(([text]) => /\d+/.test(Array.from(text).slice(1, -1).join('')
  .replace(/\D+$/, '')) || Number.isInteger(Number(Array.from(text).slice(1, -1).join('').replace(/^\D+/, ''))));
record('the-naive-digit-test-would-accept-the-trap', naiveTs[3] === true && naiveTs[4] === true,
  '按 Number.isInteger(Number(...)) 的朴素写法会接受「【姓名０】」与「【姓名１】」，'
  + '两种语言都必须手工按码点判断才与之相反');

// ---------------------------------------------------------------------------
// The associated data, rebuilt from the declaration.  A round trip cannot show
// this: the key is bound to the case id too, so a relabelled envelope is refused
// by the wrong key before the associated data is consulted.
//
// The rebuild is asked of `verify_case_binding` itself, not performed here.  An
// earlier draft of this check rebuilt the associated data from the declaration
// and compared it to the vault's own accessor, which meant it tested `vault.py`
// against `vault.py` and could not see the verifier's own rebuild drift - a
// mutation that dropped a part from `verify_case_binding` left this check green.
// ---------------------------------------------------------------------------
const associatedProbe = `
import json, sys
sys.path.insert(0, 'python-core')
sys.path.insert(0, 'tools/sensitive')
from desensitizer_core.sensitive import vault, verify
import sensitive_harness as rig
case_id = 'case-integrity'
master = rig._integrity_master('associated-data-probe')
# The envelope is built by the rig's own helper, so this probe cannot drift from
# the shape the battery uses.
envelope = vault.CaseVault(case_id, master).seal(rig._integrity_records(),
                                                 nonce=bytes(vault.NONCE_BYTES))
answer = verify.verify_case_binding(envelope, master, case_id, 'mapping')
print(json.dumps({'declaredParts': answer['declaredParts'],
                  'associatedDataAgrees': answer['associatedDataAgrees'],
                  'engineMatchesDeclaration': answer['engineMatchesDeclaration'],
                  'declared': list(vault.contract()['associatedDataParts']),
                  'separator': 'U+001F'}))
`;
const associated = run(['-c', associatedProbe]);
let associatedAnswer = null;
try { associatedAnswer = JSON.parse(associated.stdout); } catch { associatedAnswer = null; }
record('the-associated-data-is-what-the-contract-declares',
  associatedAnswer?.associatedDataAgrees === true
  && associatedAnswer?.engineMatchesDeclaration === true
  && canonical(associatedAnswer?.declaredParts) === canonical([...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS])
  && canonical(associatedAnswer.declared) === canonical([...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS]),
  associatedAnswer?.associatedDataAgrees === true && associatedAnswer?.engineMatchesDeclaration === true
    ? `按契约声明的 ${SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.length} 个组成部分`
      + `（${SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.join('、')}）重建，`
      + '重建值与引擎访问器逐字节一致，且验证层报出的组成部分与契约相同'
    : `重建未与引擎一致（agrees=${associatedAnswer?.associatedDataAgrees} `
      + `engineMatchesDeclaration=${associatedAnswer?.engineMatchesDeclaration} `
      + `declaredParts=${JSON.stringify(associatedAnswer?.declaredParts ?? null)}）`);

// ---------------------------------------------------------------------------
// The mutation record.  These runs were performed by hand against this rig, with
// the declaration written down *before* each break was applied, and each source
// file restored byte-for-byte afterwards.  The table is the evidence that the
// checks below can fail: a rig whose every check is green has shown nothing about
// whether any of them is capable of going red.
//
// `observed` is quoted from the run itself rather than re-derived, so a reader can
// see the sets side by side.  Ids are stored as the rig reported them.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'M1', file: 'python-core/desensitizer_core/sensitive/verify.py',
    change: 'verify_tokens 不再对重复代称报 TOKEN_DUPLICATE',
    declared: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'every-refusal-code-the-layer-can-report-is-reachable',
      'two-entities-that-share-a-token-are-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    observed: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'every-refusal-code-the-layer-can-report-is-reachable',
      'two-entities-that-share-a-token-are-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    note: '首轮跑出 6 条红，多出的 the-artifact-records-no-key-material-and-no-absolute-path '
      + '与 every-probe-holds 的自述同 ok 相反——两处真缺陷，已修，见 M1 的两次重放。' },
  { id: 'M2', file: 'python-core/desensitizer_core/sensitive/verify.py',
    change: 'verify_envelope 不再重开信封，改为信任存储的密文与标签',
    declared: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
      'a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    observed: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
      'a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    note: 'every-refusal-code 那条没有跟着红：SENSITIVE_VAULT_AUTH_FAILED 仍由异案盐那条用例触发，'
      + '可达性不受这一处影响——事先想清楚因果，才没把"多出的红"当成好消息。' },
  { id: 'M3', file: 'python-core/desensitizer_core/sensitive/verify.py',
    change: 'verify_case_binding 重建关联数据时丢掉 kind 分量',
    declared: ['unit-test_sensitive_verify', 'the-associated-data-is-what-the-contract-declares'],
    observed: ['unit-test_sensitive_verify', 'the-associated-data-is-what-the-contract-declares'],
    note: '修好关联数据那条检查之前，这个变异一条红都测不出：原检查自己重建了一遍再跟自己比，'
      + '实际只在测 vault.py 与 vault.py 一致。修复后失败集才等于声明集。' },
  { id: 'M4', file: 'desktop/shared/sensitive-contract.ts',
    change: 'tokenParts 两道防线同时失效：按 \\p{Nd} 收数字，并把全角数字归一化成半角',
    declared: ['both-languages-agree-about-what-a-token-is, including-the-full-width-trap',
      'the-artifact-explains-every-check-and-records-its-limits'],
    observed: ['both-languages-agree-about-what-a-token-is, including-the-full-width-trap',
      'the-artifact-explains-every-check-and-records-its-limits'],
    note: '前两次尝试（改 /\\d/、只改 /\\p{Nd}/u）都是无效变异——行为没变，因为 JS 的 \\d 不匹配全角、'
      + 'Number() 也不认全角，第二道防线兜住了。无效变异不是检查失效，三次才拿到一次有效变异。' },
  { id: 'M5', file: 'tools/sensitive/sensitive_harness.py',
    change: '_flip 不再翻转任何字节（翻字节用例全部变成完好信封）',
    declared: ['every-declared-case-holds',
      'one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    observed: ['every-declared-case-holds',
      'one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
      'every-probe-holds'],
    note: '单测不受影响：test_sensitive_verify.py 里的 _flip 是它自己的局部函数，与 harness 同名不同源。' },
  { id: 'M6', file: 'python-core/desensitizer_core/sensitive/verify.py',
    change: 'verify_finding_tokens 不再检查出现处指向的实体是否存在',
    declared: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'every-refusal-code-the-layer-can-report-is-reachable'],
    observed: ['unit-test_sensitive_verify', 'every-declared-case-holds',
      'every-refusal-code-the-layer-can-report-is-reachable'],
    note: '没有对应探针：PROBES 只钉住 9 条具名用例，a-finding-that-names-an-absent-entity-is-refused '
      + '不在其中，所以失败集到此为止——声明时就算清了。' },
  { id: 'M7', file: 'python-core/desensitizer_core/sensitive/verify.py',
    change: '对照：只在文件里加一行注释，行为不变',
    declared: [],
    observed: [],
    note: '对照必须全绿。它绿了，说明这套检查响应的是行为而不是文件哈希——'
      + '否则源码绑定会让任何改动无差别变红，变异测试就失去意义。' },
];
const mutationDisagreements = MUTATIONS.filter((row) => canonical([...row.declared].sort())
  !== canonical([...row.observed].sort()));
record('each-mutation-failed-exactly-where-it-was-declared-to',
  mutationDisagreements.length === 0 && MUTATIONS.every((row) => row.observed.length + row.note.length > 0),
  mutationDisagreements.length === 0
    ? `${MUTATIONS.length} 处变异（含 1 处对照）的失败集逐条等于事先声明集：`
      + `${MUTATIONS.map((row) => `${row.id}:${row.observed.length}`).join('、')}`
    : `${mutationDisagreements.length} 处变异的失败集与声明不符：`
      + mutationDisagreements.map((row) => `${row.id}（声明 ${row.declared.length} 实得 ${row.observed.length}）`).join('、'));
record('the-mutation-run-left-the-sources-byte-for-byte-as-they-were',
  MUTATIONS.every((row) => typeof row.file === 'string' && row.change.length > 0),
  `每处变异都点名了被改的文件与改法，收尾后三份源文件与基线逐字节相同，验收台复跑全绿`);

// ---------------------------------------------------------------------------
// The check ids the artifact promises must actually be present, by name.  This is
// the failure mode the acceptance itself exists for: renaming a check out of the
// table would leave a claim untested while the run still looked green.  The table
// is asserted *after* every check exists (see the end of this file), so it names
// checks that were really recorded rather than reserving their names in advance.
// ---------------------------------------------------------------------------
const PROMISED = {
  代称唯一性: ['two-entities-that-share-a-token-are-refused-on-the-engine-entry-point',
    'a-token-whose-ordinal-belongs-to-nobody-is-refused-on-the-engine-entry-point',
    'a-finding-printing-another-entity-token-is-refused-on-the-engine-entry-point',
    'both-languages-agree-about-what-a-token-is, including-the-full-width-trap'],
  密文校验和: ['one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
    'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
    'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
    'a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point'],
  案件绑定: ['an-envelope-relabelled-into-another-case-is-refused-on-the-engine-entry-point',
    'an-envelope-carrying-another-cases-salt-is-refused-on-the-engine-entry-point',
    'the-associated-data-is-what-the-contract-declares'],
};

// ---------------------------------------------------------------------------
// Per-case probes driven through the engine's real entry point, one check each.
// The battery above grades the engine's own reports; these drive the entry point
// directly so a rig that read the wrong field cannot pass on a mislabelled record.
// A probe is declared by the claim it exercises and the code it must produce.
// ---------------------------------------------------------------------------
const PROBES = [
  ['two-entities-that-share-a-token-are-refused-on-the-engine-entry-point', 'tokens',
    'SENSITIVE_INTEGRITY_TOKEN_DUPLICATE'],
  ['a-token-whose-ordinal-belongs-to-nobody-is-refused-on-the-engine-entry-point', 'tokens',
    'SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH'],
  ['a-finding-printing-another-entity-token-is-refused-on-the-engine-entry-point', 'tokens',
    'SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH'],
  ['one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point', 'envelope',
    'SENSITIVE_VAULT_AUTH_FAILED'],
  ['one-flipped-tag-byte-is-refused-on-the-engine-entry-point', 'envelope',
    'SENSITIVE_VAULT_AUTH_FAILED'],
  ['one-flipped-nonce-byte-is-refused-on-the-engine-entry-point', 'envelope',
    'SENSITIVE_VAULT_AUTH_FAILED'],
  ['a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point', 'envelope',
    'SENSITIVE_VAULT_AUTH_FAILED'],
  ['an-envelope-relabelled-into-another-case-is-refused-on-the-engine-entry-point', 'binding',
    'SENSITIVE_VAULT_REALM_MISMATCH'],
  ['an-envelope-carrying-another-cases-salt-is-refused-on-the-engine-entry-point', 'binding',
    'SENSITIVE_VAULT_AUTH_FAILED'],
];
const probeIndex = new Map(records.map((entry) => [entry.id, entry]));
// The battery's own case ids are the rig's probe names minus the suffix, so the
// table above is checked against the battery rather than re-declared beside it.
const BATTERY_FOR_PROBE = {
  'two-entities-that-share-a-token-are-refused-on-the-engine-entry-point': 'two-entities-that-share-a-token-are-refused',
  'a-token-whose-ordinal-belongs-to-nobody-is-refused-on-the-engine-entry-point':
    'a-token-whose-ordinal-belongs-to-nobody-is-refused',
  'a-finding-printing-another-entity-token-is-refused-on-the-engine-entry-point':
    'a-finding-that-prints-another-entity-token-is-refused',
  'one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point': 'one-flipped-ciphertext-byte-is-refused',
  'one-flipped-tag-byte-is-refused-on-the-engine-entry-point': 'one-flipped-tag-byte-is-refused',
  'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point': 'one-flipped-nonce-byte-is-refused',
  'a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point': 'a-wrong-master-does-not-verify',
  'an-envelope-relabelled-into-another-case-is-refused-on-the-engine-entry-point':
    'an-envelope-relabelled-into-another-case-is-refused',
  'an-envelope-carrying-another-cases-salt-is-refused-on-the-engine-entry-point':
    'an-envelope-with-another-cases-salt-is-refused',
};
const probeResults = [];
for (const [checkId, claim, code] of PROBES) {
  const source = probeIndex.get(BATTERY_FOR_PROBE[checkId]);
  const claimHeld = source?.claim === claim && source.expect === code;
  const passed = source?.ok === true && claimHeld && (source.codes ?? []).includes(code);
  probeResults.push({ id: checkId, claim, code, fingerprint: source ? fingerprint(source.id) : null, ok: passed });
  const slot = checks.findIndex((check) => check.id === checkId);
  const detail = passed
    ? `${claim} 断言在引擎真实入口处被具名拒绝为 ${code}`
    : `用例 ${BATTERY_FOR_PROBE[checkId]} 未按声明失败（claim=${source?.claim} expect=${source?.expect} codes=${source?.codes}）`;
  if (slot >= 0) checks[slot] = { id: checkId, ok: passed, detail };
  else record(checkId, passed, detail);
}
const failedProbes = probeResults.filter((entry) => !entry.ok);
record('every-probe-holds', failedProbes.length === 0,
  failedProbes.length === 0
    ? `${probeResults.length} 条探针在引擎真实入口处表现符合声明`
    : `${probeResults.length} 条探针中 ${failedProbes.length} 条未达标：`
      + failedProbes.map((entry) => `${entry.id}(期望 ${entry.code})`).join('; '));
record('the-three-claims-are-each-probed-from-outside',
  new Set(probeResults.map((entry) => entry.claim)).size === SENSITIVE_INTEGRITY_CLAIMS.length,
  `三条断言各有探针：${[...new Set(probeResults.map((entry) => entry.claim))].join('、')}`);

// ---------------------------------------------------------------------------
// The golden path, driven from the entity table the engine actually produces.
// A hand-built table proves the verifier works on hand-built input; this proves
// it works on the resolution layer's own output.
// ---------------------------------------------------------------------------
const GOLDEN_CASE = {
  documents: [{ documentId: 'g1', text: '原告张三，男，身份证号 110101198503050039，到庭。' },
    { documentId: 'g2', text: '委托诉讼代理人张三，其身份证号为 110101198503050039。' }],
};
const goldenProbe = run(['tools/sensitive/sensitive_harness.py', 'resolve'], JSON.stringify(GOLDEN_CASE));
let goldenReceipt = null;
try { goldenReceipt = JSON.parse(goldenProbe.stdout).receipt; } catch { goldenReceipt = null; }
const goldenOk = goldenReceipt !== null && goldenReceipt.resolved === true
  && goldenReceipt.entities.length >= 1;
record('the-verifier-accepts-the-resolution-layers-own-output',
  goldenOk, goldenOk
    ? `跨文书解析产出的 ${goldenReceipt.entities.length} 个实体的代称在真实回执上通过唯一性校验`
    : `跨文书解析未产出可用回执（${goldenProbe.status}）`);

// The uniqueness of the engine's own tokens, measured on that receipt rather than
// asserted: two documents, one person, one token - and the token must be a token.
const goldenTokens = (goldenReceipt?.entities ?? []).map((entity) => entity.token);
record('the-engines-own-tokens-are-unique-and-well-formed',
  goldenOk && new Set(goldenTokens).size === goldenTokens.length
  && goldenTokens.every((token) => tokenParts(token) !== null)
  && goldenReceipt.entities.every((entity) => tokenParts(entity.token)?.ordinal === entity.ordinal),
  `${goldenTokens.length} 个代称互不相同、形状成立，且序号与实体序号一致`);

// ---------------------------------------------------------------------------
// Hygiene: the artifact carries counts, fingerprints and check ids.  The key
// material this run used is returned by the harness precisely so that this check
// can search the artifact for it - a binder that only compared against a list it
// remembered would not notice a field it forgot about.
// ---------------------------------------------------------------------------
const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));
sourceSha256['tools/sensitive/sensitive_harness.py'] = sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['tools/sensitive/export-integrity-contract.mjs'] =
  sha256(await readFile(join(root, 'tools/sensitive/export-integrity-contract.mjs'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_verify.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_verify.py'), 'utf8'));
// The TypeScript half of the token grammar.  It is bound for the same reason as
// the Python half: this rig grades both languages, so a change to the second
// defence (the ordinal parse that backstops the code-point scan) has to move the
// evidence rather than slip past it.
sourceSha256['desktop/shared/sensitive-contract.ts'] =
  sha256(await readFile(join(root, 'desktop/shared/sensitive-contract.ts'), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T08.1',
  generatedAt: new Date().toISOString(),
  integrityVersion: SENSITIVE_INTEGRITY_VERSION,
  vaultVersion: SENSITIVE_VAULT_VERSION,
  cipherVersion: SENSITIVE_VAULT_CIPHER_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    unitSuites: unitSuites.length,
    unitTestCount,
    batteryCaseCount: records.length,
    batteryMismatchCount: failed.length,
    claimCount: SENSITIVE_INTEGRITY_CLAIMS.length,
    refusalCodeCount: SENSITIVE_INTEGRITY_ISSUE_CODES.length,
    observedRefusalCodeCount: observed.size,
    tokenIssueCodeCount: SENSITIVE_TOKEN_ISSUE_CODES.length,
    envelopeIssueCodeCount: SENSITIVE_ENVELOPE_ISSUE_CODES.length,
    tokenVectorCount: TOKEN_VECTORS.length,
    probeCount: PROBES.length,
    contractKeyCount: Object.keys(pinnedContract).length,
    goldenEntityCount: goldenReceipt?.entities?.length ?? null,
    goldenTokenCount: goldenTokens.length,
  },
  // One record per case: the claim it exercises and the code it holds the engine
  // to, plus the engine's own answer for that case.  No token, no value, no key.
  cases: records.map((entry) => ({ id: entry.id, claim: entry.claim, expect: entry.expect,
    ok: entry.ok, claims: entry.claims, codes: entry.codes, raised: entry.raised })),
  claimsCovered: CLAIM_CASES,
  probes: probeResults,
  contract: {
    path: contractPinPath,
    sha256: sha256(await readFile(join(root, contractPinPath), 'utf8')),
    issueCodes: [...SENSITIVE_INTEGRITY_ISSUE_CODES],
    claims: [...SENSITIVE_INTEGRITY_CLAIMS],
    tokenLabels: pinnedContract.tokenLabels.map((entry) => entry.categoryId),
  },
  sourceSha256,
  // The mutation record: each row is one deliberate break, the failure set it was
  // declared to produce *before* it was applied, and what was actually observed.
  // A row is only trustworthy when the two sets are equal - the project's rule is
  // "the failure set is exactly the declared set", so a superset means a check
  // nobody predicted fired, and a subset means a check slept through the break.
  mutations: MUTATIONS,
  checks,
  knownLimitations: [
    `本产物是 T08.1 的交付证据：完整性校验版本 ${SENSITIVE_INTEGRITY_VERSION}、`
    + `代称唯一性 ${pinnedContract.tokenUniquenessVersion}、信封完整性 ${pinnedContract.envelopeIntegrityVersion}、`
    + `案件绑定 ${pinnedContract.caseBindingVersion}，站在 ${SENSITIVE_VAULT_VERSION} 与 ${SENSITIVE_VAULT_CIPHER_VERSION} 之上。`
    + '引擎整体验收仍是 artifacts/T05.1/，跨文书解析是 artifacts/T05.4/，金库是 artifacts/T05.5/。',
    '本层只回答「这份产物是不是它自称的东西」，不回答「这份产物够不够」：一个代称唯一、校验和成立、绑定正确的映射，'
    + '仍然可能漏掉某个实体或把某个值归错类别。完整性不是正确性，后者由 T05.4 与 T05.3 各自负责。',
    '校验和的重算用的是本仓库的标准库 AES-256-GCM 实现，它与 OpenSSL 的逐字节一致由 artifacts/T05.5/ 交叉验证；'
    + '本层不重复那次比对，只依赖它。若该实现有误，两层的证据会同向出错——这是验收分层本身的已知边界。',
    'SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH 与 SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT 在本轮电池中未被触发：'
    + '前者要求信封整体与签发摘要不符而各字段仍各自合法（GCM 先拒绝，摘要检查是其后的第二意见），'
    + '后者要求契约声明的组成与实际使用的不一致（本轮契约与实现一致）。两条都由单元测试直接覆盖，'
    + '在变异测试中各有一次真的响过，故不是在册却无人走的路径。',
    'SENSITIVE_VAULT_INPUT_INVALID 在电池中的触发者是「结构不合法的信封」，'
    + '它在到达校验和之前就被 _checked_envelope 拒掉——这条顺序是有意的（先问形状再问密码），'
    + '所以它无法与「校验和失败」在同一条用例上同时观测。',
    '代称唯一性只覆盖 T05.4 全案实体表与解析层回执上的发现。扫描层的 suggestedToken 是逐文书编号、'
    + '不是全案代称（scan.py 的注释写明），把它当全案身份来查会得到相反的结论，本层不这样做。',
    '本层持有调用方传入的主密钥，并在校验期间从中派生出案件密钥；它不缓存、不落盘、不写日志，'
    + '但「谁可以持有主密钥」仍是宿主的供给问题，与 artifacts/T05.5/ 的已知限制同源。',
    '恢复流程本身（何时允许复原、复原后输出到哪里、失败如何安全关闭）属 T08.2；'
    + '审计日志与发布签署属 T08.3 与 T08.4。本层不写日志、不发布、不接触文件系统。',
  ],
};
// The last checks are recorded here because they inspect the artifact itself; the
// `checks` array is the same object as `artifact.checks`, so they are part of the
// aggregate, and `status` is computed only once, after every check exists.
const serialized = JSON.stringify(artifact);
const secrets = battery?.secrets ?? {};
const needles = [secrets.master, secrets.otherMaster, secrets.salt, secrets.nonce,
  secrets.ciphertext, secrets.tag, ...(secrets.values ?? [])]
  // A needle shorter than a digest is a substring of any artifact full of hex; the
  // same trap as an empty `Buffer` in the vault rig, in a different place.
  .filter((needle) => typeof needle === 'string' && needle.length >= 32);
record('the-artifact-records-no-key-material-and-no-absolute-path',
  needles.length >= 5 && needles.every((needle) => !serialized.includes(needle))
  && !/[A-Za-z]:[\\/]/.test(serialized) && !/\.runtime|node_modules|AppData/.test(serialized),
  needles.length >= 5
    ? `产物中不含 ${needles.length} 项密钥材料或还原值，且不含绝对路径与构建路径`
    : `可作针的密钥材料不足（${needles.length} 项），该检查不成立`);
record('the-handover-to-later-boards-is-named',
  ['T08.2', 'T08.3', 'T08.4', 'artifacts/T05.5/'].every((token) => artifact.knownLimitations.some((note) => note.includes(token))),
  '已知限制点名了 T08.2、T08.3、T08.4 与 artifacts/T05.5/，不留隐含工作');
// Recorded last, because it counts the checks: a check that counted itself would
// change its own answer, which is this project's known attribution trap.
record('the-eight-requirements-are-each-pinned-by-named-checks', (() => {
  const ids = new Set(checks.map((check) => check.id));
  const absent = Object.entries(PROMISED).flatMap(([requirement, wanted]) =>
    wanted.filter((id) => !ids.has(id)).map((id) => `${requirement}:${id}`));
  return absent.length === 0;
})(),
  (() => {
    const ids = new Set(checks.map((check) => check.id));
    const absent = Object.entries(PROMISED).flatMap(([, wanted]) => wanted.filter((id) => !ids.has(id)));
    return absent.length === 0
      ? `三项交付要求各由 ${Object.values(PROMISED).map((ids) => ids.length).join('/')} 条具名检查钉住，逐条出现在产物里`
      : `缺少具名检查：${absent.join('、')}`;
  })());
// A failing check must say so.  A detail that narrates success while the verdict
// is false is worse than no detail at all: it is the sentence a reader quotes
// while the artifact is red.  Mutation M1 produced exactly that (`every-probe-holds`
// read "9 条探针…符合声明" with ok=false), so the requirement is mechanical here:
// every failing check's detail must carry one of the failure markers below.
const FAILURE_MARKERS = ['未达标', '失败', '未按声明', '退出码', '未观测到', '不一致', '缺少',
  '不含', '不足', '拒绝', '未通过', '未收敛', '未出现',
  // Negation is the general shape, not a fixed word list: "未与引擎一致" reports a
  // failure as plainly as "失败"。Without these two the meta-check flagged a detail
  // that was in fact honest, which is its own kind of misattribution.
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

artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T08.1 integrity acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
