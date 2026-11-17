import {
  CASE_DATA, CATEGORIES, createState, resetState, addDemoMaterials, simulateAnalysis,
  setCategoryEnabled, reviewEntity, setEntityAlias, addManualRule, undoManualRule,
  getPendingEntities, getPreview, publishDraft, getExportText, getAliasError,
} from './model.mjs';

let state = createState();
let currentStep = 'materials';
let currentDocument = 'complaint';
let notice = '';
let manualFeedback = '';
let manualError = false;
const byId = (id) => document.getElementById(id);
const stages = ['materials', 'analysis', 'review', 'export'];
const stageLabels = { materials: '添加材料', analysis: '自动解析', review: '复核结果', export: '导出材料' };
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function goTo(step) {
  if ((step === 'analysis' && !state.materialsAdded) || (['review', 'export'].includes(step) && !state.analyzed)) return;
  currentStep = step;
  notice = '';
  render();
  byId('main-content').scrollTo({ top: 0, behavior: 'instant' });
  byId('main-content').focus({ preventScroll: true });
}

function renderMaterials() {
  byId('materials-empty').hidden = state.materialsAdded;
  byId('material-list').hidden = !state.materialsAdded;
  byId('add-materials').disabled = state.materialsAdded;
  byId('add-materials').textContent = state.materialsAdded ? '✓ 三份材料已添加' : '＋ 添加三份示例材料';
  byId('to-analysis').disabled = !state.materialsAdded;
  if (state.materialsAdded) {
    byId('material-list').replaceChildren(...CASE_DATA.documents.map((doc) => {
      const row = el('li');
      const details = el('div', doc.filename);
      details.append(el('span', `${doc.kind} · 内置虚构文本`, 'file-description'));
      row.append(el('span', doc.filename.split('.').at(-1).toUpperCase(), 'file-type'), details, el('span', '已就绪', 'file-check'));
      return row;
    }));
  }
}

function renderAnalysis() {
  byId('run-analysis').disabled = state.analyzed;
  byId('run-analysis').textContent = state.analyzed ? '✓ 模拟结果已载入' : '载入模拟解析结果';
  byId('to-review').disabled = !state.analyzed;
  byId('analysis-title').textContent = state.analyzed ? '示例发现已就绪，等待律师复核' : '三份材料已就绪';
  byId('analysis-description').textContent = state.analyzed
    ? '已载入 5 类、7 项预置发现。所有发现初始均为待复核，尚未替换任何原文。\n这只是模拟结果，不代表识别准确率或真实处理能力。'
    : '点击下方按钮，载入虚构材料的预置解析结果。\n此操作不运行真实 OCR 或敏感信息识别引擎。';
  byId('analysis-results').hidden = !state.analyzed;
  if (state.analyzed) {
    byId('analysis-results').replaceChildren(...CATEGORIES.map((category) => {
      const node = el('div', undefined, 'analysis-result');
      node.append(el('strong', String(state.entities.filter((entity) => entity.category === category.id).length)), el('span', category.label));
      return node;
    }));
  }
}

function renderCategories() {
  byId('category-switches').replaceChildren(...CATEGORIES.map((category) => {
    const label = el('label', undefined, 'category-toggle');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = state.categories[category.id];
    input.dataset.category = category.id;
    input.setAttribute('aria-label', `${category.label}类别`);
    input.addEventListener('change', () => {
      state = setCategoryEnabled(state, category.id, input.checked);
      notice = input.checked ? `“${category.label}”已开启，恢复之前的复核决定。` : `“${category.label}”已关闭：保留原文，相关项目不计入待复核。`;
      render();
    });
    label.append(input, el('span', category.label));
    return label;
  }));
}

function renderReviewIndicators() {
  const pending = getPendingEntities(state).length;
  byId('entity-count').textContent = String(state.entities.length);
  byId('pending-count').textContent = pending ? `${pending} 项待复核` : '复核已完成';
  byId('pending-count').className = `pill ${pending ? 'warning' : 'success'}`;
  byId('review-all').disabled = pending === 0;
  byId('review-gate').textContent = pending ? `还有 ${pending} 项待复核；可先查看导出检查` : '复核决定已完成，可检查导出';
}

function updateEntityFeedback(row, entity) {
  const enabled = state.categories[entity.category];
  const invalid = enabled && entity.decision !== 'keep' && getAliasError(entity);
  const status = !enabled ? 'disabled' : invalid ? 'pending' : entity.decision;
  const label = invalid ? '代称无效 · 原文' : { pending: '待复核 · 原文', replace: '已确认替换', keep: '已确认保留', disabled: '类别关闭 · 原文' }[status];
  const badge = row.querySelector('.entity-state');
  badge.textContent = label;
  badge.className = `entity-state ${status}`;
  const input = row.querySelector('[data-action="alias"]');
  input.setAttribute('aria-invalid', String(Boolean(invalid)));
  input.title = invalid || '此代称统一应用于全案；需确认替换后生效。';
  for (const button of row.querySelectorAll('button[data-action]')) {
    button.setAttribute('aria-pressed', String(enabled && !invalid && entity.decision === button.dataset.action));
  }
}

function confirmEntity(id, decision) {
  state = reviewEntity(state, id, decision);
  const entity = state.entities.find((item) => item.id === id);
  const error = decision === 'replace' && getAliasError(entity);
  notice = error ? `“${entity.source}”的${error}` : `“${entity.source}”已${decision === 'replace' ? '确认替换，代称全案同步' : '确认保留原文'}。`;
  render();
}

function renderFindings() {
  renderReviewIndicators();
  byId('findings-list').replaceChildren(...state.entities.map((entity) => {
    const enabled = state.categories[entity.category];
    const status = enabled ? entity.decision : 'disabled';
    const label = { pending: '待复核 · 原文', replace: '已确认替换', keep: '已确认保留', disabled: '类别关闭 · 原文' }[status];
    const row = el('div', undefined, `entity-row${enabled ? '' : ' is-disabled'}`);
    row.dataset.entity = entity.id;
    const top = el('div', undefined, 'entity-top');
    top.append(el('span', entity.note), el('span', label, `entity-state ${status}`));
    const aliasLabel = el('label', '统一代称', 'alias-label');
    const input = el('input', undefined, 'entity-alias');
    input.value = entity.alias;
    input.maxLength = 100;
    input.dataset.action = 'alias';
    input.disabled = !enabled;
    input.setAttribute('aria-label', `${entity.source}的统一代称`);
    // Keep the active input and its neighboring buttons mounted while typing.
    // Replacing the row on blur can consume the very click intended to confirm it.
    input.addEventListener('input', () => {
      state = setEntityAlias(state, entity.id, input.value);
      const updated = state.entities.find((item) => item.id === entity.id);
      const error = updated.decision !== 'keep' && getAliasError(updated);
      notice = error ? `“${updated.source}”的${error}` : `“${updated.source}”的代称已更新。${updated.decision === 'pending' ? '仍需确认替换或保留。' : '所有材料同步更新，成果需重新生成。'}`;
      byId('status-message').textContent = notice;
      updateEntityFeedback(row, updated);
      renderWorkflow();
      renderReviewIndicators();
      renderDocuments();
      renderExport();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      confirmEntity(entity.id, 'replace');
    });
    aliasLabel.append(input);
    const actions = el('div', undefined, 'entity-actions');
    for (const [decision, text] of [['replace', '确认替换'], ['keep', '保留原文']]) {
      const button = el('button', text);
      button.dataset.action = decision;
      button.disabled = !enabled;
      button.setAttribute('aria-pressed', String(entity.decision === decision && enabled));
      button.setAttribute('aria-label', `${entity.source}：${text}`);
      button.addEventListener('click', () => {
        confirmEntity(entity.id, decision);
      });
      actions.append(button);
    }
    row.append(top, el('p', entity.source, 'entity-source'), aliasLabel, actions);
    updateEntityFeedback(row, entity);
    if (!enabled) row.append(el('p', '此类别不参与替换，也不阻断导出检查。', 'category-off-note'));
    return row;
  }));
}

function renderDocuments() {
  const doc = CASE_DATA.documents.find((item) => item.id === currentDocument);
  byId('document-select').value = currentDocument;
  byId('document-position').textContent = `${CASE_DATA.documents.indexOf(doc) + 1} / 3`;
  byId('original-text').textContent = state.materialsAdded ? doc.text : '';
  const preview = getPreview(state, currentDocument);
  byId('preview-text').replaceChildren(...preview.segments.map((segment) => {
    if (segment.status === 'plain') return document.createTextNode(segment.text);
    const mark = el('mark', segment.text, segment.status);
    const statusLabel = { pending: '待复核，保留原文', replace: '已确认替换', keep: '已确认保留', disabled: '类别关闭，保留原文', manual: '人工规则替换' }[segment.status];
    mark.title = `${statusLabel}：${segment.original}`;
    mark.dataset.status = segment.status;
    return mark;
  }));
}

function renderManual() {
  byId('manual-feedback').textContent = manualFeedback;
  byId('manual-feedback').className = `manual-feedback${manualError ? ' error' : ''}`;
  byId('undo-manual').disabled = !state.manualRules.length;
  byId('manual-rules').replaceChildren(...state.manualRules.map((rule) => {
    const row = el('li');
    row.dataset.manualRule = rule.id;
    const undo = el('button', '撤销');
    undo.type = 'button';
    undo.setAttribute('aria-label', `撤销人工规则：${rule.source}`);
    undo.addEventListener('click', () => undoRule(rule.id));
    row.append(el('span', `${rule.source} → ${rule.replacement} · 全案 ${rule.count} 处`), undo);
    return row;
  }));
}

function renderExport() {
  const pending = getPendingEntities(state).length;
  const replaced = state.entities.filter((entity) => state.categories[entity.category] && entity.decision === 'replace' && !getAliasError(entity)).length;
  const kept = state.entities.filter((entity) => !state.categories[entity.category] || entity.decision === 'keep').length;
  byId('export-statistics').replaceChildren(...[[replaced, '确认替换项目'], [kept, '保留 / 类别关闭'], [state.manualRules.length, '人工补充规则']].map(([count, label]) => {
    const node = el('div');
    node.append(el('strong', String(count)), el('span', label));
    return node;
  }));
  const description = byId('export-decisions');
  const categories = CATEGORIES.filter((category) => state.categories[category.id]).map((category) => category.label).join('、') || '全部关闭，保留原文';
  description.replaceChildren(
    el('p', `材料范围：${state.materialsAdded ? '3 份虚构材料，合并为 1 个文本文件' : '尚未添加'}`),
    el('p', `已启用类别：${categories}`),
    el('p', `待复核项目：${pending} 项`),
  );
  const eligibility = publishDraft(state);
  const ready = Boolean(getExportText(state));
  byId('publish-draft').disabled = !eligibility.ok;
  byId('publish-draft').textContent = ready ? '重新检查并生成成果' : '检查并生成本次成果';
  byId('download-export').disabled = !ready;
  byId('publish-status').textContent = ready ? '✓ 本次示例成果已生成，可以下载' : eligibility.ok ? '当前决定可生成成果；生成前请确认预览' : eligibility.error;
  byId('publish-status').className = `publish-status${ready ? ' ready' : ''}`;
}

function renderWorkflow() {
  const stageIndex = stages.indexOf(currentStep);
  byId('prev-stage').dataset.step = stages[Math.max(0, stageIndex - 1)];
  byId('next-stage').dataset.step = stages[Math.min(stages.length - 1, stageIndex + 1)];
  for (const button of document.querySelectorAll('[data-step]')) {
    const step = button.dataset.step;
    button.disabled = (step === 'analysis' && !state.materialsAdded) || (['review', 'export'].includes(step) && !state.analyzed);
    if (step === currentStep && button.closest('.workflow-rail')) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    const done = (step === 'materials' && state.materialsAdded) || (step === 'analysis' && state.analyzed) || (step === 'review' && state.analyzed && !getPendingEntities(state).length) || (step === 'export' && getExportText(state));
    const check = button.querySelector('.step-check');
    if (check) check.textContent = done ? '✓' : '';
  }
  byId('prev-stage').disabled ||= stageIndex === 0;
  byId('next-stage').disabled ||= stageIndex === stages.length - 1;
  document.querySelector('[data-board-case]').textContent = state.materialsAdded ? '房屋买卖合同纠纷（虚构）' : '未加载演示案件';
  document.querySelector('[data-board-stage]').textContent = stageLabels[currentStep];
  const pending = getPendingEntities(state).length;
  const operation = currentStep === 'materials' ? state.materialsAdded ? '3 份示例材料已就绪' : '等待添加示例材料'
    : currentStep === 'analysis' ? state.analyzed ? '模拟结果已载入' : '等待载入模拟结果'
      : currentStep === 'review' ? pending ? `${pending} 项待复核` : '复核已完成'
        : getExportText(state) ? '本次示例成果已生成' : pending ? '需完成律师复核' : '等待检查并生成成果';
  document.querySelector('[data-board-state]').textContent = operation;
}

function render() {
  const active = document.activeElement;
  const focusedEntity = active?.closest('[data-entity]')?.dataset.entity;
  const focusedAction = active?.dataset.action;
  const focusedCategory = active?.dataset.category;
  const selection = active?.tagName === 'INPUT' && active.type === 'text'
    ? { start: active.selectionStart, end: active.selectionEnd } : null;
  for (const stage of stages) byId(`step-${stage}`).hidden = stage !== currentStep;
  renderWorkflow();
  byId('status-message').textContent = notice;
  renderMaterials();
  renderAnalysis();
  renderCategories();
  renderFindings();
  renderDocuments();
  renderManual();
  renderExport();
  if (currentStep === 'review') {
    const target = focusedEntity && focusedAction
      ? document.querySelector(`[data-entity="${focusedEntity}"] [data-action="${focusedAction}"]`)
      : focusedCategory ? document.querySelector(`[data-category="${focusedCategory}"]`) : null;
    if (target && !target.disabled) {
      target.focus({ preventScroll: true });
      if (selection) target.setSelectionRange(selection.start, selection.end);
    }
  }
}

function undoRule(id) {
  state = undoManualRule(state, id);
  manualFeedback = '已撤销人工规则，相关原词恢复；其他复核决定保持。';
  manualError = false;
  render();
}

for (const button of document.querySelectorAll('[data-step]')) button.addEventListener('click', () => goTo(button.dataset.step));
for (const button of document.querySelectorAll('[data-go]')) button.addEventListener('click', () => goTo(button.dataset.go));
byId('add-materials').addEventListener('click', () => {
  state = addDemoMaterials(state);
  notice = '三份预置虚构材料已添加。没有读取本机文件。';
  render();
});
byId('to-analysis').addEventListener('click', () => goTo('analysis'));
byId('run-analysis').addEventListener('click', () => {
  state = simulateAnalysis(state);
  notice = '模拟解析结果已载入；所有发现仍待律师复核。';
  render();
});
byId('to-review').addEventListener('click', () => goTo('review'));
byId('to-export').addEventListener('click', () => goTo('export'));
byId('back-review').addEventListener('click', () => goTo('review'));
byId('review-all').addEventListener('click', () => {
  const pending = getPendingEntities(state);
  for (const entity of pending) state = reviewEntity(state, entity.id, 'replace');
  const remaining = getPendingEntities(state).length;
  notice = remaining
    ? `已将 ${pending.length - remaining} 项确认为替换；还有 ${remaining} 项代称无效，请修改代称或选择保留原文。`
    : `已将 ${pending.length} 项待复核发现确认为替换；已保留的决定保持。请对照右侧草稿检查。`;
  render();
});
byId('document-select').addEventListener('change', (event) => {
  currentDocument = event.target.value;
  renderDocuments();
  byId('original-text').scrollTop = 0;
  byId('preview-text').scrollTop = 0;
});
function captureSelection() {
  if (currentStep !== 'review') return;
  const selection = window.getSelection();
  const original = byId('original-text');
  if (!selection || selection.isCollapsed || !original.contains(selection.anchorNode) || !original.contains(selection.focusNode)) return;
  const selected = selection.toString().trim();
  if (!selected || selected.length > 100) return;
  byId('manual-source').value = selected;
  manualFeedback = `已选择“${selected}”，输入代称后点击“全案替换”。`;
  manualError = false;
  renderManual();
}
document.addEventListener('selectionchange', captureSelection);
byId('original-text').addEventListener('mouseup', captureSelection);
byId('original-text').addEventListener('keyup', captureSelection);
byId('preset-manual').addEventListener('click', () => {
  byId('manual-source').value = '周明';
  byId('manual-replacement').value = '居间人员甲';
  manualFeedback = '已选取演示遗漏“周明”：三份原文中各出现一次。请点击“全案替换”。';
  manualError = false;
  renderManual();
  byId('manual-replacement').focus();
});
byId('manual-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const result = addManualRule(state, byId('manual-source').value, byId('manual-replacement').value);
  state = result.state;
  manualError = !result.ok;
  manualFeedback = result.ok ? `人工规则已生效：在全案 ${state.manualRules.at(-1).count} 处替换，可切换文书检查或撤销。` : result.error;
  render();
});
byId('undo-manual').addEventListener('click', () => undoRule());
byId('publish-draft').addEventListener('click', () => {
  const result = publishDraft(state);
  state = result.state;
  notice = result.ok ? '本次虚构文本成果已生成。下载内容与当前脱敏草稿一致。' : result.error;
  render();
});
byId('download-export').addEventListener('click', () => {
  const text = getExportText(state);
  if (!text) return;
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/markdown;charset=utf-8' }));
  const link = el('a');
  link.href = url;
  link.download = '房屋买卖纠纷_虚构脱敏成果.md';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  notice = '已触发浏览器下载：房屋买卖纠纷_虚构脱敏成果.md。';
  byId('status-message').textContent = notice;
});
byId('reset-demo').addEventListener('click', () => {
  state = resetState();
  currentDocument = 'complaint';
  manualFeedback = '';
  manualError = false;
  byId('manual-source').value = '';
  byId('manual-replacement').value = '居间人员甲';
  goTo('materials');
  notice = '演示已重置，可以从添加材料重新开始。';
  byId('status-message').textContent = notice;
});
byId('toggle-tips').addEventListener('click', () => {
  const hidden = document.body.classList.toggle('tips-hidden');
  byId('toggle-tips').setAttribute('aria-pressed', String(!hidden));
});
byId('font-size').addEventListener('change', (event) => { document.documentElement.dataset.font = event.target.value; });
byId('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else throw new Error('Fullscreen unavailable');
  } catch {
    notice = '浏览器未允许本页进入全屏；可使用浏览器全屏快捷键 F11。';
    byId('status-message').textContent = notice;
  }
});
document.addEventListener('fullscreenchange', () => { byId('fullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏'; });
byId('source-template-note')?.remove();
render();
