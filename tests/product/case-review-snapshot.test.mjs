// 一致快照的验收台：`review.snapshot` 的**读**与并发下的**不混合**。
//
// 这个台子对**真控制器**与**真锁**判三件事：
//   1. 快照的两个读数来自同一时刻——`decision.entries` 与 `listing.rows` 逐行对得上；
//   2. 读取期间有人写入（追加决定、重新分组）时，快照只能是**完整旧状态**或**完整新状态**，
//      不能一半旧一半新；
//   3. 取消、异常与切换案件**不留锁**：之后一次正常写入必须仍然成功。
//
// 它不用真引擎：`review.snapshot` 是纯 Main 侧读取，夹具自己把解析回执提交好，
// 所以这里判的是**锁与快照**，不是引擎。

import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { sensitiveCategoryCatalog } from '../../desktop/shared/sensitive-contract.ts';
import { call, makeReviewCase, makeReviewController, refusal } from './fixtures/review-channel-case.mjs';

const prepared = async (label) => {
  const info = await makeReviewCase(label);
  const controller = await makeReviewController(info);
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  return { info, controller, view: listed.result };
};

/** 快照自证一致：两个读数逐行对得上。这也是"同一时刻"在读数上的样子。 */
const assertAgrees = (snapshot, where) => {
  const entryOf = new Map(snapshot.decision.entries.map((entry) => [entry.rowId, entry]));
  assert.equal(entryOf.size, snapshot.listing.rows.length, `${where}: row counts differ`);
  for (const row of snapshot.listing.rows) {
    const entry = entryOf.get(row.rowId);
    assert.ok(entry, `${where}: ${row.rowId} is in the listing but not in the decision state`);
    assert.equal(entry.entityId, row.entityId, `${where}: ${row.rowId} disagrees about its entity`);
    assert.equal(entry.risk, row.risk, `${where}: ${row.rowId} disagrees about its risk`);
  }
};

test('the snapshot answers with both readings from one moment', async () => {
  const { info, controller } = await prepared('快照一致');
  const snapshot = await call(info, controller, 'review.snapshot');
  assert.equal(snapshot.ok, true, JSON.stringify(snapshot));
  assertAgrees(snapshot.result, 'plain');
  // 对照：`decisions.state` 现在走**同一个核心**，所以中间没人写入时两者必须逐字相同；
  // 若哪天有人把它们重新分开读，这一条会立刻红。
  const state = await call(info, controller, 'decisions.state');
  assert.equal(state.ok, true);
  assert.deepEqual(state.result, snapshot.result.decision,
    'the two actions no longer share one read core');
});

test('a snapshot is wholly old or wholly new, and a contended read is refused by name', async () => {
  const { info, controller, view } = await prepared('快照并发');
  const rowId = view.rows[0].rowId;
  const rowsBefore = view.rows.length;
  const writeOnce = async () => {
    const state = await call(info, controller, 'decisions.state');
    assert.equal(state.ok, true);
    const written = await call(info, controller, 'review.decide', {
      clientToken: randomUUID(), kind: 'keep', rowId, actor: '刘律师',
      expectedDecisionDigest: decisionTrailDigest(state.result) });
    assert.equal(written.ok, true, JSON.stringify(written));
    // 返回的是**写入之后**的条数：读一次，不靠猜。
    const after = await call(info, controller, 'decisions.state');
    assert.equal(after.ok, true);
    return after.result.records.length;
  };

  // ---- (a) 确定性两侧：写入之前读到的只能是"完整旧"，之后只能是"完整新" ----
  const stateBefore = await call(info, controller, 'decisions.state');
  assert.equal(stateBefore.ok, true);
  const beforeCount = stateBefore.result.records.length;
  const old = await call(info, controller, 'review.snapshot');
  assert.equal(old.ok, true);
  assertAgrees(old.result, 'before the write');
  assert.equal(old.result.decision.records.length, beforeCount, 'a read before the write saw a newer trail');

  const afterCount = await writeOnce();
  const fresh = await call(info, controller, 'review.snapshot');
  assert.equal(fresh.ok, true);
  assertAgrees(fresh.result, 'after the write');
  assert.equal(fresh.result.decision.records.length, afterCount, 'a read after the write saw the older trail');
  assert.equal(afterCount, beforeCount + 1, 'the write did not advance the trail, so the two sides are identical');

  // ---- (b) 真并发：两个请求都要案件锁，拿不到的那个得到具名拒绝 ----
  // **本产品的互斥是快速拒绝，不是排队**（`withCaseLock` 把 `PATH_BUSY` 翻成 `BUSY`）。
  // 所以这里的判据是：快照要么**成功且完整**，要么**具名被拒且不带结果**——绝不允许半个。
  const seen = new Set();
  let succeeded = 0;
  for (let round = 0; round < 8; round += 1) {
    const state = await call(info, controller, 'decisions.state');
    assert.equal(state.ok, true);
    const expected = state.result.records.length;
    const [snapshot, written] = await Promise.all([
      call(info, controller, 'review.snapshot'),
      call(info, controller, 'review.decide', {
        clientToken: randomUUID(), kind: 'keep', rowId, actor: '刘律师',
        expectedDecisionDigest: decisionTrailDigest(state.result) }),
    ]);
    assert.ok(snapshot.ok || written.ok, `round ${round}: both sides failed`);
    if (written.ok) assert.ok(expected >= 0);
    if (snapshot.ok) {
      succeeded += 1;
      assertAgrees(snapshot.result, `round ${round}`);
      const held = snapshot.result.decision.records.length;
      assert.ok(held === expected || held === expected + 1,
        `round ${round}: the snapshot holds ${held} records, expected ${expected} or ${expected + 1}`);
      assert.equal(snapshot.result.decision.entries.length, rowsBefore, `round ${round}: row set moved`);
    } else {
      const code = refusal(snapshot);
      assert.ok(code, `round ${round}: a refused snapshot must be named, saw ${JSON.stringify(snapshot)}`);
      seen.add(code);
      assert.equal('result' in snapshot, false, `round ${round}: a refusal carried a result`);
    }
  }
  // 实测：并发时读到的拒绝是 `BUSY`（写入先拿到锁）。记下来，而不是断言它必然发生。
  if (succeeded === 0) assert.deepEqual([...seen], ['BUSY'],
    `no snapshot succeeded and the refusals were ${[...seen].join() || 'none'}`);
});

test('a refused or abandoned read leaves no lock behind', async () => {
  const { info, controller, view } = await prepared('快照不留锁');
  const rowId = view.rows[0].rowId;
  const latest = async () => {
    const state = await call(info, controller, 'decisions.state');
    assert.equal(state.ok, true);
    return decisionTrailDigest(state.result);
  };

  // ① 畸形请求：被信封拒（连处理器都没进），之后写入必须照常。
  const malformed = await call(info, controller, 'review.snapshot', { selector: 'nope' });
  assert.equal(malformed.ok, false);
  const afterMalformed = await call(info, controller, 'review.decide', {
    clientToken: randomUUID(), kind: 'keep', rowId, actor: '刘律师',
    expectedDecisionDigest: await latest() });
  assert.equal(afterMalformed.ok, true, 'a refused read held the case lock');

  // ② 被命名拒绝的读取（轨迹损坏）：之后写入仍然要能拿到锁，且**仍然按具名理由拒**。
  const { writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const header = join(info.caseRoot, '04_审计与恢复', 'decision-v2-header.json');
  const seal = await import('node:fs/promises').then(async (fs) => await fs.readFile(header, 'utf8'));
  await writeFile(header, '{"not":"a seal"}\n');
  assert.equal(refusal(await call(info, controller, 'review.snapshot')), 'SENSITIVE_DECISION_JOURNAL_TAMPERED');
  await writeFile(header, seal);
  const afterDamage = await call(info, controller, 'review.snapshot');
  assert.equal(afterDamage.ok, true, 'a damaged read left the case locked');
  const afterDamageWrite = await call(info, controller, 'review.decide', {
    clientToken: randomUUID(), kind: 'keep', rowId, actor: '刘律师',
    expectedDecisionDigest: await latest() });
  assert.equal(afterDamageWrite.ok, true, 'a named refusal held the case lock');
  await rm(join(info.caseRoot, '04_审计与恢复', '.write.lock'), { force: true });
});

test('a case switch between requests does not show the previous case', async () => {
  const first = await prepared('切换甲');
  const second = await prepared('切换乙');
  // 在甲上读一次，然后切到乙：乙的快照必须只描述乙。
  const onFirst = await call(first.info, first.controller, 'review.snapshot');
  assert.equal(onFirst.ok, true);
  const onSecond = await call(second.info, second.controller, 'review.snapshot');
  assert.equal(onSecond.ok, true);
  assertAgrees(onSecond.result, 'second case');
  // 两个案件的读数**不应逐字相同**（否则"只描述乙"这句话无法被证伪）。
  assert.notDeepEqual(onSecond.result, onFirst.result,
    'two different cases produced identical readings, so this test cannot tell them apart');
  // 切回去仍然能读（会话没被上一次读取卡住）。
  const back = await call(first.info, first.controller, 'review.snapshot');
  assert.equal(back.ok, true, 'the session was left blocked by the earlier read');
});

// ---- 读取先持锁：一个真读取持锁期间到达的真写入必须被拒绝，而不是排队 ---------------
//
// The seam only orders events.  The read, the lock and the write below are the production ones:
// `review.snapshot` takes the case lock and is paused inside it, a real `policy.set` is sent while
// it is held, and the state that write would have changed is read off the disk rather than through
// the channel - asking the channel would meet the same lock and prove nothing.

const withDeadline = (work, ms, label) => Promise.race([work,
  new Promise((_done, fail) => { setTimeout(() => fail(Error(`timed out: ${label}`)), ms); })]);

test('a read holds the case lock, and a write arriving meanwhile is refused without changing state', async (t) => {
  let heldResolve;
  const held = new Promise((done) => { heldResolve = done; });
  let releaseResolve;
  const release = new Promise((done) => { releaseResolve = done; });

  const info = await makeReviewCase('锁序案件');
  const controller = await makeReviewController(info, { faultInjection: {
    holdSnapshotInLock: async () => { heldResolve(); await release; } } });
  // Whatever happens - failure, timeout or a passing run - the read is let go, so a broken test
  // cannot leave a lock held for the next one.
  t.after(() => releaseResolve());

  const policyPath = join(info.caseRoot ?? info.base, '00_任务配置', 'policy.commit.json');
  const policyOnDisk = async () => { try { return await readFile(policyPath, 'utf8'); } catch { return '(absent)'; } };
  const before = await policyOnDisk();

  // The digest is read *before* anything takes the lock, and it has to be the real one: a made-up
  // digest would be refused after the release for a stale expectation - a refusal about the
  // request rather than about the lock - and the last check would then be reading the wrong thing.
  const current = await call(info, controller, 'policy.get');
  assert.equal(current.ok, true, JSON.stringify(current.error));
  const write = { clientToken: randomUUID(),
    expectedPolicyDigest: String(current.result?.policyDigest ?? ''),
    policy: { policyVersion: sensitiveCategoryCatalog.policyVersion,
      enabled: sensitiveCategoryCatalog.categories.map((entry) => entry.id) } };

  const reading = call(info, controller, 'review.snapshot');
  await withDeadline(held, 5_000, 'the snapshot never reached the lock');

  const blocked = await withDeadline(call(info, controller, 'policy.set', write), 10_000,
    'the write did not come back while the read held the lock');
  assert.equal(blocked.ok, false, JSON.stringify(blocked));
  assert.equal(blocked.error.code, 'BUSY',
    'a write while a read holds the lock must be refused by name, not queued');
  assert.equal(await policyOnDisk(), before, 'the refused write changed the case on disk');

  releaseResolve();
  const snapshot = await withDeadline(reading, 10_000, 'the released snapshot did not come back');
  assert.equal(snapshot.ok, true, JSON.stringify(snapshot.error));
  assertAgrees(snapshot.result, 'after the read was released');

  const accepted = await withDeadline(call(info, controller, 'policy.set', write), 10_000,
    'the write after the release did not come back');
  assert.equal(accepted.ok, true, `the write after the release was refused: ${JSON.stringify(accepted.error)}`);
  assert.notEqual(await policyOnDisk(), before, 'the accepted write did not reach the disk');
});
