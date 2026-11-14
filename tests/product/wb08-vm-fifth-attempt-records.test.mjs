import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const report = readFileSync(new URL('../../docs/verification/WB08-R4-第5次完整复测-20261114.md', import.meta.url), 'utf8');
const rows = report.split(/\r?\n/)
  .map(line => line.trim())
  .filter(line => line.startsWith('|') && line.endsWith('|'))
  .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));

test('attempt five records step one as failed and each later step as unknown', () => {
  const steps = rows.filter(([number]) => /^\d+$/.test(number));
  assert.deepEqual(steps.map(([number]) => number), Array.from({ length: 10 }, (_, index) => String(index + 1)));
  assert.equal(steps[0][1], '添加材料');
  assert.deepEqual(steps.map(row => row[2]), ['FAIL', ...Array(9).fill('UNKNOWN')]);
  for (const [number, name, , detail] of steps) {
    assert.ok(name && detail, '第 ' + number + ' 步缺少名称或现场说明');
  }
});

test('all six inputs account separately for source bytes, route, job, result and elapsed time', () => {
  const files = [
    ['01-同名甲-合成.txt', '212'],
    ['02-同名乙-合成.txt', '250'],
    ['03-文书-合成.docx', '940'],
    ['04-表格-合成.html', '324'],
    ['05-文字-合成.pdf', '2274'],
    ['06-全新两页扫描-合成.pdf', '42675'],
  ];
  const materials = rows.filter(([name]) => /^\d{2}-/.test(name));
  const expected = files.map(file => [...file, '未产生', '未产生', 'UNKNOWN（未导入）', '—']);
  assert.deepEqual(materials, expected);
});

test('the report preserves the original GUI error and the recorded publication-parent identities', () => {
  assert.ok(report.includes('中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留工作区并检查目录权限。（WORKSPACE_RECOVERY）'));
  assert.ok(report.includes('b88bb774-e55a-4fe7-b4d5-457f5709b55a'));
  assert.ok(report.includes('c6bcda2f:000200000000a0ef'));
  assert.ok(report.includes('c6bcda2f:000b00000000a48e'));
});

test('WB08 instructions freeze directories before R4 and preserve all publication and case paths', () => {
  const guide = readFileSync(new URL('../../agents.md', import.meta.url), 'utf8');
  const section = guide.split('## WB08 客机复测')[1]?.split('\n## ')[0];
  assert.match(section, /R4 开始前冻结所有目录。禁止移动、改名或归档任何发布目录或案件目录/);
});
