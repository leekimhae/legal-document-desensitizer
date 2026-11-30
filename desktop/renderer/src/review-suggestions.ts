import { SENSITIVE_BATCH_MAX_VALUES, type SensitiveBatchPlan, type SensitiveBatchRequest } from '../../shared/batch-contract.ts';
import { decisionTrailDigest, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import type { SensitiveReviewView } from '../../shared/review-contract.ts';
import { organizationAssociations, type OrganizationAssociation } from './review-organization-associations.ts';

type SuggestedRow = SensitiveReviewView['rows'][number] & { organizationAssociation?: OrganizationAssociation };
export function suggestedRows(listing: SensitiveReviewView, decision: SensitiveDecisionView): SuggestedRow[] {
  const undecided = new Set(decision.entries.filter((entry) => entry.state === 'undecided').map((entry) => entry.rowId));
  const associations = organizationAssociations(listing, decision);
  return listing.rows.filter((row) => row.suggestedToken !== null && undecided.has(row.rowId)).map(row => {
    const association = associations.get(row.rowId);
    return association ? { ...row, suggestedToken: association.token, organizationAssociation: association } : row;
  });
}

/** The selector has a protocol limit. Each write uses the preceding committed
 * trail digest, but every chunk still binds the original displayed listing. */
export async function acceptSuggestions(rows: ReturnType<typeof suggestedRows>, decision: SensitiveDecisionView, actions: {
  plan: (selection: SensitiveBatchRequest) => Promise<SensitiveBatchPlan>;
  apply: (selection: SensitiveBatchRequest, scopeDigest: string, expectedDecisionDigest: string) => Promise<SensitiveDecisionView>;
}): Promise<SensitiveDecisionView> {
  let latest = decision;
  for (let start = 0; start < rows.length;) {
    const token = rows[start].organizationAssociation?.token;
    let end = start + 1;
    while (end < rows.length && end - start < SENSITIVE_BATCH_MAX_VALUES &&
      rows[end].organizationAssociation?.token === token) end++;
    const chunk = rows.slice(start, end); start = end;
    const expected = new Map(chunk.map((row) => [row.rowId, row.suggestedToken]));
    // An explicit lawyer click adopts the displayed association with the existing
    // token-edit journal path; confirm would persist the old rule token instead.
    const selection: SensitiveBatchRequest = { kind: 'replace', method: token ? 'token' : 'confirm',
      axis: 'row', values: [...expected.keys()], token: token ?? null };
    const plan = await actions.plan(selection);
    const ids = new Set(plan.affected.map((item) => item.rowId));
    if (plan.unchangedCount || ids.size !== chunk.length || plan.affected.length !== chunk.length ||
        plan.affected.some((item) => item.stateBefore !== 'undecided' || item.nextKind !== (token ? 'edit' : 'confirm') ||
          expected.get(item.rowId) !== item.nextToken))
      throw new Error('待处理项目已变化，请刷新后再试。');
    latest = await actions.apply(selection, plan.scopeDigest, decisionTrailDigest(latest));
  }
  return latest;
}
