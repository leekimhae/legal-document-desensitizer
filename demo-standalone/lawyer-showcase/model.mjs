export const CATEGORIES = [
  { id: 'person', label: '姓名', detail: '当事人姓名' },
  { id: 'organization', label: '企业', detail: '案涉企业名称' },
  { id: 'contact', label: '联系方式', detail: '手机号码' },
  { id: 'identity', label: '身份证号', detail: '个人身份信息' },
  { id: 'address', label: '详细地址', detail: '案涉房屋地址' },
];

export const CASE_DATA = {
  title: '房屋买卖合同纠纷',
  subtitle: '林知夏诉陈远航 · 虚构教学案例',
  documents: [
    {
      id: 'complaint', title: '民事起诉状', filename: '01_民事起诉状.docx', kind: '诉讼文书',
      text: '民事起诉状\n\n原告：林知夏，身份证号：440300199001010026，联系电话：13800138006。\n被告：陈远航，联系电话：13900139008。\n\n诉讼请求\n一、判令被告继续履行房屋买卖合同，协助办理产权过户；\n二、判令被告承担本案诉讼费用。\n\n事实与理由\n2025年6月18日，林知夏与陈远航经深圳市安诚置业有限公司居间，签订房屋买卖合同，约定房屋价款为520万元，定金为30万元。案涉房屋位于深圳市南山区云杉路88号春和苑2栋1203室。\n林知夏依约支付定金后，陈远航未按约配合办理过户。居间人员周明曾协助双方沟通，现原告依法提起诉讼。\n\n此致\n某人民法院\n\n具状人：林知夏\n2025年9月10日',
    },
    {
      id: 'contract', title: '房屋买卖合同', filename: '02_房屋买卖合同.pdf', kind: '合同材料',
      text: '房屋买卖合同\n\n出卖人（甲方）：陈远航\n联系电话：13900139008\n买受人（乙方）：林知夏\n身份证号：440300199001010026\n联系电话：13800138006\n居间方：深圳市安诚置业有限公司\n\n第一条 房屋基本情况\n甲方将其所有的位于深圳市南山区云杉路88号春和苑2栋1203室的房屋出售给乙方。\n\n第二条 价款与支付\n成交总价为人民币520万元。乙方应于合同签订当日支付定金30万元，余款按双方约定办理。\n\n第三条 过户义务\n甲方应在约定期限内提供办理产权过户所需材料并予以配合。\n\n签订日期：2025年6月18日\n甲方：陈远航    乙方：林知夏\n居间经办人：周明',
    },
    {
      id: 'evidence', title: '证据说明', filename: '03_证据说明.txt', kind: '辅助材料',
      text: '证据说明（示例）\n\n案件：林知夏与陈远航房屋买卖合同纠纷\n提交人：林知夏，联系电话：13800138006\n\n证据一：房屋买卖合同\n证明2025年6月18日双方就深圳市南山区云杉路88号春和苑2栋1203室签订买卖合同，约定总价520万元、定金30万元。\n\n证据二：定金支付记录\n证明林知夏已向陈远航支付定金30万元。\n\n证据三：沟通记录\n深圳市安诚置业有限公司经办人周明协助联系陈远航，联系电话：13900139008。证明双方就过户事宜进行沟通，但仍未完成过户。\n\n说明：本组材料及其中的人名、号码、地址均为虚构演示数据。',
    },
  ],
};

const DISCOVERED = [
  { id: 'buyer', category: 'person', source: '林知夏', alias: '买方甲', note: '原告 / 买受人' },
  { id: 'seller', category: 'person', source: '陈远航', alias: '卖方乙', note: '被告 / 出卖人' },
  { id: 'agency', category: 'organization', source: '深圳市安诚置业有限公司', alias: '某置业公司', note: '居间方' },
  { id: 'buyer-phone', category: 'contact', source: '13800138006', alias: '【买方电话】', note: '买方联系方式' },
  { id: 'seller-phone', category: 'contact', source: '13900139008', alias: '【卖方电话】', note: '卖方联系方式' },
  { id: 'buyer-id', category: 'identity', source: '440300199001010026', alias: '【买方身份证号】', note: '买方身份信息' },
  { id: 'property', category: 'address', source: '深圳市南山区云杉路88号春和苑2栋1203室', alias: '【案涉房屋地址】', note: '标的房屋' },
];

export function createState() {
  return {
    stage: 'materials', materialsAdded: false, analyzed: false,
    categories: Object.fromEntries(CATEGORIES.map(({ id }) => [id, true])),
    entities: [], manualRules: [], nextRuleId: 1, revision: 0, publishedRevision: null,
  };
}

export function resetState() { return createState(); }
function revise(state, change) {
  return { ...state, ...change, revision: state.revision + 1, publishedRevision: null };
}

export function addDemoMaterials(state) {
  return state.materialsAdded ? state : revise(state, { materialsAdded: true });
}

export function simulateAnalysis(state) {
  if (!state.materialsAdded || state.analyzed) return state;
  return revise(state, {
    analyzed: true, stage: 'review',
    entities: DISCOVERED.map((entity) => ({ ...entity, decision: 'pending' })),
  });
}

export function setCategoryEnabled(state, id, enabled) {
  if (!(id in state.categories) || state.categories[id] === Boolean(enabled)) return state;
  return revise(state, { categories: { ...state.categories, [id]: Boolean(enabled) } });
}

export function reviewEntity(state, id, decision, alias) {
  if (!['replace', 'keep'].includes(decision)) return state;
  const entity = state.entities.find((item) => item.id === id);
  if (!entity) return state;
  const next = { ...entity, decision, alias: alias === undefined ? entity.alias : String(alias).trim() };
  if (next.decision === entity.decision && next.alias === entity.alias) return state;
  return revise(state, { entities: state.entities.map((item) => item.id === id ? next : item) });
}

export function setEntityAlias(state, id, alias) {
  const value = String(alias).trim();
  const entity = state.entities.find((item) => item.id === id);
  if (!entity || entity.alias === value) return state;
  return revise(state, { entities: state.entities.map((item) => item.id === id ? { ...item, alias: value } : item) });
}

function indexes(text, phrase) {
  const result = [];
  for (let cursor = 0; cursor < text.length;) {
    const index = text.indexOf(phrase, cursor);
    if (index < 0) break;
    result.push(index);
    cursor = index + phrase.length;
  }
  return result;
}

export function addManualRule(state, source, replacement) {
  const phrase = String(source).trim();
  const alias = String(replacement).trim();
  const fail = (error) => ({ state, ok: false, error });
  if (!state.analyzed) return fail('请先完成模拟解析。');
  if (!phrase) return fail('请先在原文中框选文字，或输入需要补充的词语。');
  if (!alias) return fail('请输入人工代称，不能只包含空格。');
  if (/[\r\n]/.test(phrase) || /[\r\n]/.test(alias)) return fail('请逐个词语补充，原词和代称不能跨行。');
  if (phrase === alias) return fail('代称与原词相同，请输入不同的代称。');
  const existingPhrases = [...state.entities.map((item) => item.source), ...state.manualRules.map((item) => item.source)];
  const overlaps = existingPhrases.some((existing) => phrase.includes(existing) || existing.includes(phrase))
    || CASE_DATA.documents.some((doc) => indexes(doc.text, phrase).some((start) =>
      existingPhrases.some((existing) => indexes(doc.text, existing).some((otherStart) =>
        start < otherStart + existing.length && otherStart < start + phrase.length))));
  if (overlaps) return fail('与已有发现或人工规则重叠，请修改对应项目或先撤销已有规则。');
  const count = CASE_DATA.documents.reduce((sum, doc) => sum + indexes(doc.text, phrase).length, 0);
  if (!count) return fail('三份示例原文中未找到该词语；请从左侧原文选取。');
  const rule = { id: `manual-${state.nextRuleId}`, source: phrase, replacement: alias, count };
  return { ok: true, error: '', state: revise(state, { manualRules: [...state.manualRules, rule], nextRuleId: state.nextRuleId + 1 }) };
}

export function undoManualRule(state, id) {
  const ruleId = id ?? state.manualRules.at(-1)?.id;
  if (!state.manualRules.some((item) => item.id === ruleId)) return state;
  return revise(state, { manualRules: state.manualRules.filter((item) => item.id !== ruleId) });
}

export function getPendingEntities(state) {
  return state.entities.filter((entity) => state.categories[entity.category]
    && (entity.decision === 'pending' || (entity.decision === 'replace' && getAliasError(entity))));
}

export function getAliasError(entity) {
  if (!entity.alias.trim() || /[\r\n]/.test(entity.alias)) return '代称为空或跨行，请修改。';
  if (entity.alias.trim() === entity.source) return '代称与原词相同，请修改代称或选择保留原文。';
  return '';
}

export function getPreview(state, documentId) {
  const doc = CASE_DATA.documents.find((item) => item.id === documentId);
  if (!doc || !state.materialsAdded) return { text: '', segments: [] };
  const tokens = [
    ...state.entities.map((entity) => {
      const status = !state.categories[entity.category] ? 'disabled'
        : entity.decision === 'replace' && getAliasError(entity) ? 'pending' : entity.decision;
      return { source: entity.source, text: status === 'replace' && entity.alias ? entity.alias : entity.source, status, entityId: entity.id };
    }),
    ...state.manualRules.map((rule) => ({ source: rule.source, text: rule.replacement, status: 'manual', entityId: rule.id })),
  ];
  // Find ranges only in the original text; aliases never enter another replacement pass.
  const matches = tokens.flatMap((token) => indexes(doc.text, token.source).map((start) => ({ ...token, start, end: start + token.source.length })))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const segments = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) continue;
    if (match.start > cursor) segments.push({ text: doc.text.slice(cursor, match.start), status: 'plain' });
    segments.push({ text: match.text, original: match.source, status: match.status, entityId: match.entityId });
    cursor = match.end;
  }
  if (cursor < doc.text.length) segments.push({ text: doc.text.slice(cursor), status: 'plain' });
  return { text: segments.map((part) => part.text).join(''), segments };
}

export function publishDraft(state) {
  if (!state.analyzed) return { state, ok: false, error: '请先添加材料并完成模拟解析。' };
  const invalid = state.entities.find((entity) => state.categories[entity.category] && entity.decision === 'replace' && getAliasError(entity));
  if (invalid) return { state, ok: false, error: `“${invalid.source}”的${getAliasError(invalid)}` };
  const pending = getPendingEntities(state).length;
  if (pending) return { state, ok: false, error: `还有 ${pending} 项待复核；请逐项确认替换或保留。` };
  return { state: { ...state, stage: 'export', publishedRevision: state.revision }, ok: true, error: '' };
}

export function getExportText(state) {
  if (state.publishedRevision === null || state.publishedRevision !== state.revision) return '';
  const body = CASE_DATA.documents.map((doc) => `## ${doc.title}\n\n${getPreview(state, doc.id).text}`).join('\n\n---\n\n');
  return `# 房屋买卖合同纠纷 · 虚构脱敏成果\n\n虚构案例 / 交互演示：本文件来自预置模拟材料，未运行真实 OCR；不代表真实案件处理、签署或加密结果。\n类别关闭或确认保留的信息会保留原文。人工规则仅用于这组虚构示例。\n\n${body}\n`;
}
