import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const boardPath = 'docs/项目进度看板.md';
const board = readFileSync(resolve(root, boardPath), 'utf8').replaceAll('\r\n', '\n');
const section = title => board.split(`## ${title}\n`)[1]?.split('\n## ')[0];
const rows = title => section(title).split('\n').filter(line => line.startsWith('| '))
  .slice(2).map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));

test('progress snapshot covers every delivery milestone with explicit scope and gaps', () => {
  const milestones = rows('交付任务看板');
  assert.deepEqual(milestones.map(row => row[0]),
    Array.from({ length: 10 }, (_, index) => `WB-${String(index).padStart(2, '0')}`));
  assert.equal(milestones.filter(row => row[2] === '限范围收口').length, 5);
  for (const row of milestones) {
    assert.equal(row.length, 6);
    assert.ok(row.every(Boolean), `Incomplete milestone: ${row[0]}`);
  }
  assert.match(board, /不是软件完成率/);
  assert.match(board, /文档快照/);
  assert.match(board, /未提交记录/);
  assert.match(milestones.find(row => row[0] === 'WB-06')[4], /当前.*重新完整回归/);
  assert.match(milestones.find(row => row[0] === 'WB-07')[3], /最小人工复验已收口/);
});

test('snapshot preserves failed observations and separates preparation from acceptance', () => {
  const active = rows('当前重点');
  const find = id => active.find(row => row[0] === id);
  assert.equal(find('WB08-FORMAL-G04')[2], '已授权，准备中');
  assert.match(find('WB08-FORMAL-G04')[3], /尚未 claim\/init\/G\/full/);
  assert.equal(find('WB08-FORMAL-G03')[2], '失败保留');
  assert.equal(find('WB08-BATCH-OBS-01')[2], '失败保留');
  assert.match(find('WB08-RG64')[3], /2,134\/2,198，64 失败/);
  assert.match(find('WB08-RG64')[3], /G 正式收口后/);
  assert.match(find('WB08-DELETE-HANDOFF')[3], /不能以.*目录清理代替产品删除验证/);
  assert.match(section('下一步顺序'), /失败或缺证.*不启动完整回归/);
});

test('historical implementation does not open any current delivery gate', () => {
  assert.deepEqual(rows('整体门禁'), [
    'functionalAcceptance', 'cleanEnvironmentVerified', 'formalAcceptance',
    'distributionAllowed', 'productionReady', 'powerLossTested', 'wb09HandoffReady',
  ].map(gate => [gate, 'false']));
  assert.deepEqual(rows('功能建设与交付分开看').map(row => row[0]),
    Array.from({ length: 10 }, (_, index) => `P${String(index).padStart(2, '0')}`));
  assert.match(board, /P05 全板验收仍待收口/);
});

test('all snapshot source links stay within the checkout and resolve', () => {
  const links = [...board.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)];
  assert.ok(links.length >= 10);
  for (const [, destination] of links) {
    const target = resolve(root, dirname(boardPath), decodeURIComponent(destination.split('#')[0]));
    const path = relative(root, target);
    assert.ok(!isAbsolute(path) && path !== '..' && !path.startsWith('../') && !path.startsWith('..\\'));
    assert.ok(existsSync(target), `Missing source: ${destination}`);
  }
  assert.match(readFileSync(resolve(root, 'docs/项目导航.md'), 'utf8'), /\[进度看板\]\(项目进度看板\.md\)/);
});
