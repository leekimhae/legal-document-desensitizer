import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { appendFile, chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { caseRequestSchema, CASE_WRITE_ACTIONS, matchesCaseResponse } from '../../desktop/shared/case-contract.ts';
import { commitReplace, ledgerPath, MAPPING_ARTIFACT, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { ensureSaltRecord, newSaltRecord, saltRecordText } from '../../desktop/electron/case/passphrase-record.ts';
import { buildRow, parseLedger, serializeRow } from '../../desktop/electron/case/idempotency-ledger.ts';
import { readCaseContainerBytes } from '../../desktop/electron/case/case-storage.ts';
import { caseScanReceiptSchema, sensitiveCategoryCatalog } from '../../desktop/shared/sensitive-contract.ts';
import { runReleaseAuditVerify } from '../../desktop/electron/release/release-audit-engine-session.ts';
import { call, digestOf, makeReviewCase, sha256 } from './fixtures/review-channel-case.mjs';
import { makeController, PASSPHRASE, root } from './fixtures/case-engine-chain.mjs';
import { recoverCaseEngineTestJobs } from './fixtures/case-engine-recovery.mjs';

const commitFixture = (info, action, payload, resultPayload = payload) => withCaseLock(info.caseRoot,
  broker => commitReplace(broker, { caseRoot: info.caseRoot, workspaceId: info.workspaceId, action,
    token: randomUUID(), requestId: randomUUID(), requestDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64),
    stableDigest: digestOf(resultPayload), payload, resultPayload }), info.storage);
const makePreparedCase = async (label, options = {}) => {
  const info = await makeReviewCase(label, options);
  if (options.resolution === false) return info;
  const policy = { policyVersion: sensitiveCategoryCatalog.policyVersion, enabled: info.receipt.enabled };
  assert.equal((await commitFixture(info, 'policy.set', policy,
    { revision: 1, policyDigest: digestOf(policy) })).kind, 'committed');
  info.scan = caseScanReceiptSchema.parse({ ruleSetVersion: info.receipt.ruleSetVersion,
    policyVersion: info.receipt.policyVersion, foldingVersion: 'sensitive-folding-v1',
    enabled: info.receipt.enabled,
    disabled: sensitiveCategoryCatalog.categories.map(category => category.id).filter(id => !info.receipt.enabled.includes(id)),
    documents: info.receipt.documents.map(document => {
      const findings = document.findings.map(({ mentionId: _mention, entityId: _entity, ...finding }) => finding);
      return { ...document, findings, stats: { findingCount: findings.length,
        verifiedCount: findings.filter(finding => finding.verified).length,
        unverifiedCount: findings.filter(finding => !finding.verified).length,
        supersededCount: 0, supersededByCategory: {}, vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0,
        nestedTruncated: false, overlapCount: 0, nestedCandidates: [],
        byCategory: Object.fromEntries([...new Set(findings.map(finding => finding.categoryId))]
          .map(category => [category, findings.filter(finding => finding.categoryId === category).length])) } };
    }) });
  assert.equal((await commitFixture(info, 'scan.run', info.scan)).kind, 'committed');
  return info;
};

const id = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
const sealRequest = (info, extra = {}) => ({
  protocolVersion: 1, requestId: randomUUID(), action: 'vault.seal', workspaceId: info.workspaceId,
  clientToken: randomUUID(), resolutionDigest: digestOf(info.receipt), createOnly: true, ...extra,
});
const mappingFile = (info) => join(info.caseRoot, MAPPING_ARTIFACT);
const saltFile = (info) => join(info.caseRoot, '03_实体与映射', 'vault-passphrase.json');
const send = (controller, request) => controller.handle(request, () => true);
const treeDigests = async directory => {
  const result = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      for (const [name, digest] of Object.entries(await treeDigests(path))) result[entry.name + '/' + name] = digest;
    } else result[entry.name] = sha256(await readFile(path));
  }
  return result;
};

test('vault.status and createOnly are strict case-bound contracts', () => {
  const status = { protocolVersion: 1, requestId: id, action: 'vault.status', workspaceId: 'case-1' };
  assert.equal(caseRequestSchema.safeParse(status).success, true);
  assert.equal(CASE_WRITE_ACTIONS.includes('vault.status'), false);
  assert.equal(caseRequestSchema.safeParse({ ...status, clientToken: id }).success, false);
  const seal = { ...status, action: 'vault.seal', clientToken: id, resolutionDigest: 'a'.repeat(64) };
  assert.equal(caseRequestSchema.safeParse({ ...seal, createOnly: true }).success, true);
  assert.equal(caseRequestSchema.safeParse(seal).success, true);
  assert.equal(caseRequestSchema.safeParse({ ...seal, createOnly: false }).success, false);
  for (const state of ['missing', 'ready', 'invalid']) {
    const response = { protocolVersion: 1, requestId: id, ok: true,
      result: { state, resolutionDigest: 'a'.repeat(64) } };
    assert.equal(matchesCaseResponse(status, response), true);
    assert.equal(matchesCaseResponse(status, { ...response,
      result: { ...response.result, saltHex: 'private' } }), false);
  }
});

test('vault.status reads missing eligibility without writing or prompting', async () => {
  const info = await makePreparedCase('mapping-status-missing');
  let prompts = 0;
  const controller = await makeController(info, async () => { prompts++; return null; });
  const before = await readFile(ledgerPath(info.caseRoot));
  const response = await call(info, controller, 'vault.status');
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.deepEqual(response.result, { state: 'missing', resolutionDigest: digestOf(info.receipt) });
  assert.equal(prompts, 0);
  assert.deepEqual(await readFile(ledgerPath(info.caseRoot)), before);
  const empty = await makePreparedCase('mapping-status-no-resolution', { resolution: false });
  const absent = await call(empty, await makeController(empty), 'vault.status');
  assert.deepEqual(absent.result, { state: 'missing', resolutionDigest: null });
});

test('first creation confirms passphrase, wipes both inputs, and cancellation writes no salt or map', async () => {
  for (const [label, values, expected] of [
    ['mismatch', ['first', 'second'], 'SENSITIVE_VAULT_INPUT_INVALID'],
    ['cancel-first', [null], 'SENSITIVE_VAULT_KEY_UNAVAILABLE'],
    ['cancel-confirm', ['first', null], 'SENSITIVE_VAULT_KEY_UNAVAILABLE'],
  ]) {
    const info = await makePreparedCase('mapping-' + label);
    const buffers = values.map(value => value === null ? null : Buffer.from(value));
    let prompts = 0;
    const controller = await makeController(info, async () => buffers[prompts++]);
    const response = await send(controller, sealRequest(info));
    assert.equal(response.ok, false);
    assert.equal(response.error.code, expected, JSON.stringify(response));
    assert.equal(prompts, values.length);
    for (const buffer of buffers) if (buffer) assert.ok(buffer.every(value => value === 0));
    for (const path of [mappingFile(info), saltFile(info)])
      await assert.rejects(readFile(path), { code: 'ENOENT' });
  }
});

test('createOnly refuses existing or malformed mapping before prompting and preserves it', async () => {
  const info = await makePreparedCase('mapping-existing');
  const original = Buffer.from('{"incomplete":true}');
  await writeFile(mappingFile(info), original);
  let prompts = 0;
  const controller = await makeController(info, async () => { prompts++; return Buffer.from('unused'); });
  const status = await call(info, controller, 'vault.status');
  assert.equal(status.ok, true, JSON.stringify(status));
  assert.equal(status.result.state, 'invalid');
  const refused = await send(controller, sealRequest(info));
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'SENSITIVE_VAULT_INPUT_INVALID');
  assert.equal(prompts, 0);
  assert.deepEqual(await readFile(mappingFile(info)), original);
});

test('createOnly holds the case lock through both confirmation prompts', async () => {
  const info = await makePreparedCase('mapping-create-concurrent');
  let release;
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  let prompts = 0;
  const buffers = [];
  const controller = await makeController(info, async () => {
    prompts++;
    if (prompts === 1) { entered(); await held; }
    const secret = Buffer.from(prompts === 1 ? 'first' : 'mismatch');
    buffers.push(secret);
    return secret;
  });
  const first = send(controller, sealRequest(info));
  await ready;
  const second = await send(controller, sealRequest(info));
  assert.equal(second.ok, false);
  assert.equal(second.error.code, 'BUSY');
  assert.equal(prompts, 1);
  release();
  const final = await first;
  assert.equal(final.error.code, 'SENSITIVE_VAULT_INPUT_INVALID');
  assert.equal(prompts, 2);
  assert.ok(buffers.every(buffer => buffer.every(value => value === 0)));
});

const versions = { policyVersion: sensitiveCategoryCatalog.policyVersion,
  ruleSetVersion: sensitiveCategoryCatalog.ruleSetVersion };
const sealDigest = (info, createOnly) => digestOf({ protocolVersion: 1, action: 'vault.seal', versions,
  resolutionDigest: digestOf(info.receipt), workspaceId: info.workspaceId, ...(createOnly ? { createOnly: true } : {}) });
const syntheticEnvelope = workspaceId => ({ vaultVersion: 'sensitive-vault-v1', kdfVersion: 'vault-kdf-v1',
  cipherVersion: 'vault-cipher-v1', caseId: workspaceId, kind: 'mapping', salt: '01'.repeat(16),
  nonce: '02'.repeat(12), tag: '03'.repeat(16), ciphertext: 'aa', recordCount: 1, valueCount: 1, plaintextBytes: 1 });
const receiptOf = envelope => ({ schemaVersion: 1, vaultVersion: envelope.vaultVersion,
  kdfVersion: envelope.kdfVersion, cipherVersion: envelope.cipherVersion, caseId: envelope.caseId,
  kind: envelope.kind, recordCount: envelope.recordCount, valueCount: envelope.valueCount,
  plaintextBytes: envelope.plaintextBytes, ciphertextBytes: envelope.ciphertext.length / 2,
  saltBytes: 16, nonceBytes: 12, tagBytes: 16, saltSha256: sha256(Buffer.from(envelope.salt)),
  nonceSha256: sha256(Buffer.from(envelope.nonce)), envelopeSha256: digestOf(envelope) });

test('ready status verifies mapping binding and salt; legacy reseal tokens retain their old digest', async () => {
  const info = await makePreparedCase('mapping-ready-legacy-replay');
  const token = randomUUID();
  const envelope = syntheticEnvelope(info.workspaceId), receipt = receiptOf(envelope);
  await withCaseLock(info.caseRoot, async broker => {
    const committed = await commitReplace(broker, { caseRoot: info.caseRoot, workspaceId: info.workspaceId,
      action: 'vault.seal', token, requestId: randomUUID(), requestDigest: sealDigest(info, false),
      inputDigest: 'b'.repeat(64), stableDigest: digestOf(receipt), payload: envelope, resultPayload: receipt });
    assert.equal(committed.kind, 'committed');
  });
  await writeFile(saltFile(info), saltRecordText(newSaltRecord()));
  let prompts = 0;
  const controller = await makeController(info, async () => { prompts++; return null; });
  assert.deepEqual((await call(info, controller, 'vault.status')).result,
    { state: 'ready', resolutionDigest: digestOf(info.receipt) });
  const request = sealRequest(info, { clientToken: token });
  delete request.createOnly;
  const replay = await send(controller, request);
  assert.equal(replay.ok, true, JSON.stringify(replay));
  assert.deepEqual(replay.result, receipt);
  const tokenReused = await send(controller, { ...request, requestId: randomUUID(), createOnly: true });
  assert.equal(tokenReused.error.code, 'IDEMPOTENCY_TOKEN_REUSED');
  const newIntent = await send(controller, sealRequest(info));
  assert.equal(newIntent.error.code, 'SENSITIVE_VAULT_INPUT_INVALID');
  assert.equal(prompts, 0);
  await rm(saltFile(info));
  assert.equal((await call(info, controller, 'vault.status')).result.state, 'invalid');
  await writeFile(saltFile(info), '{}');
  assert.equal((await call(info, controller, 'vault.status')).result.state, 'invalid');
});

test('an unresolved seal attempt is invalid and never auto-reconciles into first creation', async () => {
  const info = await makePreparedCase('mapping-unsettled');
  const rows = parseLedger(await readFile(ledgerPath(info.caseRoot), 'utf8')).rows;
  const pending = buildRow({ ...rows[0], seq: rows.length + 1, action: 'vault.seal',
    operationId: randomUUID(), token: randomUUID() });
  await appendFile(ledgerPath(info.caseRoot), serializeRow(pending));
  const before = await readFile(ledgerPath(info.caseRoot));
  let prompts = 0;
  const controller = await makeController(info, async () => { prompts++; return null; });
  assert.equal((await call(info, controller, 'vault.status')).result.state, 'invalid');
  const response = await send(controller, sealRequest(info));
  assert.equal(response.error.code, 'IDEMPOTENCY_INDETERMINATE');
  assert.equal(prompts, 0);
  assert.deepEqual(await readFile(ledgerPath(info.caseRoot)), before);
});

test('first creation refuses stale policy, scan, or source before prompting', async () => {
  for (const kind of ['policy', 'scan', 'source']) {
    const info = await makePreparedCase('mapping-stale-' + kind);
    if (kind === 'policy') {
      const policy = { policyVersion: info.receipt.policyVersion, enabled: ['phone'] };
      await commitFixture(info, 'policy.set', policy, { revision: 2, policyDigest: digestOf(policy) });
    } else if (kind === 'scan') {
      const scan = structuredClone(info.scan);
      scan.documents[0].textSha256 = '0'.repeat(64);
      await commitFixture(info, 'scan.run', scan);
    } else {
      const imports = join(info.caseRoot, '00_任务配置', 'imports');
      const [name] = await readdir(imports);
      const batch = JSON.parse(await readFile(join(imports, name), 'utf8'));
      const material = batch.files[0];
      const path = join(info.caseRoot, '01_原始材料', batch.batchId, material.materialId + material.extension);
      await chmod(path, 0o644);
      await appendFile(path, ' source changed');
      await chmod(path, 0o444);
    }
    let prompts = 0;
    const controller = await makeController(info, async () => { prompts++; return null; });
    const status = await call(info, controller, 'vault.status');
    assert.equal(status.result.resolutionDigest, null, kind + ': stale grouping was eligible');
    const refused = await send(controller, sealRequest(info));
    assert.equal(refused.error.code, 'SENSITIVE_RESOLUTION_STALE');
    assert.equal(prompts, 0);
    await assert.rejects(readFile(mappingFile(info)), { code: 'ENOENT' });
    await assert.rejects(readFile(saltFile(info)), { code: 'ENOENT' });
  }
});

test('requireAbsent keeps an external mapping created during first-creation work intact', async () => {
  const info = await makePreparedCase('mapping-external-writer');
  const external = Buffer.from('{"external":"must remain intact"}');
  const result = await withCaseLock(info.caseRoot, broker => commitReplace(broker, {
    caseRoot: info.caseRoot, workspaceId: info.workspaceId, action: 'vault.seal', token: randomUUID(),
    requestId: randomUUID(), requestDigest: 'd'.repeat(64), requireAbsent: true,
    body: async () => {
      await writeFile(mappingFile(info), external);
      return { inputDigest: 'e'.repeat(64), stableDigest: digestOf({ result: 'new' }),
        resultPayload: { result: 'new' }, payload: { new: true } };
    },
  }));
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'SENSITIVE_VAULT_INPUT_INVALID');
  assert.deepEqual(await readFile(mappingFile(info)), external);
});

test('a valid orphan salt remains reusable and byte-identical without a mapping', async () => {
  const info = await makePreparedCase('mapping-orphan-salt');
  const original = Buffer.from(saltRecordText(newSaltRecord()));
  await writeFile(saltFile(info), original);
  const controller = await makeController(info);
  assert.deepEqual((await call(info, controller, 'vault.status')).result,
    { state: 'missing', resolutionDigest: digestOf(info.receipt) });
  const ensured = await ensureSaltRecord(info.caseRoot, { sealed: false });
  assert.equal(ensured.kind, 'ok');
  assert.equal(ensured.created, false);
  assert.deepEqual(await readFile(saltFile(info)), original);
});

test('V2 first creation seals once, replays without prompting, preserves publication tree and verifies with the same passphrase', {
  timeout: 900_000,
}, async t => {
  const info = await makePreparedCase('mapping-v2-first-create', { storageVersion: 2 });
  const storage = info.storage;
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  // V2 has an activated publication head, not a root current.json. Snapshot its
  // real metadata plus an inactive version witness; this is preservation evidence,
  // not proof that the synthetic version passed release publication acceptance.
  const publication = storage.publishRoot;
  const releaseId = 'mapping-regression-witness';
  const versionRoot = join(publication, 'versions', releaseId);
  const version = join(versionRoot, 'documents', randomUUID() + '.md');
  const manifest = join(versionRoot, 'manifest.json');
  await mkdir(join(versionRoot, 'documents'), { recursive: true });
  const manifestBytes = Buffer.from('{"syntheticWitness":true}\n');
  await writeFile(manifest, manifestBytes);
  await writeFile(version, 'already published safe body\n');
  const before = await treeDigests(publication);
  const buffers = [];
  const controller = await makeController(info, async () => {
    const value = Buffer.from(PASSPHRASE); buffers.push(value); return value;
  });
  t.after(async () => {
    controller.cancelActive();
    assert.equal(await controller.reclaim(), true, 'the owned controller must reclaim its work');
    recoverCaseEngineTestJobs(root, recoveryRoot);
  });
  assert.deepEqual((await call(info, controller, 'vault.status')).result,
    { state: 'missing', resolutionDigest: digestOf(info.receipt) });
  console.log(JSON.stringify({ phase: 'v2-first-create-start', ownedRoot: info.base }));
  const request = sealRequest(info);
  const sealed = await send(controller, request);
  assert.equal(sealed.ok, true, JSON.stringify(sealed));
  console.log(JSON.stringify({ phase: 'v2-first-create-committed' }));
  assert.equal(buffers.length, 2);
  assert.ok(buffers.every(buffer => buffer.every(value => value === 0)));
  const readMapping = () => withCaseLock(info.caseRoot,
    broker => readCaseContainerBytes(broker, info.caseRoot, 'vault.seal'), storage);
  const raw = await readMapping();
  assert.ok(raw);
  const container = JSON.parse(raw.toString('utf8'));
  assert.equal(container.action, 'vault.seal');
  assert.equal(container.requestDigest, sealDigest(info, true));
  assert.equal((await call(info, controller, 'vault.status')).result.state, 'ready');
  const replay = await send(controller, { ...request, requestId: randomUUID() });
  assert.deepEqual(replay.result, sealed.result);
  assert.equal(buffers.length, 2);
  const refused = await send(controller, sealRequest(info));
  assert.equal(refused.error.code, 'SENSITIVE_VAULT_INPUT_INVALID');
  assert.equal(buffers.length, 2);
  const auditSecret = Buffer.from(PASSPHRASE);
  const verified = await runReleaseAuditVerify({ store: info.store, installRoot: root, recoveryRoot,
    caseController: controller, collectSecret: async () => auditSecret,
    onStage: stage => console.log(JSON.stringify({ phase: 'v2-audit-' + stage })) },
  { protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId, action: 'audit.verify' },
  new AbortController().signal);
  assert.equal(verified.claims.envelope, true, JSON.stringify(verified));
  assert.equal(verified.claims.binding, true, JSON.stringify(verified));
  assert.ok(auditSecret.every(value => value === 0));
  assert.deepEqual(await readMapping(), raw);
  assert.deepEqual(await treeDigests(publication), before);
  const generationLedger = join(info.caseRoot, '04_审计与恢复', 'state-v2', '.idempotency.v2.jsonl');
  const lines = (await readFile(generationLedger, 'utf8')).trimEnd().split('\n');
  assert.equal(JSON.parse(lines.at(-1)).action, 'vault.seal');
  assert.equal(JSON.parse(lines.at(-1)).state, 'committed');
  const unsettled = Buffer.from(lines.slice(0, -1).join('\n') + '\n');
  await writeFile(generationLedger, unsettled);
  assert.equal((await call(info, controller, 'vault.status')).result.state, 'invalid');
  const unresolved = await send(controller, sealRequest(info));
  assert.equal(unresolved.error.code, 'IDEMPOTENCY_INDETERMINATE');
  assert.equal(buffers.length, 2);
  assert.deepEqual(await readFile(generationLedger), unsettled);
});
