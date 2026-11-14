import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const report = read('docs/verification/WB08-R4-第6次完整复测-20261114.md');
const manifest = JSON.parse(read('artifacts/WB-08/r4-full-candidate-20261113/outer/版本与素材清单.json'));
const rows = report.split(/\r?\n/u)
  .filter(line => line.startsWith('|') && line.endsWith('|'))
  .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));

test('sixth run passes import, fails batch parsing and leaves steps 3 to 10 unknown', () => {
  const steps = rows.filter(([number]) => /^\d+$/u.test(number));
  assert.deepEqual(steps.map(([number]) => number), Array.from({ length: 10 }, (_, i) => String(i + 1)));
  assert.deepEqual(steps.slice(0, 2).map(row => row[1]), ['添加材料', '自动解析']);
  assert.deepEqual(steps.map(row => row[2]), ['PASS', 'FAIL', ...Array(8).fill('UNKNOWN')]);
});

test('six imported material IDs retain their own size, cancelled batch status and absent parsing data', () => {
  const inputs = manifest.materials.filter(item => item.role === 'positive');
  const materials = rows.filter(([name]) => /^\d{2}-/u.test(name));
  assert.equal(inputs.length, 6);
  assert.deepEqual(materials.map(row => row.slice(0, 2)), inputs.map(item => [posix.basename(item.path), String(item.bytes)]));
  const ids = [
    '8defb01f-f6b2-496b-beb6-5efcc42b133a', '7f909f21-a65a-4966-8773-0e21e096f21c',
    '63b7a2b0-a7bf-4c1e-895e-2af482b5c3d5', '80ab37b7-62fc-421f-8d0d-b0b3d57e5fa0',
    '1f61363d-5aff-4985-b4ef-845d0d9c3f48', '3f4ceddc-6afd-4632-ac9f-4c9068fd5a20',
  ];
  assert.deepEqual(materials.map(row => row[2]), ids);
  for (const row of materials) {
    assert.deepEqual(row.slice(3), ['无记录', '无回执', '已取消，未生成结果', '—'], row[0]);
  }
});

test('the stopped batch preserves the observed guest messages and belongs to the sixth-run case', () => {
  assert.match(report, /^> 本批已停止，已完成结果保留。$/mu);
  for (const message of ['正在批量解析；切换页面后任务仍会继续。', '已取消', '尚未执行解析']) {
    assert.ok(report.includes('“' + message + '”'), message);
  }
  assert.ok(report.includes('a2dbc2b3-33a6-4578-85a4-7bb0104334a0'));
});
