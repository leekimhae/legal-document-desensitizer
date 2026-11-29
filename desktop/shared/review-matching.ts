import type { SensitiveDecisionEntry, SensitiveDecisionKind, SensitiveDecisionRecord } from './decision-contract.ts';
import type { SensitiveReviewRow } from './review-contract.ts';

export type DecisionChange = Pick<SensitiveDecisionRecord, 'rowId' | 'kind' | 'token' | 'revokes'>;
type MatchingRow = Pick<SensitiveReviewRow, 'rowId' | 'entityId' | 'text' | 'suggestedToken'>;

function normalizedText(value: string) {
  return value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase();
}

export function matchingReviewRows<T extends MatchingRow>(rows: readonly T[], rowId: string): T[] {
  const target = rows.find(row => row.rowId === rowId);
  if (!target) return [];
  const text = normalizedText(target.text);
  return rows.filter(row => row.rowId === rowId || (target.entityId !== null && row.entityId === target.entityId)
    || (text !== '' && normalizedText(row.text) === text));
}

/** A confirmation uses the clicked suggestion everywhere, including a peer
 * with a different (or missing) suggestion. Such a peer needs an explicit edit. */
export function matchingDecisionChanges(rows: readonly MatchingRow[], entries: readonly SensitiveDecisionEntry[],
  rowId: string, kind: SensitiveDecisionKind, token: string | null): DecisionChange[] {
  const matches = matchingReviewRows(rows, rowId);
  if (!matches.length) return [];
  const suggested = matches.find(row => row.rowId === rowId)!.suggestedToken;
  if (kind === 'confirm' && !suggested) throw new Error('此处没有建议代称。');
  const byId = new Map(entries.map(entry => [entry.rowId, entry]));
  const changes: DecisionChange[] = [];
  for (const row of matches) {
    const entry = byId.get(row.rowId);
    if (!entry) throw new Error('材料或决定已变化，请重新读取。');
    const nextKind = kind === 'confirm' && row.suggestedToken !== suggested ? 'edit' : kind;
    const nextToken = kind === 'confirm' ? suggested : token;
    if (nextKind === 'revoke' ? entry.state === 'undecided'
      : entry.state === nextKind && (nextKind !== 'edit' || entry.token === nextToken)) continue;
    changes.push({ rowId: row.rowId, kind: nextKind, token: nextKind === 'edit' ? nextToken : null,
      revokes: nextKind === 'revoke' ? entry.seq : null });
  }
  return changes;
}
