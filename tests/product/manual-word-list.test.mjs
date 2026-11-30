import assert from 'node:assert/strict';
import test from 'node:test';
import { editManualWords, emptyWordList, locateManualWord, pendingManualWords, splitManualWords }
  from '../../desktop/renderer/src/manual-word-list.ts';

const type = (list, value) => editManualWords(list, { kind: 'input', value });
const select = (list, anchor) => editManualWords(list, { kind: 'select', anchor });
const queue = list => editManualWords(list, { kind: 'queue' });
const words = list => pendingManualWords(list).map(item => item.text);
const categories = list => pendingManualWords(list).map(item => item.categoryId);

test('批量输入识别全部分隔符，保留内部空格和首次出现顺序', () => {
  assert.deepEqual(splitManualWords('  曾细斌、 袁剑湘，甲,乙;丙；丁\r\n A B \r甲\n曾细斌、， '),
    ['曾细斌', '袁剑湘', '甲', '乙', '丙', '丁', 'A B']);
  assert.deepEqual(splitManualWords('、 \n，;'), []);
});

test('按证件、手机号和机构形态逐词预选，其余保留加入时的默认类别', () => {
  const organizations = '公司 企业 集团 事务所 律所 办公室 中心 银行 医院 法院 检察院'.split(' ').map(s => '青山' + s);
  let list = editManualWords(emptyWordList, { kind: 'default-category', categoryId: 'address' });
  list = type(list, ['甲乙', '44030020000101999x', '440300200001019992', '13912345678', '23456789012', ...organizations].join('，'));
  assert.deepEqual(categories(list), ['address', 'id_card', 'id_card', 'phone', 'address', ...organizations.map(() => 'organization')]);
  list = editManualWords(list, { kind: 'default-category', categoryId: 'name' });
  list = type(list, list.input + '、丙丁');
  assert.equal(pendingManualWords(list)[0].categoryId, 'address');
  assert.equal(pendingManualWords(list).at(-1).categoryId, 'name');
});

test('逐条和批量改选适用于划选和输入，同词去重仍保留手选类别和准确坐标', () => {
  const anchor = { documentId: '甲', start: 0, end: 4, text: '山水公司' };
  let list = type(emptyWordList, '山水公司、张甲');
  list = editManualWords(list, { kind: 'category', text: anchor.text, categoryId: 'address' });
  list = queue(select(list, anchor));
  list = type(list, '13912345678、山水公司');
  assert.deepEqual(pendingManualWords(list), [
    { text: anchor.text, categoryId: 'address', anchor }, { text: '张甲', categoryId: 'name' },
    { text: '13912345678', categoryId: 'phone' },
  ]);
  list = editManualWords(list, { kind: 'all-categories', categoryId: 'bank_card' });
  list = editManualWords(list, { kind: 'category', text: '张甲', categoryId: 'name' });
  list = type(list, list.input + '；松柏医院');
  assert.deepEqual(categories(list), ['bank_card', 'name', 'bank_card', 'organization']);
  assert.deepEqual(pendingManualWords(list)[0].anchor, anchor);
  list = editManualWords(list, { kind: 'remove', value: '山水公司' });
  assert.deepEqual(categories(list), ['name', 'bank_card', 'organization']);
});

test('重复的同词仍可自定义代称，进入批量后移除标签不沿用原代称', () => {
  let list = type(emptyWordList, '甲，甲');
  list = editManualWords(list, { kind: 'token', value: '【人名9】' });
  assert.equal(words(list).length, 1);
  assert.equal(list.token, '【人名9】');
  list = type(list, '甲，甲；乙');
  assert.equal(list.token, '');
  list = editManualWords(list, { kind: 'remove', value: '甲' });
  assert.deepEqual(words(list), ['乙']);
  assert.equal(list.input, '乙');
  assert.equal(list.token, '');
  list = queue(editManualWords(list, { kind: 'token', value: '【人名3】' }));
  assert.equal(editManualWords(list, { kind: 'remove', value: '乙' }).token, '');
});

test('连续划词保留各自的 Unicode 坐标，跨行划词整项入列，重复词只提交一次', () => {
  const first = { documentId: '甲', start: 4, end: 10, text: ' 𠮷\n小光 ' };
  const second = { documentId: '乙', start: 2, end: 5, text: '曾细斌' };
  let list = queue(select(emptyWordList, first));
  assert.equal(list.input, '');
  list = queue(select(list, second));
  list = type(list, '曾细斌、第三项');
  assert.deepEqual(pendingManualWords(list), [
    { text: '𠮷\n小光', categoryId: 'name', anchor: { ...first, start: 5, end: 9, text: '𠮷\n小光' } },
    { text: '曾细斌', categoryId: 'name', anchor: second }, { text: '第三项', categoryId: 'name' },
  ]);
  list = editManualWords(list, { kind: 'remove', value: '曾细斌' });
  assert.deepEqual(words(list), ['𠮷\n小光', '第三项']);
});

test('输入后划选保留已输入的词，再次划选仅更换尚未入列的选区', () => {
  const anchor = { documentId: '甲', start: 0, end: 1, text: '甲' };
  let list = select(type(emptyWordList, '乙、丙'), anchor);
  list = select(list, { ...anchor, text: '丁' });
  assert.deepEqual(words(list), ['乙', '丙', '丁']);
  assert.deepEqual(words(editManualWords(list, { kind: 'reset' })), []);
});

test('逐词校验未命中、重叠、过长和可用的跨材料锚点', () => {
  const docs = [{ documentId: '甲', source: [{ text: '高亮', id: 'row' }], items: [{ start: 0, end: 2 }] },
    { documentId: '乙', source: [{ text: '😀袁剑湘' }], items: [] }];
  for (const [word, reason] of [['未出现', /未命中/u], ['高亮', /重叠/u], ['𠮷'.repeat(201), /200/u]]) {
    const entry = locateManualWord({ text: word, categoryId: 'address' }, docs);
    assert.equal(entry.categoryId, 'address');
    assert.match(entry.reason, reason);
  }
  assert.match(locateManualWord({ text: '亮', categoryId: 'name', anchor: { documentId: '甲', start: 1, end: 2, text: '亮' } }, docs).reason, /重叠/u);
  assert.deepEqual(locateManualWord({ text: '袁剑湘', categoryId: 'name' }, docs),
    { text: '袁剑湘', categoryId: 'name', anchor: { documentId: '乙', start: 1, end: 4, text: '袁剑湘' } });
});

test('输入的姓名与跨行高亮内容相同会报告重叠', () => {
  const docs = [{ documentId: '甲', source: [{ text: '李\n华', id: 'row' }], items: [{ start: 0, end: 3 }] }];
  assert.match(locateManualWord({ text: '李华', categoryId: 'name' }, docs).reason, /重叠/u);
});

test('重新定位跳过系统命中、当前手动命中和保留原文的手动规则，必要时跨材料定位', () => {
  const docs = [{ documentId: '甲', source: [{ text: '张宁', id: 'system' }, { text: '，张宁，张宁。' }],
    items: [{ start: 0, end: 2 }] }, { documentId: '乙', source: [{ text: '😀张宁。' }], items: [] }];
  const draft = { hits: [{ documentId: '甲', start: 3, end: 5 }], keptHits: [{ documentId: '甲', start: 6, end: 8 }] };
  const entry = { text: '张宁', categoryId: 'name' };
  assert.deepEqual(locateManualWord(entry, docs, draft).anchor, { text: '张宁', documentId: '乙', start: 1, end: 3 });
  assert.match(locateManualWord(entry, docs.slice(0, 1), draft).reason, /重叠/u);
});
