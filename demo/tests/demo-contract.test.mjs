import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const page = await readFile(new URL('../app/page.tsx', import.meta.url), 'utf8');
const taskBook = await readFile(new URL('../../docs/产品设计与分阶段任务书.md', import.meta.url), 'utf8');

function assertT045RoadmapState(document) {
  for (const taskId of ['T00.1', 'T00.2', 'T00.3', 'T00.4', 'T00.5', 'T03.1', 'T03.2', 'T03.3', 'T03.4']) {
    const escapedTaskId = taskId.replace('.', '\\.');
    assert.match(document, new RegExp(`\\| ${escapedTaskId} \\| [^|]+ \\| \\*\\*已完成`));
  }

  // The roadmap advances with each completed task, so it is checked as a *rule*
  // rather than as a frozen sentence.  This guard used to demand the literal words
  // of one milestone - "下一任务为 **T05.1 类别策略与规则模块化**" - and went red the
  // moment T05.1 was delivered, staying red through T05.2-T06.4 because nobody runs
  // the demo suite while working on the engine.  What it was really guarding is that
  // the stage line and the table never disagree: the stage line names the last task
  // the table marks finished, and no task that has been delivered is advertised as
  // the next one.
  const completed = [...document.matchAll(/^\| (T\d\d\.\d) \| [^|]*\| \*\*已完成/gm)]
    .map((match) => match[1]);
  assert.ok(completed.length >= 9, `任务书标为已完成的任务只有 ${completed.length} 个`);
  const stage = /^> 当前阶段：(.+)$/m.exec(document);
  assert.ok(stage, '任务书必须有一行「当前阶段」——它是唯一的主索引');
  assert.ok(stage[1].includes(completed.at(-1)),
    `当前阶段没有点名最后一项已完成的任务 ${completed.at(-1)}`);
  // The rule applies to the standing lines of the roadmap - the `>` callouts - and
  // not to the table: a delivered task's own row quotes, as history, what the next
  // task was when it was written, and that sentence is not a claim about today.
  for (const line of document.split(/\r?\n/).filter((text) => text.startsWith('>')))
    for (const delivered of line.matchAll(/下一(?:项|任务)为 (?:\*\*)?(T\d\d\.\d)/g))
      assert.equal(completed.includes(delivered[1]), false,
        `${delivered[1]} 已经完成，不能再宣告为下一任务`);
  assert.match(document, /\*\*P03 MarkItDown 普通文档通道（T03\.1-T03\.4）\*\*/);
  assert.match(document, /\| T04\.4 \| [^|]+ \| \*\*已完成（仅限合成材料与受控维护）/);
  assert.doesNotMatch(document, /\| T04\.4 \| [^|]+ \| \*\*实现完成，真实进程验收受阻/);
  assert.doesNotMatch(document, /T04\.4 验收结论确定前不进入 T04\.5/);
  assert.match(document, /自动模式在引擎可恢复失败或 MarkItDown 转交时最多切换一次/);
  assert.match(document, /永不启动第三次任务/);
  assert.match(document, /像素坐标与 PDF 四角坐标/);
  assert.match(document, /\| T04\.3 \| [^|]+ \| \*\*已完成（仅限合成扫描 PDF）/);
  assert.match(document, /\| T04\.1 \| [^|]+ \| \*\*已完成（仅限受控维护）/);
  assert.match(document, /`productionReady=false`/);
  assert.match(document, /\| T04\.2 \| [^|]+ \| \*\*已完成（仅限受控初始化）/);
  assert.match(document, /不接受案件或 PDF 输入/);
  // T04.5 is the last P04 task: its row must record the measured quality report, the
  // confidence that comes from the model's own log-probabilities, and the closed gate.
  assert.match(document, /\| T04\.5 \| [^|]+ \| \*\*已完成（仅限合成扫描 PDF 与受控维护）/);
  assert.match(document, /置信度取自模型自身对数概率/);
  assert.match(document, /正式案件门禁保持关闭/);
  assert.doesNotMatch(document, /P03 \/ T03\.1-T03\.2 已完成/);
  assert.doesNotMatch(document, /下一(?:项|任务)为 (?:\*\*)?(?:T03\.3|T04\.1|T04\.2|T04\.3|T04\.4|T04\.5)/);
  assert.doesNotMatch(document, /\| T04\.5 \| [^|]+ \| 空白率、乱码率、置信度和抽样对照进入质量报告/);
}

test('demo contains the four agreed workflow stages and parser choices', () => {
  for (const text of ['导入材料', '解析与识别', '律师复核', '发布给 Agent', 'MarkItDown', 'MinerU']) {
    assert.match(page, new RegExp(text));
  }
  assert.match(page, /数据均为虚构/);
});

test('Agent release gate excludes private artifacts', () => {
  for (const text of ['不含案件原件', '不含 OCR 原始输出', '不含身份映射表', '永不发布']) {
    assert.match(page, new RegExp(text));
  }
});

test('task book is numbered, testable, committed per task and never pushed without consent', () => {
  for (const text of ['T00.1', 'T02.3', 'T04.4', 'T07.3', 'T09.4', '每个任务必须单独创建 Git commit', '未经用户明确同意，不得配置远程仓库或执行 push']) {
    assert.match(taskBook, new RegExp(text));
  }
});

test('task book records the completed P01 engineering foundation', () => {
  assert.match(taskBook, /\| T01\.1 \| 工程骨架 \| \*\*已完成/);
  assert.match(taskBook, /\| T01\.2 \| 安全窗口配置 \| \*\*已完成/);
  assert.match(taskBook, /\| T01\.3 \| IPC 契约 \| \*\*已完成/);
  assert.match(taskBook, /\| T01\.4 \| 应用外壳 \| \*\*已完成/);
});

test('task book records synthetic T04.5 completion and advances to T05.1', () => {
  assertT045RoadmapState(taskBook);
});

test('task book roadmap contract rejects stale P03 status and premature P04 completion', () => {
  for (const stale of ['T03.3 Office/TXT 转换', 'T04.1 版本与模型管理', 'T04.2 MinerU 适配器', 'T04.3 扫描 PDF OCR', 'T04.4 自动路由与回退', 'T04.5 OCR 质量指标']) {
    assert.throws(() => assertT045RoadmapState(`${taskBook}\n> 下一任务为 **${stale}**。`));
  }
  assert.throws(() => assertT045RoadmapState(taskBook.replaceAll('`productionReady=false`', '`productionReady=true`')));
  assert.throws(() => assertT045RoadmapState(taskBook.replace(
    '| T04.5 |',
    '| T04.5 | 未实施 | **已完成：** 尚未实施 |',
  )));
});

test('WebMCP stage tool validates input and supports all four stages', () => {
  assert.match(page, /show_demo_stage/);
  assert.match(page, /enum: \[1, 2, 3, 4\]/);
  assert.match(page, /stage 必须是 1、2、3 或 4/);
});

test('review UI exposes category choice, manual selection, scope and undo controls', () => {
  for (const text of ['选择脱敏类型', '在正文中框选', '当前位置及后文', '仅本处', '全部材料', '预计影响', '撤销人工规则']) {
    assert.match(page, new RegExp(text));
  }
  assert.match(page, /<article/);
  assert.match(page, /aria-label="可框选的完整原文"/);
  assert.match(page, /manualRules/);
  assert.match(page, /<ReviewStage[\s\S]*manualRules=\{manualRules\}/);
  assert.match(page, /<PublishStage[\s\S]*manualRuleCount=\{manualRules\.length\}/);
  assert.match(page, /与已有规则部分重叠/);
});

test('task book includes configurable categories and forward manual redaction', () => {
  for (const text of ['律师自由选择脱敏类别', '当前位置及后文', '人工选词规则', '影响次数']) {
    assert.match(taskBook, new RegExp(text));
  }
});
