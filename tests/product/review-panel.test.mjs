// 只读复核面板的验收台。
//
// 面板现在**只用一次读取**（`review.snapshot`：同一次取锁内取到决定状态与复核清单），
// 所以这里判两件事：
//   * **读取流程**被真的驱动（一次请求、切案件即丢弃、不成功即具名拒绝）；
//   * **页面写什么**：受限说明、栏头、无放行措辞、无开发诊断措辞、读失败画成具名拒绝、
//     忙碌是行为、以及这个页面**能调用什么**。
//
// "两次读取之间的不一致"不再在这里判：那件事已经由**一次读取**从根上取消，
// 剩下的并发问题（读取期间有人写入）在 `case-review-snapshot.test.mjs` 里对**真控制器**判。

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
    .replaceAll("'../../shared/workspace-contract.ts'", `'${url('desktop/shared/workspace-contract.ts')}'`)
    .replaceAll("'../../shared/sensitive-contract.ts'", `'${url('desktop/shared/sensitive-contract.ts')}'`);
  assert.equal(prepared.includes("from './"), false, '面板不得再引入本目录的其它模块');
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, 'ReviewPanel.mjs');
  await writeFile(written, code);
  return { ...(await import(pathToFileURL(written).href)), compiled: code };
}

/** **真控制器**产出的真快照：不手造收据，也不 mock 产品代码。 */
async function baseline() {
  const info = await makeReviewCase('面板验收案件');
  const controller = await makeReviewController(info);
  const answer = await call(info, controller, 'review.snapshot');
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.ok(answer.result.decision.entries.length >= 2, 'the case must have at least two rows');
  return answer.result;
}

/** 按动作回放一次应答，并数调用次数；`hook` 用来在回报之后改变"当前案件"。 */
const driver = (snapshot, hook = null) => {
  let calls = 0;
  const request = async (input) => {
    calls += 1;
    if (input.action !== 'review.snapshot') throw new Error(`the panel may only read the snapshot, saw ${input.action}`);
    if (hook) await hook(calls);
    return { protocolVersion: 1, requestId: input.requestId, ok: true, result: snapshot };
  };
  return { request, calls: () => calls };
};

const markupOf = (ReviewView, props) => renderToStaticMarkup(createElement(ReviewView, props));

test('one read, one table, and no second source to reconcile', async () => {
  const { readReview, ReviewView, VIEW_ONLY_NOTICE, DECISION_COLUMN_LABEL } = await compile();
  const snapshot = await baseline();
  const { request, calls } = driver(snapshot);

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  assert.equal(read.kind, 'read', JSON.stringify(read));
  assert.equal(calls(), 1, 'the page must take one reading, not two it then has to reconcile');
  assert.deepEqual(read.listing, snapshot.listing,
    'the action panel must receive the same full-case listing as the decision table');

  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.equal((markup.match(/data-row="/g) ?? []).length, snapshot.decision.entries.length,
    'the table is exactly the snapshot\'s rows');
  assert.ok(markup.includes(VIEW_ONLY_NOTICE));
  assert.ok(markup.includes(DECISION_COLUMN_LABEL));
  assert.match(markup, /是否仍然适用尚未校验/);
  // 页面上不留开发诊断字样。
  for (const diagnostic of ['局部筛查', '同一版本', '同一快照', '两次读取', 'INVALID_RESPONSE'])
    assert.equal(markup.includes(diagnostic), false, `a lawyer must not be shown "${diagnostic}"`);
});

test('the page carries no go-ahead, and no claim that a record is still in force', async () => {
  const { readReview, ReviewView } = await compile();
  const snapshot = await baseline();
  const { request } = driver(snapshot);
  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  const markup = markupOf(ReviewView, { read, blocked: '' });

  for (const permissive of ['可以发布', '具备发布条件', '具备进入发布的条件', '允许发布', '进入发布'])
    assert.equal(markup.includes(permissive), false, `a view-only page must not say ${permissive}`);
  for (const claim of ['当下生效', '在效决定', '仍然有效'])
    assert.equal(markup.includes(claim), false, `the page must not claim ${claim}`);
  // 逐行的状态本身照数据写出来（否则上面几条可能只是"页面什么都没说"）。
  assert.match(markup, /待复核/);
});

test('a case switch during the read leaves nothing to show', async () => {
  const { readReview, ReviewView } = await compile();
  const snapshot = await baseline();
  let live = true;
  const { request } = driver(snapshot, async () => { live = false; });

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => live });
  assert.deepEqual(read, { kind: 'abandoned' });
  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.equal(markup.includes('<table'), false, 'nothing is shown from a read that crossed a switch');
  assert.match(markup, /本页暂停读取/);
});

test('a refusal is the refusal, not an empty case', async () => {
  const { readReview, ReviewView } = await compile();
  const request = async (input) => ({ protocolVersion: 1, requestId: input.requestId, ok: false,
    error: { code: 'SENSITIVE_DECISION_JOURNAL_TAMPERED', message: '留痕读不出来' } });

  const read = await readReview({ request, workspaceId: 'case-a', isCurrent: () => true });
  assert.equal(read.kind, 'refused');
  assert.match(read.message, /SENSITIVE_DECISION_JOURNAL_TAMPERED/);
  const markup = markupOf(ReviewView, { read, blocked: '' });
  assert.match(markup, /这一步读不出结果/);
  assert.equal(markup.includes('<table'), false);
  assert.equal(markup.includes('仍未决'), false, 'no counts are invented for a failed read');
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

test('what the page can call is one read and nothing that writes', async () => {
  const { compiled } = await compile();
  assert.ok(compiled.includes('review.snapshot'), 'the panel reads the snapshot');
  for (const action of ['review.decide', 'batch.apply', 'resolve.decide', 'vault.seal', 'decisions.state', 'review.list'])
    assert.equal(compiled.includes(`'${action}'`), false, `the panel must not be able to call ${action}`);
});

// ---- retry behaviour, driven through the function the page calls -------------------------
//
// The marker checks above render statically, so they say nothing about the retry.  These drive
// `readReview` itself: the same function the panel calls, with the same request shape.

const busyAnswer = (requestId) => ({ protocolVersion: 1, requestId, ok: false,
  error: { code: 'BUSY', message: '\u5de5\u4f5c\u533a\u6b63\u5728\u5904\u7406\u53e6\u4e00\u9879\u64cd\u4f5c\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002' } });

test('a busy read is met again, and only busy is', async () => {
  const { readReview, REVIEW_BUSY_RETRIES, REVIEW_BUSY_RETRY_MS } = await compile();
  assert.ok(REVIEW_BUSY_RETRIES >= 1 && REVIEW_BUSY_RETRY_MS > 0, 'the bound and the interval must be real');
  const info = await makeReviewCase('\u5fd9\u788c\u91cd\u8bd5\u6848\u4ef6');
  const controller = await makeReviewController(info);
  const success = await call(info, controller, 'review.snapshot');

  const ids = []; let count = 0;
  const request = async (answer) => { count += 1; ids.push(answer.requestId);
    return count === 1 ? busyAnswer(answer.requestId) : success; };
  const read = await readReview({ request, workspaceId: 'window-review', isCurrent: () => true, retryMs: 1 });
  assert.equal(read.kind, 'read', 'the second attempt must be the one that is shown');
  assert.equal(count, 2, 'one busy answer costs exactly one extra read');
  assert.equal(new Set(ids).size, 2, 'each attempt carries its own request id');
  assert.equal(ids.every((id) => typeof id === 'string' && id.length >= 8), true);

  let calls = 0; const seen = [];
  const persistent = async (answer) => { calls += 1; seen.push(answer.action);
    return busyAnswer(answer.requestId); };
  const refused = await readReview({ request: persistent, workspaceId: 'window-review',
    isCurrent: () => true, retryMs: 1 });
  assert.equal(refused.kind, 'refused');
  assert.match(refused.message, /BUSY/u, 'a workspace that stays busy must still say so, not draw an empty case');
  assert.equal(calls, 1 + REVIEW_BUSY_RETRIES,
    'the bound counts extra attempts: one first attempt plus REVIEW_BUSY_RETRIES of them');
  assert.deepEqual([...new Set(seen)], ['review.snapshot'],
    'the boundary is about the action, not about how many times a read is sent');
});

test('a refusal that is not busy is returned as it came, without a second read', async () => {
  const { readReview } = await compile();
  let calls = 0;
  const request = async (input) => { calls += 1;
    return { protocolVersion: 1, requestId: input.requestId, ok: false,
      error: { code: 'INVALID_REQUEST', message: '\u8bf7\u6c42\u683c\u5f0f\u4e0d\u7b26\u5408\u7ea6\u5b9a\u3002' } }; };
  const read = await readReview({ request, workspaceId: 'window-review', isCurrent: () => true, retryMs: 1 });
  assert.equal(read.kind, 'refused');
  assert.equal(calls, 1, 'only a busy workspace is worth asking again');
});

test('a case switch stops the sequence, before the first attempt and between attempts', async () => {
  const { readReview } = await compile();
  let calls = 0;
  const request = async (input) => { calls += 1; return busyAnswer(input.requestId); };

  const beforeFirst = await readReview({ request, workspaceId: 'window-review',
    isCurrent: () => false, retryMs: 1 });
  assert.equal(beforeFirst.kind, 'abandoned', 'nothing is read for a case the reader has left');
  assert.equal(calls, 0, 'and no request is sent at all');

  calls = 0;
  let live = true;
  const flipped = async (input) => { calls += 1; live = false; return busyAnswer(input.requestId); };
  const duringWait = await readReview({ request: flipped, workspaceId: 'window-review',
    isCurrent: () => live, retryMs: 1 });
  assert.equal(calls, 1, 'once the case is left, no further attempt is made');
  assert.equal(duringWait.kind, 'abandoned', 'and the old case\u0027s answer is not handed back');
});

test('a switch during the wait is caught after the wait, before the next request', async () => {
  // The check before a wait cannot catch a case left *during* it, so this one flips the flag
  // while the loop is sleeping: the test would pass by accident if the loop only checked before
  // the wait, because its second request would already be on the wire.
  const { readReview } = await compile();
  let calls = 0;
  let live = true;
  const request = async (input) => { calls += 1; return busyAnswer(input.requestId); };
  setTimeout(() => { live = false; }, 5);
  const read = await readReview({ request, workspaceId: 'window-review',
    isCurrent: () => live, retryMs: 40 });
  assert.equal(calls, 1, 'after the wait, the flag is read again: no request follows a case the reader left');
  assert.equal(read.kind, 'abandoned', 'and nothing from that case is handed back');
});
