import assert from 'node:assert/strict';
import test from 'node:test';
import { findManualAnchor, manualSelectionOffsets } from '../../desktop/renderer/src/manual-selection.ts';

test('manual selection translates DOM UTF-16 offsets to Python character offsets', () => {
  const text = '甲😀保密事项。';
  assert.deepEqual(manualSelectionOffsets(text, 3, 7), { start: 2, end: 6 });
  assert.deepEqual(manualSelectionOffsets(text, 1, 3), { start: 1, end: 2 });
  assert.throws(() => manualSelectionOffsets(text, 2, 7), /splits a Unicode/);
  assert.throws(() => manualSelectionOffsets(text, 1, 2), /splits a Unicode/);
});

test('手动输入在当前材料或其余材料中找到真实码点坐标，姓名可跨行', () => {
  const docs = [{ documentId: 'a', source: [{ text: '😀—卢\r\n愿光。' }] },
    { documentId: 'b', source: [{ text: '梁汉与卢愿光。' }] }];
  assert.deepEqual(findManualAnchor(docs, '卢愿光', 'name'), { documentId: 'a', start: 2, end: 7, text: '卢\r\n愿光' });
  assert.deepEqual(findManualAnchor(docs, '梁汉', 'name'), { documentId: 'b', start: 0, end: 2, text: '梁汉' });
  assert.deepEqual(findManualAnchor(docs, '卢愿光', 'organization'), { documentId: 'b', start: 3, end: 6, text: '卢愿光' });
  assert.equal(findManualAnchor([{ documentId: 'a', source: [{ text: '卢\n\n愿光。' }] }], '卢愿光', 'name'), null);
  assert.equal(findManualAnchor(docs, '梁.汉', 'name'), null);
  assert.equal(findManualAnchor(docs, '', 'name'), null);
});

test('手动输入跳过已识别或已替换的同名处，选用漏识处锚定全案规则', () => {
  const docs = [{ documentId: 'a', source: [{ text: '卢愿光', id: 'existing' }, { text: '，🙂卢愿光。' }] }];
  assert.deepEqual(findManualAnchor(docs, '卢愿光', 'name'), { documentId: 'a', start: 5, end: 8, text: '卢愿光' });
  assert.equal(findManualAnchor(docs, '光，', 'name'), null);
});
