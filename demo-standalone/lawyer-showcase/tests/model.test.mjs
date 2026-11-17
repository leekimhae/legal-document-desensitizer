import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CASE_DATA, createState, resetState, addDemoMaterials, simulateAnalysis,
  setCategoryEnabled, reviewEntity, setEntityAlias, addManualRule,
  undoManualRule, getPendingEntities, getPreview, publishDraft, getExportText,
} from '../model.mjs';

const analyzed = () => simulateAnalysis(addDemoMaterials(createState()));
const reviewed = () => {
  let state = analyzed();
  assert.ok(Array.isArray(state.entities) && state.entities.length > 0, 'analysis must discover entities');
  for (const entity of state.entities) state = reviewEntity(state, entity.id, 'replace');
  return state;
};

test('analysis requires materials and leaves discovered names unchanged until reviewed', () => {
  const initial = createState();
  assert.equal(initial.stage, 'materials');
  assert.equal(simulateAnalysis(initial).analyzed, false);
  const state = analyzed();
  assert.ok(getPendingEntities(state).length > 0);
  const preview = getPreview(state, 'complaint');
  assert.match(preview.text, /林知夏/);
  assert.ok(preview.segments.some((part) => part.text === '林知夏' && part.status === 'pending'));
  assert.doesNotMatch(preview.text, /买方甲/);
  assert.equal(publishDraft(state).ok, false);
});

test('disabled categories retain original text and leave the pending gate, reopening restores pending', () => {
  let state = analyzed();
  for (const entity of state.entities.filter((item) => item.category !== 'person')) {
    state = reviewEntity(state, entity.id, 'replace');
  }
  assert.equal(getPendingEntities(state).length, 2);
  state = setCategoryEnabled(state, 'person', false);
  assert.equal(getPendingEntities(state).length, 0);
  assert.match(getPreview(state, 'complaint').text, /林知夏/);
  assert.ok(getPreview(state, 'complaint').segments.some((part) => part.status === 'disabled'));
  assert.equal(publishDraft(state).ok, true);
  state = setCategoryEnabled(state, 'person', true);
  assert.equal(getPendingEntities(state).length, 2);
  assert.equal(publishDraft(state).ok, false);
});

test('reviewed replacement and keep are consistent across all three documents', () => {
  assert.equal(CASE_DATA.documents.length, 3);
  let state = analyzed();
  state = reviewEntity(state, 'buyer', 'replace', '购房人甲');
  state = reviewEntity(state, 'seller', 'keep');
  for (const doc of CASE_DATA.documents) {
    const preview = getPreview(state, doc.id);
    assert.match(preview.text, /购房人甲/);
    assert.doesNotMatch(preview.text, /林知夏/);
    assert.match(preview.text, /陈远航/);
    assert.ok(preview.segments.some((part) => part.text === '陈远航' && part.status === 'keep'));
  }
});

test('manual all-case replacement is literal, reversible and does not cascade through aliases', () => {
  let state = reviewed();
  state = reviewEntity(state, 'buyer', 'replace', '周明');
  const result = addManualRule(state, '周明', '协助人甲');
  assert.equal(result.ok, true);
  state = result.state;
  assert.equal(state.manualRules[0].count, 3);
  for (const doc of CASE_DATA.documents) {
    const text = getPreview(state, doc.id).text;
    assert.match(text, /协助人甲/);
    assert.match(text, /周明/); // Buyer alias remains; replacements scan the original once.
  }
  state = undoManualRule(state);
  assert.equal(state.manualRules.length, 0);
  assert.doesNotMatch(getPreview(state, 'complaint').text, /协助人甲/);
});

test('manual rule validation reports empty, missing, duplicate and overlapping phrases', () => {
  const state = analyzed();
  for (const [source, replacement] of [[' ', '某人'], ['周明', ' '], ['不存在的人', '某人'], ['林知', '某人']]) {
    const result = addManualRule(state, source, replacement);
    assert.equal(result.ok, false);
    assert.ok(result.error);
    assert.equal(result.state, state);
  }
  const added = addManualRule(state, '周明', '协助人甲').state;
  assert.equal(addManualRule(added, '周明', '某人').ok, false);
  assert.equal(addManualRule(added, '协助人周明', '某人').ok, false);
});

test('manual phrases that cross part of an existing finding are rejected without hiding pending text', () => {
  const state = analyzed();
  const result = addManualRule(state, '原告：林知', '当事人信息');
  assert.equal(result.ok, false);
  assert.match(result.error, /重叠/);
  assert.equal(result.state, state);
  assert.match(getPreview(state, 'complaint').text, /原告：林知夏/);
});

test('editing a suggested alias does not itself confirm pending replacement', () => {
  const state = setEntityAlias(analyzed(), 'buyer', '原告甲');
  assert.match(getPreview(state, 'complaint').text, /林知夏/);
  assert.doesNotMatch(getPreview(state, 'complaint').text, /原告甲/);
  assert.ok(getPendingEntities(state).some((entity) => entity.id === 'buyer'));
});

test('punctuation and HTML-like aliases remain literal plain text', () => {
  let state = reviewed();
  const result = addManualRule(state, '（示例）', '<img src=x onerror=alert(1)>');
  assert.equal(result.ok, true);
  state = result.state;
  assert.match(getPreview(state, 'evidence').text, /<img src=x onerror=alert\(1\)>/);
  assert.equal(publishDraft(state).ok, true);
  assert.match(getExportText(publishDraft(state).state), /<img src=x onerror=alert\(1\)>/);
});

test('publication requires all enabled findings reviewed and download equals current preview', () => {
  assert.equal(publishDraft(createState()).ok, false);
  assert.equal(getExportText(reviewed()), '');
  const result = publishDraft(reviewed());
  assert.equal(result.ok, true);
  const text = getExportText(result.state);
  assert.match(text, /虚构案例/);
  assert.match(text, /模拟/);
  for (const doc of CASE_DATA.documents) assert.ok(text.includes(getPreview(result.state, doc.id).text));
});

test('every substantive review change invalidates a previously generated draft', () => {
  const state = publishDraft(reviewed()).state;
  const changes = [
    (value) => reviewEntity(value, 'buyer', 'keep'),
    (value) => setEntityAlias(value, 'buyer', '当事人甲'),
    (value) => setCategoryEnabled(value, 'contact', false),
    (value) => addManualRule(value, '周明', '协助人甲').state,
  ];
  for (const change of changes) {
    const changed = change(state);
    assert.equal(changed.publishedRevision, null);
    assert.equal(getExportText(changed), '');
    assert.ok(changed.revision > state.revision);
  }
  const manual = publishDraft(addManualRule(reviewed(), '周明', '协助人甲').state).state;
  assert.equal(getExportText(undoManualRule(manual)), '');
});

test('blank aliases block publication and later valid edits restore eligibility', () => {
  let state = setEntityAlias(reviewed(), 'buyer', '   ');
  assert.equal(publishDraft(state).ok, false);
  state = setEntityAlias(state, 'buyer', '买方甲');
  assert.equal(publishDraft(state).ok, true);
});

test('an alias equal to its source stays visibly pending and cannot generate a misleading replacement', () => {
  const state = setEntityAlias(publishDraft(reviewed()).state, 'buyer', '林知夏');
  const result = publishDraft(state);
  assert.equal(result.ok, false);
  assert.match(result.error, /原词相同/);
  assert.equal(getExportText(state), '');
  assert.ok(getPendingEntities(state).some((entity) => entity.id === 'buyer'));
  const name = getPreview(state, 'complaint').segments.find((part) => part.entityId === 'buyer');
  assert.equal(name.text, '林知夏');
  assert.equal(name.status, 'pending');
  assert.equal(publishDraft(reviewEntity(state, 'buyer', 'keep')).ok, true);
});

test('confirming replacement with a source-identical alias also blocks until a different alias is supplied', () => {
  let state = reviewEntity(reviewed(), 'buyer', 'replace', '林知夏');
  assert.equal(publishDraft(state).ok, false);
  assert.equal(getPreview(state, 'contract').segments.find((part) => part.entityId === 'buyer').status, 'pending');
  state = setEntityAlias(state, 'buyer', '购房人甲');
  assert.equal(publishDraft(state).ok, true);
  assert.match(getPreview(state, 'contract').text, /购房人甲/);
});

test('reset restores a fresh material step without documents, decisions, rules or publication', () => {
  const state = resetState(publishDraft(reviewed()).state);
  assert.equal(state.stage, 'materials');
  assert.equal(state.materialsAdded, false);
  assert.equal(state.analyzed, false);
  assert.equal(state.entities.length, 0);
  assert.equal(state.manualRules.length, 0);
  assert.equal(state.publishedRevision, null);
});
