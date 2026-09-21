// 只读复核面板的**标记验收台**。
//
// 这个台子证明的是"面板放什么、写什么"，**不是**"它在真实 Electron 窗口里长什么样"。
// 两者不能互相顶替：真实窗口读数在 `tools/acceptance/run-case-window.mjs` 那条路上，
// **本轮没有跑**（要真窗口），所以本文件不声称任何窗口读数。它按应用的 JSX 变换编译
// `desktop/renderer/src/ReviewPanel.tsx`，再渲染**同一个** `ReviewView`，判的是它产出的标记。
//
// 容器与视图分开导出，正是为了让这件事做得成：视图是纯函数（数据进、标记出），
// 容器要等异步读回，静态渲染只会拿到加载态。
//
// 断言里最重要的一条是**面板里没有任何写入控件**：`review.decide`／`batch.apply` 的
// 入口不在这里，因为重新分组的绑定规则（WB-01 §4.9.9）尚未实施，把写入接成可用流程
// 等于把已知缺陷接成功能。这条约束要在标记上可判，而不是只在注释里写着。

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const root = resolve('.');
const OUT = join(root, 'artifacts', 'WB-03', 'panel');

/** 面板按应用编译它的方式编译：样式表不参与"标记"这项主张，共享契约指向真源。 */
async function compile() {
  const source = 'desktop/renderer/src/ReviewPanel.tsx';
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, source), 'utf8'))
    .replaceAll("'../../shared/case-contract.ts'", `'${url('desktop/shared/case-contract.ts')}'`)
    .replaceAll("'../../shared/decision-contract.ts'", `'${url('desktop/shared/decision-contract.ts')}'`)
    .replaceAll("'../../shared/review-contract.ts'", `'${url('desktop/shared/review-contract.ts')}'`)
    .replaceAll("'../../shared/workspace-contract.ts'", `'${url('desktop/shared/workspace-contract.ts')}'`);
  assert.equal(prepared.includes("from './"), false, '面板不得再引入本目录的其它模块');
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, 'ReviewPanel.mjs');
  await writeFile(written, code);
  return (await import(pathToFileURL(written).href)).ReviewView;
}

/** 视图读什么就造什么：它不解析、不校验，所以这里是**给视图用的**最小数据，
 *  不是收据。要验的是"数据进来之后标记怎么写"，不是"数据合不合契约"。 */
const view = (over = {}) => ({
  state: {
    stats: { rowCount: 2, recordCount: 1, undecidedCount: 1, readyToPublish: false },
    entries: [
      { rowId: 'd1:2', state: 'confirm', token: '【姓名1】' },
      { rowId: 'd1:10', state: 'undecided', token: null },
    ],
  },
  rows: [{ rowId: 'd1:2', categoryId: 'name' }, { rowId: 'd1:10', categoryId: 'name' }],
  error: '',
  // `notice` **故意不传**：理由是组件自己那句原文，测试要判的就是它。传一份自己的文案
  // 等于让判据去判测试给的字（第一版就是这样写的，跑出来才知道）。
  ...over,
});

const markupOf = (ReviewView, props) =>
  renderToStaticMarkup(createElement(ReviewView, props));

test('the review panel is read-only on the markup, not only in a comment', async () => {
  const ReviewView = await compile();
  const markup = markupOf(ReviewView, view());

  // 正的先来一条：这份标记是"有内容的那一份"，否则"没有写入控件"可能只是渲染了个空壳。
  assert.match(markup, /<table/, 'the loaded state renders the row table');
  assert.match(markup, /d1:2/, 'and it names the rows it read');

  // 没有任何写入控件。写成"这几个标签一个都不许出现"，比"有没有某个按钮"更难绕过。
  for (const tag of ['<button', '<form', '<input', '<select', '<textarea'])
    assert.equal(markup.includes(tag), false, `a read-only panel must not carry ${tag}`);
  // 也不得出现写入动作的名字（数据属性、隐藏字段都不行）。
  for (const action of ['review.decide', 'batch.apply'])
    assert.equal(markup.includes(action), false, `the markup must not offer ${action}`);
});

test('the panel says why writing is unavailable, and says it where a reader sees it', async () => {
  const ReviewView = await compile();
  const markup = markupOf(ReviewView, view());
  // 取一句**区分性**的话，而不是"只读"两个字：后者在任何占位文案里都可能出现。
  assert.match(markup, /旧决定不得自动批准新结果/,
    'the notice carries the business rule that makes writing unavailable');
  assert.match(markup, /重新分组的绑定规则尚未实施/, 'and names what is not implemented');
});

test('the row states come from the data, row by row', async () => {
  const ReviewView = await compile();
  const markup = markupOf(ReviewView, view());
  assert.match(markup, /data-row="d1:2" data-state="confirm"/);
  assert.match(markup, /data-row="d1:10" data-state="undecided"/);
  assert.match(markup, /已确认/);
  assert.match(markup, /待复核/);
  assert.match(markup, /【姓名1】/, 'the token in force is printed');
  // 对照：把两行的状态对调，标记必须跟着变——否则上一组断言可能只是常量文案。
  const swapped = markupOf(ReviewView, { ...view(), state: {
    stats: { rowCount: 2, recordCount: 1, undecidedCount: 1, readyToPublish: false },
    entries: [{ rowId: 'd1:2', state: 'undecided', token: null },
      { rowId: 'd1:10', state: 'confirm', token: '【姓名1】' }] } });
  assert.match(swapped, /data-row="d1:2" data-state="undecided"/);
  assert.match(swapped, /data-row="d1:10" data-state="confirm"/);
});

test('publication readiness is derived, and both readings are reachable', async () => {
  const ReviewView = await compile();
  const blocked = markupOf(ReviewView, view());
  assert.match(blocked, /不能进入发布/);
  assert.equal(blocked.includes('具备进入发布的条件'), false);
  const ready = markupOf(ReviewView, { ...view(), state: {
    stats: { rowCount: 2, recordCount: 2, undecidedCount: 0, readyToPublish: true },
    entries: [{ rowId: 'd1:2', state: 'confirm', token: '【姓名1】' },
      { rowId: 'd1:10', state: 'keep', token: null }] } });
  assert.match(ready, /具备进入发布的条件/);
  assert.equal(ready.includes('不能进入发布'), false);
});

test('a read that failed is shown as a refusal, not as an empty case', async () => {
  const ReviewView = await compile();
  const refused = markupOf(ReviewView, view({ state: null, rows: null,
    error: '留痕读不出来（SENSITIVE_DECISION_JOURNAL_TAMPERED）' }));
  assert.match(refused, /SENSITIVE_DECISION_JOURNAL_TAMPERED/, 'the named refusal is printed');
  assert.match(refused, /这一步读不出结果/);
  // 关键：读不出来**不得**呈现成"还没有内容"——两者要律师做的事不同。
  assert.equal(refused.includes('<table'), false, 'no table is drawn for a failed read');
  assert.equal(refused.includes('仍未决'), false, 'and no undecided count is invented for it');
});
