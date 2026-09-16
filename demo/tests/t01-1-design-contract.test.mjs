import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const spec = await readFile(
  new URL('../../docs/superpowers/specs/2026-09-04-t01-1-engineering-skeleton-design.md', import.meta.url),
  'utf8',
);
const taskBook = await readFile(new URL('../../docs/产品设计与分阶段任务书.md', import.meta.url), 'utf8');

test('T01.1 design fixes the approved A workbench and honest shell state', () => {
  for (const text of [
    '视觉方案：A“卷宗工作台”',
    '从案件材料开始',
    '核心运行时：尚未连接',
    '选择文件',
    '真正的禁用状态',
    '不展示虚构案件、虚假进度或假完成结果',
  ]) {
    assert.ok(spec.includes(text), `missing approved UI contract: ${text}`);
  }
});

test('T01.1 design pins the approved runtime and frontend versions exactly', () => {
  for (const [name, version] of [
    ['Electron', '44.1.1'],
    ['electron-vite', '5.0.0'],
    ['Vite', '7.2.6'],
    ['React', '19.2.8'],
    ['React DOM', '19.2.8'],
    ['TypeScript', '5.9.3'],
    ['CPython embedded x64', '3.12.10'],
  ]) {
    assert.ok(spec.includes('| ' + name + ' | `' + version + '` |'), `missing exact version: ${name} ${version}`);
  }
  assert.match(spec, /不允许 `\^`、`~`、标签或通配符/);
});

test('T01.1 design keeps privilege and Python startup fail closed', () => {
  for (const text of [
    'Electron Main',
    '空能力 Preload',
    '不得退回系统 Python 或普通子进程',
    '无网络 capability',
    '越界读取被拒绝',
    '删除临时 ACE、目录和 profile',
    '固定的测试探针',
    '不安装或切换原生工具链',
  ]) {
    assert.ok(spec.includes(text), `missing fail-closed contract: ${text}`);
  }
});

test('T01.1 design enforces the agreed retry and scope budget', () => {
  assert.match(spec, /只允许一次基于已确认根因的定向修正和一次重跑/);
  assert.match(spec, /第二次失败立即停止该链并报告证据/);
  assert.match(spec, /不实现真实文件选择或导入、解析器、OCR、实体识别、替换规则、映射表/);
  assert.match(spec, /不配置远程仓库，不执行 push/);
});

test('T01.1 written design has no unresolved placeholders and records verified implementation', () => {
  assert.doesNotMatch(spec, /\b(?:TBD|TODO)\b/i);
  assert.match(spec, /> 状态：已实现并通过验收/);
  assert.match(taskBook, /\| T01\.1 \| 工程骨架 \| \*\*已完成/);
});
