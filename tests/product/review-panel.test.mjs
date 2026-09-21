// 只读复核面板的**标记验收台**。
//
// 它判的是**律师看到的意思**，不是标签的有无：
//   * 页面上那句结论性说明是不是受限的那一句，且**不出现放行措辞**；
//   * 决定栏的题头是不是"效力待校验"，且**不出现"当下生效"**；
//   * 两次读取对不上时，页面是不是**只说要重新读取**、不给任何结论；
//   * "忙碌挡住读取"是不是**行为**（纯函数的门槛）而不是一个属性；
//   * 这个页面**能调用什么**——只有两个只读动作，写入动作的名字不在它能调用的集合里。
//     （这一条取代了第一版"没有 button/form 标签"的写法：标签的有无只是形状，
//      能调用什么才是边界，而且它有正对照。）
//
// 这个台子证明的是"面板写什么、能做什么"，**不是**"它在真实 Electron 窗口里长什么样"。
// 两者不能互相顶替：窗口读数在 `tools/acceptance/case-index.js` 那条路上，**另跑**。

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
  const module = await import(pathToFileURL(written).href);
  // 编译产物本身也留一份，供"能调用什么"那条断言直接在源码上核对。
  return { ...module, compiled: code };
}

/** 视图读什么就造什么：它不解析、不校验，所以这里是**给视图用的**最小数据，不是收据。 */
const view = (over = {}) => ({
  state: {
    stats: { rowCount: 2, recordCount: 1, undecidedCount: 1 },
    entries: [
      { rowId: 'd1:2', state: 'confirm', token: '【姓名1】', entityId: 'name-1', risk: 'review' },
      { rowId: 'd1:10', state: 'undecided', token: null, entityId: 'name-2', risk: 'review' },
    ],
  },
  rows: [
    { rowId: 'd1:2', categoryId: 'name', entityId: 'name-1', risk: 'review' },
    { rowId: 'd1:10', categoryId: 'name', entityId: 'name-2', risk: 'review' },
  ],
  error: '',
  blocked: '',
  ...over,
});

const markupOf = (ReviewView, props) => renderToStaticMarkup(createElement(ReviewView, props));

test('the page is a view-only report, and says no more than that', async () => {
  const { ReviewView, VIEW_ONLY_NOTICE } = await compile();
  const markup = markupOf(ReviewView, view());

  // 正的先来一条：这是一份"有内容"的标记，否则下面的"不出现"可能只是渲染了个空壳。
  assert.match(markup, /<table/, 'the loaded state renders the row table');
  assert.match(markup, /d1:2/, 'and it names the rows it read');

  assert.ok(markup.includes(VIEW_ONLY_NOTICE), 'the limited reading is printed verbatim');
  assert.match(markup, /复核有效性校验尚未完成/);
  assert.match(markup, /暂不能据此发布/);
  // 放行措辞一个都不许有——这是"页面说的意思"这条主张，不是标签有无。
  for (const permissive of ['可以发布', '具备发布条件', '具备进入发布的条件', '允许发布', '进入发布'])
    assert.equal(markup.includes(permissive), false, `a view-only page must not say ${permissive}`);
});

test('a recorded decision is not described as being in force', async () => {
  const { ReviewView, DECISION_COLUMN_LABEL } = await compile();
  const markup = markupOf(ReviewView, view());
  assert.equal(DECISION_COLUMN_LABEL, '当前记录的决定（效力待校验）');
  assert.ok(markup.includes(DECISION_COLUMN_LABEL), 'the column says what it is and what it is not');
  assert.match(markup, /是否仍然适用尚未校验/);
  for (const claim of ['当下生效', '在效决定', '仍然有效'])
    assert.equal(markup.includes(claim), false, `the page must not claim ${claim}`);
  // 对照：逐行的状态本身仍然照数据写出来，否则上面几条可能只是"页面什么都没说"。
  assert.match(markup, /data-row="d1:2" data-state="confirm"/);
  assert.match(markup, /已确认/);
  assert.match(markup, /待复核/);
  assert.match(markup, /【姓名1】/);
});

test('two reads that disagree produce a re-read, not a blended conclusion', async () => {
  const { ReviewView, consistencyProblem } = await compile();
  const base = view();

  // 一致：没有话说——这是正对照，否则"不一致就报"可能是永远报。
  assert.equal(consistencyProblem(base.state, base.rows), null);
  const ok = markupOf(ReviewView, base);
  assert.match(ok, /<table/);

  // 实体归属对不上（重新分组之后最可能出现的形态）：只说要重新读取。
  const regrouped = view({ rows: [
    { rowId: 'd1:2', categoryId: 'name', entityId: 'name-1', risk: 'review' },
    { rowId: 'd1:10', categoryId: 'name', entityId: 'name-1', risk: 'review' }] });
  assert.match(consistencyProblem(regrouped.state, regrouped.rows), /重新读取/);
  const mixed = markupOf(ReviewView, regrouped);
  assert.match(mixed, /需要重新读取/);
  assert.equal(mixed.includes('<table'), false, 'no table is drawn from two different versions');
  assert.equal(mixed.includes('共 '), false, 'and no counts are blended');
  assert.equal(mixed.includes('已确认'), false, 'and no per-row conclusion is shown');

  // 行对不上：同样只提重新读取。
  const shorter = view({ rows: [base.rows[0]] });
  assert.match(consistencyProblem(shorter.state, shorter.rows), /重新读取/);
  const renamed = view({ rows: [
    { rowId: 'd1:2', categoryId: 'name', entityId: 'name-1', risk: 'review' },
    { rowId: 'd1:99', categoryId: 'name', entityId: 'name-2', risk: 'review' }] });
  assert.match(consistencyProblem(renamed.state, renamed.rows), /重新读取/);

  // 风险标记对不上：也认作不同版本。
  const risky = view({ rows: [
    { rowId: 'd1:2', categoryId: 'name', entityId: 'name-1', risk: 'verified' },
    { rowId: 'd1:10', categoryId: 'name', entityId: 'name-2', risk: 'review' }] });
  assert.match(consistencyProblem(risky.state, risky.rows), /重新读取/);
});

test('being busy blocks the read, and that is a behaviour rather than an attribute', async () => {
  const { reviewReadGate, READ_BLOCKED_BY_BUSY, READ_BLOCKED_NO_CASE } = await compile();
  const open = { workspace: { workspaceId: 'case-a' }, disabled: false };

  assert.deepEqual(reviewReadGate(open), { read: true, reason: '' });
  // 别的步骤在跑 ⇒ 不读。
  assert.deepEqual(reviewReadGate({ ...open, disabled: true }), { read: false, reason: READ_BLOCKED_BY_BUSY });
  // 没有案件 ⇒ 不读，且理由与上一条**不同**（两种情形要律师做的事不同）。
  assert.deepEqual(reviewReadGate({ workspace: null, disabled: false }), { read: false, reason: READ_BLOCKED_NO_CASE });
  assert.notEqual(READ_BLOCKED_BY_BUSY, READ_BLOCKED_NO_CASE);

  // 挡下时页面上只有那句话，没有表格、也没有任何结论。
  const { ReviewView } = await compile();
  const paused = markupOf(ReviewView, view({ state: null, rows: null, blocked: READ_BLOCKED_BY_BUSY }));
  assert.match(paused, /本页暂停读取/);
  assert.ok(paused.includes(READ_BLOCKED_BY_BUSY));
  assert.equal(paused.includes('<table'), false);
  assert.equal(paused.includes('暂不能据此发布'), true, '被挡下时那句限制说明照旧在');
});

test('a read that failed is shown as a refusal, not as an empty case', async () => {
  const { ReviewView } = await compile();
  const refused = markupOf(ReviewView, view({ state: null, rows: null,
    error: '留痕读不出来（SENSITIVE_DECISION_JOURNAL_TAMPERED）' }));
  assert.match(refused, /SENSITIVE_DECISION_JOURNAL_TAMPERED/, 'the named refusal is printed');
  assert.match(refused, /这一步读不出结果/);
  // 关键：读不出来**不得**呈现成"还没有内容"——两者要律师做的事不同。
  assert.equal(refused.includes('<table'), false, 'no table is drawn for a failed read');
  assert.equal(refused.includes('仍未决'), false, 'and no undecided count is invented for it');
});

test('what the page can call is two reads and nothing that writes', async () => {
  const { compiled } = await compile();
  // 正对照：两个只读动作在被调用的集合里（否则下面的"不出现"可能只是这段代码没被编译进来）。
  for (const action of ['decisions.state', 'review.list'])
    assert.ok(compiled.includes(action), `the panel reads ${action}`);
  // 边界：写入动作的名字不在它能调用的集合里。
  for (const action of ['review.decide', 'batch.apply', 'resolve.decide', 'vault.seal'])
    assert.equal(compiled.includes(action), false, `the panel must not be able to call ${action}`);
  // 也没有任何提交/发布类动作的入口词。
  for (const verb of ['发布材料', '提交复核', '确认并提交', '批量应用'])
    assert.equal(compiled.includes(verb), false, `no affordance may read ${verb}`);
});
