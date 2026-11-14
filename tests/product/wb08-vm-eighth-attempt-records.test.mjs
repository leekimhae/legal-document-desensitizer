import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const base = '../../docs/verification/WB08-R4-第8次完整复测-20261114';
const report = readFileSync(new URL(base + '.md', import.meta.url), 'utf8');
const record = JSON.parse(readFileSync(new URL(base + '.json', import.meta.url), 'utf8'));
const rows = report.split(/\r?\n/u).filter(line => line.startsWith('|') && line.endsWith('|'))
  .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));

test('attempt eight records the first safe-text failure and all five unexecuted dependent steps', () => {
  const steps = rows.filter(([number]) => /^\d+$/u.test(number));
  assert.deepEqual(steps.map(([number]) => Number(number)), Array.from({ length: 10 }, (_, i) => i + 1));
  const expected = ['PASS', 'PASS', 'PASS', 'PASS', 'FAIL', ...Array(5).fill('UNKNOWN')];
  assert.deepEqual(steps.map(row => row[2]), expected);
  assert.deepEqual(record.steps.map(step => step.status), expected);
  assert.equal(record.outcome, 'FAIL');
  assert.equal(record.attemptNumber, 8);
  assert.equal(record.ninthAttemptStarted, false);
});

test('all six immutable route and job receipts remain individually visible with result paths and timings', () => {
  assert.equal(record.materialsStatusScope, 'STEP02_PARSING');
  assert.ok(report.includes('route耗时 | 解析结果 |'));
  const expected = [
    ['8d2d50a0-5156-44cc-8a17-3b4b17320a36', '28d9a639-6132-4c8d-ab71-50d88eb9eaa3', 31135, 29122],
    ['3edafaea-915f-4b35-a2f7-71a6ef582b9d', 'a59d7657-fd84-49f4-80fb-c44c29e32489', 29500, 25699],
    ['d391d690-90d7-4585-aa82-02e910ae2af6', '59988284-50ae-4185-a0c9-53e2e0cd4b86', 16751, 14472],
    ['c315031c-71b4-4f7f-9148-4fb2488a9676', '02f8dede-42cf-432c-96e2-8f5af5a8949b', 17919, 14010],
    ['f9aad988-f36d-4eb3-99b1-29e725fc2b99', '5d6c9e98-6c43-432e-a24b-d438011fb230', 34016, 13618],
    ['6d0a1983-7f8e-46d6-b945-4cc1f8679d02', '91577fc0-f590-4e8d-9e8e-3611971cfaa1', 690995, 669074],
  ];
  assert.equal(record.materials.length, 6);
  assert.equal(new Set(record.materials.map(m => m.materialId)).size, 6);
  const materials = rows.filter(([name]) => /^0[1-6]-/u.test(name));
  assert.equal(materials.length, 6);
  for (const [i, m] of record.materials.entries()) {
    assert.deepEqual([m.routeId, m.jobId, m.routeDurationMs, m.jobDurationMs], expected[i]);
    assert.equal(m.status, 'PASS');
    assert.equal(m.routeStatus, 'succeeded');
    assert.equal(m.jobStatus, 'succeeded');
    assert.match(m.sourceSha256, /^[a-f0-9]{64}$/u);
    assert.match(m.resultSha256, /^[a-f0-9]{64}$/u);
    assert.match(m.resultFile, i === 5 ? /ocr\.json$/u : /document\.md$/u);
    for (const value of [m.name, m.materialId, ...expected[i].map(String)]) {
      assert.ok(materials[i].join(' ').includes(value), 'missing receipt field ' + value);
    }
  }
});

test('the successful scan keeps its exit evidence without claiming the original access violation root cause was fixed', () => {
  assert.equal(record.materials[5].resultSha256, '9f9c411a36ec352c6c27a66e772382eb899cca2cf9752b687d10457c5713f695');
  assert.notEqual(record.materials[5].resultSha256, 'b2ac06d117d8ad391febf1a2e6909de8815cb749170b9d91e9ac482ac02db564');
  assert.equal(record.scan.ocrJobCount, 1);
  assert.equal(record.scan.pid, 11120);
  assert.equal(record.scan.exitCode, 0);
  assert.equal(record.scan.terminalState, 'result');
  assert.equal(record.scan.pages, 2);
  assert.equal(record.scan.stderrFileBytes, 1382);
  assert.equal(record.scan.accessViolation, false);
  assert.equal(record.scan.dumpCount, 0);
  assert.equal(record.scan.callStack, null);
  assert.ok(report.includes('不能由本轮成功推定原访问冲突根因已修复'));
});

test('the failure is the actual buyer reference residue, with no fabricated backend error or keep decision', () => {
  assert.equal(record.failure.step, 5);
  assert.equal(record.failure.classification, 'SAFE_TEXT_REVIEW_FAILURE');
  assert.equal(record.failure.backendSuccess, true);
  assert.deepEqual(record.failure.backendErrors, []);
  assert.equal(record.failure.previewConfirmed, false);
  assert.equal(record.failure.explicitKeepForResidual, false);
  assert.deepEqual(record.failure.sourceSpan, { start: 41, end: 44 });
  assert.equal(record.failure.buyerToken, '【姓名2】');
  assert.equal(record.failure.supplierToken, '【姓名3】');
  assert.ok(record.failure.rawSentence.includes('【姓名3】（供货方代表，与采购方王同名不是同一人）'));
  assert.ok(report.includes(record.failure.rawSentence));
  assert.ok(report.includes('17条历史决定包含林示例的keep及其后恢复confirm'));
  assert.ok(report.includes('当前13个终态决定全部confirm'));
});

test('scope and preservation remain tied to attempt eight and do not promote prepared external tools to a pass', () => {
  assert.equal(record.workspaceId, 'c3097453-20a6-4148-a97e-39aef081aec9');
  assert.ok(record.publishRoot.includes('WB08虚拟机输出-R4-20261113-第8次\\正例\\'));
  assert.equal(record.productSourceModified, false);
  assert.equal(record.preservation.oldDirectoryCount, 12);
  assert.equal(record.preservation.oldIdsAndPermissionsUnchanged, true);
  assert.equal(record.preservation.temporaryDumpSettingsRestored, true);
  assert.equal(record.preservation.diskArchivalExecuted, false);
  assert.equal(record.externalTools.probeExecuted, false);
  assert.equal(record.externalTools.collectorExecuted, false);
  assert.equal(record.network, 'NETWORK_UNVERIFIED');
  assert.equal(record.evidence.length, 8);
  for (const source of record.evidence) assert.match(source.sha256, /^[a-f0-9]{64}$/u);
});
