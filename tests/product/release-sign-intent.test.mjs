import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { withCaseLock, appendArtifactLine, normalizedDigest } from '../../desktop/electron/case/commit-store.ts';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';

const RELATIVE = '04_审计与恢复/release-signatures.jsonl';
const sha = value => createHash('sha256').update(canonicalJson(value)).digest('hex');
function request() {
  return { protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(),
    action: 'release.sign', clientToken: randomUUID(), releaseId: randomUUID(),
    reviewer: 'lawyer-001', manifestSha256: 'a'.repeat(64), safetyReportDigest: 'b'.repeat(64) };
}
function calculation(input) {
  const content = { recordVersion: 'release-signature-v1', releaseId: input.releaseId,
    manifestDigest: input.manifestSha256, reviewer: input.reviewer,
    ruleSetVersion: 'sensitive-rules-v4', policyVersion: 'sensitive-policy-v2',
    reportDigest: input.safetyReportDigest, reportDocumentCount: 1, reportRefusedCount: 0,
    materialCount: 3, materialRoot: 'c'.repeat(64), signedAt: '2026-10-04T01:00:00Z',
    correlationId: randomUUID() };
  const record = { ...content, recordDigest: sha(content).slice(0, 32) };
  return { record, line: JSON.stringify(record) + '\n' };
}
async function fixture(t) {
  assert.equal(existsSync('desktop/electron/release/release-sign-intent.ts'), true);
  const { openSignIntent } = await import('../../desktop/electron/release/release-sign-intent.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-sign-intent-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '04_审计与恢复'));
  return { root, openSignIntent };
}
test('append before acknowledgement is reconciled once on restart and token replay', async t => {
  const { root, openSignIntent } = await fixture(t);
  const input = request(), prepared = calculation(input);
  await withCaseLock(root, async broker => {
    const intent = await openSignIntent(broker, root, input);
    assert.equal(intent.replay, null);
    await intent.begin(prepared, input.manifestSha256);
    await appendArtifactLine(broker, root, RELATIVE, prepared.line, null, null);
    // Simulate the process boundary after the actual append, before settlement/ack.
  });
  await withCaseLock(root, async broker => {
    const intent = await openSignIntent(broker, root, { ...input, requestId: randomUUID() });
    assert.equal(intent.replay.recordDigest, prepared.record.recordDigest);
    assert.equal((await readFile(join(root, RELATIVE), 'utf8')).split('\n').length, 2);
    await assert.rejects(openSignIntent(broker, root, { ...input, reviewer: 'lawyer-002' }),
      error => error.code === 'IDEMPOTENCY_TOKEN_REUSED');
  });
});
test('a partial signing line is indeterminate and never silently repaired', async t => {
  const { root, openSignIntent } = await fixture(t);
  const input = request(), prepared = calculation(input);
  await withCaseLock(root, async broker => {
    const intent = await openSignIntent(broker, root, input);
    await intent.begin(prepared, input.manifestSha256);
    const info = await broker.inspect(root);
    await broker.writeNew(join(root, RELATIVE), Buffer.from(prepared.line.slice(0, -8)),
      { anchor: root, anchorIdentity: info.identity });
  });
  await withCaseLock(root, async broker => {
    await assert.rejects(openSignIntent(broker, root, input),
      error => error.code === 'IDEMPOTENCY_INDETERMINATE');
  });
  assert.equal((await readFile(join(root, RELATIVE))).length,
    Buffer.byteLength(prepared.line.slice(0, -8)));
});
test('replay survives a later signature but detects mutation of its own segment', async t => {
  const { root, openSignIntent } = await fixture(t);
  const input = request(), second = { ...request(), workspaceId: input.workspaceId };
  for (const current of [input, second]) await withCaseLock(root, async broker => {
    const intent = await openSignIntent(broker, root, current);
    const prepared = calculation(current);
    await intent.begin(prepared, current.manifestSha256);
    await appendArtifactLine(broker, root, RELATIVE, prepared.line,
      intent.before?.length ?? null, intent.before === null ? null : normalizedDigest(intent.before));
    await intent.complete();
  });
  await withCaseLock(root, async broker => {
    assert.equal((await openSignIntent(broker, root, input)).replay.releaseId, input.releaseId);
    const bytes = await readFile(join(root, RELATIVE));
    bytes[4] ^= 1;
    await writeFile(join(root, RELATIVE), bytes);
    await assert.rejects(openSignIntent(broker, root, input),
      error => ['IDEMPOTENCY_DIVERGENCE', 'SENSITIVE_SIGN_LEDGER_INVALID'].includes(error.code));
  });
});
