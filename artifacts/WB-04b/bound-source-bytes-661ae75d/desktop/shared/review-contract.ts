import { sourceBindingsSchema } from './source-binding.ts';
import { z } from 'zod';
import { SENSITIVE_RESOLUTION_VERSION, sensitiveCategoryIdSchema, sensitiveEvidenceSchema,
  SENSITIVE_UNVERIFIED_SUFFIX } from './sensitive-contract.ts';

// ---------------------------------------------------------------------------
// T06.1 - the findings list (`sensitive-review-v1`).
//
// P05 answers what is in the documents and which occurrences are one entity.
// This is the first P06 layer, and it answers the question a lawyer opens the
// workbench with: *what do I have to look at* - and the one that has to be
// answered before any filter is offered: *what may a filter never take away*.
//
// Two rules carry the whole contract.
//
// **Risk is derived, never stored.**  Nothing is added to the receipt.  A row's
// risk is computed from facts the resolution receipt already asserts, so the
// list can never disagree with the engine about why an item is on it:
//
//   * `pending-decision` - the occurrence has no entity, because the evidence
//     did not settle which person it is.  The case is `resolved: false` and
//     `redacted_case` refuses outright until the lawyer decides, so a filter is
//     the worst possible place to find out.
//   * `unverified` - an integrity property failed and the candidate was
//     *demoted* rather than dropped (T05.2 chose that on purpose: "written one
//     digit wrong" must not become "not reported").  The price of that choice is
//     that a human reads it, which is exactly what this level names.
//   * `verified` - every property the category checks was checked and held.
//
// **A filter may never hide what still awaits a decision.**  The first two
// levels are the ones a person must act on.  A workbench that let them be
// filtered away would show a shorter, calmer list that reads as the opposite of
// the truth - "nothing left to review".  So the visible list is
// `matched-by-the-selector` **union** `awaiting-confirmation`, in list order,
// and the union is recomputed from the rows rather than asserted: a selector
// that lost even one such row surfaces as `pendingHiddenCount > 0` instead of
// being quietly repaired.  `reviewViewSchema` then refuses to validate a view
// where `pendingVisibleCount !== pendingCount`, so the promise is a property of
// the document rather than a convention the renderer is trusted to honour.
//
// The same fail-closed instinct governs the selector.  Naming a document or a
// category this case does not have is refused by name rather than answered with
// an empty list, because "no findings here" and "we never looked there" are
// different statements to put in front of a lawyer.  An axis that is present
// must also name what it selects: `{'risks': []}` reads as "no filter" to a
// hurried reader and "nothing selected" to the code, and the two readings
// produce opposite lists, so it is refused.
//
// This file is a mirror of `desensitizer_core/sensitive/review.py`, and
// `contracts/review/findings-list-v1.json` is the pin that fails a test if
// either side moves alone.  The mirror exists because the renderer filters
// locally - a review list must not need a round trip per checkbox - and the
// acceptance holds both implementations to *the same* output on the same
// receipts, so "mirror" is a measured claim rather than a comment.
export const SENSITIVE_REVIEW_VERSION = 'sensitive-review-v1';
// Severity order, most serious first, and the order the workbench offers them.
// `SENSITIVE_REVIEW_PENDING_RISKS` is a slice rather than a second list, so the
// two vocabularies cannot drift and "awaiting confirmation" is by construction
// the prefix of the levels a person has to read.
export const SENSITIVE_REVIEW_RISKS = ['pending-decision', 'unverified', 'verified'] as const;
export type SensitiveReviewRisk = (typeof SENSITIVE_REVIEW_RISKS)[number];
export const SENSITIVE_REVIEW_PENDING_RISKS: readonly SensitiveReviewRisk[] = SENSITIVE_REVIEW_RISKS.slice(0, 2);
// The three axes the task names: risk, file, entity type.
export const SENSITIVE_REVIEW_AXES = ['risk', 'document', 'category'] as const;
// Selector keys, so a misspelled axis is a refusal rather than a silently
// ignored constraint - an ignored filter is a filter that lies about the list.
export const SENSITIVE_REVIEW_SELECTOR_KEYS = ['risks', 'documentIds', 'categoryIds'] as const;
export const SENSITIVE_REVIEW_MAX_ROWS = 20_000;
export const SENSITIVE_REVIEW_MAX_SELECTOR_VALUES = 512;

export const sensitiveReviewRiskSchema = z.enum(SENSITIVE_REVIEW_RISKS);

export const sensitiveReviewMessages = Object.freeze({
  SENSITIVE_REVIEW_INPUT_INVALID: '发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。',
  SENSITIVE_REVIEW_FILTER_INVALID: '筛选条件无效（轴名未知、取值非法或该轴没有选择任何值），未应用筛选。',
  SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN: '筛选条件指向本案不存在的材料或未扫描的类别，拒绝按空清单作答。',
});
export type SensitiveReviewCode = keyof typeof sensitiveReviewMessages;
export const sensitiveReviewCodeSchema = z.enum(Object.keys(sensitiveReviewMessages) as
  [SensitiveReviewCode, ...SensitiveReviewCode[]]);

const mentionIdSchema = z.string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const entityIdSchema = z.string().min(3).max(64).regex(/^[a-z_]+-\d{1,6}$/);
const tokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const rowIdSchema = z.string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const conflictIdSchema = z.string().min(2).max(32).regex(/^c\d+$/);

export const sensitiveReviewRowSchema = z.strictObject({
  // `document#mention`: the mention id is already unique across the case (the
  // resolution receipt asserts it), and prefixing the document makes a row id
  // that stays unique even if a later layer indexes mentions differently.
  rowId: rowIdSchema,
  documentId: z.string().min(1).max(64),
  mentionId: mentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  ruleId: z.string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/),
  variant: z.string().min(1).max(32),
  start: z.number().int().min(0).max(1_000_000),
  end: z.number().int().min(1).max(1_000_000),
  length: z.number().int().min(1).max(1_000_000),
  text: z.string().min(1).max(1_000_000),
  contextBefore: z.string().max(24), contextAfter: z.string().max(24),
  confidencePermille: z.number().int().min(1).max(1000),
  evidence: sensitiveEvidenceSchema,
  verified: z.boolean(),
  // `null` on both or a value on both: a row with a token and no entity, or an
  // entity and no token, is a row the workbench could not render honestly.
  entityId: entityIdSchema.nullable(), suggestedToken: tokenSchema.nullable(),
  risk: sensitiveReviewRiskSchema,
  // Which open questions cover this row; empty rather than null so the renderer
  // never has to tell "no conflicts" apart from "not computed".
  conflictIds: z.array(conflictIdSchema).max(64),
}).superRefine((row, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (row.end - row.start !== row.length) invalid('Row positions disagree with its text');
  if (row.text.length !== row.length) invalid('Row positions disagree with its text');
  if (row.rowId !== `${row.documentId}#${row.mentionId}`) invalid('Row id disagrees with its document and mention');
  if ((row.entityId === null) !== (row.suggestedToken === null))
    invalid('An entity id and a token must be present or absent together');
  // The variant name states the claim in both directions, exactly as the
  // receipt contract requires; a row that renamed a demoted variant would look
  // verified on screen while the engine had said the opposite.
  if (row.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === row.verified)
    invalid('variant name disagrees with verified');
  // The risk is *derived*, and this is where "derived" is enforced rather than
  // described: a caller cannot hand the list a risk level that contradicts the
  // entity and the evidence the same row carries.
  const derived = row.entityId === null ? 'pending-decision' : row.verified ? 'verified' : 'unverified';
  if (row.risk !== derived) invalid('risk disagrees with the entity and evidence it was derived from');
  if ((row.risk === 'pending-decision') !== (row.conflictIds.length > 0))
    invalid('only an occurrence inside an open conflict waits for a decision');
});
export type SensitiveReviewRow = z.infer<typeof sensitiveReviewRowSchema>;

// Non-zero tallies only, so an absent key means zero rather than unknown - the
// same convention the receipt's own `byCategory` uses.
const tallyOfRows = z.number().int().min(1).max(SENSITIVE_REVIEW_MAX_ROWS);

export const sensitiveReviewListSchema = z.strictObject({
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  resolved: z.boolean(),
  documents: sourceBindingsSchema,
  rows: z.array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: z.strictObject({
    rowCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    documentCount: z.number().int().min(1).max(64),
    pendingCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    conflictRowCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    riskCounts: z.partialRecord(sensitiveReviewRiskSchema, tallyOfRows),
    byDocument: z.partialRecord(z.string().min(1).max(64), tallyOfRows),
    byCategory: z.partialRecord(sensitiveCategoryIdSchema, tallyOfRows),
  }),
}).superRefine((list, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // One row per occurrence: the list is a projection of the receipt, so a row
  // that vanished on the way to the screen is the failure this catches.
  if (list.stats.rowCount !== list.rows.length) invalid('Row count disagrees with the list');
  if (new Set(list.rows.map((row) => row.rowId)).size !== list.rows.length) invalid('Two rows share one id');
  if (new Set(list.rows.map((row) => row.mentionId)).size !== list.rows.length) invalid('Two rows share one mention');
  if (list.stats.pendingCount !== list.rows.filter((row) => row.risk !== 'verified').length)
    invalid('Pending count disagrees with the list');
  if (list.stats.conflictRowCount !== list.rows.filter((row) => row.conflictIds.length > 0).length)
    invalid('Conflict row count disagrees with the list');
  if (list.stats.documentCount !== list.documents.length)
    invalid('Document count disagrees with the list');
  const agrees = (tally: Record<string, number>, reported: Record<string, number | undefined>): boolean =>
    [...new Set([...Object.keys(tally), ...Object.keys(reported)])]
      .every((key) => (tally[key] ?? 0) === (reported[key] ?? 0));
  const count = (pick: (row: SensitiveReviewRow) => string): Record<string, number> => {
    const counted: Record<string, number> = {};
    for (const row of list.rows) counted[pick(row)] = (counted[pick(row)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(count((row) => row.risk), list.stats.riskCounts)) invalid('Risk counts disagree with the list');
  if (!agrees(count((row) => row.documentId), list.stats.byDocument)) invalid('Per-document counts disagree with the list');
  if (!agrees(count((row) => row.categoryId), list.stats.byCategory)) invalid('Per-category counts disagree with the list');
  // Findings inside one document are ordered by offset and never overlap; a list
  // that scrambled them would put the workbench's "next similar item" steps on a
  // different order than the document itself.
  const seen = new Set<string>();
  let previous: SensitiveReviewRow | null = null;
  for (const row of list.rows) {
    if (row.documentId !== previous?.documentId && seen.has(row.documentId))
      invalid('A document is not contiguous in the list');
    if (previous !== null && previous.documentId === row.documentId && row.start <= previous.start)
      invalid('Rows are not in ascending document order');
    seen.add(row.documentId);
    previous = row;
  }
});
export type SensitiveReviewList = z.infer<typeof sensitiveReviewListSchema>;

// Absent axis means unconstrained; a present axis must name at least one value.
export const sensitiveReviewSelectorSchema = z.strictObject({
  risks: z.array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  documentIds: z.array(z.string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  categoryIds: z.array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
}).superRefine((selector, ctx) => {
  for (const values of [selector.risks, selector.documentIds, selector.categoryIds])
    if (values !== undefined && new Set(values).size !== values.length)
      ctx.addIssue({ code: 'custom', message: 'A selector axis lists one value twice' });
});
export type SensitiveReviewSelector = z.infer<typeof sensitiveReviewSelectorSchema>;

export const sensitiveReviewViewSchema = z.strictObject({
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  selector: z.strictObject({
    risks: z.array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    documentIds: z.array(z.string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    categoryIds: z.array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  }),
  unconstrained: z.boolean(),
  rows: z.array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: z.strictObject({
    rowCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    matchedCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    visibleCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    hiddenCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingVisibleCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingHiddenCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pinnedBySelectorCount: z.number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
  }),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const stats = view.stats;
  const pendingVisible = view.rows.filter((row) => row.risk !== 'verified').length;
  const visibleNonPending = view.rows.filter((row) => row.risk === 'verified').length;
  if (view.rows.length !== stats.visibleCount) invalid('Visible count disagrees with the list');
  // The promise of this whole task, enforced as an identity rather than a rule
  // the renderer is asked to remember.
  if (stats.pendingVisibleCount !== stats.pendingCount) invalid('A pending item was hidden by the filter');
  if (stats.pendingHiddenCount !== 0) invalid('A pending item was hidden by the filter');
  if (pendingVisible !== stats.pendingVisibleCount) invalid('Pending visible count disagrees with the list');
  // visible = matched + (pending the selector did not match); matched splits into
  // the matched-pending and the matched-clear, and the visible clear rows are
  // exactly the latter.  Both identities are recomputed from the rows, so a
  // hand-written count cannot pass.
  if (stats.matchedCount !== visibleNonPending + (stats.pendingCount - stats.pinnedBySelectorCount))
    invalid('Matched count disagrees with the list');
  if (stats.visibleCount !== stats.matchedCount + stats.pinnedBySelectorCount)
    invalid('Visible count is not the union of matches and pinned items');
  if (stats.hiddenCount !== stats.rowCount - stats.visibleCount) invalid('Hidden count disagrees with the list');
  if (stats.pinnedBySelectorCount > stats.pendingCount) invalid('More pinned rows than pending rows');
  if (view.unconstrained !== (Object.keys(view.selector).length === 0))
    invalid('unconstrained disagrees with the selector');
});
export type SensitiveReviewView = z.infer<typeof sensitiveReviewViewSchema>;

export class SensitiveReviewError extends Error {
  readonly code: SensitiveReviewCode;
  constructor(code: SensitiveReviewCode = 'SENSITIVE_REVIEW_INPUT_INVALID') {
    super(sensitiveReviewMessages[code]);
    this.name = 'SensitiveReviewError';
    this.code = code;
  }
}

interface ReceiptFinding {
  mentionId: string; categoryId: string; ruleId: string; variant: string; start: number; end: number;
  text: string; contextBefore?: string; contextAfter?: string; confidencePermille: number;
  evidence: z.infer<typeof sensitiveEvidenceSchema>; verified: boolean;
  entityId: string | null; suggestedToken: string | null;
}
interface ReceiptDocument { documentId: string; textLength: number; textSha256: string; findings: ReceiptFinding[] }

// Mirrors `review._documents_of`: validate just enough of the receipt to build a
// list, and refuse by name otherwise.  Everything a row copies is required here
// rather than defaulted later, so a receipt missing a field is refused on both
// sides instead of producing two lists that disagree.
function receiptDocuments(receipt: unknown): { documents: ReceiptDocument[]; conflictOf: Map<string, string> } {
  if (typeof receipt !== 'object' || receipt === null || Array.isArray(receipt)) throw new SensitiveReviewError();
  const record = receipt as Record<string, unknown>;
  if (record.resolutionVersion !== SENSITIVE_RESOLUTION_VERSION) throw new SensitiveReviewError();
  const documents = record.documents;
  if (!Array.isArray(documents) || !sourceBindingsSchema.safeParse(documents.map(d => ({ documentId: d?.documentId, textLength: d?.textLength, textSha256: d?.textSha256 }))).success) throw new SensitiveReviewError();
  const conflicts = record.conflicts ?? [];
  if (!Array.isArray(conflicts)) throw new SensitiveReviewError();
  let total = 0;
  for (const document of documents) {
    if (typeof document !== 'object' || document === null) throw new SensitiveReviewError();
    const entry = document as Record<string, unknown>;
    if (typeof entry.documentId !== 'string' || !Array.isArray(entry.findings)) throw new SensitiveReviewError();
    for (const finding of entry.findings as unknown[]) {
      if (typeof finding !== 'object' || finding === null) throw new SensitiveReviewError();
      const item = finding as Record<string, unknown>;
      if (typeof item.mentionId !== 'string' || typeof item.categoryId !== 'string'
        || typeof item.verified !== 'boolean' || typeof item.start !== 'number' || typeof item.end !== 'number'
        || typeof item.text !== 'string' || item.text.length === 0
        || typeof item.ruleId !== 'string' || item.ruleId.length === 0
        || typeof item.variant !== 'string' || item.variant.length === 0
        || typeof item.confidencePermille !== 'number'
        || typeof item.evidence !== 'object' || item.evidence === null
        || (item.contextBefore !== undefined && typeof item.contextBefore !== 'string')
        || (item.contextAfter !== undefined && typeof item.contextAfter !== 'string')) throw new SensitiveReviewError();
      const placed = (item.entityId ?? null) !== null;
      const tokenised = (item.suggestedToken ?? null) !== null;
      if (placed !== tokenised) throw new SensitiveReviewError();
      total += 1;
    }
  }
  if (total > SENSITIVE_REVIEW_MAX_ROWS) throw new SensitiveReviewError();
  const conflictOf = new Map<string, string>();
  for (const conflict of conflicts) {
    if (typeof conflict !== 'object' || conflict === null) throw new SensitiveReviewError();
    const entry = conflict as Record<string, unknown>;
    if (typeof entry.conflictId !== 'string' || !Array.isArray(entry.mentionIds)) throw new SensitiveReviewError();
    for (const mentionId of entry.mentionIds as unknown[]) {
      if (typeof mentionId !== 'string') throw new SensitiveReviewError();
      // A mention belongs to one open group, so a second assignment is a receipt
      // this layer must not paper over.
      if (conflictOf.has(mentionId)) throw new SensitiveReviewError();
      conflictOf.set(mentionId, entry.conflictId);
    }
  }
  return { documents: documents as ReceiptDocument[], conflictOf };
}

// The one level a row carries.  Waiting for a decision outranks doubt: an
// occurrence with no entity is not merely doubtful, it is unplaced, and the
// whole case is blocked until a human answers.
function deriveRisk(hasEntity: boolean, verified: boolean): SensitiveReviewRisk {
  if (!hasEntity) return 'pending-decision';
  return verified ? 'verified' : 'unverified';
}

function tally<T>(rows: readonly T[], pick: (row: T) => string): Record<string, number> {
  const counted: Record<string, number> = {};
  for (const row of rows) counted[pick(row)] = (counted[pick(row)] ?? 0) + 1;
  return counted;
}

function ordered<T>(rows: readonly T[], pick: (row: T) => string): string[] {
  const seen: string[] = [];
  for (const row of rows) {
    const value = pick(row);
    if (!seen.includes(value)) seen.push(value);
  }
  return seen;
}

// Mirrors `review.findings_list`: one row per occurrence, in the receipt's own
// order, so `rowCount` always equals the receipt's `stats.mentionCount` and a
// finding can never be dropped on the way to the screen.
export function buildSensitiveReviewList(receipt: unknown): SensitiveReviewList {
  const { documents, conflictOf } = receiptDocuments(receipt);
  const rows: SensitiveReviewRow[] = [];
  for (const document of documents)
    for (const finding of document.findings) {
      const entityId = finding.entityId ?? null;
      const conflictId = conflictOf.get(finding.mentionId);
      rows.push({
        rowId: `${document.documentId}#${finding.mentionId}`,
        documentId: document.documentId, mentionId: finding.mentionId,
        categoryId: finding.categoryId as SensitiveReviewRow['categoryId'],
        ruleId: finding.ruleId, variant: finding.variant,
        start: finding.start, end: finding.end, length: finding.end - finding.start,
        text: finding.text,
        contextBefore: finding.contextBefore ?? '', contextAfter: finding.contextAfter ?? '',
        confidencePermille: finding.confidencePermille, evidence: finding.evidence,
        verified: finding.verified, entityId, suggestedToken: finding.suggestedToken ?? null,
        risk: deriveRisk(entityId !== null, finding.verified),
        conflictIds: conflictId === undefined ? [] : [conflictId],
      });
    }
  return sensitiveReviewListSchema.parse({
    reviewVersion: SENSITIVE_REVIEW_VERSION, resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
    resolved: (receipt as Record<string, unknown>).resolved === true,
    rows,
    documents: documents.map(({ documentId, textLength, textSha256 }) => ({ documentId, textLength, textSha256 })),
    stats: {
      rowCount: rows.length, documentCount: documents.length,
      pendingCount: rows.filter((row) => row.risk !== 'verified').length,
      conflictRowCount: rows.filter((row) => row.conflictIds.length > 0).length,
      riskCounts: tally(rows, (row) => row.risk),
      byDocument: tally(rows, (row) => row.documentId),
      byCategory: tally(rows, (row) => row.categoryId),
    },
  });
}

// Mirrors `review._selector`.  Absent axis means unconstrained; a present axis
// must name at least one value, and is stored in the case's own order rather
// than the caller's, so two callers who selected the same set get the same
// document and the evidence can compare them.
function normaliseSelector(rows: readonly SensitiveReviewRow[], selector: unknown): SensitiveReviewSelector {
  if (selector === undefined || selector === null) return {};
  if (typeof selector !== 'object' || Array.isArray(selector)) throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_INVALID');
  const record = selector as Record<string, unknown>;
  if (Object.keys(record).some((key) => !(SENSITIVE_REVIEW_SELECTOR_KEYS as readonly string[]).includes(key)))
    throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_INVALID');
  const documents = new Set<string>(rows.map((row) => row.documentId));
  const presentCategories = new Set<string>(rows.map((row) => row.categoryId));
  const normalised: SensitiveReviewSelector = {};
  for (const key of SENSITIVE_REVIEW_SELECTOR_KEYS) {
    if (!(key in record)) continue;
    const values = record[key];
    if (!Array.isArray(values) || values.length === 0 || values.length > SENSITIVE_REVIEW_MAX_SELECTOR_VALUES)
      throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_INVALID');
    if (values.some((value) => typeof value !== 'string') || new Set(values).size !== values.length)
      throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_INVALID');
    const selected = new Set(values as string[]);
    if (key === 'risks') {
      if ([...selected].some((value) => !(SENSITIVE_REVIEW_RISKS as readonly string[]).includes(value)))
        throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_INVALID');
      normalised.risks = SENSITIVE_REVIEW_RISKS.filter((risk) => selected.has(risk));
    } else if (key === 'documentIds') {
      // A document this case does not hold is refused rather than answered with
      // an empty list: the lawyer would read "this file is clean".
      if ([...selected].some((value) => !documents.has(value)))
        throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
      normalised.documentIds = ordered(rows, (row) => row.documentId).filter((id) => selected.has(id));
    } else {
      // Likewise a category that was never scanned for: `disabled` categories
      // produce no rows at all, and an empty result would be a claim the scan
      // never made.
      if ([...selected].some((value) => !presentCategories.has(value)))
        throw new SensitiveReviewError('SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
      normalised.categoryIds = sensitiveCategoryIdSchema.options
        .filter((id) => selected.has(id)) as SensitiveReviewSelector['categoryIds'];
    }
  }
  return normalised;
}

// Exported because the workbench has to say *why* a row is still on screen: the
// rows a selector did not match are the ones pinned by the awaiting rule, and a
// renderer that guessed at that with its own comparison would be free to
// disagree with the count it is displaying.  With the predicate shared, the two
// are checkable against each other, and `FindingsPanel` does exactly that rather
// than trusting either side.
export function sensitiveReviewRowMatches(row: SensitiveReviewRow, selector: SensitiveReviewSelector): boolean {
  if (selector.risks !== undefined && !selector.risks.includes(row.risk)) return false;
  if (selector.documentIds !== undefined && !selector.documentIds.includes(row.documentId)) return false;
  if (selector.categoryIds !== undefined && !(selector.categoryIds as string[]).includes(row.categoryId)) return false;
  return true;
}


// Mirrors `review.apply_filter`: the visible list is what matched plus what must
// be seen, built in one pass over the list so it keeps the list's own order.  The
// counts are recomputed from that union - `pendingHiddenCount` exists to be zero
// and is only ever read from the data, never set.
export function applySensitiveReviewFilter(list: unknown, selector?: unknown): SensitiveReviewView {
  if (typeof list !== 'object' || list === null) throw new SensitiveReviewError();
  const record = list as Record<string, unknown>;
  if (record.reviewVersion !== SENSITIVE_REVIEW_VERSION || !Array.isArray(record.rows)) throw new SensitiveReviewError();
  const rows = record.rows as SensitiveReviewRow[];
  for (const row of rows)
    if (typeof row !== 'object' || row === null || typeof row.rowId !== 'string'
      || !(SENSITIVE_REVIEW_RISKS as readonly string[]).includes(row.risk as string)) throw new SensitiveReviewError();
  const normalised = normaliseSelector(rows, selector);
  const matched = rows.filter((row) => sensitiveReviewRowMatches(row, normalised));
  const matchedIds = new Set(matched.map((row) => row.rowId));
  const pending = rows.filter((row) => row.risk !== 'verified');
  const visible = rows.filter((row) => matchedIds.has(row.rowId) || row.risk !== 'verified');
  const visibleIds = new Set(visible.map((row) => row.rowId));
  return sensitiveReviewViewSchema.parse({
    reviewVersion: SENSITIVE_REVIEW_VERSION,
    resolutionVersion: record.resolutionVersion,
    selector: normalised, unconstrained: Object.keys(normalised).length === 0,
    rows: visible,
    stats: {
      rowCount: rows.length, matchedCount: matched.length, visibleCount: visible.length,
      hiddenCount: rows.length - visible.length,
      pendingCount: pending.length,
      pendingVisibleCount: pending.filter((row) => visibleIds.has(row.rowId)).length,
      pendingHiddenCount: pending.filter((row) => !visibleIds.has(row.rowId)).length,
      pinnedBySelectorCount: pending.filter((row) => !matchedIds.has(row.rowId)).length,
    },
  });
}

export const sensitiveReviewContractSchema = z.strictObject({
  schemaVersion: z.literal(1), reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  risks: z.array(sensitiveReviewRiskSchema).min(1), pendingRisks: z.array(sensitiveReviewRiskSchema).min(1),
  axes: z.array(z.enum(SENSITIVE_REVIEW_AXES)).min(1),
  selectorKeys: z.array(z.enum(SENSITIVE_REVIEW_SELECTOR_KEYS)).min(1),
  maxRows: z.literal(SENSITIVE_REVIEW_MAX_ROWS), maxSelectorValues: z.literal(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES),
  codes: z.array(sensitiveReviewCodeSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Compared against the declarations above rather than against itself: a
  // checked-in JSON file is a byte-level edit, and a test comparing two files
  // could not tell a deliberate change from a corrupted one.
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.risks, SENSITIVE_REVIEW_RISKS)) invalid('The pin disagrees about the risk levels');
  // "Awaiting confirmation" must be exactly the prefix of the levels, which is
  // what makes the workbench's promise a consequence of the vocabulary rather
  // than a rule the renderer could forget.
  if (!same(contract.pendingRisks, SENSITIVE_REVIEW_PENDING_RISKS)) invalid('The pin disagrees about the pending levels');
  if (!same(contract.pendingRisks, contract.risks.slice(0, contract.pendingRisks.length)))
    invalid('The pending levels are not the prefix of the risk levels');
  if (!same(contract.axes, SENSITIVE_REVIEW_AXES)) invalid('The pin omits a filter axis');
  if (!same(contract.selectorKeys, SENSITIVE_REVIEW_SELECTOR_KEYS)) invalid('The pin omits a selector key');
  if (!same(contract.codes, sensitiveReviewCodeSchema.options)) invalid('The pin omits a refusal code');
});
export type SensitiveReviewContract = z.infer<typeof sensitiveReviewContractSchema>;

export const sensitiveReviewContract: SensitiveReviewContract = {
  schemaVersion: 1, reviewVersion: SENSITIVE_REVIEW_VERSION, resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  risks: [...SENSITIVE_REVIEW_RISKS], pendingRisks: [...SENSITIVE_REVIEW_PENDING_RISKS],
  axes: [...SENSITIVE_REVIEW_AXES], selectorKeys: [...SENSITIVE_REVIEW_SELECTOR_KEYS],
  maxRows: SENSITIVE_REVIEW_MAX_ROWS, maxSelectorValues: SENSITIVE_REVIEW_MAX_SELECTOR_VALUES,
  codes: Object.keys(sensitiveReviewMessages) as SensitiveReviewCode[],
};
