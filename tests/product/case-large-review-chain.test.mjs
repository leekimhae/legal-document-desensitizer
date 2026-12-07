import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { buildContainer, containerBytes, verifyContainer } from '../../desktop/electron/case/commit-container.ts';
import { parseGenerationLedger } from '../../desktop/electron/case/generation-ledger.ts';
import { newDecisionJournal, replayDecisions } from '../../desktop/electron/review/decision-journal.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { caseReviewSnapshotSchema, caseScanRunResultSchema } from '../../desktop/shared/case-contract.ts';
import { applySensitiveReviewFilter, buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_MAX_TEXT_CHARS, sensitiveResolutionReceiptSchema } from '../../desktop/shared/sensitive-contract.ts';
import { defaultPolicy, digestOf, makeCase, makeController, resolveDecideRequest,
  resolveRunRequest, scanRequest, send } from './fixtures/case-engine-chain.mjs';

const MiB = 1024 * 1024;
const size = value => Buffer.byteLength(JSON.stringify(value));

function syntheticPages() {
  return Array.from({ length: 89 }, (_, page) => {
    const lines = Array.from({ length: 72 }, (_, line) =>
      `联系号码 ${13900000000 + page * 72 + line}。合成案卷记录。`);
    return `第 ${page + 1} 页\n${lines.join('\n')}`;
  }).join('\n\n') + '\n原告张三，到庭。被告李四，到庭。\n';
}

const python = join(process.cwd(), '.runtime', 'python', 'python.exe');
test('Node validates and round-trips Python large case receipts and the review snapshot', {
  skip: !existsSync(python) && 'requires the repository Python runtime',
  timeout: 90_000,
}, () => {
  const script = String.raw`
import hashlib, json, sys
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import resolve, scan
data = json.loads(sys.stdin.buffer.read())
text, policy = data['text'], data['policy']
document = {'documentId': 'synthetic-doc', 'text': text}
result = scan(text, policy)
entry = {key: result.pop(key) for key in ('textLength', 'findings', 'stats')}
entry['textSha256'] = hashlib.sha256(text.encode()).hexdigest()
entry['documentId'] = document['documentId']
result['documents'] = [entry]
first = resolve([document], policy)
names = [f['mentionId'] for f in first['documents'][0]['findings'] if f['categoryId'] == 'name']
grouped = resolve([document], policy, [{'kind': 'partition', 'clusters': [[n] for n in names]}])
sys.stdout.buffer.write(json.dumps({'scanned': result, 'grouped': grouped}, ensure_ascii=False).encode())
`;
  const policy = defaultPolicy();
  const pythonResult = spawnSync(python, ['-B', '-c', script],
    { input: JSON.stringify({ text: syntheticPages(), policy }), encoding: 'utf8', maxBuffer: 20 * MiB, timeout: 60_000 });
  assert.equal(pythonResult.status, 0, pythonResult.error?.message ?? pythonResult.stderr);
  const { scanned, grouped } = JSON.parse(pythonResult.stdout);
  const result = caseScanRunResultSchema.parse({ ...scanned, policyDigest: digestOf(policy) });
  assert.equal(result.documents[0].findings.length, 6410);
  assert.ok(size(result) > 3 * MiB && size(result) < 4 * MiB);
  const stableDigest = digestOf(result);
  const bytes = containerBytes(buildContainer({ action: 'scan.run', operationId: randomUUID(), preStateDigest: null,
    inputDigest: stableDigest, requestDigest: stableDigest, stableDigest, payload: scanned, resultPayload: result }));
  assert.ok(bytes.length > 6 * MiB);
  const saved = verifyContainer(bytes);
  assert.equal(saved.ok, true);
  assert.equal(saved.container.stableDigest, digestOf(saved.container.resultPayload));
  const resolved = sensitiveResolutionReceiptSchema.parse(grouped);
  assert.equal(resolved.stats.mentionCount, 6410);
  assert.equal(resolved.stats.decisionCount, 1);
  const listing = buildSensitiveReviewList(resolved);
  const salt = 'synthetic-review-salt';
  const snapshot = caseReviewSnapshotSchema.parse({ listing: applySensitiveReviewFilter(listing),
    decision: replayDecisions(newDecisionJournal(resolved.resolutionVersion, salt), listing, salt) });
  assert.equal(snapshot.listing.rows.length, snapshot.decision.entries.length);
  assert.equal(snapshot.decision.stats.rowCount, 6410);
});

test('89-page synthetic text, all categories, large receipts, regrouping and v2 reopen', {
  skip: process.platform !== 'win32' && 'requires the Windows native host and path broker',
  timeout: 840_000,
}, async () => {
  const info = await makeCase('合成 89 页大案卷', { text: syntheticPages(), storageVersion: 2 });
  let controller = await makeController(info, undefined);
  const call = (action, fields = {}) => ({ protocolVersion: 1, workspaceId: info.workspaceId,
    requestId: randomUUID(), action, ...fields });
  const success = async (request) => {
    const answer = await send(controller, request);
    assert.equal(answer.ok, true, `${request.action}: ${JSON.stringify(answer.error)}`);
    return answer.result;
  };
  const all = defaultPolicy();
  assert.equal(all.enabled.length, 12);
  let policyDigest = digestOf(all);
  const rounds = [];
  for (const enabled of [all.enabled, ['phone', 'name'], all.enabled]) {
    const policyRequest = call('policy.set', { clientToken: randomUUID(),
      expectedPolicyDigest: policyDigest, policy: { ...all, enabled } });
    const policy = await success(policyRequest);
    policyDigest = policy.policyDigest;
    const scan = scanRequest(info, { policyDigest });
    const scanned = await success(scan);
    const { policyDigest: boundPolicy, ...receipt } = scanned;
    assert.equal(boundPolicy, policyDigest);
    assert.ok(size(receipt) > 1.5 * MiB, 'scan result must exceed the old wire/ledger limit');
    assert.ok(receipt.documents[0].findings.length >= 6408);
    const resolve = resolveRunRequest(info, digestOf(receipt));
    const resolved = await success(resolve);
    assert.equal(resolved.stats.mentionCount, receipt.documents[0].findings.length);
    assert.ok(size(resolved) > 1.5 * MiB);
    const reviewed = await success(call('review.list'));
    assert.equal(reviewed.rows.length, resolved.stats.mentionCount);
    const snapshot = await success(call('review.snapshot'));
    assert.equal(snapshot.decision.entries.length, reviewed.rows.length);
    rounds.push({ scan, scannedDigest: digestOf(scanned), resolve, resolvedDigest: digestOf(resolved), policyRequest, policy });
  }

  const current = await success(call('resolve.receipt'));
  const names = current.documents[0].findings.filter(finding => finding.categoryId === 'name');
  assert.ok(names.length >= 2);
  const regroup = resolveDecideRequest(info, [{ kind: 'partition', clusters: names.map(item => [item.mentionId]) }],
    digestOf(current));
  const regrouped = await success(regroup);
  assert.equal(regrouped.stats.decisionCount, 1);
  assert.equal(regrouped.stats.mentionCount, current.stats.mentionCount);

  const ledgerPath = join(info.caseRoot, '04_审计与恢复', 'state-v2', '.idempotency.v2.jsonl');
  const savedLedger = await readFile(ledgerPath);
  const rows = parseGenerationLedger(savedLedger);
  const scanCommits = rows.filter(row => row.action === 'scan.run' && row.state === 'committed');
  assert.equal(scanCommits.length, 3);
  assert.ok(scanCommits.every(row => row.artifactBytes > 3 * MiB));
  assert.equal(rows.filter(row => row.state === 'pending').length, rows.filter(row => row.state === 'committed').length);

  const reopened = { ...info, store: new WorkspaceStore(join(info.base, 'internal'), '1.0.0') };
  controller = await makeController(reopened, undefined);
  assert.equal(digestOf(await success(call('resolve.receipt'))), digestOf(regrouped));
  assert.equal((await success(call('review.list'))).rows.length, regrouped.stats.mentionCount);
  const reissue = request => success({ ...request, requestId: randomUUID() });
  assert.deepEqual(await reissue(rounds[0].policyRequest), rounds[0].policy);
  assert.equal(digestOf(await reissue(rounds[0].scan)), rounds[0].scannedDigest);
  assert.equal(digestOf(await reissue(rounds[0].resolve)), rounds[0].resolvedDigest);
  assert.equal(digestOf(await reissue(regroup)), digestOf(regrouped));
  assert.deepEqual(await readFile(ledgerPath), savedLedger, 'replay must not add a ledger row');
});

test('overlong scan text returns the named Chinese limit without a scan commit', {
  skip: process.platform !== 'win32' && 'requires the Windows native path broker',
  timeout: 180_000,
}, async () => {
  const info = await makeCase('合成超长文本', { text: '甲'.repeat(SENSITIVE_MAX_TEXT_CHARS + 1), storageVersion: 2 });
  const controller = await makeController(info, undefined);
  const answer = await send(controller, scanRequest(info, { policyDigest: digestOf(defaultPolicy()) }));
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_SCAN_LIMIT_EXCEEDED');
  assert.match(answer.error.message, /上限.*拆分/u);
});

test('adjacent non-overlapping half-open findings pass scan and resolution schemas while true overlaps fail', {
  skip: !existsSync(python) && 'requires the local Python runtime',
}, () => {
  const script = [
    'import json, sys; sys.path.insert(0, "python-core")',
    'from desensitizer_core import sensitive',
    'text = "地址：云浮市云城区金丰路10号金濠花苑A区6座501单元"',
    'pol = {"policyVersion": "sensitive-policy-v2", "enabled": ["address"]}',
    'scan = sensitive.scan(text, pol)',
    'res = sensitive.resolve([{"documentId": "d1", "text": text}], policy=pol)',
    'print(json.dumps({"scan": scan, "resolve": res}, ensure_ascii=True))',
  ].join('\n');
  const done = spawnSync(python, ['-I', '-B', '-c', script], { encoding: 'utf8', maxBuffer: 4 * MiB });
  assert.equal(done.status, 0, done.stderr);
  const { scan, resolve } = JSON.parse(done.stdout);
  assert.equal(scan.findings.length, 2);
  assert.equal(scan.findings[0].end, scan.findings[1].start);
  const scanReceipt = {
    policyVersion: scan.policyVersion, ruleSetVersion: scan.ruleSetVersion,
    foldingVersion: scan.foldingVersion, enabled: scan.enabled, disabled: scan.disabled,
    policyDigest: 'a'.repeat(64),
    documents: [{
      documentId: 'd1', textLength: scan.textLength,
      textSha256: resolve.documents[0].textSha256, findings: scan.findings, stats: scan.stats,
    }],
  };
  assert.equal(caseScanRunResultSchema.parse(scanReceipt).documents[0].findings.length, 2);
  assert.equal(sensitiveResolutionReceiptSchema.parse(resolve).documents[0].findings.length, 2);
  const overlapping = structuredClone(scanReceipt);
  overlapping.documents[0].findings[1].start -= 1;
  overlapping.documents[0].findings[1].length += 1;
  assert.equal(caseScanRunResultSchema.safeParse(overlapping).success, false);
  const overlappingRes = structuredClone(resolve);
  overlappingRes.documents[0].findings[1].start -= 1;
  overlappingRes.documents[0].findings[1].length += 1;
  assert.equal(sensitiveResolutionReceiptSchema.safeParse(overlappingRes).success, false);
});
