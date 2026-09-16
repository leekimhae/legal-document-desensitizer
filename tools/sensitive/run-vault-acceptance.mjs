// T05.5 acceptance: the case mapping vault - one key per case, derived from a
// random salt, and neither the key nor the mapping reaches a log or the Agent
// publish area.
//
// Why this is a separate artifact from `artifacts/T05.4/`.  That one answers
// "which occurrences are the same entity, and what token does each get".  This
// one answers the question that makes those tokens safe to keep at all: the
// mapping from a token back to the value it replaced is the single artefact that
// undoes the redaction, so who can read it, and where it may be written, are
// properties of the product rather than of the algorithm.
//
// Three kinds of evidence, none of which the repository can supply on its own:
//
// * **an outside implementation.**  The cipher is AES-256-GCM written against the
//   standard in the Python standard library, because the offline rule forbids a
//   crypto dependency.  A fixture this repository generated would only prove the
//   implementation agrees with itself, so the vectors are produced by OpenSSL
//   (through Node's binding) - both the frozen fixture, rechecked for freshness,
//   and a fresh matrix computed at run time.
// * **a second language.**  The publish-area refusal is implemented in Python and
//   in TypeScript, and the two are compared over a table of paths.  A guard that
//   only exists in one of them is a guard the interface cannot apply.
// * **the bytes that reached the disk.**  "Not in the log" is a statement about
//   files, so the acceptance runs the real workspace operation, walks the tree,
//   and searches for the secrets it used.  The same operation is then run with
//   the guard switched off: if that run does not leak, the check proves nothing.
//
// `status` is aggregated from the checks and never written by hand.  The artifact
// carries counts, digests and check ids; the synthetic secrets are searched for
// and then dropped, because an artifact quoting them would be the leak it exists
// to detect.
import { createCipheriv, createHash, hkdfSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { classifyVaultTarget, sensitiveVaultContract, sensitiveVaultContractSchema,
  sensitiveVaultCodeSchema, sensitiveVaultMessages, sensitiveVaultReceiptSchema,
  SENSITIVE_MAPPING_SECTION, SENSITIVE_PUBLISH_ROOT_NAME, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS,
  SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR, SENSITIVE_VAULT_CIPHER_VERSION,
  SENSITIVE_VAULT_KDF_VERSION, SENSITIVE_VAULT_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const vectorPath = 'python-core/tests/fixtures/vault-crypto-vectors-v1.json';
// Everything the measured behaviour passes through: the vault, the module that
// exports it, the catalogue it validates records against, the harness that drove
// it, the vectors that pin the cipher, and the test suite that stands behind it.
const engineSources = [
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/vault.py',
];
const unitSuites = ['test_sensitive_categories.py', 'test_sensitive_checks.py', 'test_sensitive_context.py',
  'test_sensitive_entities.py', 'test_sensitive_resolution.py', 'test_sensitive_rules.py',
  'test_sensitive_scan.py', 'test_sensitive_vault.py'];
const artifactPath = join(root, 'artifacts/T05.5/sensitive-vault-acceptance.json');

// Synthetic material, every piece derived from a label rather than typed as
// 0, 1, 2, ...  The naive choice is degenerate in a way that matters here: with
// `MASTER` as the bytes 0..31 and `SALT` as 0..15, the salt *is* the first half
// of the master, so a leak scan that also searches slices of a secret finds
// "master" in the mapping file - where that salt legitimately belongs - and
// reports a leak that is an artefact of the test material.  A real master and a
// real salt are unrelated 32- and 16-byte draws.  Nothing here is a real case,
// and none of it may end up in the artifact.
const material = (label, length) => createHash('sha256').update(`t055-acceptance:${label}`)
  .digest().subarray(0, length);
const CASE_ONE = '7f3a1c92-0001-4a2b-9c31-6d0e5b7a8f10';
const CASE_TWO = '1b2c3d4e-0002-4f5a-8b6c-7d8e9f0a1b2c';
const MASTER = material('master', 32);
const MASTER_TWO = material('master-two', 32);
const SALT = material('salt', 16);
const NONCE = material('nonce', 12);
const NONCE_TWO = material('nonce-two', 12);
const RECORDS = [{ token: '【姓名1】', categoryId: 'name', values: ['张三', '张三出'] },
  { token: '【身份证1】', categoryId: 'id_card', values: ['110101198503050039'] },
  { token: '【电话1】', categoryId: 'phone', values: ['13800138000'] }];
// A master that is the right shape but half the minimum length: refused by name
// at construction, not truncated into a weaker key.
const NO_KEY = material('master-short', 16);

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180_000, input });
const vault = (request) => {
  const result = run(['tools/sensitive/sensitive_harness.py', 'vault'], JSON.stringify(request));
  if (result.status !== 0) throw new Error(`harness vault ${request.op} exited ${result.status}: ${(result.stderr ?? '').slice(0, 300)}`);
  return JSON.parse(result.stdout);
};
// JSON object key order is not part of these contracts (the Python side
// serialises sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

// Every byte form a secret could take on disk.  Empty candidates are dropped:
// `Buffer.from(<non-hex string>, 'hex')` yields an empty buffer, and an empty
// buffer is contained in every file - which is how a leak scan reports a leak
// that is not there.
//
// Slices matter as much as whole forms.  The record that carries key material
// carries a *slice* of it (`ciphertext[:64]`), and a whole needle is not
// contained in a prefix of itself - which is exactly how this scan once called a
// log clean while half an envelope sat in it.  So every needle is also searched
// as fixed-length windows of its hexadecimal spelling: 32 hex characters is 128
// bits, so an accidental hit in unrelated text is not a realistic worry, while
// any slice a careless logger prints is far longer than that.  Short needles
// contribute no window, which is deliberate - a two-character window would match
// arbitrary bytes and turn the scan into a false-positive generator.
const SLICE_CHARS = 32;
const candidates = (needle) => {
  const list = [Buffer.from(needle, 'utf8')];
  if (/^[0-9a-fA-F]+$/.test(needle) && needle.length % 2 === 0) {
    const raw = Buffer.from(needle, 'hex');
    list.push(raw, Buffer.from(needle.toUpperCase(), 'utf8'),
      Buffer.from(raw.toString('base64url'), 'utf8'));
  }
  for (let start = 0; start + SLICE_CHARS <= needle.length; start += 1) {
    const slice = needle.slice(start, start + SLICE_CHARS);
    list.push(Buffer.from(slice, 'utf8'), Buffer.from(slice.toUpperCase(), 'utf8'));
  }
  return list.filter((buffer) => buffer.length > 0);
};
const contains = (haystack, needles) => needles.some((needle) => haystack.includes(needle));

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

// ---------------------------------------------------------------------------
// The unit suites, and the three-language contract pin.
// ---------------------------------------------------------------------------
// The suites are run one file at a time so a failure names the file, and the
// count each one reports is summed: "eight suites pass" is weaker evidence than
// "eight suites pass, 113 cases in them", and the artifact should say which.
let unitTestCount = 0;
for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  const report = `${result.stderr ?? ''}${result.stdout ?? ''}`;
  const ran = Number((report.match(/^Ran (\d+) tests?/m) ?? [])[1] ?? 0);
  const ok = result.status === 0 && /\bOK\b/.test(report);
  if (ok) unitTestCount += ran;
  record(`unit-${suite.replace('.py', '')}`, ok,
    ok ? `${suite} 通过（${ran} 条）` : `${suite} 退出码 ${result.status}：${report.slice(0, 400)}`);
}

const liveContract = vault({ op: 'contract' });
const pinnedContract = JSON.parse(await readFile(join(root, 'contracts/sensitive/mapping-vault-v1.json'), 'utf8'));
record('the-vault-contract-agrees-across-three-languages',
  canonical(liveContract) === canonical(pinnedContract)
  && canonical(sensitiveVaultContract) === canonical(pinnedContract),
  'Python 引擎、contracts/sensitive/mapping-vault-v1.json 与 TypeScript 副本三方一致（含 '
  + `${liveContract.codes.length} 类拒绝码、${liveContract.recordKinds.length} 种记录种类、`
  + `${liveContract.saltBytes}/${liveContract.nonceBytes}/${liveContract.tagBytes} 字节盐/随机数/标签）`);

const pinnedParsed = sensitiveVaultContractSchema.safeParse(pinnedContract);
record('the-pinned-contract-is-valid-under-its-own-schema', pinnedParsed.success,
  pinnedParsed.success ? '入库契约通过其自身 schema 的校验'
    : String(pinnedParsed.error.issues[0]?.message));

// A hand-edit that moved a parameter would pass a byte comparison of two files
// that were both edited; it cannot pass the schema, which compares the pin to the
// declarations the code actually uses.
const brokenPins = [
  { ...pinnedContract, saltBytes: 8 }, { ...pinnedContract, cipher: 'AES-256-CBC' },
  { ...pinnedContract, mappingSection: '05_发布暂存' }, { ...pinnedContract, publishRootName: 'published' },
  { ...pinnedContract, associatedDataParts: ['vaultVersion', 'caseId'] },
  { ...pinnedContract, codes: pinnedContract.codes.slice(0, -1) },
  { ...pinnedContract, categoryIds: pinnedContract.categoryIds.slice(0, -1) },
  { ...pinnedContract, keyBytes: 16 },
];
const brokenRejected = brokenPins.filter((pin) => !sensitiveVaultContractSchema.safeParse(pin).success).length;
record('a-broken-pin-is-rejected-rather-than-compared', brokenRejected === brokenPins.length,
  `${brokenRejected}/${brokenPins.length} 处被篡改的契约被 schema 拒绝（盐长度、算法、分节名、发布区名、关联数据组成、拒绝码、类别、密钥长度）`);

// The refusal vocabulary is nine codes.  Five are produced by the engine and are
// measured below; the two leak codes are produced by the guard, which exists in
// both languages, so they are measured in both below.
record('the-refusal-vocabulary-is-complete-and-typed',
  Object.keys(sensitiveVaultMessages).length === liveContract.codes.length
  && sensitiveVaultCodeSchema.options.length === liveContract.codes.length
  && liveContract.codes.every((code) => code.startsWith('SENSITIVE_VAULT_')),
  `${liveContract.codes.length} 类拒绝码在 Python 与 TypeScript 两侧同名同数`);

// ---------------------------------------------------------------------------
// Evidence from outside: OpenSSL.
// ---------------------------------------------------------------------------
// The frozen fixture is not merely read, it is re-derived: if it ever became a
// record of what this repository computed, this check fails.
const vectorFreshness = spawnSync(process.execPath,
  ['tools/sensitive/generate-vault-vectors.mjs', '--check'],
  { cwd: root, encoding: 'utf8', windowsHide: true });
record('the-frozen-vectors-are-what-openssl-produces-now', vectorFreshness.status === 0,
  (vectorFreshness.stdout ?? vectorFreshness.stderr ?? '').trim().slice(0, 300));

const vectors = JSON.parse(await readFile(join(root, vectorPath), 'utf8'));
const sealRequests = vectors.aesGcm.map((vector) => ({ key: vector.key, nonce: vector.nonce,
  plaintext: vector.plaintext, associated: vector.associated }));
const openRequests = vectors.aesGcm.map((vector) => ({ key: vector.key, nonce: vector.nonce,
  ciphertext: vector.ciphertext, tag: vector.tag, associated: vector.associated }));
const hkdfRequests = vectors.hkdf.map((vector) => ({ source: vector.source, salt: vector.salt,
  info: vector.info, length: vector.length }));
const crypto = vault({ op: 'crypto', seal: sealRequests, open: openRequests, hkdf: hkdfRequests });
const sealedMatches = vectors.aesGcm.filter((vector, index) =>
  crypto.seal[index]?.ciphertext === vector.ciphertext && crypto.seal[index]?.tag === vector.tag).length;
const openedMatches = vectors.aesGcm.filter((vector, index) =>
  crypto.open[index]?.plaintext === vector.plaintext).length;
const hkdfMatches = vectors.hkdf.filter((vector, index) =>
  crypto.hkdf[index]?.output === vector.output).length;
record('the-standard-library-cipher-matches-openssl',
  sealedMatches === vectors.aesGcm.length && openedMatches === vectors.aesGcm.length
  && hkdfMatches === vectors.hkdf.length && vectors.producedBy === 'node:crypto (OpenSSL)',
  `${sealedMatches}/${vectors.aesGcm.length} 组 AES-256-GCM 密文与标签、${openedMatches}/${vectors.aesGcm.length} 组解密、`
  + `${hkdfMatches}/${vectors.hkdf.length} 组 HKDF 与 OpenSSL 逐字节一致（向量由 ${vectors.producedBy} 生成）`);

// The frozen fixture could be right while the implementation drifted, so the same
// question is asked again with a matrix built here and now - a different key,
// nonce, plaintext and associated data for every shape.
const liveMatrix = [];
for (const length of [0, 1, 16, 17, 33, 200]) {
  for (const associatedLength of [0, 16, 21]) {
    const key = createHash('sha256').update(`live:key:${length}:${associatedLength}`).digest();
    const nonce = createHash('sha256').update(`live:nonce:${length}:${associatedLength}`).digest().subarray(0, 12);
    const plaintext = createHash('sha512').update(`live:plaintext:${length}:${associatedLength}`).digest()
      .subarray(0, length);
    const associated = createHash('sha256').update(`live:associated:${associatedLength}`).digest()
      .subarray(0, associatedLength);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(associated);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    liveMatrix.push({ key: key.toString('hex'), nonce: nonce.toString('hex'),
      plaintext: plaintext.toString('hex'), associated: associated.toString('hex'),
      ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') });
  }
}
const liveHkdf = [1, 20, 32, 64].map((length) => {
  const source = createHash('sha256').update(`live:hkdf:${length}`).digest();
  const salt = createHash('sha256').update(`live:hkdf-salt:${length}`).digest().subarray(0, 16);
  const info = Buffer.from(`sensitive-vault-v1|mapping|live-${length}`, 'utf8');
  return { source: source.toString('hex'), salt: salt.toString('hex'), info: info.toString('hex'), length,
    output: Buffer.from(hkdfSync('sha256', source, salt, info, length)).toString('hex') };
});
const live = vault({ op: 'crypto', seal: liveMatrix, open: [], hkdf: liveHkdf });
const liveSealed = liveMatrix.filter((item, index) =>
  live.seal[index]?.ciphertext === item.ciphertext && live.seal[index]?.tag === item.tag).length;
const liveHkdfMatched = liveHkdf.filter((item, index) => live.hkdf[index]?.output === item.output).length;
record('a-matrix-built-here-and-now-also-matches-openssl',
  liveSealed === liveMatrix.length && liveHkdfMatched === liveHkdf.length,
  `本次现算的 ${liveMatrix.length} 组密文与 ${liveHkdf.length} 组 HKDF 全部与 OpenSSL 一致`);

// A wrong implementation that happened to agree with a wrong fixture cannot hide,
// but a check that would pass on any input proves nothing either: flipping one
// bit must break the comparison.
const flipAt = liveMatrix.findIndex((item) => item.plaintext.length >= 4);
const brokenMatrix = liveMatrix.map((item, index) => (index === flipAt
  ? { ...item, plaintext: `${item.plaintext.slice(0, 2) === 'ff' ? '00' : 'ff'}${item.plaintext.slice(2)}` } : item));
const brokenSealed = vault({ op: 'crypto', seal: brokenMatrix, open: [], hkdf: [] }).seal
  .filter((answer, index) => answer.ciphertext === liveMatrix[index].ciphertext).length;
record('the-comparison-can-fail',
  flipAt >= 0 && brokenSealed === liveMatrix.length - 1,
  '把一条向量的明文首字节改掉后，比对确实转为不一致（比对不是空转）');

const tamper = vault({ op: 'crypto', seal: [], hkdf: [],
  open: vectors.aesGcm.filter((vector) => vector.ciphertext).slice(0, 6).map((vector) => {
    const damaged = Buffer.from(vector.ciphertext, 'hex');
    damaged[0] ^= 0x01;
    return { key: vector.key, nonce: vector.nonce, ciphertext: damaged.toString('hex'),
      tag: vector.tag, associated: vector.associated };
  }) });
record('a-flipped-bit-is-refused-by-name',
  tamper.open.length === 6 && tamper.open.every((answer) => answer.refused === 'SENSITIVE_VAULT_AUTH_FAILED'),
  `${tamper.open.length} 组被改动一字节的密文全部以 SENSITIVE_VAULT_AUTH_FAILED 拒绝，且不返回明文`);

// ---------------------------------------------------------------------------
// The two leak refusals, in both languages.
// ---------------------------------------------------------------------------
const guardPaths = [
  'D:/cases/内部/7f3a/03_实体与映射/mapping.json',
  'D:\\cases\\内部\\7f3a\\03_实体与映射\\mapping.json',
  'D:/cases/发布/02_Agent脱敏材料/mapping.json',
  'D:/cases/02_Agent脱敏材料/2026/mapping.json',
  'D:/cases/02_agent脱敏材料/mapping.json',
  '02_Agent脱敏材料/01_原始材料/mapping.json',
  'D:/cases/内部/7f3a/01_原始材料/mapping.json',
  'D:/cases/内部/7f3a/mapping.json',
  'D:/cases/内部/7f3a/03_实体与映射',
  'D:/cases/内部/7f3a/03_实体与映射/../mapping.json',
  '../../03_实体与映射/mapping.json',
  '',
];
const pythonGuard = vault({ op: 'guard', paths: guardPaths }).results;
const grade = (entry) => (entry.ok ? `ok:${entry.section}` : entry.code);
const disagreements = pythonGuard.filter((entry, index) => grade(entry) !== grade(classifyVaultTarget(guardPaths[index])));
record('the-publish-guard-agrees-with-its-typescript-twin',
  disagreements.length === 0,
  disagreements.length === 0
    ? `${guardPaths.length} 条路径在 Python 与 TypeScript 两侧判定一致（含发布区、错误分节、目录穿越与两种分隔符）`
    : disagreements.slice(0, 3).map((entry) => entry.path).join('、'));
const publishRefusals = pythonGuard.filter((entry) => entry.code === 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN').length;
const otherRefusals = pythonGuard.filter((entry) => entry.code === 'SENSITIVE_VAULT_TARGET_FORBIDDEN').length;
record('both-guard-outcomes-are-reachable',
  publishRefusals > 0 && otherRefusals > 0 && pythonGuard.filter((entry) => entry.ok).length > 0,
  `发布区拒绝 ${publishRefusals} 条、其他非法目标 ${otherRefusals} 条、合法目标 ${pythonGuard.filter((entry) => entry.ok).length} 条`);
record('a-path-wrong-in-both-ways-reports-the-leaking-one',
  pythonGuard[5]?.code === 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN'
  && classifyVaultTarget(guardPaths[5]).code === 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN',
  '既在发布区又不在映射分节的路径，两侧都先报发布区——先报的是会泄漏的那一个');

// ---------------------------------------------------------------------------
// One case, one key.
// ---------------------------------------------------------------------------
const seal = (caseId, records, options = {}) => vault({ op: 'seal', caseId, records,
  master: (options.master ?? MASTER).toString('hex'), salt: (options.salt ?? SALT).toString('hex'),
  nonces: (options.nonces ?? [options.nonce ?? NONCE]).map((nonce) => nonce.toString('hex')) });
const open = (caseId, envelope, options = {}) => vault({ op: 'open', caseId, envelope,
  master: (options.master ?? MASTER).toString('hex') });
// The per-case derivation, asked of the engine.  The answer is a digest: the
// rig compares fingerprints, never keys, and never derives anything itself.
const keys = (cases) => vault({ op: 'key', master: MASTER.toString('hex'),
  cases: cases.map((entry) => ({ caseId: entry.caseId, salt: entry.salt.toString('hex') })) }).results;

const first = seal(CASE_ONE, RECORDS);
const second = seal(CASE_TWO, RECORDS);
record('a-sealed-mapping-opens-back-whole',
  first.refused === null && canonical(open(CASE_ONE, first.envelope).records) === canonical(RECORDS),
  `${first.envelope.recordCount} 条记录、${first.envelope.valueCount} 个原值封存后可完整开封`);
// Salt freshness belongs to the production path, so it is measured on it: no
// salt is injected here and the engine draws one per case.  An injected salt is
// deterministic on purpose, and a probe that pins it could never show this.
const fresh = ['one-two-three', 'one-two-four', 'one-two-five'].map((caseId) =>
  vault({ op: 'seal', caseId, records: RECORDS, master: MASTER.toString('hex'),
    nonces: [NONCE.toString('hex')] }));
const freshSalts = fresh.map((entry) => entry.receipt.saltSha256);
const freshCiphertexts = fresh.map((entry) => entry.envelope.ciphertext);
record('each-case-draws-its-own-random-salt',
  new Set(freshSalts).size === freshSalts.length && new Set(freshCiphertexts).size === freshCiphertexts.length
  && fresh.every((entry) => entry.receipt.saltBytes === 16),
  `${freshSalts.length} 个案件的盐摘要互不相同且各为 16 字节：同一主密钥、同一密文长度下密文也互不相同（未注入盐，走生产路径）`);
const freshReopened = fresh.map((entry, index) => vault({ op: 'open', caseId: `one-two-${['three', 'four', 'five'][index]}`,
  master: MASTER.toString('hex'), envelope: entry.envelope }).refused);
record('a-drawn-salt-travels-with-its-envelope',
  freshReopened.every((refused) => refused === null)
  && vault({ op: 'open', caseId: 'one-two-four', master: MASTER.toString('hex'),
    envelope: fresh[0].envelope }).refused !== null,
  '随机盐写在信封里，因此重新打开不需要另存盐；而把案件一的信封拿到案件四下打开会被拒绝');
// The claim is about the key, so it is measured on the key.  Comparing the two
// ciphertexts cannot decide it: the sealed payload carries the case id, so two
// cases differ in their plaintext before the key derivation is consulted - a
// check written that way passes even when the derivation ignores the case id.
// The repeat of case one is the control that keeps this from passing for the
// wrong reason: a derivation that returned something different on every call
// would satisfy "two cases differ" while being useless.
const keyed = keys([{ caseId: CASE_ONE, salt: SALT }, { caseId: CASE_TWO, salt: SALT },
  { caseId: CASE_ONE, salt: SALT }]);
record('one-salt-and-one-master-still-give-two-cases-two-keys',
  typeof keyed[0].keySha256 === 'string' && keyed[0].keySha256 !== keyed[1].keySha256
  && keyed[0].keySha256 === keyed[2].keySha256,
  '同一主密钥、同一盐下，案件一与案件二派生出的密钥摘要不同，而同一案件两次派生相同：案件编号确实进了派生，'
  + '不是「换个案件就换一串字节」');
const twice = seal(CASE_ONE, RECORDS, { nonce: NONCE_TWO });
record('two-seals-of-one-mapping-differ',
  twice.envelope.nonce !== first.envelope.nonce && twice.envelope.ciphertext !== first.envelope.ciphertext,
  '同一案件的两次封存使用不同随机数，密文不同');
// A nonce reuse is only observable inside one vault's lifetime, so both seals go
// through the same instance - which is how the engine sees it in production.
const reuse = seal(CASE_ONE, RECORDS, { nonces: [NONCE, NONCE] });
record('a-reused-nonce-is-refused',
  reuse.seals[0].refused === null && reuse.seals[1].refused === 'SENSITIVE_VAULT_NONCE_REUSED'
  && reuse.seals[1].envelope === null,
  '同一密钥下第二次使用同一随机数被拒绝且不产生第二个信封：GCM 下重复随机数即失去保密性');
record('re-reading-an-envelope-is-not-a-reuse',
  reuse.seals.length === 2 && canonical(open(CASE_ONE, reuse.seals[0].envelope).records) === canonical(RECORDS),
  '开封不是消费随机数：同一信封可以被反复读出，只有再次封存才算重用');

const transplant = open(CASE_TWO, first.envelope);
record('an-envelope-transplanted-into-another-case-is-refused',
  transplant.refused === 'SENSITIVE_VAULT_REALM_MISMATCH',
  '把案件一的信封放到案件二下开封，按案件不符拒绝，不返回任何记录');
const relabelled = open(CASE_TWO, { ...first.envelope, caseId: CASE_TWO });
record('an-envelope-relabelled-as-another-case-is-still-refused',
  relabelled.refused === 'SENSITIVE_VAULT_AUTH_FAILED',
  '把信封里的案件编号改成案件二后，声明层已经一致而拒绝依旧：改一个字段绕不过 AEAD。'
  + '这里先拦下它的是案件二那把密钥，关联数据自身的作用由下一条单独取证');
// The associated data has to be asked for directly.  A round trip cannot show
// its contribution: the key is bound to the case id as well, so a relabelled
// envelope is refused by the key before the associated data is consulted, and an
// implementation that stopped binding the case id there would look identical
// from the outside.  The contract declares the parts and the separator, so the
// value is rebuilt from that declaration and compared with what the engine
// actually binds - two independently produced strings.
const declaredAssociated = (caseId) => {
  const values = { vaultVersion: SENSITIVE_VAULT_VERSION, kind: 'mapping', caseId };
  const separator = { 'U+001F': '\u001f' }[SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR] ?? '\u0000';
  return Buffer.from(SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.map((part) => values[part]).join(separator), 'utf8').toString('hex');
};
const boundAssociated = (caseId) => vault({ op: 'crypto', associated: [{ caseId, kind: 'mapping' }] })
  .associated[0].associated;
record('the-associated-data-is-what-the-contract-declares',
  boundAssociated(CASE_ONE) === declaredAssociated(CASE_ONE)
  && boundAssociated(CASE_TWO) === declaredAssociated(CASE_TWO)
  && boundAssociated(CASE_ONE) !== boundAssociated(CASE_TWO),
  `按契约声明的 ${SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.length} 个字段与声明的分隔符（${SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR}）`
  + '拼出的关联数据，与引擎实际绑定的逐字节一致，且两个案件不同：声明里写了案件编号，引擎就真的绑上了它');
record('a-wrong-master-does-not-open',
  open(CASE_ONE, first.envelope, { master: MASTER_TWO }).refused === 'SENSITIVE_VAULT_AUTH_FAILED',
  '换一个主密钥开封：校验失败，不返回明文');
record('a-missing-master-fails-closed',
  seal(CASE_ONE, RECORDS, { master: NO_KEY }).refused === 'SENSITIVE_VAULT_KEY_MISSING',
  '主密钥缺失或过短时拒绝封存，不降级为明文落盘');
// What this proves is narrower than "the mapping is encrypted" - the primitive's
// agreement with OpenSSL and the refusals above are where that is established.
// What it proves is that the envelope carries none of the case's values in any
// form a careless reader would recognise: the literal text, either spelling of
// its hexadecimal, or its base64url.  The length assertion is the part an
// inflating encoder cannot satisfy - GCM is a stream cipher, so the ciphertext is
// exactly as long as the plaintext, and a base64 or JSON envelope is longer.
const envelopeText = Buffer.from(JSON.stringify(first.envelope), 'utf8');
const plaintextForms = ['张三', '110101198503050039', '13800138000']
  .flatMap((value) => candidates(Buffer.from(value, 'utf8').toString('hex')));
record('the-envelope-carries-no-plaintext-value-in-any-common-form',
  !contains(envelopeText, plaintextForms)
  && first.receipt.ciphertextBytes === first.receipt.plaintextBytes,
  '信封里没有姓名、身份证号或电话号的原文、十六进制（大小写）或 base64url 形态；'
  + `且密文 ${first.receipt.ciphertextBytes} 字节恰等于明文 ${first.receipt.plaintextBytes} 字节（流式密码的长度特征，膨胀式编码做不到）`);

// ---------------------------------------------------------------------------
// The bytes that reached the disk.
// ---------------------------------------------------------------------------
const walk = (directory) => {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (statSync(path).isFile()) files.push(path);
  }
  return files;
};
// Every byte form a secret could take on disk is in `candidates` above; a
// candidate list that silently included an empty buffer would match every file.
const search = (files, needles) => {
  const hits = [];
  for (const file of files) {
    const bytes = readFileSync(file);
    for (const [label, needle] of Object.entries(needles)) {
      if (needle && contains(bytes, candidates(needle))) hits.push(label);
    }
  }
  return hits;
};

const workspace = (options) => {
  const workRoot = mkdtempSync(join(tmpdir(), 't055-acceptance-'));
  const answer = vault({ op: 'workspace', workRoot, caseId: options.caseId ?? CASE_ONE,
    master: MASTER.toString('hex'), salt: SALT.toString('hex'), nonce: NONCE.toString('hex'),
    records: RECORDS, filter: options.filter !== false });
  const files = walk(workRoot);
  const secrets = answer.secrets;
  const never = { master: secrets.master, key: secrets.key,
    value: Buffer.from(secrets.value, 'utf8').toString('hex') };
  const envelope = { salt: secrets.salt, nonce: secrets.nonce, ciphertext: secrets.ciphertext };
  const mapping = files.filter((file) => file.includes(SENSITIVE_MAPPING_SECTION));
  const elsewhere = files.filter((file) => !file.includes(SENSITIVE_MAPPING_SECTION));
  // Control: plant one secret, confirm the scan sees it, then remove it.  Without
  // this, "no leaks found" and "the scan cannot find anything" are the same result.
  const control = join(workRoot, 'control.bin');
  writeFileSync(control, secrets.master);
  const controlDetected = search(walk(workRoot), { master: secrets.master }).length > 0;
  rmSync(control, { force: true });
  const summary = { answer, files: files.length, mappingFiles: mapping.length,
    neverAnywhere: search(files, never), envelopeOutsideMapping: search(elsewhere, envelope),
    envelopeInsideMapping: search(mapping, envelope).length, controlDetected,
    paths: files.map((file) => relative(workRoot, file).replace(/\\/g, '/')),
    sha256: { envelope: answer.envelopeSha256 } };
  rmSync(workRoot, { recursive: true, force: true });
  return summary;
};

const guarded = workspace({});
record('the-mapping-really-reached-the-mapping-section',
  guarded.mappingFiles === 1 && guarded.envelopeInsideMapping > 0
  && guarded.paths.includes(`内部/${CASE_ONE}/${SENSITIVE_MAPPING_SECTION}/mapping.json`),
  `映射写入内部区「${SENSITIVE_MAPPING_SECTION}」一次（${guarded.envelopeInsideMapping} 项信封材料在该文件中），因此下面的「零泄漏」不是因为什么都没写`);
record('no-plain-value-no-master-and-no-key-anywhere-on-disk',
  guarded.neverAnywhere.length === 0,
  guarded.neverAnywhere.length === 0
    ? '全树扫描：主密钥、派生密钥与还原后的原值在任何文件里都不出现（含日志与映射文件本身）'
    : `发现泄漏：${[...new Set(guarded.neverAnywhere)].join('、')}`);
record('the-log-holds-no-key-material',
  guarded.envelopeOutsideMapping.length === 0,
  guarded.envelopeOutsideMapping.length === 0
    ? '日志文件中没有盐、随机数或密文（含截断形态）'
    : `日志泄漏：${[...new Set(guarded.envelopeOutsideMapping)].join('、')}`);
record('the-publish-area-is-refused-and-stays-empty',
  guarded.answer.refusals.publish === 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN'
  && guarded.answer.publishHasFile === false
  && !guarded.paths.some((path) => path.includes(SENSITIVE_PUBLISH_ROOT_NAME)),
  `向发布区写入收到 SENSITIVE_VAULT_PUBLISH_FORBIDDEN，且发布目录里没有留下任何文件（目录名 ${SENSITIVE_PUBLISH_ROOT_NAME}）`);
record('a-wrong-internal-section-is-refused-too',
  guarded.answer.refusals.rawSection === 'SENSITIVE_VAULT_TARGET_FORBIDDEN',
  '写入「01_原始材料」等非映射分节同样被拒（不是发布泄漏，但也不是这个产物该在的地方）');
record('the-filter-dropped-the-records-that-carried-secrets',
  guarded.answer.log.filterAttached === true && guarded.answer.log.dropped > 0
  && guarded.answer.log.written + guarded.answer.log.dropped === guarded.answer.log.records,
  `日志共发出 ${guarded.answer.log.records} 条记录，其中携带密钥材料或原值的 ${guarded.answer.log.dropped} 条被整条丢弃，`
  + `只有 ${guarded.answer.log.written} 条无害记录落盘：过滤器不是空转`);
record('the-scan-can-actually-find-a-secret', guarded.controlDetected,
  '在同一棵临时目录里植入一份密钥后扫描确实报出泄漏，证明上面的「零泄漏」不是扫描器失灵');

// The control that makes the previous five checks mean something: the same
// operation with the redacting filter switched off.
const unguarded = workspace({ filter: false, caseId: CASE_TWO });
record('without-the-guard-the-same-run-does-leak',
  unguarded.neverAnywhere.length > 0 && unguarded.envelopeOutsideMapping.length > 0
  && unguarded.answer.log.dropped === 0,
  `关掉过滤器后同一段代码立刻在日志里留下 ${[...new Set(unguarded.neverAnywhere)].join('、')}：`
  + '差异来自过滤器本身，而不是两次运行内容不同');

// ---------------------------------------------------------------------------
// The artifact must not carry what it certifies about.
// ---------------------------------------------------------------------------
const allSecrets = { master: MASTER.toString('hex'), key: guarded.answer.secrets.key,
  salt: SALT.toString('hex'), nonce: NONCE.toString('hex'),
  ciphertext: guarded.answer.secrets.ciphertext, value: '张三', id: '110101198503050039',
  keySha256: keyed[0].keySha256, keySha256OfAnotherCase: keyed[1].keySha256 };

const sourceSha256 = {};
for (const path of engineSources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));
sourceSha256['tools/sensitive/sensitive_harness.py'] =
  sha256(await readFile(join(root, 'tools/sensitive/sensitive_harness.py'), 'utf8'));
sourceSha256['tools/sensitive/generate-vault-vectors.mjs'] =
  sha256(await readFile(join(root, 'tools/sensitive/generate-vault-vectors.mjs'), 'utf8'));
sourceSha256['python-core/tests/test_sensitive_vault.py'] =
  sha256(await readFile(join(root, 'python-core/tests/test_sensitive_vault.py'), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T05.5',
  generatedAt: new Date().toISOString(),
  vaultVersion: SENSITIVE_VAULT_VERSION,
  kdfVersion: SENSITIVE_VAULT_KDF_VERSION,
  cipherVersion: SENSITIVE_VAULT_CIPHER_VERSION,
  ruleSetVersion: null,
  policyVersion: null,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    unitSuites: unitSuites.length,
    unitTestCount,
    cipher: 'AES-256-GCM (standard library, cross-checked against OpenSSL)',
    kdf: 'HKDF-SHA256',
    opensslVectorCount: vectors.aesGcm.length,
    opensslHkdfVectorCount: vectors.hkdf.length,
    liveMatrixCount: liveMatrix.length,
    liveHkdfCount: liveHkdf.length,
    guardPathCount: guardPaths.length,
    associatedDataParts: SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.length,
    publishRefusalCount: publishRefusals,
    targetRefusalCount: otherRefusals,
    caseCount: 2,
    recordCount: first.envelope.recordCount,
    valueCount: first.envelope.valueCount,
    envelopeBytes: first.receipt.ciphertextBytes,
    keyMaterialLeakCount: guarded.neverAnywhere.length,
    logLeakCount: guarded.envelopeOutsideMapping.length,
    publishFileCount: guarded.answer.publishHasFile ? 1 : 0,
    logRecords: guarded.answer.log.records,
    logDropped: guarded.answer.log.dropped,
    logWritten: guarded.answer.log.written,
    controlDetected: guarded.controlDetected,
    unguardedLeakKinds: new Set(unguarded.neverAnywhere).size,
  },
  // The receipts verbatim, not a narrowed projection of them.  They carry the
  // envelope's digests and counts and no secret, and a reader can check
  // `receiptsSatisfySchema` against them - which a projection with the version
  // constants stripped out would not let them do, since the claim is about a
  // receipt and a projection is not one.
  receipts: [first.receipt, second.receipt],
  leakScan: {
    policy: '主密钥、派生密钥与还原值：全树必须为零；盐、随机数与密文：只允许出现在内部区映射分节；'
      + `扫描同时按整串与 ${SLICE_CHARS} 字符十六进制切片比对`,
    sliceChars: SLICE_CHARS,
    mappingSection: SENSITIVE_MAPPING_SECTION, publishRootName: SENSITIVE_PUBLISH_ROOT_NAME,
    guarded: { files: guarded.files, neverAnywhere: guarded.neverAnywhere.length,
      envelopeOutsideMapping: guarded.envelopeOutsideMapping.length,
      envelopeInsideMapping: guarded.envelopeInsideMapping,
      logDropped: guarded.answer.log.dropped, logWritten: guarded.answer.log.written },
    control: { filterOff: true, files: unguarded.files,
      neverAnywhere: [...new Set(unguarded.neverAnywhere)].sort(),
      envelopeOutsideMapping: unguarded.envelopeOutsideMapping.length,
      logDropped: unguarded.answer.log.dropped },
  },
  receiptsSatisfySchema: null,
  sourceSha256,
  vectorSha256: { [vectorPath]: sha256(await readFile(join(root, vectorPath), 'utf8')) },
  checks,
  knownLimitations: [
    '本产物是 T05.5 的交付证据：封存版本 sensitive-vault-v1、派生版本 vault-kdf-v1、密码版本 vault-cipher-v1。引擎整体验收仍是 artifacts/T05.1/，实体识别是 artifacts/T05.3/，跨文件解析是 artifacts/T05.4/。',
    '密码与派生用标准库实现，因为离线规则不允许引入加密依赖；正确性不靠本仓库自己的测试，而靠对拍 OpenSSL（Node 的绑定）。固定运行时为 CPython 3.12.10，AES-256-GCM 由本模块的 GF(2^8) 与 GHASH 实现，未经第三方审计，因此 productionReady=false。',
    '主密钥的持有与下发属宿主职责：本层只接受 32 字节以上的主密钥，缺失或过短即具名拒绝，不降级、不明文落盘。密钥轮换意味着重新封存映射，属密钥生命周期任务，不在本轮。',
    '代称只在同一次解析内稳定（决定会改变部分发现所落的实体），跨次稳定的映射持久化即本轮的加密信封；信封只保证内容机密与完整，不保证可否认性。',
    '发布目录只扫描了本轮流程写下的文件：更早遗留的文件、操作系统临时文件与磁盘层面的残留不在扫描范围；发布器自身的允许列表重建属 T07.3。',
    '日志守卫按「整条丢弃」而非打码，并会把任何 16 字符以上的已登记秘密切片视为泄漏；代价是可能丢弃无害记录，这是刻意选择的安全方向。跨进程日志汇聚与第三方库日志属 P06/P08。',
    '本轮未接入 IPC 与渲染进程：律师通过界面查看映射状态、触发重新封存与密钥更换属 P06；跨空格、换行、OCR 混淆与繁简体的红队语料属 T05.6，本轮不宣称对这些形态的映射稳定性。',
    '真实案件的映射规模、真实磁盘与杀毒软件对密文文件的影响未测量；本产物中的一切数值都来自合成材料。',
  ],
};
const serialized = JSON.stringify(artifact);
// Compared in bytes, and over the same slice-aware candidate list as the disk
// scan: an artefact carrying the first 32 characters of a key would be the leak
// this check exists to refuse, and a whole-needle search cannot see a slice.
const serializedBytes = Buffer.from(serialized, 'utf8');
const artifactLeaks = Object.entries(allSecrets)
  .filter(([, secret]) => contains(serializedBytes, candidates(secret)))
  .map(([label]) => label);
record('the-artifact-records-no-secret-and-no-absolute-path',
  artifactLeaks.length === 0 && !/[A-Za-z]:[\\/]/.test(serialized) && !/\.runtime|node_modules|AppData/.test(serialized),
  artifactLeaks.length ? `产物泄露：${artifactLeaks.join('、')}`
    : '产物只含计数、摘要与校验和：没有主密钥、派生密钥、盐、随机数、密文或还原值，也没有绝对路径');
record('the-handover-to-later-boards-is-named',
  ['T05.6', 'P06', 'T07.3', 'artifacts/T05.4/'].every((token) => artifact.knownLimitations.some((note) => note.includes(token))),
  '移交账目点名了 T05.6、P06、T07.3 与 artifacts/T05.4/，不留隐含工作');

const receiptParsed = sensitiveVaultReceiptSchema.safeParse(first.receipt);
artifact.receiptsSatisfySchema = receiptParsed.success;
record('a-receipt-cannot-carry-a-secret-by-construction',
  receiptParsed.success && !sensitiveVaultReceiptSchema.safeParse({ ...first.receipt, salt: 'aa' }).success,
  '回执通过其自身 schema；给它加一个 salt 字段即被拒绝——泄漏形态在类型层面不可表达');

artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T05.5 vault acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);
