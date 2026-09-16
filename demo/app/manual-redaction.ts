export type RedactionCategoryId =
  | 'person'
  | 'idNumber'
  | 'address'
  | 'phone'
  | 'company'
  | 'court'
  | 'caseNumber'
  | 'account';

export type ManualRuleScope = 'current' | 'forward' | 'all';

export type MaterialText = {
  id: string;
  title: string;
  text: string;
};

export type ManualRuleMatch = {
  documentId: string;
  index: number;
};

export type ManualRedactionRule = {
  id: string;
  source: string;
  replacement: string;
  scope: ManualRuleScope;
  documentId: string;
  selectionStart: number;
  matches: ManualRuleMatch[];
  affectedCount: number;
};

export const redactionCategories: Array<{
  id: RedactionCategoryId;
  label: string;
  defaultEnabled: boolean;
}> = [
  { id: 'person', label: '姓名', defaultEnabled: true },
  { id: 'idNumber', label: '身份证号', defaultEnabled: true },
  { id: 'address', label: '地址', defaultEnabled: true },
  { id: 'phone', label: '手机号', defaultEnabled: false },
  { id: 'company', label: '企业名称', defaultEnabled: true },
  { id: 'court', label: '法院', defaultEnabled: true },
  { id: 'caseNumber', label: '案号', defaultEnabled: false },
  { id: 'account', label: '银行账户', defaultEnabled: false },
];

function findAllIndexes(text: string, search: string): number[] {
  const indexes: number[] = [];
  let cursor = 0;

  while (cursor <= text.length - search.length) {
    const index = text.indexOf(search, cursor);
    if (index === -1) break;
    indexes.push(index);
    cursor = index + search.length;
  }

  return indexes;
}

function preserveLineBreaks(source: string, replacement: string): string {
  const sourceBreaks = source.match(/\n/g)?.length ?? 0;
  const replacementBreaks = replacement.match(/\n/g)?.length ?? 0;
  return replacementBreaks >= sourceBreaks
    ? replacement
    : `${replacement}${'\n'.repeat(sourceBreaks - replacementBreaks)}`;
}

export function suggestReplacement(selectedText: string): string {
  const value = selectedText.trim();
  if (/(?:规定|公告|通知|决定|意见)$/.test(value)) return '相关信息';
  if (/(?:公司|企业|集团|事务所)$/.test(value)) return '案涉公司';
  if (/(?:法院|检察院)$/.test(value)) return '某司法机关';
  if (/^[\u4e00-\u9fa5]{2,4}$/.test(value)) return '相关人员甲';
  return '相关信息';
}

export function buildManualRule({
  materials,
  documentId,
  selectedText,
  replacement,
  selectionStart,
  scope,
}: {
  materials: MaterialText[];
  documentId: string;
  selectedText: string;
  replacement: string;
  selectionStart: number;
  scope: ManualRuleScope;
}): ManualRedactionRule {
  const source = selectedText.trim();
  const target = replacement.trim();
  if (!source) throw new Error('请选择需要脱敏的文字');
  if (!target) throw new Error('请输入替换后的代称');

  const selectedMaterial = materials.find((material) => material.id === documentId);
  if (!selectedMaterial) throw new Error('无法定位当前材料');

  const normalizedStart = Math.max(0, selectionStart);
  const selectedIndex = selectedMaterial.text.startsWith(source, normalizedStart)
    ? normalizedStart
    : selectedMaterial.text.indexOf(source, normalizedStart);
  if (selectedIndex === -1) throw new Error('无法在文中定位所选文字');

  let matches: ManualRuleMatch[];
  if (scope === 'current') {
    matches = [{ documentId, index: selectedIndex }];
  } else if (scope === 'forward') {
    matches = findAllIndexes(selectedMaterial.text, source)
      .filter((index) => index >= selectedIndex)
      .map((index) => ({ documentId, index }));
  } else {
    matches = materials.flatMap((material) => (
      findAllIndexes(material.text, source)
        .map((index) => ({ documentId: material.id, index }))
    ));
  }

  return {
    id: `${documentId}:${selectedIndex}:${source}`,
    source,
    replacement: target,
    scope,
    documentId,
    selectionStart: selectedIndex,
    matches,
    affectedCount: matches.length,
  };
}

export function applyManualRules(
  documentText: string,
  documentId: string,
  rules: ManualRedactionRule[],
): string {
  const candidates = rules.flatMap((rule, ruleIndex) => (
    rule.matches
      .filter((match) => match.documentId === documentId)
      .map((match) => ({
        start: match.index,
        end: match.index + rule.source.length,
        replacement: preserveLineBreaks(rule.source, rule.replacement),
        ruleIndex,
      }))
  ));

  const accepted: typeof candidates = [];
  for (const candidate of candidates.sort((left, right) => {
    const lengthDifference = (right.end - right.start) - (left.end - left.start);
    return lengthDifference || right.ruleIndex - left.ruleIndex;
  })) {
    const overlaps = accepted.some((item) => candidate.start < item.end && item.start < candidate.end);
    if (!overlaps) accepted.push(candidate);
  }

  return accepted
    .sort((left, right) => right.start - left.start)
    .reduce(
      (text, match) => `${text.slice(0, match.start)}${match.replacement}${text.slice(match.end)}`,
      documentText,
    );
}

export function hasPartialRuleOverlap(
  candidateRule: ManualRedactionRule,
  existingRules: ManualRedactionRule[],
): boolean {
  return candidateRule.matches.some((candidate) => existingRules.some((existingRule) => (
    existingRule.matches.some((existing) => {
      if (candidate.documentId !== existing.documentId) return false;
      const candidateEnd = candidate.index + candidateRule.source.length;
      const existingEnd = existing.index + existingRule.source.length;
      const overlaps = candidate.index < existingEnd && existing.index < candidateEnd;
      const sameRange = candidate.index === existing.index && candidateEnd === existingEnd;
      return overlaps && !sameRange;
    })
  )));
}
