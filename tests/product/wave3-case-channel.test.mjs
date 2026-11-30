import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SENSITIVE_POLICY_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { reviewContextDigest } from '../../desktop/shared/review-context.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, makeCase, makeController, prepareSid,
  resolveRunRequest, root, scanRequest, send } from './fixtures/case-engine-chain.mjs';

// Same production Main actions as 02/03, real AppContainer/worker/store, no fake
// findings or decisions. Imported fixture construction is not a UI-import test.
async function open(text) {
  const info = await makeCase('合成P2入口案', { text, storageVersion: 2 });
  const recovery = join(info.base, 'recovery'); await mkdir(recovery);
  grantRecoveryRoot(recovery, prepareSid(randomUUID(), root, recovery));
  const controller = await makeController(info);
  const call = async (action, fields = {}) => {
    const response = await send(controller, { protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId, action, ...fields });
    assert.equal(response.ok, true, JSON.stringify(response.error)); return response.result;
  };
  const policy = await call('policy.set', { clientToken: randomUUID(), expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'organization', 'address', 'id_card'] } });
  const scanned = await send(controller, scanRequest(info, { policyDigest: policy.policyDigest }));
  assert.equal(scanned.ok, true, JSON.stringify(scanned.error));
  const scan = (await call('scan.receipt')).receipt;
  if (scan.documents.every(doc => doc.findings.length === 0)) return { info, call, scan };
  const grouped = await send(controller, resolveRunRequest(info, digestOf(scan)));
  assert.equal(grouped.ok, true, JSON.stringify(grouped.error));
  return { info, call, scan };
}

test('02 real Main scan to 03 matching confirmation/edit/revoke, and separate case isolation', { timeout: 600000 }, async () => {
  const text = '星澜科技有限公司（以下简称“星澜”）。星澜主张付款。\n证人：王𠮷喆。\n送达地址：建国路88号3栋2单元1201室。\n身份证：11O1O11985O3O5OO39。';
  const { call, scan } = await open(text);
  const findings = scan.documents.flatMap(d => d.findings);
  assert.ok(findings.some(f => f.text === '王𠮷喆'));
  assert.ok(findings.some(f => f.text === '建国路88号3栋2单元1201室'));
  assert.ok(findings.some(f => f.variant === 'id18-unverified' && !f.verified && f.confidencePermille < 500));
  let snapshot = await call('review.snapshot');
  const full = snapshot.listing.rows.find(r => r.text === '星澜科技有限公司');
  const aliases = snapshot.listing.rows.filter(r => r.text === '星澜');
  assert.ok(aliases.length >= 2);
  assert.ok(aliases.every(r => r.entityId === full.entityId && r.suggestedToken === full.suggestedToken));
  assert.ok(snapshot.decision.entries.every(e => e.state === 'undecided'));
  const decide = async (kind, scope = 'matching', token = null) => {
    const entry = snapshot.decision.entries.find(e => e.rowId === full.rowId);
    await call('review.decide', { rowId: full.rowId, kind, scope, token, revokes: kind === 'revoke' ? entry.seq : null,
      actor: '合成律师', clientToken: randomUUID(), expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: await reviewContextDigest(snapshot.listing) });
    snapshot = await call('review.snapshot');
  };
  await decide('confirm', 'single');
  assert.ok(aliases.every(r => snapshot.decision.entries.find(e => e.rowId === r.rowId).state === 'undecided'));
  await decide('confirm');
  const orgEntries = () => snapshot.decision.entries.filter(e => [full.rowId, ...aliases.map(r => r.rowId)].includes(e.rowId));
  assert.ok(orgEntries().every(e => e.state === 'confirm' && e.token === full.suggestedToken));
  await decide('edit', 'matching', '【企业99】');
  assert.ok(orgEntries().every(e => e.state === 'edit' && e.token === '【企业99】'));
  await decide('revoke');
  assert.ok(orgEntries().every(e => e.state === 'undecided' && e.token === null));
  await decide('keep');
  assert.ok(orgEntries().every(e => e.state === 'keep'));
  const other = await open('星澜主张付款。');
  assert.equal(other.scan.documents.flatMap(d => d.findings).length, 0);
});
