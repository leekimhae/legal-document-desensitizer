import type { SensitiveResolutionDecision, SensitiveResolutionReceipt } from '../../shared/sensitive-contract.ts';

type GroupingSource = Pick<SensitiveResolutionReceipt, 'documents' | 'decisions'>;

/** resolve.decide recomputes from source. Restate every prior lawyer category so
 * changing one category cannot silently discard another category's decision. */
export function resolutionRestatement(source: GroupingSource, categoryId: string,
  assigned: Record<string, string>): SensitiveResolutionDecision[] {
  const findings = source.documents.flatMap((document) => document.findings);
  const byId = new Map(findings.map((finding) => [finding.mentionId, finding]));
  const choice = findings.filter((finding) => finding.categoryId === categoryId);
  if (!choice.length || choice.some((finding) => !assigned[finding.mentionId])
    || Object.keys(assigned).some((id) => !choice.some((finding) => finding.mentionId === id)))
    throw new Error('请为所选类别的每一处识别结果指定分组。');
  const group = (items: readonly string[], label: (id: string) => string): string[][] => {
    const buckets = new Map<string, string[]>();
    for (const id of items) {
      const key = label(id);
      const bucket = buckets.get(key) ?? [];
      bucket.push(id); buckets.set(key, bucket);
    }
    return [...buckets.values()];
  };
  const decisions: SensitiveResolutionDecision[] = [{ kind: 'partition',
    clusters: group(choice.map((finding) => finding.mentionId), (id) => assigned[id]) }];
  for (const prior of source.decisions) {
    if (prior.categoryId === categoryId) continue;
    if (prior.mentionIds.some((id) => !byId.get(id)?.entityId))
      throw new Error('旧分组决定不能完整重述，请重新读取案件。');
    decisions.push({ kind: 'partition', clusters: group(prior.mentionIds,
      (id) => byId.get(id)!.entityId!) });
  }
  return decisions;
}
