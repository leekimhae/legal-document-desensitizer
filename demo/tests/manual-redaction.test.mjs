import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyManualRules,
  buildManualRule,
  hasPartialRuleOverlap,
  redactionCategories,
  suggestReplacement,
} from '../app/manual-redaction.ts';

test('lawyer can freely enable the core redaction categories', () => {
  const categoryIds = redactionCategories.map((category) => category.id);
  assert.deepEqual(categoryIds.slice(0, 4), ['person', 'idNumber', 'address', 'phone']);
  assert.ok(redactionCategories.every((category) => typeof category.defaultEnabled === 'boolean'));
});

test('manual selection receives an editable suggested alias', () => {
  assert.equal(suggestReplacement('周明'), '相关人员甲');
  assert.equal(suggestReplacement('远辰建设有限公司'), '案涉公司');
  assert.equal(suggestReplacement('公司法规定'), '相关信息');
  assert.equal(suggestReplacement('法院公告'), '相关信息');
});

test('manual forward rule affects the selection and matching text after it, not earlier text', () => {
  const documentText = '陈建国提交材料。随后陈建国补充说明，陈建国确认无误。';
  const materials = [{ id: 'complaint', title: '起诉状', text: documentText }];
  const secondOccurrence = documentText.indexOf('陈建国', 1);
  const rule = buildManualRule({
    materials,
    documentId: 'complaint',
    selectedText: '陈建国',
    replacement: '项目负责人',
    selectionStart: secondOccurrence,
    scope: 'forward',
  });

  assert.equal(rule.affectedCount, 2);
  assert.deepEqual(rule.matches, [
    { documentId: 'complaint', index: secondOccurrence },
    { documentId: 'complaint', index: documentText.lastIndexOf('陈建国') },
  ]);
  assert.equal(
    applyManualRules(documentText, 'complaint', [rule]),
    '陈建国提交材料。随后项目负责人补充说明，项目负责人确认无误。',
  );
});

test('manual rule supports current-only and whole-material scopes', () => {
  const documentText = '甲公司起诉甲公司，甲公司提交证据。';
  const materials = [
    { id: 'complaint', title: '起诉状', text: documentText },
    { id: 'evidence', title: '证据材料', text: '甲公司提交的合同由甲公司盖章。' },
  ];
  const selectionStart = documentText.indexOf('甲公司', 1);

  const current = buildManualRule({ materials, documentId: 'complaint', selectedText: '甲公司', replacement: '案涉公司', selectionStart, scope: 'current' });
  const all = buildManualRule({ materials, documentId: 'complaint', selectedText: '甲公司', replacement: '案涉公司', selectionStart, scope: 'all' });

  assert.equal(current.affectedCount, 1);
  assert.equal(all.affectedCount, 5);
  assert.deepEqual(all.matches.filter((match) => match.documentId === 'evidence'), [
    { documentId: 'evidence', index: 0 },
    { documentId: 'evidence', index: 9 },
  ]);
  assert.equal(
    applyManualRules(materials[1].text, 'evidence', [all]),
    '案涉公司提交的合同由案涉公司盖章。',
  );
});

test('multiple manual rules accumulate without restoring earlier redactions', () => {
  const text = '周明住在杭州市。周明提交材料。';
  const materials = [{ id: 'facts', title: '事实说明', text }];
  const personRule = buildManualRule({ materials, documentId: 'facts', selectedText: '周明', replacement: '项目负责人', selectionStart: 0, scope: 'all' });
  const addressRule = buildManualRule({ materials, documentId: 'facts', selectedText: '杭州市', replacement: '某市', selectionStart: text.indexOf('杭州市'), scope: 'current' });

  assert.equal(
    applyManualRules(text, 'facts', [personRule, addressRule]),
    '项目负责人住在某市。项目负责人提交材料。',
  );
});

test('a partial rule cannot expose the remainder of a previously redacted entity', () => {
  const text = '广州远辰建设有限公司提交材料。';
  const materials = [{ id: 'sample', title: '示例', text }];
  const companyRule = buildManualRule({ materials, documentId: 'sample', selectedText: '广州远辰建设有限公司', replacement: '案涉公司', selectionStart: 0, scope: 'current' });
  const cityRule = buildManualRule({ materials, documentId: 'sample', selectedText: '广州', replacement: '某地', selectionStart: 0, scope: 'current' });

  assert.equal(hasPartialRuleOverlap(cityRule, [companyRule]), true);
  assert.equal(applyManualRules(text, 'sample', [companyRule, cityRule]), '案涉公司提交材料。');
});

test('cross-paragraph rules preserve line count and all later paragraphs', () => {
  const text = '第一段张三\n第二段张三\n第三段保留';
  const materials = [{ id: 'sample', title: '示例', text }];
  const twoParagraphRule = buildManualRule({
    materials,
    documentId: 'sample',
    selectedText: '张三\n第二段张三',
    replacement: '相关内容',
    selectionStart: text.indexOf('张三'),
    scope: 'current',
  });
  const twoParagraphResult = applyManualRules(text, 'sample', [twoParagraphRule]);

  assert.deepEqual(twoParagraphResult.split('\n'), ['第一段相关内容', '', '第三段保留']);

  const threeParagraphRule = buildManualRule({
    materials,
    documentId: 'sample',
    selectedText: text,
    replacement: '整段脱敏',
    selectionStart: 0,
    scope: 'current',
  });
  assert.deepEqual(applyManualRules(text, 'sample', [threeParagraphRule]).split('\n'), ['整段脱敏', '', '']);
});

test('manual rule rejects empty selections and empty replacement text', () => {
  const materials = [{ id: 'sample', title: '示例', text: '示例' }];
  assert.throws(() => buildManualRule({ materials, documentId: 'sample', selectedText: ' ', replacement: '代称', selectionStart: 0, scope: 'forward' }), /请选择需要脱敏的文字/);
  assert.throws(() => buildManualRule({ materials, documentId: 'sample', selectedText: '示例', replacement: ' ', selectionStart: 0, scope: 'forward' }), /请输入替换后的代称/);
});
