// T05.5 contract tests: the vault contract across three languages, the receipt
// schema, and the publish-area guard that both the engine and the interface
// have to agree about.
//
// The base fixture is not hand-written.  The receipt below is a real one the
// engine emitted for a real seal, so every mutation is measured against output
// the engine actually produces - a hand-written fixture would only prove the
// fixture author and the schema author agreed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { classifyVaultTarget, sensitiveCategoryIdSchema, sensitiveVaultCodeSchema, sensitiveVaultContract,
  sensitiveVaultContractSchema, sensitiveVaultMessages, sensitiveVaultReceiptSchema,
  SENSITIVE_MAPPING_SECTION, SENSITIVE_PUBLISH_ROOT_NAME, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS,
  SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR, SENSITIVE_VAULT_CIPHER_VERSION,
  SENSITIVE_VAULT_ENVELOPE_FIELDS, SENSITIVE_VAULT_KDF_VERSION, SENSITIVE_VAULT_KEY_BYTES,
  SENSITIVE_VAULT_MASTER_MIN_BYTES, SENSITIVE_VAULT_NONCE_BYTES, SENSITIVE_VAULT_RECORD_KINDS,
  SENSITIVE_VAULT_SALT_BYTES, SENSITIVE_VAULT_SECRET_LABELS, SENSITIVE_VAULT_TAG_BYTES,
  SENSITIVE_VAULT_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const contract = async (name) => JSON.parse(await readFile(join(root, 'contracts/sensitive', name), 'utf8'));
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));
const vault = (request) => {
  const result = spawnSync(python, ['-B', 'tools/sensitive/sensitive_harness.py', 'vault'],
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000, input: JSON.stringify(request) });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const CASE_ONE = '7f3a1c92-0001-4a2b-9c31-6d0e5b7a8f10';
const CASE_TWO = '1b2c3d4e-0002-4f5a-8b6c-7d8e9f0a1b2c';
const MASTER = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const SALT = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
const NONCE = '00112233445566778899aabb';
const RECORDS = [{ token: '【姓名1】', categoryId: 'name', values: ['张三'] }];
const seal = (overrides = {}) => vault({ op: 'seal', caseId: CASE_ONE, records: RECORDS, master: MASTER,
  salt: SALT, nonces: [NONCE], ...overrides });

const first = seal();
const base = first.receipt;
assert.equal(first.refused, null, 'the fixture receipt must come from a seal that succeeded');

test('the checked-in vault contracts are regenerated from the contract, not hand-edited', () => {
  const result = spawnSync(process.execPath, ['tools/sensitive/export-contracts.mjs', '--check'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  // This test does not pin how many contracts the generator exports: that number
  // is owned by `sensitive-contract.test.mjs`, and pinning it here would make the
  // next board's contract break this board's test.  What matters here is that the
  // vault contract is among them.
  const verified = Number((result.stdout.match(/verified: (\d+)/) ?? [])[1] ?? 0);
  assert.ok(verified > 0, result.stdout);
});

test('the vault contract agrees across all three languages and passes its own schema', async () => {
  const pinned = await contract('mapping-vault-v1.json');
  assert.equal(canonical(sensitiveVaultContract), canonical(pinned), 'the TypeScript copy drifted from the pin');
  assert.equal(canonical(vault({ op: 'contract' })), canonical(pinned), 'the Python engine drifted from the pin');
  assert.equal(sensitiveVaultContractSchema.safeParse(pinned).success, true);
  // The parameters are the cipher's own, not a policy choice: a salt of the wrong
  // length is a weaker salt, and a different cipher is a different contract.
  assert.equal(pinned.cipher, 'AES-256-GCM');
  assert.equal(pinned.kdf, 'HKDF-SHA256');
  assert.deepEqual([pinned.saltBytes, pinned.nonceBytes, pinned.tagBytes, pinned.keyBytes],
    [SENSITIVE_VAULT_SALT_BYTES, SENSITIVE_VAULT_NONCE_BYTES, SENSITIVE_VAULT_TAG_BYTES, SENSITIVE_VAULT_KEY_BYTES]);
  assert.equal(pinned.masterMinBytes, SENSITIVE_VAULT_MASTER_MIN_BYTES);
  assert.equal(pinned.masterMinBytes >= pinned.keyBytes, true, '主密钥不得短于它派生出的密钥');
  assert.equal(pinned.mappingSection, SENSITIVE_MAPPING_SECTION);
  assert.equal(pinned.publishRootName, SENSITIVE_PUBLISH_ROOT_NAME);
  assert.deepEqual([...pinned.recordKinds], [...SENSITIVE_VAULT_RECORD_KINDS]);
  assert.deepEqual([...pinned.secretLabels], [...SENSITIVE_VAULT_SECRET_LABELS]);
  // In order, not as a set: the three-language comparison serialises arrays
  // element by element, so a declaration that listed the same fields in a
  // different order would be a contract the interface and the engine disagree
  // about while every field name still looked right.
  assert.deepEqual([...pinned.envelopeFields], [...SENSITIVE_VAULT_ENVELOPE_FIELDS]);
  // The associated data is declared as parts and a named separator rather than as
  // a template string, because a reader cannot tell one control character from
  // four when they are printed.
  assert.deepEqual(pinned.associatedDataParts, [...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS]);
  assert.equal(pinned.associatedDataSeparator, SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR);
  assert.equal(pinned.associatedDataSeparator, 'U+001F');
  // Twelve categories is the catalogue, not a subset: a category the vault cannot
  // store a mapping for is a category whose tokens cannot be reversed.  Compared
  // as a set here; the order is pinned by the three-language comparison above.
  assert.equal(pinned.categoryIds.length, 12);
  assert.deepEqual([...pinned.categoryIds].sort(), [...sensitiveCategoryIdSchema.options].sort());
});

test('the versions on the pin are the versions this package names', async () => {
  const pinned = await contract('mapping-vault-v1.json');
  assert.equal(SENSITIVE_VAULT_VERSION, 'sensitive-vault-v1');
  assert.equal(SENSITIVE_VAULT_KDF_VERSION, 'vault-kdf-v1');
  assert.equal(SENSITIVE_VAULT_CIPHER_VERSION, 'vault-cipher-v1');
  // These three strings are the identity of the algorithm that produced any
  // envelope quoting them, so a mismatch would make stored evidence unreadable
  // without saying so.
  assert.equal(pinned.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.equal(pinned.kdfVersion, SENSITIVE_VAULT_KDF_VERSION);
  assert.equal(pinned.cipherVersion, SENSITIVE_VAULT_CIPHER_VERSION);
  assert.equal(base.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.equal(base.kdfVersion, SENSITIVE_VAULT_KDF_VERSION);
  assert.equal(base.cipherVersion, SENSITIVE_VAULT_CIPHER_VERSION);
});

test('a broken pin is rejected by the schema rather than merely compared', async () => {
  const pinned = await contract('mapping-vault-v1.json');
  const broken = [
    ['改短的盐', { ...pinned, saltBytes: 8 }],
    ['换掉的算法', { ...pinned, cipher: 'AES-256-CBC' }],
    ['换掉的派生', { ...pinned, kdf: 'PBKDF2' }],
    ['映射分节写成发布暂存', { ...pinned, mappingSection: '05_发布暂存' }],
    ['发布区改名', { ...pinned, publishRootName: 'published' }],
    ['关联数据少了案件编号', { ...pinned, associatedDataParts: ['vaultVersion', 'caseId'] }],
    ['分隔符写成分号', { ...pinned, associatedDataSeparator: 'U+003B' }],
    ['少一类拒绝码', { ...pinned, codes: pinned.codes.slice(0, -1) }],
    ['少一个类别', { ...pinned, categoryIds: pinned.categoryIds.slice(0, -1) }],
    ['密钥长度改小', { ...pinned, keyBytes: 16 }],
    ['信封字段少一个', { ...pinned, envelopeFields: pinned.envelopeFields.slice(0, -1) }],
    ['版本号回退', { ...pinned, vaultVersion: 'sensitive-vault-v0' }],
  ];
  for (const [note, value] of broken)
    assert.equal(sensitiveVaultContractSchema.safeParse(value).success, false, note);
});

test('every refusal code has a message, and only the declared codes exist', async () => {
  const pinned = await contract('mapping-vault-v1.json');
  assert.equal(pinned.codes.length, sensitiveVaultCodeSchema.options.length);
  assert.deepEqual([...sensitiveVaultCodeSchema.options], [...pinned.codes]);
  for (const code of pinned.codes) {
    assert.match(code, /^SENSITIVE_VAULT_/);
    assert.match(sensitiveVaultMessages[code], /\S/, `${code} needs a message the interface can render`);
  }
  // "This would have leaked" and "this is the wrong folder" are different
  // conversations, so they are different codes rather than one refusal.
  assert.equal(pinned.codes.includes('SENSITIVE_VAULT_PUBLISH_FORBIDDEN'), true);
  assert.equal(pinned.codes.includes('SENSITIVE_VAULT_TARGET_FORBIDDEN'), true);
  assert.equal(pinned.codes.includes('SENSITIVE_VAULT_AUTH_FAILED'), true);
});

test('the receipt the engine emits is the receipt this schema describes', () => {
  const parsed = sensitiveVaultReceiptSchema.safeParse(base);
  assert.equal(parsed.success, true, parsed.error?.issues[0]?.message);
  // The envelope the engine wrote has exactly the fields the contract lists, no
  // more: the interface maps this object field by field, and an extra field would
  // be a field it silently did not show.
  assert.deepEqual(Object.keys(first.envelope).sort(), [...SENSITIVE_VAULT_ENVELOPE_FIELDS].sort());
  assert.equal(base.ciphertextBytes, first.envelope.ciphertext.length / 2);
  assert.equal(base.caseId, CASE_ONE);
  assert.equal(base.kind, 'mapping');
  assert.equal(base.recordCount, RECORDS.length);
  assert.equal(base.valueCount, 1);
  // GCM is a stream cipher, so the ciphertext is as long as the plaintext; the
  // receipt carries both numbers and they must agree or one of them is wrong.
  assert.equal(base.ciphertextBytes, base.plaintextBytes);
});

test('a receipt cannot carry a secret by construction', () => {
  // The only fields here derived from key material are one-way digests, and they
  // are named after the thing they fingerprint.  No field is *named* after a
  // secret, so there is nowhere for one to be passed in.
  for (const label of SENSITIVE_VAULT_SECRET_LABELS) assert.equal(label in base, false, label);
  for (const digest of ['saltSha256', 'nonceSha256', 'envelopeSha256'])
    assert.match(base[digest], /^[0-9a-f]{64}$/);
  const broken = [
    ['夹带盐', { ...base, salt: SALT }],
    ['夹带随机数', { ...base, nonce: NONCE }],
    ['夹带密文', { ...base, ciphertext: first.envelope.ciphertext }],
    ['夹带派生密钥', { ...base, key: MASTER }],
    ['夹带原值', { ...base, value: '张三' }],
    ['盐摘要不是十六进制', { ...base, saltSha256: 'not-a-digest' }],
    ['盐摘要长度不对', { ...base, saltSha256: base.saltSha256.slice(0, 63) }],
    ['零条记录', { ...base, recordCount: 0 }],
    ['零字节明文', { ...base, plaintextBytes: 0 }],
    ['密文比明文长', { ...base, ciphertextBytes: base.plaintextBytes + 1 }],
    ['案件编号不符', { ...base, caseId: '' }],
    ['记录种类不符', { ...base, kind: 'transcript' }],
    ['版本不符', { ...base, cipherVersion: 'vault-cipher-v0' }],
    ['超级权限字段', { ...base, admin: true }],
  ];
  for (const [note, value] of broken)
    assert.equal(sensitiveVaultReceiptSchema.safeParse(value).success, false, note);
  assert.equal(sensitiveVaultReceiptSchema.safeParse(first.envelope).success, false, '信封不是一份回执');
});

test('the publish guard refuses the leaking path first, in both languages', () => {
  const paths = [
    ['内部区的映射分节', `D:/cases/内部/${CASE_ONE}/${SENSITIVE_MAPPING_SECTION}/mapping.json`, true],
    ['反斜杠分隔符', `D:\\cases\\内部\\${CASE_ONE}\\${SENSITIVE_MAPPING_SECTION}\\mapping.json`, true],
    // A relative path with no `.` or `..` segment: the guard classifies where a
    // file would land, not whether the path is absolute.
    ['相对路径', `${SENSITIVE_MAPPING_SECTION}/mapping.json`, true],
    ['当前目录前缀', `./${SENSITIVE_MAPPING_SECTION}/mapping.json`, false],
    ['发布区', `D:/cases/发布/${SENSITIVE_PUBLISH_ROOT_NAME}/mapping.json`, false],
    ['发布区大小写不同', 'D:/cases/02_agent脱敏材料/mapping.json', false],
    ['发布区且不在映射分节', `${SENSITIVE_PUBLISH_ROOT_NAME}/01_原始材料/mapping.json`, false],
    ['原始材料分节', `D:/cases/内部/${CASE_ONE}/01_原始材料/mapping.json`, false],
    ['内部区根目录', `D:/cases/内部/${CASE_ONE}/mapping.json`, false],
    ['分节名只是目录本身', `D:/cases/内部/${CASE_ONE}/${SENSITIVE_MAPPING_SECTION}`, false],
    ['目录穿越', `D:/cases/内部/${CASE_ONE}/${SENSITIVE_MAPPING_SECTION}/../mapping.json`, false],
    ['空路径', '', false],
  ];
  const verdict = (path) => { const answer = classifyVaultTarget(path); return answer.ok ? `ok:${answer.section}` : answer.code; };
  for (const [note, path, expectOk] of paths) {
    const answer = classifyVaultTarget(path);
    assert.equal(answer.ok, expectOk, note);
    if (expectOk) assert.equal(answer.section, SENSITIVE_MAPPING_SECTION, note);
  }
  // The same table asked of the engine: a guard that exists in only one of the
  // two languages is a guard the interface cannot apply.
  const pythonVerdicts = vault({ op: 'guard', paths: paths.map(([, path]) => path) }).results
    .map((entry) => (entry.ok ? `ok:${entry.section}` : entry.code));
  assert.deepEqual(pythonVerdicts, paths.map(([, path]) => verdict(path)));
  // A path wrong in both ways must report the one that would have leaked: a
  // refusal that named the section instead would send a lawyer to move the file
  // rather than to ask why a mapping was headed for the Agent's folder.
  assert.equal(verdict(paths[5][1]), 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN');
  // The publish root is configurable, so the guard is not a string comparison
  // against one hard-coded name.
  assert.equal(classifyVaultTarget('D:/x/03_实体与映射/mapping.json', 'other-root').ok, true);
  assert.equal(classifyVaultTarget(`${SENSITIVE_MAPPING_SECTION}/mapping.json`,
    SENSITIVE_PUBLISH_ROOT_NAME, '09_不存在的分节').ok, false);
});

test('the associated data the engine binds is the one the contract declares', async () => {
  const declared = (caseId) => {
    const values = { vaultVersion: SENSITIVE_VAULT_VERSION, kind: 'mapping', caseId };
    const separator = { 'U+001F': '\u001f' }[SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR];
    return Buffer.from(SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.map((part) => values[part]).join(separator), 'utf8').toString('hex');
  };
  const bound = (caseId) => vault({ op: 'crypto', associated: [{ caseId, kind: 'mapping' }] }).associated[0].associated;
  assert.equal(bound(CASE_ONE), declared(CASE_ONE));
  assert.equal(bound(CASE_TWO), declared(CASE_TWO));
  assert.notEqual(bound(CASE_ONE), bound(CASE_TWO), '关联数据必须随案件变化，否则它不是边界');
  // An unknown record kind is a refusal rather than an empty string: a caller that
  // got `''` back would compare it with a real value and learn nothing.
  assert.equal(vault({ op: 'crypto', associated: [{ caseId: CASE_ONE, kind: 'transcript' }] }).associated[0].refused,
    'SENSITIVE_VAULT_INPUT_INVALID');
});
