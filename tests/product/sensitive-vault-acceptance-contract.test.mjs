// The T05.5 evidence file, graded rather than trusted: `status` is recomputed
// from the checks it carries, the numbers are re-derived from the fixture and the
// bound sources, and the three requirements the task was written for are required
// to be present by name.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sensitiveVaultContract, sensitiveVaultReceiptSchema, SENSITIVE_MAPPING_SECTION,
  SENSITIVE_PUBLISH_ROOT_NAME, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS,
  SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR, SENSITIVE_VAULT_CIPHER_VERSION,
  SENSITIVE_VAULT_KDF_VERSION, SENSITIVE_VAULT_SALT_BYTES, SENSITIVE_VAULT_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T05.5/sensitive-vault-acceptance.json');
const vectorPath = join(root, 'python-core/tests/fixtures/vault-crypto-vectors-v1.json');
// The same normalisation the rig uses, so a digest copied from it still matches
// after the file has been through a Windows checkout.
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

test('the T05.5 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T05.5');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  // The cipher is this repository's own standard-library implementation and has
  // not been audited, so the artifact may not claim to be production ready.
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.equal(artifact.kdfVersion, SENSITIVE_VAULT_KDF_VERSION);
  assert.equal(artifact.cipherVersion, SENSITIVE_VAULT_CIPHER_VERSION);
  assert.equal(artifact.ruleSetVersion, null);
  assert.equal(artifact.policyVersion, null);
  assert.ok(artifact.checks.length >= 44, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
  }
  // Recomputed here, so a hand-written `status` cannot pass.
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('the three requirements are each pinned by named checks, in more than one way', async () => {
  const artifact = await load();
  const ids = new Set(artifact.checks.map((check) => check.id));
  // Renaming a check out of this table would leave a requirement untested while
  // the run still looked green, which is the failure mode this test exists for.
  const requirements = {
    每案独立密钥: ['one-salt-and-one-master-still-give-two-cases-two-keys',
      'an-envelope-transplanted-into-another-case-is-refused',
      'an-envelope-relabelled-as-another-case-is-still-refused',
      'a-wrong-master-does-not-open',
      'a-missing-master-fails-closed'],
    每案随机盐: ['each-case-draws-its-own-random-salt', 'a-drawn-salt-travels-with-its-envelope'],
    不泄漏到日志: ['the-log-holds-no-key-material', 'the-filter-dropped-the-records-that-carried-secrets',
      'without-the-guard-the-same-run-does-leak'],
    不泄漏到发布目录: ['the-publish-area-is-refused-and-stays-empty',
      'the-publish-guard-agrees-with-its-typescript-twin', 'a-wrong-internal-section-is-refused-too'],
    密钥不得进入产物: ['the-artifact-records-no-secret-and-no-absolute-path',
      'a-receipt-cannot-carry-a-secret-by-construction'],
  };
  for (const [requirement, wanted] of Object.entries(requirements)) {
    assert.ok(wanted.length >= 2, `${requirement} 至少要两条检查`);
    for (const id of wanted) assert.ok(ids.has(id), `${requirement} 缺少检查 ${id}`);
  }
  // The controls that make the negative results mean something must be present as
  // checks of their own, not merely as prose.
  for (const control of ['the-scan-can-actually-find-a-secret', 'without-the-guard-the-same-run-does-leak',
    'the-comparison-can-fail', 'both-guard-outcomes-are-reachable'])
    assert.ok(ids.has(control), `缺少对照组检查 ${control}`);
});

test('the cipher evidence is re-derived from the frozen fixture rather than read back', async () => {
  const artifact = await load();
  const vectors = JSON.parse(await readFile(vectorPath, 'utf8'));
  const measurements = artifact.measurements;
  assert.equal(measurements.opensslVectorCount, vectors.aesGcm.length);
  assert.equal(measurements.opensslHkdfVectorCount, vectors.hkdf.length);
  assert.equal(measurements.cipher, 'AES-256-GCM (standard library, cross-checked against OpenSSL)');
  assert.equal(measurements.kdf, 'HKDF-SHA256');
  // The fixture's shape is the sweep, not a handful of samples: nine plaintext
  // lengths including 0 and the block boundaries, four associated-data lengths.
  assert.equal(vectors.producedBy, 'node:crypto (OpenSSL)');
  assert.equal(vectors.aesGcm.length, vectors.plaintextLengths.length * vectors.associatedLengths.length);
  assert.deepEqual(vectors.plaintextLengths.sort((left, right) => left - right), [0, 1, 15, 16, 17, 32, 64, 255, 1024]);
  assert.ok(vectors.aesGcm.some((vector) => vector.plaintext.length === 0), '空明文必须在向量里');
  assert.ok(vectors.aesBlock.ciphertext.length === 32, '原始分组向量必须存在（FIPS-197 C.3）');
  // The live matrix is this run's own, so it must be present and non-empty: a run
  // that only compared against the frozen file could be comparing two copies of
  // one mistake.
  assert.ok(measurements.liveMatrixCount >= 9, '本次现算的矩阵必须有内容');
  assert.ok(measurements.liveHkdfCount >= 4);
  assert.equal(measurements.guardPathCount, 12);
  assert.equal(measurements.associatedDataParts, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS.length);
});

test('the leak measurements are internally consistent, and both outcomes are reachable', async () => {
  const artifact = await load();
  const measurements = artifact.measurements;
  const scan = artifact.leakScan;
  assert.equal(scan.mappingSection, SENSITIVE_MAPPING_SECTION);
  assert.equal(scan.publishRootName, SENSITIVE_PUBLISH_ROOT_NAME);
  assert.equal(scan.sliceChars >= 16, true, '切片扫描的窗口长度必须足以避免偶然命中');
  assert.match(scan.policy, /32|sliceChars/);
  // The guarded run: nothing anywhere, except the envelope inside the one section
  // it belongs in - and something must be there, or the zeroes below would only
  // mean nothing was written.
  assert.equal(measurements.keyMaterialLeakCount, 0);
  assert.equal(measurements.logLeakCount, 0);
  assert.equal(scan.guarded.neverAnywhere, 0);
  assert.equal(scan.guarded.envelopeOutsideMapping, 0);
  assert.ok(scan.guarded.envelopeInsideMapping > 0, '映射必须真的写进了映射分节');
  assert.equal(measurements.publishFileCount, 0);
  assert.equal(scan.guarded.logDropped > 0, true, '过滤器必须真的丢掉了记录');
  assert.equal(scan.guarded.logDropped + scan.guarded.logWritten, measurements.logRecords);
  assert.equal(measurements.logDropped, scan.guarded.logDropped);
  assert.equal(measurements.logWritten, scan.guarded.logWritten);
  assert.equal(measurements.logLeakCount, scan.guarded.envelopeOutsideMapping);
  // The control: the same operation with the filter switched off must leak, or the
  // zeroes above are a property of the run rather than of the guard.
  assert.equal(scan.control.filterOff, true);
  assert.ok(scan.control.neverAnywhere.length > 0, '关掉过滤器后必须真的泄漏');
  assert.equal(scan.control.logDropped, 0);
  assert.equal(measurements.controlDetected, true);
  assert.equal(measurements.unguardedLeakKinds, scan.control.neverAnywhere.length);
  // Two cases, and the record counts the receipts carry.
  assert.equal(measurements.caseCount, artifact.receipts.length);
  assert.equal(measurements.caseCount, 2);
  assert.ok(measurements.recordCount >= 1);
  assert.ok(measurements.valueCount >= measurements.recordCount);
  assert.ok(measurements.unitTestCount >= 100, '单元用例数必须是真实统计出来的');
  assert.equal(measurements.unitSuites, 8);
});

test('the receipts carry digests only, and satisfy the schema the interface uses', async () => {
  const artifact = await load();
  assert.equal(artifact.receiptsSatisfySchema, true);
  assert.equal(artifact.receipts.length, 2);
  const caseIds = artifact.receipts.map((receipt) => receipt.caseId);
  assert.equal(new Set(caseIds).size, caseIds.length, '两个案件的回执必须属于两个案件');
  for (const receipt of artifact.receipts) {
    assert.equal(sensitiveVaultReceiptSchema.safeParse(receipt).success, true, receipt.caseId);
    // The artifact carries the receipts themselves, so the claim above is one a
    // reader can check: a projection with the version constants stripped out
    // would make `receiptsSatisfySchema` unverifiable from the artifact alone.
    assert.equal(receipt.schemaVersion, 1);
    assert.equal(receipt.vaultVersion, SENSITIVE_VAULT_VERSION);
    assert.equal(receipt.kdfVersion, SENSITIVE_VAULT_KDF_VERSION);
    assert.equal(receipt.cipherVersion, SENSITIVE_VAULT_CIPHER_VERSION);
    assert.equal(receipt.kind, 'mapping');
    // A digest-shaped field for every piece of envelope material, and no field a
    // secret could go in.
    for (const field of ['saltSha256', 'nonceSha256', 'envelopeSha256'])
      assert.match(receipt[field], /^[0-9a-f]{64}$/, `${receipt.caseId}.${field}`);
    for (const field of ['salt', 'nonce', 'ciphertext', 'tag', 'key', 'master', 'value'])
      assert.equal(field in receipt, false, `${receipt.caseId} 不得包含 ${field}`);
    assert.equal(receipt.saltBytes, SENSITIVE_VAULT_SALT_BYTES);
    // The two receipts share a salt here only because the acceptance injects one
    // to make the comparison deterministic; what must differ is the key, and the
    // key is not on the receipt at all.
    assert.equal(receipt.ciphertextBytes, receipt.plaintextBytes);
  }
  // The schema refuses a smuggled secret, so the shape itself is the guarantee.
  assert.equal(sensitiveVaultReceiptSchema.safeParse({ ...artifact.receipts[0], salt: 'aa' }).success, false);
});

test('the evidence is bound to the current engine sources and to the cipher fixture', async () => {
  const artifact = await load();
  const bound = Object.entries(artifact.sourceSha256);
  assert.ok(bound.length >= 6, 'every source the behaviour passes through must be bound');
  for (const [path, hash] of bound) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_/]+\.py|tools\/sensitive\/sensitive_harness\.py|tools\/sensitive\/generate-vault-vectors\.mjs|python-core\/tests\/test_sensitive_vault\.py)$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  for (const path of ['python-core/desensitizer_core/sensitive/vault.py',
    'tools/sensitive/generate-vault-vectors.mjs', 'python-core/tests/test_sensitive_vault.py'])
    assert.ok(path in artifact.sourceSha256, `${path} 必须被绑定`);
  // The fixture is what the engine was compared against, so it is bound too: if
  // it were edited, this would say the evidence is stale rather than silently
  // keep quoting a file that no longer means what it did.
  assert.equal(digest(await readFile(vectorPath, 'utf8')),
    artifact.vectorSha256['python-core/tests/fixtures/vault-crypto-vectors-v1.json']);
});

test('the artifact records its limitations, its handovers, and nothing secret', async () => {
  const artifact = await load();
  const vectors = JSON.parse(await readFile(vectorPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 6);
  const notes = artifact.knownLimitations.join('\n');
  // The limitations a reader would otherwise mistake for defects.
  assert.match(notes, /标准库|未经.{0,4}审计/);
  assert.match(notes, /整条丢弃|丢弃/);
  assert.match(notes, /主密钥/);
  // Work handed to later boards must be named rather than left implicit.
  for (const token of ['T05.6', 'P06', 'T07.3', 'artifacts/T05.4/']) assert.ok(notes.includes(token), token);
  assert.match(notes, /发布器|允许列表/, '发布器允许列表重建必须点名');
  // Evidence is counts, digests and hashes: no absolute path, no environment
  // path, and none of the material the cipher was measured against.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules|AppData/);
  // Only vectors long enough to be a needle: the sweep deliberately includes
  // empty plaintexts, and their ciphertext is the empty string - which is a
  // substring of every file, so an assertion written without this filter reports
  // a leak that is not there.  (The same trap as an empty Buffer in the rig's own
  // scan, in a different place.)
  const needles = vectors.aesGcm.filter((vector) => vector.ciphertext.length >= 32).slice(0, 4);
  assert.ok(needles.length >= 4, '向量集必须含有可作针的密文');
  for (const vector of needles) {
    assert.equal(serialized.includes(vector.key), false, '产物不得含向量密钥');
    assert.equal(serialized.includes(vector.ciphertext), false, '产物不得含向量密文');
  }
  // The same minimum length applies to every needle here, HKDF included: its
  // shortest vector is one byte, and a two-character hex string is a substring of
  // any artifact full of digests.
  const hkdfNeedles = vectors.hkdf.filter((vector) => vector.output.length >= 32).slice(0, 4);
  assert.ok(hkdfNeedles.length >= 4, 'HKDF 向量集必须含有可作针的输出');
  for (const vector of hkdfNeedles)
    assert.equal(serialized.includes(vector.output), false, '产物不得含 HKDF 输出');
  // The contract is quoted by parts, not by value: the separator is a control
  // character and the artifact carries its name.
  assert.equal(sensitiveVaultContract.associatedDataSeparator, SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR);
});
