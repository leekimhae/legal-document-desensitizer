import type { SensitiveDecisionView } from '../../shared/decision-contract.ts';
import type { SensitiveReviewView } from '../../shared/review-contract.ts';

export type MergeChoice = {
  key: string; category: 'organization' | 'name'; entityId: string | null;
  description: string; preferred: string | null; tokens: string[];
};

export function reviewMergeChoices(listing: SensitiveReviewView, decision: SensitiveDecisionView): MergeChoice[] {
  const entries = new Map(decision.entries.map(entry => [entry.rowId, entry]));
  const groups = new Map<string, { category: MergeChoice['category']; entityId: string | null;
    counts: Map<string, number>; tokens: Set<string> }>();
  for (const row of listing.rows) {
    if (row.categoryId !== 'organization' && row.categoryId !== 'name') continue;
    const key = row.entityId ?? `unplaced:${row.categoryId}:${row.text}`;
    const entry = entries.get(row.rowId)!;
    const group = groups.get(key) ?? { category: row.categoryId, entityId: row.entityId,
      counts: new Map<string, number>(), tokens: new Set<string>() };
    const token = entry.token ?? row.suggestedToken;
    const label = entry.state === 'keep' ? '保留原文' : token ?? '待分组';
    const description = `${row.text} → ${label}`;
    group.counts.set(description, (group.counts.get(description) ?? 0) + 1);
    if (token) group.tokens.add(token);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => ({ key, category: group.category, entityId: group.entityId,
    description: [...group.counts].map(([line, count]) => `${line}（共 ${count} 处）`).join('、'),
    preferred: [...group.tokens][0] ?? null, tokens: [...group.tokens] }));
}
