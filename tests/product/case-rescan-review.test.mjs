import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { commitReplace, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, makeCase, makeController, prepareSid, resolveRunRequest, root, scanRequest, send } from './fixtures/case-engine-chain.mjs';

// The old engine found the labelled person and omitted the masked person.
// Build both historical receipts from exactly the same text and policy as the new scan.
const text = '被告人张三。王某出庭。';
function historicalReceipts(info) {
  const script = `
import json, hashlib, sys
sys.path.insert(0, 'python-core')
from desensitizer_core import sensitive
from desensitizer_core.sensitive.rules import name
doc, policy = json.load(sys.stdin)
find = name.find
name.find = lambda text: tuple(hit for hit in find(text) if text[slice(*hit[:2])] != '王某')
scanned = sensitive.scan(doc['text'], policy)
scan = {k: scanned[k] for k in ('ruleSetVersion','policyVersion','foldingVersion','enabled','disabled')}
scan['documents'] = [dict(documentId=doc['documentId'], textSha256=hashlib.sha256(doc['text'].encode()).hexdigest(),
                          **{k: scanned[k] for k in ('textLength', 'findings', 'stats')})]
resolution = sensitive.resolve([doc], policy)
name.find = find
current = sensitive.scan(doc['text'], policy)
current_scan = dict(scan, documents=[dict(scan['documents'][0], findings=current['findings'], stats=current['stats'])])
print(json.dumps([scan, resolution, current_scan]))`;
  return JSON.parse(execFileSync(resolve('.runtime/paddleocr-cpu/python/python.exe'), ['-X', 'utf8', '-B', '-c', script], {
    input: JSON.stringify([{ documentId: info.materialId, text }, defaultPolicy()]), encoding: 'utf8' }));
}

async function commitReceipt(info, action, payload) {
  const resultPayload = action === 'scan.run' ? { ...payload, policyDigest: digestOf(defaultPolicy()) } : payload;
  const storage = await info.store.storageContext(info.workspaceId);
  const outcome = await withCaseLock(info.caseRoot, broker => commitReplace(broker, {
    caseRoot: info.caseRoot, action, workspaceId: info.workspaceId, token: randomUUID(), requestId: randomUUID(),
    requestDigest: digestOf(resultPayload), inputDigest: digestOf(payload),
    stableDigest: digestOf(resultPayload), resultPayload, payload,
  }), storage);
  assert.equal(outcome.kind, 'committed');
}

for (const withDecision of [false, true]) {
  test(`changed findings on unchanged material, prior decision = ${withDecision}`, async () => {
    const info = await makeCase('重扫旧案件', { text, storageVersion: 2 });
    const controller = await makeController(info);
    const [scan, resolution, currentScan] = historicalReceipts(info);
    await commitReceipt(info, 'scan.run', scan);
    await commitReceipt(info, 'resolve.run', resolution);
    const call = (action, fields = {}) => send(controller, {
      protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId, action, ...fields });
    const before = (await call('review.snapshot')).result;
    assert.deepEqual(before.listing.rows.map(row => row.text), ['张三']);
    if (withDecision) {
      const decided = await call('review.decide', { clientToken: randomUUID(), rowId: before.listing.rows[0].rowId,
        kind: 'keep', actor: '律师', expectedDecisionDigest: decisionTrailDigest(before.decision),
        reviewContextDigest: await reviewContextDigest(before.listing) });
      assert.equal(decided.ok, true, JSON.stringify(decided.error));
    }
    // A previous release could already have committed a new scan beside the old grouping.
    await commitReceipt(info, 'scan.run', currentScan);
    for (const [action, fields] of [['resolve.receipt', {}], ['review.snapshot', {}], ['review.preview', { layout: 'full' }]]) {
      assert.equal((await call(action, fields)).error?.code, withDecision
        ? 'SENSITIVE_RESCAN_REVIEW_HISTORY' : 'SENSITIVE_RESOLUTION_STALE', action);
    }
    const readiness = await call('review.readiness', { expectedPreviewDigest: null });
    assert.equal(readiness.result?.ready, false, JSON.stringify(readiness.error));
    assert.ok(readiness.result.blockers.includes('SCAN_RESOLUTION_STALE'));
    if (withDecision) {
      const overwrite = await send(controller, resolveRunRequest(info, digestOf(currentScan)));
      assert.equal(overwrite.error?.code, 'SENSITIVE_RESCAN_REVIEW_HISTORY');
    }
    await commitReceipt(info, 'scan.run', scan);
    const recoveryRoot = join(info.base, 'recovery');
    await mkdir(recoveryRoot);
    grantRecoveryRoot(recoveryRoot, prepareSid(randomUUID(), root, recoveryRoot));
    const rescanned = await send(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
    if (withDecision) {
      assert.equal(rescanned.error?.code, 'SENSITIVE_RESCAN_REVIEW_HISTORY');
      assert.deepEqual((await call('scan.receipt')).result.receipt, scan);
      assert.deepEqual((await call('resolve.receipt')).result, resolution);
      assert.equal((await call('review.snapshot')).result.decision.entries[0].state, 'keep');
      return;
    }
    assert.equal(rescanned.ok, true, JSON.stringify(rescanned.error));
    const current = (await call('scan.receipt')).result.receipt;
    assert.deepEqual(current.documents[0].findings.map(f => f.text), ['张三', '王某']);
    for (const [action, fields] of [['resolve.receipt', {}], ['review.snapshot', {}], ['review.preview', { layout: 'full' }]]) {
      assert.equal((await call(action, fields)).error?.code, 'SENSITIVE_RESOLUTION_STALE', action);
    }
    const regrouped = await send(controller, resolveRunRequest(info, digestOf(current)));
    assert.equal(regrouped.ok, true, JSON.stringify(regrouped.error));
    const after = (await call('review.snapshot')).result;
    assert.deepEqual(after.listing.rows.map(row => row.text), ['张三', '王某']);
  });
}
