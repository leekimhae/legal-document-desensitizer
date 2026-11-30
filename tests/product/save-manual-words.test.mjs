import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { caseFailure } from '../../desktop/shared/case-contract.ts';
import { saveManualWords } from '../../desktop/renderer/src/save-manual-words.ts';

// The prefix simulates a missing separator in OCR, leaving the ID for manual supplementation.
const material = { documentId: 'synthetic', text: '石桥和白蜡，石桥。另附A44030020000101999X。' };
const item = (text, categoryId = 'name') => {
  const start = material.text.indexOf(text);
  return { text, categoryId, anchor: { documentId: material.documentId, start, end: start + text.length, text } };
};
const first = item('石桥'), second = item('白蜡', 'organization'), third = item('44030020000101999X', 'id_card');
const field = ({ anchor, categoryId }, token) => ({ documentId: anchor.documentId, start: anchor.start, end: anchor.end,
  categoryId, scope: 'every-unmarked', token });

// Ask the rule engine for valid, successive receipts. Only the IPC delivery
// (including lost replies) is controlled by these tests.
function receipts(items, token = null, source = material) {
  const steps = items.flatMap(entry => {
    const request = field(entry, token);
    return [{ op: 'plan', request }, { op: 'add', request }, { op: 'draft' }];
  });
  const run = spawnSync('.runtime/python/python.exe', ['-B', 'tools/review/manual_harness.py', 'plans'], {
    input: JSON.stringify({ requests: [{ id: 'words', materials: [source], steps }] }), encoding: 'utf8', windowsHide: true,
  });
  assert.equal(run.status, 0, run.stderr);
  const results = JSON.parse(run.stdout).results[0].results;
  assert.deepEqual(results.filter(answer => answer.error).map(({ op, error }) => ({ op, error })), []);
  return items.map((_, i) => ({ plan: results[i * 3].plan, draft: results[i * 3 + 2].draft }));
}
const ok = (req, result) => ({ protocolVersion: 1, requestId: req.requestId, ok: true, result });
const io = (send, source = material) => ({ workspaceId: 'case-test', actor: '律师', send, isCurrent: () => true,
  documents: [{ documentId: source.documentId, source: [{ text: source.text }], items: [] }] });

test('plans and commits all three categories in order, retaining misses and conflicts in the final count', async () => {
  const entries = [first, second, third];
  const plans = receipts(entries);
  const calls = [];
  const result = await saveManualWords([first, { text: '未出现', categoryId: 'address' }, item('和'), second, third],
    '【禁用9】', io(async req => {
      calls.push(req);
      assert.equal(req.token, null);
      if (req.start === 2 && req.end === 3) return caseFailure(req.requestId, 'SENSITIVE_MANUAL_RULE_OVERLAP');
      const index = entries.findIndex(entry => entry.anchor.start === req.start);
      const receipt = plans[index];
      assert.equal(req.categoryId, entries[index].categoryId);
      if (req.action === 'manual.plan') return ok(req, receipt.plan);
      assert.equal(req.scopeDigest, receipt.plan.planDigest);
      return ok(req, receipt.draft);
    }));
  assert.deepEqual(calls.map(r => r.action), ['manual.plan', 'manual.apply', 'manual.plan', 'manual.plan', 'manual.apply', 'manual.plan', 'manual.apply']);
  assert.equal(new Set(calls.filter(r => r.action === 'manual.apply').map(r => r.clientToken)).size, 3);
  assert.deepEqual(plans.map(r => r.plan.token.effective), ['【姓名1】', '【企业1】', '【身份证1】']);
  assert.deepEqual(result.firstAdded, first.anchor);
  assert.deepEqual(result.draft, plans[2].draft);
  assert.match(result.message, /已批量添加 3 项，共命中 4 处/);
  assert.match(result.message, /未出现.*全文未命中/);
  assert.match(result.message, /和.*规则/);
});

test('a later typed word moves past earlier saved hits while an explicit selection stays at its position', async () => {
  const source = { documentId: 'synthetic', text: '😀星河商号，星河。' };
  const anchored = (text, categoryId, start) => ({ text, categoryId,
    anchor: { documentId: source.documentId, text, start, end: start + text.length } });
  const org = anchored('星河商号', 'organization', 1), person = anchored('星河', 'name', 6);
  const [a, b] = receipts([org, person], null, source);
  const plans = [];
  const context = io(async req => {
    const receipt = req.categoryId === 'organization' ? a : b;
    if (req.action === 'manual.apply') return ok(req, receipt.draft);
    plans.push(req.start);
    return ok(req, receipt.plan);
  }, source);
  const result = await saveManualWords([org, { text: '星河', categoryId: 'name' }], null, context);
  assert.deepEqual(plans, [1, 6]);
  assert.match(result.message, /已批量添加 2 项，共命中 2 处/);
  plans.length = 0;
  const fixed = await saveManualWords([org, anchored('星河', 'name', 1)], null, context);
  assert.deepEqual(plans, [1]);
  assert.match(fixed.message, /已批量添加 1 项，共命中 1 处.*星河.*重叠/);
});

test('a lost manual.apply reply is replayed with the exact same write identity', async () => {
  const custom = '【自填7】';
  const [a] = receipts([first], custom), writes = [];
  const result = await saveManualWords([first], custom, io(async req => {
    assert.equal(req.token, custom);
    if (req.action === 'manual.plan') return ok(req, a.plan);
    writes.push(req);
    if (writes.length === 1) throw Error('lost reply');
    return ok(req, a.draft);
  }));
  assert.equal(writes.length, 2);
  assert.notEqual(writes[0].requestId, writes[1].requestId);
  assert.deepEqual(writes[0], { ...writes[1], requestId: writes[0].requestId });
  assert.match(result.message, /已添加到脱敏，1 份材料共 2 处使用 【自填7】/);
});

test('an unresolved write is reported separately from skips and leaves later words unsubmitted', async () => {
  const [a] = receipts([first]);
  const result = await saveManualWords([first, second], null, io(async req => {
    assert.equal(req.start, first.anchor.start);
    if (req.action === 'manual.plan') return ok(req, a.plan);
    throw Error('lost reply');
  }));
  assert.equal(result.readBack, true);
  assert.equal(result.firstAdded, null);
  assert.match(result.message, /石桥.*保存结果待核实/);
  assert.match(result.message, /白蜡.*未提交/);
});

test('a changed selection or a switch to another case cannot create a manual rule', async () => {
  const [a] = receipts([first]);
  let plans = 0;
  const send = async req => {
    assert.equal(req.action, 'manual.plan');
    plans++;
    return ok(req, a.plan);
  };
  const stale = { ...first, anchor: { ...first.anchor, text: '不同' } };
  const result = await saveManualWords([stale], null, io(send));
  assert.match(result.message, /选区已变化/);
  assert.equal(result.firstAdded, null);
  await assert.rejects(saveManualWords([first], null, {
    ...io(send), isCurrent: () => plans < 2,
  }), /案件已切换/);
});
