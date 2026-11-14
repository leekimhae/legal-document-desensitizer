import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const report = readFileSync(new URL('../../docs/verification/WB08-R4-第7次扫描专项调查-20261114.md', import.meta.url), 'utf8');

test('the investigation distinguishes the saved Windows exception from the unsaved worker exit code', () => {
  for (const value of ['24693', '24698', '14:38:19.9817529', '14:38:25.1582916',
    'torch_cpu.dll', 'c0000005', '00000000066496b9', '942c83a4-1f0d-45dd-a046-1687d6039bb9']) {
    assert.ok(report.includes(value), value);
  }
  assert.match(report, /worker 实际退出码 \| 未保存/u);
  assert.match(report, /WER 异常码 c0000005 与 worker 实际退出码分别登记/u);
  assert.match(report, /缺少直接 PID-job 绑定回执/u);
});

test('the returned handoff keeps every required field and the real quality rejection', () => {
  const json = [...report.matchAll(/```json\n([^]*?)\n```/gu)].map(match => JSON.parse(match[1]));
  const handoff = json.find(value => value.state === 'pending-runtime');
  assert.ok(handoff);
  assert.deepEqual(Object.keys(handoff).sort(), ['engine', 'jobId', 'materialId', 'quality', 'schemaVersion', 'sourceSha256', 'state', 'workspaceId'].sort());
  assert.equal(handoff.jobId, '8a81f08f-48db-4452-b7ec-deb063973078');
  assert.equal(handoff.materialId, '6a6bde94-3470-4f4c-b449-5995b4b569c1');
  assert.equal(handoff.quality.pageCount, 2);
  assert.equal(handoff.quality.totalChars, 0);
  assert.deepEqual(handoff.quality.reasons, ['IMAGE_DOMINANT', 'NO_TEXT_LAYER']);
  assert.match(report, /主动记录 `quality-rejected \/ INVALID_RESPONSE`/u);
});

test('the report retains the first transport diagnostic without inventing missing streams or a proven remedy', () => {
  const first = JSON.parse(report.match(/```json\n([^]*?)\n```/u)[1]);
  assert.equal(first.seq, 28);
  assert.equal(first.jobId, '8a2a9a0c-4548-45fe-a4b3-dd37a95e3c80');
  assert.equal(first.elapsedMs, 563264);
  assert.equal(first.code, 'TRANSPORT_ERROR');
  for (const field of ['winerror', 'osError', 'errno']) assert.equal(first[field], null);
  assert.match(report, /历史 stderr 无法追补/u);
  assert.match(report, /临时 mdmp\/xml\/txt 均已不存在/u);
  assert.match(report, /访问冲突的业务修复尚无充分证据/u);
  assert.match(report, /第 8 次未启动/u);
});
