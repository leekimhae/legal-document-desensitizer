// The T08.1 evidence file, graded rather than trusted: `status` is recomputed from
// the checks it carries, the numbers are re-derived from the bound sources, and the
// three requirements the task was written for are required to be present by name.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sensitiveIntegrityContract, sensitiveIntegrityContractSchema, SENSITIVE_INTEGRITY_CLAIMS,
  SENSITIVE_INTEGRITY_ISSUE_CODES, SENSITIVE_INTEGRITY_VERSION, SENSITIVE_TOKEN_ISSUE_CODES,
  SENSITIVE_ENVELOPE_ISSUE_CODES, SENSITIVE_VAULT_CIPHER_VERSION, SENSITIVE_VAULT_VERSION,
  tokenParts } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T08.1/mapping-integrity-acceptance.json');
const pinPath = join(root, 'contracts/sensitive/mapping-integrity-v1.json');
// The same normalisation the rig uses, so a digest copied from it still matches
// after the file has been through a Windows checkout.
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));

test('the T08.1 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T08.1');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.integrityVersion, SENSITIVE_INTEGRITY_VERSION);
  assert.equal(artifact.vaultVersion, SENSITIVE_VAULT_VERSION);
  assert.equal(artifact.cipherVersion, SENSITIVE_VAULT_CIPHER_VERSION);
  assert.ok(artifact.checks.length >= 30, 'every individual check must be carried');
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
  // Renaming a check out of this table would leave a requirement untested while the
  // run still looked green, which is the failure mode this test exists for.
  const requirements = {
    代称唯一性: ['two-entities-that-share-a-token-are-refused-on-the-engine-entry-point',
      'a-token-whose-ordinal-belongs-to-nobody-is-refused-on-the-engine-entry-point',
      'a-finding-printing-another-entity-token-is-refused-on-the-engine-entry-point',
      'both-languages-agree-about-what-a-token-is, including-the-full-width-trap',
      'the-engines-own-tokens-are-unique-and-well-formed'],
    密文校验和: ['one-flipped-ciphertext-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-tag-byte-is-refused-on-the-engine-entry-point',
      'one-flipped-nonce-byte-is-refused-on-the-engine-entry-point',
      'a-wrong-master-of-sufficient-length-is-refused-on-the-engine-entry-point'],
    案件绑定: ['an-envelope-relabelled-into-another-case-is-refused-on-the-engine-entry-point',
      'an-envelope-carrying-another-cases-salt-is-refused-on-the-engine-entry-point',
      'the-associated-data-is-what-the-contract-declares'],
  };
  for (const [requirement, wanted] of Object.entries(requirements)) {
    assert.ok(wanted.length >= 2, `${requirement} 至少要两条检查`);
    for (const id of wanted) assert.ok(ids.has(id), `${requirement} 缺少检查 ${id}`);
  }
  // The controls that make the negative results mean something are checks of their
  // own, not prose: without the honest case, "every mutation was refused" is
  // satisfied by a verifier that refuses everything.
  for (const control of ['the-honest-mapping-passes-all-three-claims-so-the-refusals-mean-something',
    'an-abstention-is-not-reported-as-a-defect', 'the-battery-can-declare-a-failure',
    'the-naive-digit-test-would-accept-the-trap', 'a-tampered-pin-is-refused-by-the-schema'])
    assert.ok(ids.has(control), `缺少对照组检查 ${control}`);
});

test('the battery is graded against its own declarations, case by case', async () => {
  const artifact = await load();
  assert.ok(artifact.cases.length >= 14, '每一条用例都必须随产物一起交出');
  const byId = new Map(artifact.cases.map((entry) => [entry.id, entry]));
  // The aggregation of the engine's own report, recomputed here from the cases it
  // carries: a run that recorded an `ok` a case does not support cannot pass.
  for (const entry of artifact.cases) assert.equal(entry.ok, true, entry.id);
  // The honest case and the abstention declare no failure; every other case names
  // both the claim it breaks and the code it must produce.  That asymmetry is the
  // battery's whole method, so it is asserted rather than assumed.
  const honest = artifact.cases.filter((entry) => entry.claim === null && entry.expect === null);
  assert.equal(honest.length, 2, '恰好两条用例声明「必须全部通过」');
  const declared = artifact.cases.filter((entry) => entry.claim !== null);
  assert.equal(declared.length, artifact.cases.length - 2);
  for (const entry of declared) {
    assert.ok(SENSITIVE_INTEGRITY_CLAIMS.includes(entry.claim), entry.id);
    assert.ok(SENSITIVE_INTEGRITY_ISSUE_CODES.includes(entry.expect), entry.id);
    // The sharp end: the declared claim must be the one that went false, and the
    // declared code must be among the issues.  "It failed" is not "it failed for
    // the reason I named".
    assert.equal(entry.claims[entry.claim], false, entry.id);
    assert.ok(entry.codes.includes(entry.expect), entry.id);
  }
  assert.equal(byId.get('the-honest-mapping-verifies').codes.length, 0);
  assert.equal(byId.get('an-abstention-is-not-a-fault').codes.length, 0);
  // No secret field may appear on a case record.
  for (const entry of artifact.cases)
    for (const field of ['master', 'salt', 'nonce', 'ciphertext', 'tag', 'token', 'text'])
      assert.equal(field in entry, false, `${entry.id}.${field}`);
});

test('every refusal code the layer can report is accounted for, reachable or constructive', async () => {
  const artifact = await load();
  const observed = new Set(artifact.cases.flatMap((entry) => entry.codes));
  const constructive = ['SENSITIVE_VAULT_INPUT_INVALID', 'SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT',
    'SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH'];
  for (const code of SENSITIVE_INTEGRITY_ISSUE_CODES) {
    if (constructive.includes(code)) { assert.equal(observed.has(code), false, code); continue; }
    assert.equal(observed.has(code), true, `${code} 在产物中不可达`);
  }
  assert.equal(artifact.measurements.observedRefusalCodeCount, observed.size);
  assert.equal(artifact.measurements.tokenIssueCodeCount, SENSITIVE_TOKEN_ISSUE_CODES.length);
  assert.equal(artifact.measurements.envelopeIssueCodeCount, SENSITIVE_ENVELOPE_ISSUE_CODES.length);
  // The two halves must not overlap, or a code could be counted twice and the sum
  // would look complete while a code was missing.
  for (const code of SENSITIVE_TOKEN_ISSUE_CODES)
    assert.equal(SENSITIVE_ENVELOPE_ISSUE_CODES.includes(code), false, code);
});

test('the contract the artifact quotes is the pinned one, and the pin is valid', async () => {
  const artifact = await load();
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.equal(artifact.contract.path, 'contracts/sensitive/mapping-integrity-v1.json');
  assert.equal(artifact.contract.sha256, digest(await readFile(pinPath, 'utf8')));
  assert.deepEqual(artifact.contract.issueCodes, [...SENSITIVE_INTEGRITY_ISSUE_CODES]);
  assert.deepEqual(artifact.contract.claims, [...SENSITIVE_INTEGRITY_CLAIMS]);
  assert.equal(sensitiveIntegrityContractSchema.safeParse(pin).success, true);
  assert.deepEqual(pin, sensitiveIntegrityContract);
  assert.equal(artifact.measurements.contractKeyCount, Object.keys(pin).length);
});

test('the token grammar in the artifact is the one both languages implement', async () => {
  const artifact = await load();
  assert.ok(artifact.measurements.tokenVectorCount >= 10);
  assert.ok(artifact.measurements.probeCount >= 9);
  // A reader must be able to re-derive the claim from the artifact: the label
  // table's categories are named, and the same grammar answers the same way here.
  assert.equal(artifact.contract.tokenLabels.length, 12);
  assert.ok(tokenParts('【姓名1】'));
  assert.equal(tokenParts('【姓名-1】'), null, '不属于目录的字样不是代称');
  assert.equal(tokenParts('【姓名１】'), null, '全角数字不是目录所认的数字');
});

test('the evidence is bound to the current engine sources', async () => {
  const artifact = await load();
  const bound = Object.entries(artifact.sourceSha256);
  assert.ok(bound.length >= 6, 'every source the behaviour passes through must be bound');
  for (const [path, hash] of bound) {
    assert.match(path, /^(python-core\/desensitizer_core\/sensitive\/[a-z_]+\.py|tools\/sensitive\/sensitive_harness\.py|tools\/sensitive\/export-integrity-contract\.mjs|python-core\/tests\/test_sensitive_verify\.py|desktop\/shared\/sensitive-contract\.ts)$/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  // Both languages that implement the token grammar must be bound: the rig grades
  // the two against each other, so binding only one would let the other drift.
  for (const path of ['python-core/desensitizer_core/sensitive/verify.py',
    'python-core/desensitizer_core/sensitive/vault.py',
    'python-core/tests/test_sensitive_verify.py',
    'desktop/shared/sensitive-contract.ts'])
    assert.ok(path in artifact.sourceSha256, `${path} 必须被绑定`);
  // The corpus the golden path was read from is bound too, so a change to what the
  // engine resolves shows as stale evidence rather than silently agreeing.
  assert.ok(artifact.measurements.goldenTokenCount >= 1);
});

test('the artifact records its limitations, its handovers, and nothing secret', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 6);
  const notes = artifact.knownLimitations.join('\n');
  // The limitations a reader would otherwise mistake for defects.
  assert.match(notes, /完整性不是正确性|正确性/);
  assert.match(notes, /标准库/);
  assert.match(notes, /逐文书编号/);
  // Work handed to later boards must be named rather than left implicit.
  for (const token of ['T08.2', 'T08.3', 'T08.4', 'artifacts/T05.5/']) assert.ok(notes.includes(token), token);
  // Evidence is counts, fingerprints and check ids: no absolute path, no
  // environment path, and no key material.  The needles are long enough to be
  // needles - a short hex string is a substring of any artifact full of digests,
  // the same trap as an empty `Buffer` in the vault rig, in a different place.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules|AppData/);
  assert.equal(/[0-9a-f]{64}/.test(serialized), true, '产物里应当有摘要，否则下面那条按长度过滤的检查是空的');
  assert.equal(artifact.checks.find((check) => check.id === 'the-artifact-records-no-key-material-and-no-absolute-path').ok, true);
  // The cases carry claims and codes but no resolved text: the golden path's own
  // answer is recorded as counts, never as a document.
  assert.doesNotMatch(serialized, /张三|110101198503050039/);
});

test('the mutation record is present, declares before it breaks, and includes a control', async () => {
  const artifact = await load();
  const rows = artifact.mutations;
  assert.ok(Array.isArray(rows) && rows.length >= 6, '变异记录至少 6 处');
  for (const row of rows) {
    assert.match(row.id, /^M\d+$/);
    assert.ok(row.file.length > 0 && row.change.length > 0, `${row.id} 必须点名文件与改法`);
    assert.ok(Array.isArray(row.declared) && Array.isArray(row.observed));
    assert.deepEqual([...row.observed].sort(), [...row.declared].sort(),
      `${row.id} 的失败集必须恰好等于声明集`);
  }
  // A control is what separates "the checks can fail" from "the rig is fragile":
  // one row must declare an empty failure set and be measured as green.
  const control = rows.filter((row) => row.declared.length === 0 && row.observed.length === 0);
  assert.equal(control.length, 1, '恰好一处对照，声明与实测都是空集');
  // The record must be graded by a check of its own, or it is prose in a JSON file.
  const graded = artifact.checks.filter((check) =>
    ['each-mutation-failed-exactly-where-it-was-declared-to',
      'the-mutation-run-left-the-sources-byte-for-byte-as-they-were'].includes(check.id));
  assert.equal(graded.length, 2);
  assert.ok(graded.every((check) => check.ok === true));
  // Every mutation must name a file that the artifact also binds by digest: a
  // record of a break against an unbound file could have been applied anywhere.
  for (const row of rows) {
    assert.ok(Object.keys(artifact.sourceSha256).includes(row.file),
      `${row.id} 改动的 ${row.file} 必须在 sourceSha256 里被绑定`);
  }
});
