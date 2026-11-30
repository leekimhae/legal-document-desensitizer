import type { caseReviewSnapshotSchema } from '../../shared/case-contract.ts';
import type { SensitiveDecisionEntry, SensitiveDecisionView } from '../../shared/decision-contract.ts';
import type { DecisionChange } from '../../shared/review-matching.ts';
import type { SensitiveManualDraft } from '../../shared/manual-contract.ts';
import type { SensitivePreview } from '../../shared/preview-contract.ts';
import { unicodeCodePoints } from '../../shared/unicode-text.ts';
import { organizationAssociations, type OrganizationAssociation } from './review-organization-associations.ts';

type ReviewSnapshot = ReturnType<typeof caseReviewSnapshotSchema.parse>;
export type ComparisonItem = {
  id: string; start: number; end: number; original: string; token: string | null;
  suggestedToken: string | null; state: SensitiveDecisionEntry['state'] | 'manual';
  ruleId?: string; ruleHitCount?: number; organizationAssociation?: OrganizationAssociation;
};
type Run = { text: string; id?: string };
export type ComparisonDocument = { documentId: string; items: ComparisonItem[]; source: Run[]; draft: Run[]; overlap: boolean };

// Both decision writes compare the original listing and trail in Main. The
// receipt is the full new decision view. manual.state reads the independent
// manual journal, not the decision trail. Reuse only a matching append.
export function applyDecisionReceipt(displayed: { preview: SensitivePreview; manual: SensitiveManualDraft; snapshot: ReviewSnapshot },
  decision: SensitiveDecisionView, expected: DecisionChange[], actor: string) {
  const previous = displayed.snapshot.decision;
  const count = previous.records.length;
  if (!expected.length || decision.records.length !== count + expected.length ||
      (count && (decision.saltFingerprint !== previous.saltFingerprint ||
        decision.records[count - 1].digest !== previous.records[count - 1].digest))) return null;
  const changes = new Map(expected.map(change => [change.rowId, change]));
  const entries = new Map(decision.entries.map(entry => [entry.rowId, entry]));
  let head = previous.records.at(-1)?.digest ?? null;
  for (const record of decision.records.slice(count)) {
    const change = changes.get(record.rowId);
    const entry = entries.get(record.rowId);
    if (!change || record.previousDigest !== head || record.kind !== change.kind || record.actor !== actor ||
        record.token !== change.token || record.revokes !== change.revokes ||
        entry?.state !== (change.kind === 'revoke' ? 'undecided' : change.kind) ||
        (change.kind === 'edit' && entry.token !== change.token)) return null;
    changes.delete(record.rowId);
    head = record.digest;
  }
  const snapshot = { listing: displayed.snapshot.listing, decision };
  const documents = buildComparison(displayed.preview, snapshot, displayed.manual);
  return documents ? { snapshot, documents } : null;
}

// All three reads describe the same material. Match positions and identities before
// painting either side; a search by value would silently move repeated names.
export function buildComparison(preview: SensitivePreview, snapshot: ReviewSnapshot,
  manual: SensitiveManualDraft): ComparisonDocument[] | null {
  const associations = organizationAssociations(snapshot.listing, snapshot.decision);
  const rows = new Map(snapshot.listing.rows.map(row => [row.rowId, row]));
  const entries = new Map(snapshot.decision.entries.map(entry => [entry.rowId, entry]));
  const manualDocs = new Map(manual.documents.map(doc => [doc.documentId, doc]));
  const rules = new Map(manual.rules.map(rule => [rule.ruleId, rule]));
  if (entries.size !== rows.size || manualDocs.size !== preview.documents.length) return null;

  const hitsByDocument = new Map<string, SensitiveManualDraft['hits']>();
  for (const [active, list] of [[true, manual.hits], [false, manual.keptHits ?? []]] as const) {
    for (const hit of list) {
      if (!manualDocs.has(hit.documentId) || rules.get(hit.ruleId)?.inForce !== active) return null;
      const hits = hitsByDocument.get(hit.documentId) ?? [];
      hits.push(hit);
      hitsByDocument.set(hit.documentId, hits);
    }
  }
  const documents: ComparisonDocument[] = [];
  for (const { documentId, source } of preview.documents) {
    const manualDoc = manualDocs.get(documentId);
    if (!manualDoc) return null;
    manualDocs.delete(documentId);
    const points = unicodeCodePoints(source.text);
    const slice = (start: number, end: number) => points.slice(start, end).join('');
    const found: ComparisonItem[] = [];
    for (const occurrence of source.occurrences) {
      const row = rows.get(occurrence.rowId);
      const entry = entries.get(occurrence.rowId);
      if (!row || !entry || row.documentId !== documentId || entry.documentId !== documentId
          || row.start !== occurrence.start || row.end !== occurrence.end || row.text !== occurrence.text
          || row.categoryId !== occurrence.categoryId || row.risk !== occurrence.risk
          || row.suggestedToken !== occurrence.token || entry.entityId !== row.entityId
          || entry.risk !== row.risk || entry.categoryId !== row.categoryId || entry.placed !== (row.suggestedToken !== null)
          || (entry.state === 'confirm' && entry.token !== row.suggestedToken)
          || slice(row.start, row.end) !== row.text) return null;
      rows.delete(row.rowId);
      const association = associations.get(row.rowId);
      found.push({ id: row.rowId, start: row.start, end: row.end, original: row.text,
        token: entry.token, suggestedToken: association?.token ?? row.suggestedToken, state: entry.state,
        ...(association ? { organizationAssociation: association } : {}) });
    }

    const hits = (hitsByDocument.get(documentId) ?? []).sort((a, b) => a.start - b.start);
    const manualOnly: string[] = [];
    let previousEnd = 0;
    const manualMarks: ComparisonItem[] = [];
    for (const hit of hits) {
      const rule = rules.get(hit.ruleId)!;
      if (hit.start < previousEnd || slice(hit.start, hit.end) !== hit.text) return null;
      manualOnly.push(slice(previousEnd, hit.start), rule.inForce ? rule.token : hit.text);
      previousEnd = hit.end;
      manualMarks.push({ id: `${hit.ruleId}@${hit.start}`, start: hit.start, end: hit.end,
        original: hit.text, token: rule.inForce ? rule.token : null, suggestedToken: null,
        state: rule.inForce ? 'manual' : 'keep',
        ruleId: rule.ruleId, ruleHitCount: rule.hitCount });
    }
    // manual.state carries its own source-derived draft. Check untouched text as
    // well as hits so a document edited outside the selected spans cannot pass.
    manualOnly.push(slice(previousEnd, points.length));
    if (manualOnly.join('') !== manualDoc.text) return null;

    const marks = [...found, ...manualMarks].sort((a, b) => a.start - b.start);
    // publish/final_text.py refuses *every* overlap, including a manual phrase
    // that fully contains a kept or replaced finding. Show the original while
    // the lawyer resolves it. There is no ordering that makes a valid draft.
    const overlap = marks.some((mark, index) => index > 0 && mark.start < marks[index - 1].end);
    const doc: ComparisonDocument = { documentId, source: [], draft: [], items: overlap ? found : marks, overlap };
    let cursor = 0;
    for (const item of doc.items) {
      if (cursor < item.start) {
        const plain = { text: slice(cursor, item.start) };
        doc.source.push(plain);
        if (!overlap) doc.draft.push(plain);
      }
      doc.source.push({ id: item.id, text: item.original });
      if (!overlap) {
        const token = item.state === 'undecided' ? item.suggestedToken : item.token;
        doc.draft.push({ id: item.id, text: token ?? item.original });
      }
      cursor = item.end;
    }
    if (cursor < points.length) {
      const tail = { text: slice(cursor, points.length) };
      doc.source.push(tail);
      if (!overlap) doc.draft.push(tail);
    }
    documents.push(doc);
  }
  return rows.size === 0 ? documents : null;
}
