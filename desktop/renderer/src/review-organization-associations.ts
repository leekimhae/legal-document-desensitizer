import { sensitiveDecisionTokenSchema, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import type { SensitiveReviewView } from '../../shared/review-contract.ts';

export type OrganizationAssociation = { fullName: string; sourceRowId: string; token: string };

/** A display/adoption suggestion, never a decision. Recompute from this case's
 * current, source-bound listing and effective journal replay on every change.
 * The scan must already prove a unique explicit declaration and resolution must
 * place both occurrences in the same entity. No text search, cache or new grant.
 */
export function organizationAssociations(listing: SensitiveReviewView, decision: SensitiveDecisionView) {
  const entries = new Map(decision.entries.map(entry => [entry.rowId, entry]));
  const groups = new Map<string, SensitiveReviewView['rows']>();
  for (const row of listing.rows) {
    if (row.categoryId !== 'organization' || !row.entityId) continue;
    const group = groups.get(row.entityId) ?? [];
    group.push(row); groups.set(row.entityId, group);
  }
  const associations = new Map<string, OrganizationAssociation>();
  for (const rows of groups.values()) {
    if (rows.some(row => row.conflictIds.length || !row.verified)) continue;
    const full = rows.filter(row => row.variant === 'org-legal-form');
    // A manually merged or otherwise ambiguous group is not declaration proof.
    if (new Set(full.map(row => row.text)).size !== 1) continue;
    if (full.some(row => entries.get(row.rowId)?.state === 'keep')) continue;
    const active = full.filter(row => {
      const entry = entries.get(row.rowId);
      return entry?.entityId === row.entityId && entry.documentId === row.documentId &&
        (entry.state === 'confirm' || entry.state === 'edit') &&
        sensitiveDecisionTokenSchema.safeParse(entry.token).success;
    });
    if (!active.length) continue;
    const tokens = new Set(active.map(row => entries.get(row.rowId)!.token!));
    if (tokens.size !== 1) continue;
    const source = active[0], token = entries.get(source.rowId)!.token!;
    for (const row of rows) {
      const entry = entries.get(row.rowId);
      if (row.variant === 'org-declared-alias' && entry?.state === 'undecided' &&
          entry.entityId === row.entityId && entry.documentId === row.documentId)
        associations.set(row.rowId, { fullName: source.text, sourceRowId: source.rowId, token });
    }
  }
  return associations;
}
