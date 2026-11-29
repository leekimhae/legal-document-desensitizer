import assert from 'node:assert/strict';
import test from 'node:test';
import { caseFailure } from '../../desktop/shared/case-contract.ts';
import { sensitiveCategoryCatalog, SENSITIVE_FOLDING_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { loadReviewCase, readReviewDocumentNames } from '../../desktop/renderer/src/load-review-case.ts';
import { workspaceRequestsInFlight } from '../../desktop/renderer/src/workspace-inflight.ts';

const id = crypto.randomUUID();
const materialId = crypto.randomUUID();
const receipt = {
  ruleSetVersion: sensitiveCategoryCatalog.ruleSetVersion, policyVersion: sensitiveCategoryCatalog.policyVersion,
  foldingVersion: SENSITIVE_FOLDING_VERSION, enabled: sensitiveCategoryCatalog.categories.map(item => item.id), disabled: [],
  documents: [{ documentId: materialId, textLength: 0, textSha256: 'f'.repeat(64), findings: [],
    stats: { findingCount: 0, verifiedCount: 0, unverifiedCount: 0, supersededCount: 0, supersededByCategory: {},
      vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0, nestedTruncated: false, overlapCount: 0, nestedCandidates: [], byCategory: {} } }],
};
const ok = (input, result) => ({ protocolVersion: 1, requestId: input.requestId, ok: true, result });

test('opening review with no scan or a stale scan stops before grouping, writes and preview reads', async () => {
  for (const scan of [{ receipt: null, stale: false }, { receipt, stale: true }]) {
    const sent = [];
    globalThis.window = { caseActions: { async request(input) {
      sent.push(input.action);
      return ok(input, scan);
    } } };
    const result = await loadReviewCase(id, () => true);
    assert.deepEqual(sent, ['scan.receipt']);
    assert.equal(result.comparison, null);
    assert.deepEqual(result.scan, scan);
  }
});

test('missing grouping is separately actionable; corrupt or mismatched replies are never treated as missing grouping', async () => {
  for (const code of ['SENSITIVE_RESOLUTION_STALE', 'IDEMPOTENCY_LEDGER_INVALID', 'wrong-id']) {
    const sent = [];
    globalThis.window = { caseActions: { async request(input) {
      sent.push(input.action);
      assert.equal(input.workspaceId, id);
      if (input.action === 'scan.receipt') return ok(input, { receipt, stale: false });
      return code === 'wrong-id' ? caseFailure(crypto.randomUUID(), 'SENSITIVE_RESOLUTION_STALE') : caseFailure(input.requestId, code);
    } } };
    if (code === 'SENSITIVE_RESOLUTION_STALE') {
      const result = await loadReviewCase(id, () => true);
      assert.equal(result.scan.stale, false);
      assert.equal(result.resolution, null);
    } else {
      await assert.rejects(loadReviewCase(id, () => true), code === 'wrong-id' ? /INVALID_RESPONSE/ : /IDEMPOTENCY_LEDGER_INVALID/);
    }
    assert.deepEqual(sent, ['scan.receipt', 'resolve.receipt']);
  }
});

test('switching cases with a read in flight discards its answer and stops the remaining reads', async () => {
  const sent = [];
  let current = true;
  globalThis.window = { caseActions: { async request(input) {
    sent.push(input.action);
    current = false;
    return ok(input, { receipt, stale: false });
  } } };
  await assert.rejects(loadReviewCase(id, () => current), /案件已切换/);
  assert.deepEqual(sent, ['scan.receipt']);
});

test('material titles come from the current workspace import receipt and release the in-flight guard on every exit', async () => {
  for (const mode of ['same', 'other-case', 'wrong-request', 'switched', 'unavailable']) {
    globalThis.window = { caseWorkspace: { async request(input) {
      assert.equal(input.action, 'list-imports');
      assert.equal(workspaceRequestsInFlight(), 1);
      if (mode === 'unavailable') throw new Error('temporary');
      return { protocolVersion: 1, requestId: mode === 'wrong-request' ? crypto.randomUUID() : input.requestId,
        ok: true, workspace: { workspaceId: mode === 'other-case' ? crypto.randomUUID() : id, caseLabel: '合成案',
          revision: 1, publication: 'unpublished', storageFormat: 'activation-v2' }, cancelled: false,
        imports: { documents: [{ materialId, name: '借款凭据.txt', extension: '.txt', bytes: 10,
          sha256: 'e'.repeat(64), importedAt: '2026-11-29T00:00:00.000Z' }], lastBatch: null } };
    } } };
    const read = readReviewDocumentNames(id, () => mode !== 'switched');
    if (mode === 'same') assert.deepEqual(await read, { [materialId]: '借款凭据.txt' });
    else await assert.rejects(read);
    assert.equal(workspaceRequestsInFlight(), 0);
  }
});
