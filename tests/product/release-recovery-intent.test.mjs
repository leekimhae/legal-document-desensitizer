import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { buildContainer, containerBytes, bytesDigest, canonicalJson }
  from '../../desktop/electron/case/commit-container.ts';
import { readLedger } from '../../desktop/electron/case/commit-store.ts';
const input = () => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
  action: 'recovery.run', grantId: 'a'.repeat(32), clientToken: randomUUID() });
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb04b-recovery-intent-'));
  const directory = join(root, '04_审计与恢复'); await mkdir(directory);
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  await broker.lock(root, 'workspace');
  const { openRecoveryIntent } = await import('../../desktop/electron/release/release-recovery-intent.ts');
  return { root, directory, broker, open: value => openRecoveryIntent(broker, root, value, 'b'.repeat(64)) };
}
function stagedProduct(intent, input) {
  const metadata = { caseId: input.workspaceId, recoveryVersion: 'sensitive-recovery-v1',
    recordCount: 1, valueCount: 1, categories: ['name'], warningSha256: 'c'.repeat(64),
    actor: 'lawyer-001', target: '04_审计与恢复/recovered-mapping.json' };
  const container = buildContainer({ ...intent.context, action: 'recovery.run', resultPayload: metadata,
    stableDigest: bytesDigest(Buffer.from(canonicalJson(metadata))),
    payload: { caseId: input.workspaceId, recoveryVersion: 'sensitive-recovery-v1',
      records: [{ token: '【姓名1】', categoryId: 'name', values: ['synthetic-private-value'] }] } });
  const raw = containerBytes(container);
  return { raw, metadata, view: { operationId: intent.context.operationId, containerSha256: container.containerSha256,
    artifactSha256: bytesDigest(raw), artifactBytes: raw.length, recordCount: 1, valueCount: 1 } };
}
test('commit before acknowledgement reconciles from the one bound container and returns metadata only', async t => {
  const f = await fixture(t), request = input(), intent = await f.open(request);
  const product = stagedProduct(intent, request), stage = join(f.directory, '.recovered-mapping.json.staging');
  await writeFile(stage, product.raw);
  await intent.begin(product.view);
  await rename(stage, join(f.directory, 'recovered-mapping.json'));
  const reopened = await f.open({ ...request, requestId: randomUUID() });
  assert.equal(reopened.replay.operationId, intent.context.operationId);
  assert.equal(reopened.replay.containerSha256, product.view.containerSha256);
  const ledger = await readLedger(f.broker, f.root);
  assert.equal(ledger.ok, true);
  assert.deepEqual(ledger.rows.map(row => row.state), ['pending', 'committed']);
  assert.equal(JSON.stringify(ledger.rows).includes('synthetic-private-value'), false);
  assert.equal(await readFile(join(f.directory, 'recovered-mapping.json'), 'utf8'), product.raw.toString());
  await assert.rejects(f.open({ ...request, grantId: 'd'.repeat(32) }), { code: 'IDEMPOTENCY_TOKEN_REUSED' });
});
test('a partial or differently bound product cannot settle or be repaired', async t => {
  const f = await fixture(t), request = input(), intent = await f.open(request);
  const product = stagedProduct(intent, request), stage = join(f.directory, '.recovered-mapping.json.staging');
  await writeFile(stage, product.raw);
  await intent.begin(product.view);
  await writeFile(join(f.directory, 'recovered-mapping.json'), product.raw.subarray(0, 80));
  await assert.rejects(f.open(request), { code: 'IDEMPOTENCY_INDETERMINATE' });
  assert.equal((await readFile(join(f.directory, 'recovered-mapping.json'))).length, 80);
  assert.deepEqual((await readLedger(f.broker, f.root)).rows.map(row => row.state), ['pending']);
});
test('old bare recovery files are named refusals and remain byte-identical', async t => {
  const f = await fixture(t), old = Buffer.from('{"caseId":"old","records":[]}');
  const target = join(f.directory, 'recovered-mapping.json'); await writeFile(target, old);
  await assert.rejects(f.open(input()), { code: 'SENSITIVE_RECOVERY_INPUT_INVALID' });
  assert.equal((await readFile(target)).equals(old), true);
  assert.equal((await readLedger(f.broker, f.root)).rows.length, 0);
});

test('a rehashed container with a different input binding cannot masquerade as committed replay', async t => {
  const f = await fixture(t), request = input(), intent = await f.open(request);
  const product = stagedProduct(intent, request), stage = join(f.directory, '.recovered-mapping.json.staging');
  const target = join(f.directory, 'recovered-mapping.json');
  await writeFile(stage, product.raw); await intent.begin(product.view); await rename(stage, target);
  await intent.complete();
  const current = JSON.parse(product.raw);
  const { schemaVersion: _version, containerSha256: _digest, ...content } = current;
  const changed = containerBytes(buildContainer({ ...content, inputDigest: 'e'.repeat(64) }));
  await writeFile(target, changed);
  await assert.rejects(f.open(request), { code: 'IDEMPOTENCY_DIVERGENCE' });
  assert.equal((await readFile(target)).equals(changed), true);
  assert.deepEqual((await readLedger(f.broker, f.root)).rows.map(row => row.state), ['pending', 'committed']);
});
