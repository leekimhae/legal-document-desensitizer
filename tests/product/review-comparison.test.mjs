import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildSensitivePreview } from '../../desktop/shared/preview-contract.ts';
import { applyDecisionReceipt, buildComparison } from '../../desktop/renderer/src/review-comparison-model.ts';

// Three occurrences of the same name. Positions count the supplementary character as one.
function reviewCase() {
  const text = '🙂张三、张三、张三与甲方。';
  const rows = [1, 4, 7].map((start, index) => ({ documentId: 'd', rowId: `d#name:${index}`,
    mentionId: `name:${index}`, categoryId: 'person_name', entityId: 'p', risk: 'verified',
    start, end: start + 2, text: '张三', suggestedToken: '【人名1】' }));
  const entries = rows.map((row, index) => ({ ...row, placed: true,
    state: ['edit', 'keep', 'undecided'][index], token: index === 0 ? '【甲方8】' : null }));
  const preview = { documents: [{ documentId: 'd', source: { text,
    occurrences: rows.map(row => ({ ...row, token: row.suggestedToken })) }, agent: null },
    { documentId: 'e', source: { text: '第二份材料', occurrences: [] }, agent: null }] };
  const snapshot = { listing: { rows }, decision: { entries } };
  const manual = { documents: [{ documentId: 'd', text: '🙂张三、张三、张三与【企业2】。' },
    { documentId: 'e', text: '第二份材料' }],
    rules: [{ ruleId: 'rule-1', inForce: true, token: '【企业2】' }],
    hits: [{ ruleId: 'rule-1', documentId: 'd', start: 10, end: 12, text: '甲方' }] };
  return { preview, snapshot, manual };
}

test('用已写入的决定回执更新草稿，保留原材料、人工选词与清单；支持首次写入生成案件盐', () => {
  const displayed = reviewCase();
  const before = displayed.snapshot.decision;
  Object.assign(before, { saltFingerprint: 'before-first-write', records: [] });
  const pending = before.entries[2];
  const change = { rowId: pending.rowId, kind: 'edit', token: '【甲方9】', revokes: null };
  const decision = { ...before, saltFingerprint: 'persistent-salt',
    records: [{ ...change, seq: 1, actor: '律师', previousDigest: null, digest: 'one' }],
    entries: before.entries.map(entry => entry === pending ? { ...entry, state: 'edit', token: change.token } : entry) };
  const next = applyDecisionReceipt(displayed, decision, [change], '律师');
  assert.equal(next.snapshot.listing, displayed.snapshot.listing);
  assert.equal(next.snapshot.decision, decision);
  assert.equal(next.documents[0].draft.map(run => run.text).join(''), '🙂【甲方8】、张三、【甲方9】与【企业2】。');
  assert.deepEqual(next.documents.map(doc => doc.documentId), ['d', 'e']);
  assert.equal(before.entries[2].state, 'undecided');

  const keep = { rowId: pending.rowId, kind: 'keep', token: null, revokes: null };
  const kept = { ...decision, records: [...decision.records, { ...keep, seq: 2, actor: '律师', previousDigest: 'one', digest: 'two' }],
    entries: decision.entries.map(entry => entry.rowId === pending.rowId ? { ...entry, state: 'keep', token: null } : entry) };
  const screen = { ...displayed, snapshot: next.snapshot };
  assert.equal(applyDecisionReceipt(screen, kept, [keep], '律师').documents[0].items[2].state, 'keep');
  for (const mutate of [
    value => { value.records[0].digest = 'different-history'; },
    value => { value.records[1].previousDigest = 'wrong-parent'; },
    value => { value.records[1].actor = '另一位律师'; },
    value => { value.records[1].kind = 'confirm'; },
    value => { value.records.pop(); },
    value => { value.saltFingerprint = 'other-case'; },
    value => { value.entries[2].state = 'undecided'; },
    value => { value.entries[2].documentId = 'other-material'; },
  ]) {
    const bad = structuredClone(kept);
    mutate(bad);
    assert.equal(applyDecisionReceipt(screen, bad, [keep], '律师'), null, 'mismatch requires a full read');
  }
});

test('左右正文使用同一原文及码点坐标，保留、待定、修改代称与人工规则可区分', () => {
  const { preview, snapshot, manual } = reviewCase();
  const documents = buildComparison(preview, snapshot, manual);
  assert.equal(documents.length, 2);
  const [first, second] = documents;
  assert.equal(first.source.map(run => run.text).join(''), preview.documents[0].source.text);
  assert.equal(first.draft.map(run => run.text).join(''), '🙂【甲方8】、张三、【人名1】与【企业2】。');
  assert.equal(snapshot.decision.entries[2].state, 'undecided');
  assert.equal(snapshot.decision.entries[2].token, null);
  assert.equal(first.items.at(-1).ruleId, 'rule-1');
  assert.deepEqual(first.items.map(item => item.state), ['edit', 'keep', 'undecided', 'manual']);
  assert.deepEqual(first.source.filter(run => run.id).map(run => run.id), first.draft.filter(run => run.id).map(run => run.id));
  assert.equal(second.draft[0].text, '第二份材料');
  assert.ok(documents.every(doc => !doc.overlap));
});

test('待复核且尚无建议代称时，草稿仍保留原文', () => {
  const { preview, snapshot, manual } = reviewCase();
  Object.assign(preview.documents[0].source.occurrences[2], { token: null });
  Object.assign(snapshot.listing.rows[2], { suggestedToken: null });
  Object.assign(snapshot.decision.entries[2], { placed: false });
  const [doc] = buildComparison(preview, snapshot, manual);
  assert.equal(doc.draft.find(run => run.id === doc.items[2].id).text, '张三');
  assert.equal(doc.items[2].state, 'undecided');
});

test('人工保留的整词仍可点选，两栏均为原文，历史代称仅用于恢复', () => {
  const { preview, snapshot, manual } = reviewCase();
  manual.keptHits = manual.hits;
  manual.hits = [];
  manual.rules[0].inForce = false;
  manual.documents[0].text = preview.documents[0].source.text;
  const [doc] = buildComparison(preview, snapshot, manual);
  const kept = doc.items.at(-1);
  assert.equal(kept.ruleId, 'rule-1');
  assert.equal(kept.state, 'keep');
  assert.equal(kept.token, null);
  assert.equal(doc.draft.find(run => run.id === kept.id).text, '甲方');
});

test('发布引擎拒绝人工规则包含已识别项，保留可读原文并拦住脱敏稿和确认', () => {
  const { preview, snapshot, manual } = reviewCase();
  Object.assign(manual.hits[0], { start: 4, end: 12, text: '张三、张三与甲方' });
  manual.documents[0].text = '🙂张三、【企业2】。';
  const [doc] = buildComparison(preview, snapshot, manual);
  assert.equal(doc.source.map(run => run.text).join(''), preview.documents[0].source.text);
  assert.equal(doc.overlap, true);
  assert.deepEqual(doc.draft, []);
  assert.ok(doc.source.some(run => run.id === doc.items.find(item => item.state === 'keep').id));
});

test('确认采用当前建议，未归组项仍可保留或指定代称', () => {
  const { preview, snapshot, manual } = reviewCase();
  Object.assign(snapshot.decision.entries[0], { state: 'confirm', token: '【人名1】' });
  Object.assign(preview.documents[0].source.occurrences[2], { token: null, risk: 'pending-decision' });
  Object.assign(snapshot.listing.rows[2], { suggestedToken: null, entityId: null, risk: 'pending-decision' });
  Object.assign(snapshot.decision.entries[2], { state: 'edit', token: '【甲方9】', entityId: null, placed: false, risk: 'pending-decision' });
  const [doc] = buildComparison(preview, snapshot, manual);
  assert.equal(doc.draft.map(run => run.text).join(''), '🙂【人名1】、张三、【甲方9】与【企业2】。');
});

test('跨读取的数据不一致、手工替换部分重叠或材料缺页时拒绝拼接', () => {
  for (const tamper of [
    value => { value.snapshot.listing.rows[2].start = 1; },
    value => { value.snapshot.decision.entries.pop(); },
    value => { value.snapshot.decision.entries[0].entityId = 'other'; },
    value => { value.manual.hits[0].text = '乙方'; },
    value => { value.manual.documents[0].text += '旧'; },
    value => { value.manual.documents.pop(); },
    value => { value.manual.rules[0].inForce = false; },
    value => { Object.assign(value.manual.hits[0], { start: 8, end: 12, text: '三与甲方' });
      value.manual.documents[0].text = '🙂张三、张三、张【企业2】。'; },
  ]) {
    const value = reviewCase();
    tamper(value);
    const documents = buildComparison(value.preview, value.snapshot, value.manual);
    assert.ok(documents === null || documents.some(doc => doc.overlap));
  }
});

test('复核草稿与真实发布引擎在修改代称、保留和人工规则上逐字相同，拒绝同一组重叠位置', () => {
  const script = `
import json, sys
sys.path[:0] = ['python-core/tests', 'python-core']
from test_publish_final_text import case, with_rule, derive_final_text, review, safe_markdown
cases = []
for phrase in ['到庭', '李四']:
    materials, receipt, decision, _ = case(edit_identity=True)
    draft = with_rule(materials, receipt, phrase)
    documents = [{'documentId': m['documentId'], 'text': m['text']} for m in materials]
    try:
        result = derive_final_text(materials, receipt, decision, draft)[0]['markdown']
    except safe_markdown.PublishError as exc:
        result = exc.code
    cases.append([documents, receipt, {'decision': decision, 'listing': review.findings_list(receipt)}, draft, result])
print(json.dumps(cases))`;
  const cases = JSON.parse(execFileSync(resolve('.runtime/python/python.exe'), ['-B', '-c', script], { encoding: 'utf8' }));
  const projections = cases.map(([docs, receipt, snapshot, manual, result]) => {
    const preview = buildSensitivePreview(docs, receipt);
    return { doc: buildComparison(preview, snapshot, manual)[0], result };
  });
  const [valid, overlap] = projections;
  assert.equal(valid.doc.overlap, false);
  assert.equal(valid.doc.draft.map(run => run.text).join(''), valid.result);
  assert.equal(overlap.result, 'SENSITIVE_PUBLISH_REMOVALS_OVERLAP');
  assert.equal(overlap.doc.overlap, true);
  assert.deepEqual(overlap.doc.draft, []);
});
