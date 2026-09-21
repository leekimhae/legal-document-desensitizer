// 只读复核面板的验收台。
//
// 两件事分开：
//   * **真实异步读取流程**（`readReview`）被**真的驱动**一次，不是只测纯函数：
//     用**真控制器**产出的两个真回报作基线，再按反向用例逐条改动其中一个字段，
//     看流程与页面怎么答。基线取真货，是为了保证"改动后的回报仍然**能解析**"——
//     否则流程会因为形状不对而拒绝，测到的就不是这条用例。
//   * **页面写什么**按标记判：判的是律师看到的意思（受限说明、效力待校验、
//     筛查只是筛查、不一致只提重新读取、读失败画成具名拒绝、忙碌是行为、
//     以及这个页面**能调用什么**）。
//
// **跨回报比对只是局部筛查。** 它看得见的差异是行集合与逐行 `entityId`／`risk`；
// 它**看不见**成员变化而 `entityId` 不变、代称变化、决定变化。所以下面对这三类用例的
// 断言都是同一句话：**筛查说"没差异"，页面仍然只说这是局部筛查、证明不了同一版本。**
//
// 这个台子证明的是"面板写什么、流程怎么答"，**不是**"它在真实 Electron 窗口里长什么样"。

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import { call, makeReviewCase, makeReviewController } from './fixtures/review-channel-case.mjs';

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
  return { ...(await import(pathToFileURL(written).href)), compiled: code };
}

/** **真控制器**产出的两个真回报：不用手造收据，也不 mock 产品代码。 */
async function baseline() {
  const info = await makeReviewCase('面板验收案件');
  const controller = await makeReviewController(info);
  const decisions = await call(info, controller, 'decisions.state');
  const listing = await call(info, controller, 'review.list');
  assert.equal(decisions.ok, true, JSON.stringify(decisions));
  assert.equal(listing.ok, true, JSON.stringify(listing));
  assert.ok(decisions.result.entries.length >= 2, 'the case must have at least two rows to work with');
  return { decisions: decisions.result, listing: listing.result };
}

/** 按动作回放两个回报；`hook` 在每次调用后跑一次，用来在中途改变"当前案件"。 */
const driver = (decisions, listing, hook = null) => {
  let calls = 0;
  const request = async (input) => {
    calls += 1;
    const result = input.action === 'decisions.state' ? decisions : listing;
    if (hook) await hook(calls);
    return { protocolVersion: 1, requestId: input.requestId, ok: true, result };
  };
  return { request, calls: () => calls };
};

/** 基线的一个深拷贝，供逐条改动。 */
const clone = (value) => JSON.parse(JSON.stringify(value));
const markupOf = (ReviewView, props) => renderToStaticMarkup(createElement(ReviewView, props));

test('a plain read shows one source per table, and calls the other read what it is', async () => {
  const { readReview, ReviewView, SCREENING_AGREES, VIEW_ONLY_NOTICE, DECISION_COLUMN_LABEL } = await compile();
  const base = await baseline();
  const { request } = driver(base.decisions, base.listing);

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  assert.equal(read.kind, 'read', JSON.stringify(read));
  assert.equal(read.screening, SCREENING_AGREES);
  const markup = markupOf(ReviewView, { read, blocked: '' });

  // 表格来自**一个**来源：行数与决定状态的条目数一致，且逐行都在。
  assert.equal((markup.match(/data-row="/g) ?? []).length, base.decisions.entries.length,
    'the table has exactly the decision state\'s rows, and no blended extra');
  for (const entry of base.decisions.entries)
    assert.ok(markup.includes(`data-row="${entry.rowId}"`), `the table carries ${entry.rowId}`);
  // 另一条读数**单独列出**，并且那句筛查性质的话就在它旁边。
  assert.ok(markup.includes(`另一次独立读取报告 ${base.listing.stats.rowCount} 处发现`));
  assert.ok(markup.includes(SCREENING_AGREES));
  assert.match(markup, /这只是局部筛查/);
  assert.match(markup, /证明不了两次读取来自同一版本/);
  // 受限说明与题头照旧。
  assert.ok(markup.includes(VIEW_ONLY_NOTICE));
  assert.ok(markup.includes(DECISION_COLUMN_LABEL));
});

test('the screening is blind to membership, substitution and decision changes, and says so', async () => {
  const { readReview, ReviewView, SCREENING_AGREES } = await compile();
  const base = await baseline();

  // 三类改动，**都保留** rowId／entityId／risk ⇒ 筛查一律说"没差异"。
  // 每类都先断言"这个案件能表达这种改动"：改坏形状会让流程因解析失败而拒绝，
  // 那样测到的就不是这条用例（受约束的两条：`token` 只由 confirm／edit 携带；
  // 行的 `entityId` 与 `suggestedToken` 必须同为空或同非空）。
  const changes = {
    '成员变化而 entityId 不变': (copy) => {
      const [left, right] = copy.listing.rows;
      assert.notEqual(left.suggestedToken, null, 'this case must have a placed row to move');
      assert.notEqual(right.suggestedToken, null, 'and a second one');
      // 两行现在同属一个实体，而逐行读数里**没有"成员集合"这一栏**：筛查看不见这个变化。
      right.entityId = left.entityId;
      copy.decisions.entries[1].entityId = copy.decisions.entries[0].entityId;
      return copy;
    },
    '代称变化': (copy) => {
      const row = copy.listing.rows.find((each) => each.suggestedToken !== null);
      assert.ok(row, 'this case must have a tokenised row to re-token');
      row.suggestedToken = row.suggestedToken === '【姓名9】' ? '【姓名8】' : '【姓名9】';
      return copy;
    },
    '决定变化': (copy) => {
      const entry = copy.decisions.entries.find((each) => each.state === 'undecided' && each.placed);
      assert.ok(entry, 'this case must have a placed undecided row to decide');
      entry.state = 'keep';
      entry.token = null;
      // 结算的行必须同时具名"哪一条记录、谁、什么时候"（形状恒等式，不是我这个用例的选择）。
      entry.seq = 1;
      entry.actor = '刘律师';
      entry.at = '2026-09-21T00:00:00.000Z';
      // 决定换了，计数就得跟着换；未决归零时"可进入发布"也必须跟着翻，否则形状本身不成立
      //（那时测到的就不是这条用例，而是流程对坏形状的拒绝）。
      copy.decisions.stats.undecidedCount -= 1;
      copy.decisions.stats.keptCount += 1;
      copy.decisions.stats.settledCount += 1;
      if (copy.decisions.stats.undecidedCount === 0) copy.decisions.stats.readyToPublish = true;
      return copy;
    },
  };

  for (const [label, mutate] of Object.entries(changes)) {
    const copy = mutate({ decisions: clone(base.decisions), listing: clone(base.listing) });
    const { request } = driver(copy.decisions, copy.listing);
    const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
    // 三类改动**都不能**被筛查看见——这就是"它只是局部筛查"的证据。
    assert.equal(read.kind, 'read', `${label}: ${JSON.stringify(read)}`);
    assert.equal(read.screening, SCREENING_AGREES,
      `${label}: the screening is supposed to be blind to this change`);
    const markup = markupOf(ReviewView, { read, blocked: '' });
    // 而页面**不**因此宣称已核实一致，仍然只说这是局部筛查。
    assert.match(markup, /这只是局部筛查/, `${label}: the page must not claim more`);
    assert.equal(markup.includes('已核实一致'), false, `${label}: no such claim may appear`);
    assert.equal(markup.includes('同一快照'), false, `${label}: and no snapshot claim either`);
  }
});

test('a difference the screening can see stops the table', async () => {
  const { readReview, ReviewView, SCREENING_DIFFERS } = await compile();
  const base = await baseline();
  const copy = { decisions: clone(base.decisions), listing: clone(base.listing) };
  copy.listing.rows[0].entityId = 'name-99';
  const { request } = driver(copy.decisions, copy.listing);

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  assert.equal(read.kind, 'read');
  assert.equal(read.screening, SCREENING_DIFFERS);
  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.match(markup, /需要重新读取/);
  assert.equal(markup.includes('<table'), false, 'no table from two answers that disagree');
  assert.equal(markup.includes('仍未决'), false, 'and no counts');
});

test('a case switch between the two reads leaves nothing to show', async () => {
  const { readReview, ReviewView } = await compile();
  const base = await baseline();
  let live = true;
  // 第一次回报之后切案件：`isCurrent` 开始为假。
  const { request } = driver(base.decisions, base.listing, async (call) => { if (call === 1) live = false; });

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => live });
  assert.deepEqual(read, { kind: 'abandoned' });
  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.equal(markup.includes('<table'), false, 'nothing is shown from a read that crossed a switch');
  assert.equal(markup.includes('已确认'), false, 'and no half result either');
  assert.match(markup, /本页暂停读取/);
});

test('a refusal on the second read is the refusal, not a partial table', async () => {
  const { readReview, ReviewView } = await compile();
  const base = await baseline();
  const request = async (input) => (input.action === 'decisions.state'
    ? { protocolVersion: 1, requestId: input.requestId, ok: true, result: base.decisions }
    : { protocolVersion: 1, requestId: input.requestId, ok: false,
      error: { code: 'SENSITIVE_REVIEW_FILTER_INVALID', message: '复核清单不可读' } });

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  assert.equal(read.kind, 'refused');
  assert.match(read.message, /SENSITIVE_REVIEW_FILTER_INVALID/, 'the named refusal is carried through');
  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.match(markup, /这一步读不出结果/);
  assert.equal(markup.includes('<table'), false);
});

test('being busy blocks the read, and that is a behaviour rather than an attribute', async () => {
  const { reviewReadGate, READ_BLOCKED_BY_BUSY, READ_BLOCKED_NO_CASE, ReviewView } = await compile();
  const open = { workspace: { workspaceId: 'case-a' }, disabled: false };
  assert.deepEqual(reviewReadGate(open), { read: true, reason: '' });
  assert.deepEqual(reviewReadGate({ ...open, disabled: true }), { read: false, reason: READ_BLOCKED_BY_BUSY });
  assert.deepEqual(reviewReadGate({ workspace: null, disabled: false }), { read: false, reason: READ_BLOCKED_NO_CASE });
  assert.notEqual(READ_BLOCKED_BY_BUSY, READ_BLOCKED_NO_CASE);

  const paused = markupOf(ReviewView, { read: null, blocked: READ_BLOCKED_BY_BUSY });
  assert.match(paused, /本页暂停读取/);
  assert.equal(paused.includes('<table'), false);
});

test('the page carries no go-ahead and can call nothing that writes', async () => {
  const { readReview, ReviewView, compiled } = await compile();
  const base = await baseline();
  const { request } = driver(base.decisions, base.listing);
  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  const markup = markupOf(ReviewView, { read, blocked: '' });

  for (const permissive of ['可以发布', '具备发布条件', '具备进入发布的条件', '允许发布', '进入发布'])
    assert.equal(markup.includes(permissive), false, `a view-only page must not say ${permissive}`);
  for (const claim of ['当下生效', '在效决定', '仍然有效'])
    assert.equal(markup.includes(claim), false, `the page must not claim ${claim}`);

  // 边界：能调用什么，而不是"有没有哪个标签"。
  for (const action of ['decisions.state', 'review.list'])
    assert.ok(compiled.includes(action), `the panel reads ${action}`);
  for (const action of ['review.decide', 'batch.apply', 'resolve.decide', 'vault.seal'])
    assert.equal(compiled.includes(action), false, `the panel must not be able to call ${action}`);
});
