import { sourcesMatch } from './source-binding.ts';
import { z } from 'zod';
import { SENSITIVE_RESOLUTION_VERSION, sensitiveCategoryIdSchema } from './sensitive-contract.ts';
import {
  buildSensitiveReviewList, SensitiveReviewError, sensitiveReviewRiskSchema,
  SENSITIVE_REVIEW_VERSION, type SensitiveReviewRow,
} from './review-contract.ts';

// ---------------------------------------------------------------------------
// T06.2 - the side-by-side preview (`sensitive-preview-v1`).
//
// T06.1 answers *what do I have to look at*.  This is the layer that puts the
// document in front of the lawyer twice and has to be able to say, without
// hedging, which of the two the Agent will ever see.
//
// One document, two coordinates
// -----------------------------
// The source pane and the Agent pane show the *same* file: on one side as it
// arrived, on the other as the engine would publish it.  They are one document
// with substitutions, so an occurrence has an offset in each, and the two are
// not the same number - an 18-character identity number becomes a 4-character
// token, so everything after it shifts left.  Both offsets are computed in a
// single running pass rather than searched for: `indexOf` would answer with the
// *first* copy of a repeated value, and a pane that highlights the wrong copy of
// a name is worse than one that highlights nothing, because the lawyer sees the
// mark, believes it and approves the wrong place.
//
// The two coordinates are not kept on one record.  They are two separately typed
// lists - `source.occurrences` and `agent.spans` - that the schema requires to be
// *index-aligned*: same length, same row ids, same order, and the text between
// consecutive spans byte-identical on both sides.  That last identity is what
// makes the panes two views of one document rather than two documents that
// happen to look alike, and because it is a parse-time refinement, a preview
// whose panes drifted apart is refused at the boundary instead of rendered.
//
// The boundary is a property of the content
// -----------------------------------------
// `agent` is either `null` or a strict record of exactly `text`, `length` and
// `spans`; a span is a row id and two offsets.  There is no field on that side
// able to hold a raw value, a category or a level, so no later edit can smuggle
// an internal fact into the side that leaves the machine without `strictObject`
// refusing the record.  The renderer is not trusted to hide things - it is given
// a shape in which the thing to hide cannot be expressed.
//
// That is also why an unfinished case gets no draft with a hole in it.  If one
// occurrence has no entity the engine has no token for it, so the draft it would
// produce still carries that value; a pane labelled "Agent" showing it would be
// the exact confusion this task exists to remove.  The Agent pane refuses by
// name and lists the occurrences that block it, while the internal side keeps
// rendering: the lawyer loses an answer, not the document.
//
// Two layouts, one boundary
// -------------------------
// `full` is the three-column screen the product describes - findings list,
// source, draft.  `focused` drops the *list* so the documents get the width.
// Neither drops a reading pane, so a two-column preview is a narrower screen
// rather than a screen that quietly stopped showing what the Agent receives.
//
// This file is a mirror of `desensitizer_core/sensitive/preview.py`, and
// `contracts/review/preview-v1.json` is the pin that fails a test if either side
// moves alone.  The mirror exists because the renderer must locate an occurrence
// without a round trip per keystroke; the acceptance holds both implementations
// to *the same* document on the same receipts, refusals included, so "mirror" is
// a measured claim rather than a comment.
export const SENSITIVE_PREVIEW_VERSION = 'sensitive-preview-v1';

// Which side of the boundary a pane sits on.  A module constant rather than a
// per-request field: a caller able to label the pane that leaves the machine
// would be able to relabel the boundary itself.
export const SENSITIVE_PREVIEW_AUDIENCES = ['internal', 'agent'] as const;
export type SensitivePreviewAudience = (typeof SENSITIVE_PREVIEW_AUDIENCES)[number];

export const SENSITIVE_PREVIEW_PANE_IDS = ['findings', 'source', 'redacted'] as const;
export type SensitivePreviewPaneId = (typeof SENSITIVE_PREVIEW_PANE_IDS)[number];

export const SENSITIVE_PREVIEW_PANE_AUDIENCES: Readonly<Record<SensitivePreviewPaneId, SensitivePreviewAudience>> = {
  findings: 'internal', source: 'internal', redacted: 'agent',
};

export const SENSITIVE_PREVIEW_AGENT_PANE: SensitivePreviewPaneId = 'redacted';
// The panes that exist in *every* layout - the comparison itself.  A layout may
// drop the list; it may not drop either of these.
export const SENSITIVE_PREVIEW_READING_PANES: readonly SensitivePreviewPaneId[] = ['source', 'redacted'];

export const SENSITIVE_PREVIEW_LAYOUT_NAMES = ['full', 'focused'] as const;
export type SensitivePreviewLayout = (typeof SENSITIVE_PREVIEW_LAYOUT_NAMES)[number];
export const SENSITIVE_PREVIEW_LAYOUT_PANES: Readonly<Record<SensitivePreviewLayout, readonly SensitivePreviewPaneId[]>> = {
  full: ['findings', 'source', 'redacted'],
  focused: ['source', 'redacted'],
};
export const SENSITIVE_PREVIEW_DEFAULT_LAYOUT: SensitivePreviewLayout = 'full';

export const SENSITIVE_PREVIEW_MAX_DOCUMENTS = 64;
export const SENSITIVE_PREVIEW_MAX_OCCURRENCES = 20_000;
export const SENSITIVE_PREVIEW_MAX_TEXT = 1_000_000;

export const sensitivePreviewMessages = Object.freeze({
  SENSITIVE_PREVIEW_INPUT_INVALID:
    '预览输入无效（回执不可读、原文与回执不符，或文本使用了本层不支持的字符），未生成预览。',
  SENSITIVE_PREVIEW_LAYOUT_INVALID: '预览版式无效（未知版式），未生成预览。',
  SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN: '预览指向本案不存在的材料，拒绝按残缺的材料作答。',
  SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE:
    'Agent 内容不可预览：本案仍有未定论的发现，发布稿会保留原文，因此该栏不显示任何内容。',
});
export type SensitivePreviewCode = keyof typeof sensitivePreviewMessages;
export const sensitivePreviewCodeSchema = z.enum(Object.keys(sensitivePreviewMessages) as
  [SensitivePreviewCode, ...SensitivePreviewCode[]]);

const rowIdSchema = z.string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const mentionIdSchema = z.string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
const tokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const offsetSchema = z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT);

export const sensitivePreviewLayoutSchema = z.enum(SENSITIVE_PREVIEW_LAYOUT_NAMES);

// The internal side of one occurrence: the raw value and everything the engine
// said about it.  The Agent side has no counterpart to this record - that is the
// point rather than an omission.
export const sensitivePreviewOccurrenceSchema = z.strictObject({
  rowId: rowIdSchema,
  mentionId: mentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: sensitiveReviewRiskSchema,
  text: z.string().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  // `null` while the engine has no token for this occurrence, which is exactly
  // what makes the Agent side unpublishable.
  token: tokenSchema.nullable(),
  start: offsetSchema,
  end: offsetSchema,
}).superRefine((occurrence, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (occurrence.end <= occurrence.start) invalid('An occurrence span must be non-empty');
  if (occurrence.end - occurrence.start !== occurrence.text.length)
    invalid('An occurrence span disagrees with the value it covers');
});

export const sensitivePreviewSourceSchema = z.strictObject({
  text: z.string().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  length: z.number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  occurrences: z.array(sensitivePreviewOccurrenceSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
}).superRefine((source, ctx) => {
  if (source.length !== source.text.length)
    ctx.addIssue({ code: 'custom', message: 'The source length disagrees with its text' });
});

// The Agent side of one document.  Three fields and no others: the text the
// Agent would receive, its length, and the offsets needed to bring both panes to
// the same occurrence.  There is deliberately no field here for a raw value, a
// category or a level - not because the renderer is trusted not to draw one, but
// because a record that carried one would not parse.
export const sensitivePreviewSpanSchema = z.strictObject({
  rowId: rowIdSchema,
  start: offsetSchema,
  end: offsetSchema,
}).superRefine((span, ctx) => {
  if (span.end <= span.start)
    ctx.addIssue({ code: 'custom', message: 'An Agent span must be non-empty' });
});

export const sensitivePreviewAgentSchema = z.strictObject({
  text: z.string().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  length: z.number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  spans: z.array(sensitivePreviewSpanSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
}).superRefine((agent, ctx) => {
  if (agent.length !== agent.text.length)
    ctx.addIssue({ code: 'custom', message: 'The Agent length disagrees with its text' });
});

export const sensitivePreviewDocumentSchema = z.strictObject({
  documentId: documentIdSchema,
  source: sensitivePreviewSourceSchema,
  agent: sensitivePreviewAgentSchema.nullable(),
}).superRefine((document, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const source = document.source;
  const occurrences = source.occurrences;
  let previousEnd = 0;
  for (const occurrence of occurrences) {
    if (occurrence.start < previousEnd) invalid('Two occurrences overlap or are out of order');
    if (occurrence.end > source.length) invalid('An occurrence runs past the end of the source text');
    previousEnd = occurrence.end;
  }
  const agent = document.agent;
  if (agent === null) return;
  // The four identities that make the panes one document rather than two:
  // the same number of occurrences, the same ids in the same order, each Agent
  // span holding that occurrence's token, and the text between spans identical
  // on both sides.  A preview whose panes had drifted apart still renders as
  // *something*, which is why this is checked here rather than trusted.
  if (agent.spans.length !== occurrences.length)
    invalid('The two panes do not describe the same number of occurrences');
  let sourceCursor = 0;
  let agentCursor = 0;
  for (let index = 0; index < occurrences.length; index += 1) {
    const occurrence = occurrences[index];
    const span = agent.spans[index];
    if (span === undefined) { invalid('The Agent side is missing an occurrence'); return; }
    if (span.rowId !== occurrence.rowId) invalid('The two panes name different occurrences');
    if (occurrence.token === null) invalid('A published preview carries an occurrence with no token');
    else if (agent.text.slice(span.start, span.end) !== occurrence.token)
      invalid('An Agent span does not hold the token it claims to');
    if (source.text.slice(sourceCursor, occurrence.start) !== agent.text.slice(agentCursor, span.start))
      invalid('The text the redaction did not touch differs between the two panes');
    sourceCursor = occurrence.end;
    agentCursor = span.end;
  }
  if (source.text.slice(sourceCursor) !== agent.text.slice(agentCursor))
    invalid('The trailing text differs between the two panes');
});

export const sensitivePreviewPaneSchema = z.strictObject({
  paneId: z.enum(SENSITIVE_PREVIEW_PANE_IDS),
  audience: z.enum(SENSITIVE_PREVIEW_AUDIENCES),
  title: z.string().min(1).max(64),
  state: z.enum(['rendered', 'refused']),
  refusalCode: sensitivePreviewCodeSchema.nullable(),
  blockingRowIds: z.array(rowIdSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
}).superRefine((pane, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // The audience is the pane's, not the caller's: a record that relabelled the
  // pane which leaves the machine would let the boundary itself be edited.
  if (pane.audience !== SENSITIVE_PREVIEW_PANE_AUDIENCES[pane.paneId])
    invalid('A pane declares an audience its own identity does not have');
  if ((pane.state === 'refused') !== (pane.refusalCode !== null))
    invalid('A pane must either render or refuse by name, not both and not neither');
  if (pane.state === 'refused' && pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE)
    invalid('Only the Agent pane may refuse: the internal side always renders');
  if (pane.state === 'rendered' && pane.blockingRowIds.length)
    invalid('A rendered pane cannot be blocked by anything');
  if (pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE && pane.blockingRowIds.length)
    invalid('Only the Agent pane names the occurrences that block it');
});

export const sensitivePreviewSchema = z.strictObject({
  previewVersion: z.literal(SENSITIVE_PREVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  layout: sensitivePreviewLayoutSchema,
  columns: z.number().int().min(2).max(3),
  publishable: z.boolean(),
  panes: z.array(sensitivePreviewPaneSchema).min(2).max(3),
  documents: z.array(sensitivePreviewDocumentSchema).min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  stats: z.strictObject({
    documentCount: z.number().int().min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    documentWithOccurrencesCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    occurrenceCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    placedCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    blockingCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    agentDocumentCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    substitutedCharacterCount: z.number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT),
  }),
}).superRefine((preview, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const panes = preview.panes;
  // The layout decides the panes, in order, so a caller cannot ask for two panes
  // and be handed one of them twice.
  const expected = SENSITIVE_PREVIEW_LAYOUT_PANES[preview.layout];
  if (panes.length !== expected.length || panes.some((pane, index) => pane.paneId !== expected[index]))
    invalid('The panes are not the layout that was asked for');
  if (preview.columns !== panes.length) invalid('The column count disagrees with the panes');
  const agents = panes.filter((pane) => pane.audience === 'agent');
  if (agents.length !== 1 || panes[panes.length - 1] !== agents[0]) {
    invalid('There must be exactly one Agent pane, and it must be the last');
    // The rest of this refinement reads the Agent pane; with no single Agent
    // pane there is nothing to read, and a preview that reached this point is
    // already refused.
    return;
  }
  for (const pane of SENSITIVE_PREVIEW_READING_PANES)
    if (!panes.some((entry) => entry.paneId === pane)) invalid('A layout dropped a reading pane');
  const agentPane = agents[0];
  if (preview.publishable !== (agentPane.state === 'rendered'))
    invalid('The Agent pane renders exactly when the case can be published');
  // The Agent side exists exactly when the case is publishable.  An unfinished
  // case therefore has no draft anywhere in the document - not in the pane, not
  // in the per-file records - rather than a draft with the undecided parts left
  // in clear text.
  if (preview.documents.some((document) => (document.agent !== null) !== preview.publishable))
    invalid('A document carries an Agent side exactly when the case can be published');
  let occurrences = 0;
  let placed = 0;
  let substituted = 0;
  const blocking: string[] = [];
  for (const document of preview.documents) {
    occurrences += document.source.occurrences.length;
    if (document.source.occurrences.length) placed += 1;
    for (const occurrence of document.source.occurrences) {
      if (occurrence.token === null) blocking.push(occurrence.rowId);
      else if (preview.publishable) substituted += occurrence.text.length;
    }
  }
  const stats = preview.stats;
  if (stats.documentCount !== preview.documents.length) invalid('The document count disagrees with the documents');
  if (stats.documentWithOccurrencesCount !== placed)
    invalid('The count of documents with findings disagrees with the documents');
  if (stats.occurrenceCount !== occurrences) invalid('The occurrence count disagrees with the documents');
  if (stats.substitutedCharacterCount !== substituted)
    invalid('The substituted character count disagrees with the documents');
  // An unfinished case has no draft, so it has nothing substituted in it; a
  // preview that reported otherwise would be describing work nobody did.
  if (!preview.publishable && stats.substitutedCharacterCount !== 0)
    invalid('A case with no Agent side cannot report substituted characters');
  if (stats.blockingCount !== blocking.length) invalid('The blocking count disagrees with the documents');
  if (stats.agentDocumentCount !== (preview.publishable ? preview.documents.length : 0))
    invalid('The Agent document count disagrees with the Agent side');
  if (stats.placedCount !== occurrences - blocking.length)
    invalid('The placed count disagrees with the documents');
  // The pane names what blocks it, and the document says the same thing: a
  // refusal that listed the wrong rows would send the lawyer to the wrong place.
  if (agentPane.state === 'refused'
    && agentPane.blockingRowIds.join() !== blocking.join())
    invalid('The refused pane does not name the occurrences that block it');
  if (agentPane.state === 'rendered' && blocking.length)
    invalid('A published preview has an occurrence with no token');
});
export type SensitivePreview = z.infer<typeof sensitivePreviewSchema>;
export type SensitivePreviewDocument = SensitivePreview['documents'][number];
export type SensitivePreviewOccurrence = SensitivePreviewDocument['source']['occurrences'][number];
export type SensitivePreviewPane = SensitivePreview['panes'][number];

export class SensitivePreviewError extends Error {
  readonly code: SensitivePreviewCode;
  constructor(code: SensitivePreviewCode = 'SENSITIVE_PREVIEW_INPUT_INVALID') {
    super(sensitivePreviewMessages[code]);
    this.name = 'SensitivePreviewError';
    this.code = code;
  }
}

interface PreviewDocument { documentId: string; text: string }

// Mirrors `preview._documents`.  The strictness is deliberate: the engine's own
// document shape is `{documentId, text}` and nothing else, so a preview shown a
// richer object would be describing a case the resolution layer has never seen.
//
// The astral-plane guard is the one place this mirror knows it is JavaScript.
// The engine measures offsets in code points; `String.prototype.length` and
// `slice` count UTF-16 code units.  They agree on every character a legal
// document realistically contains and diverge on one outside the basic plane, so
// such a text is refused by name instead of being silently mis-sliced into a
// draft the Agent would receive with the wrong span highlighted.  The Python
// side refuses the same texts, which is what keeps the two implementations
// interchangeable rather than merely similar.
function previewDocuments(raw: unknown): PreviewDocument[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > SENSITIVE_PREVIEW_MAX_DOCUMENTS)
    throw new SensitivePreviewError();
  const seen = new Set<string>();
  const prepared: PreviewDocument[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      throw new SensitivePreviewError();
    const record = entry as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 2 || !('documentId' in record) || !('text' in record))
      throw new SensitivePreviewError();
    const { documentId, text } = record;
    if (typeof documentId !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(documentId)
      || typeof text !== 'string' || seen.has(documentId))
      throw new SensitivePreviewError();
    if (text.length > SENSITIVE_PREVIEW_MAX_TEXT || [...text].length !== text.length)
      throw new SensitivePreviewError();
    seen.add(documentId);
    prepared.push({ documentId, text });
  }
  return prepared;
}

// Mirrors `review.findings_list` failing: a receipt this layer cannot read is a
// refusal under this layer's own name, so the renderer has one vocabulary of
// codes to switch on rather than two.
function listingOf(receipt: unknown): ReturnType<typeof buildSensitiveReviewList> {
  try { return buildSensitiveReviewList(receipt); }
  catch (error) {
    if (error instanceof SensitiveReviewError) throw new SensitivePreviewError();
    throw error;
  }
}

// Mirrors `preview._occurrences`.  A row whose offsets do not actually hold its
// own text is refused rather than rendered: the receipt and the file are two
// artefacts, and a preview that highlighted whatever sat at those offsets would
// point the lawyer at words nobody reported.
function occurrencesOf(text: string, rows: readonly SensitiveReviewRow[]): SensitivePreviewOccurrence[] {
  const occurrences: SensitivePreviewOccurrence[] = [];
  let cursor = 0;
  for (const row of rows) {
    if (!(0 <= row.start && row.start < row.end && row.end <= text.length) || row.start < cursor)
      throw new SensitivePreviewError();
    if (text.slice(row.start, row.end) !== row.text) throw new SensitivePreviewError();
    occurrences.push({
      rowId: row.rowId, mentionId: row.mentionId, categoryId: row.categoryId,
      risk: row.risk, text: row.text, token: row.suggestedToken, start: row.start, end: row.end,
    });
    cursor = row.end;
  }
  return occurrences;
}

// The engine's own redaction, mirrored: the same running pass that builds the
// Agent text also proves where each occurrence landed in it.  Computed, never
// searched - `indexOf` would silently return the second copy of a repeated value,
// which is the drift that would make the panes disagree about the selection.
function redactedDocument(document: PreviewDocument, occurrences: readonly SensitivePreviewOccurrence[]): {
  text: string; spans: { rowId: string; start: number; end: number }[];
} {
  const pieces: string[] = [];
  const spans: { rowId: string; start: number; end: number }[] = [];
  let cursor = 0;
  let length = 0;
  for (const occurrence of occurrences) {
    if (occurrence.token === null) throw new SensitivePreviewError();
    const gap = document.text.slice(cursor, occurrence.start);
    pieces.push(gap);
    const start = length + gap.length;
    const end = start + occurrence.token.length;
    pieces.push(occurrence.token);
    spans.push({ rowId: occurrence.rowId, start, end });
    cursor = occurrence.end;
    length = end;
  }
  pieces.push(document.text.slice(cursor));
  return { text: pieces.join(''), spans };
}

function panesFor(layout: SensitivePreviewLayout, publishable: boolean, blocking: readonly string[]): SensitivePreviewPane[] {
  return SENSITIVE_PREVIEW_LAYOUT_PANES[layout].map((paneId) => {
    const audience = SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId];
    const refused = audience === 'agent' && !publishable;
    return {
      paneId, audience,
      title: paneId === 'findings' ? '发现清单（内部）' : paneId === 'source' ? '原文（内部）' : '脱敏稿（Agent）',
      state: refused ? 'refused' as const : 'rendered' as const,
      refusalCode: refused ? 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE' as const : null,
      blockingRowIds: refused ? [...blocking] : [],
    };
  });
}

// `publishable` is derived from the rows - every occurrence has an entity - and
// then required to agree with the receipt's own `resolved` flag.  The two are the
// same fact stated by different layers, so a disagreement means one of them is
// wrong about the case, and rendering either reading would be a guess.
export function buildSensitivePreview(documents: unknown, receipt: unknown, layout: unknown = SENSITIVE_PREVIEW_DEFAULT_LAYOUT): SensitivePreview {
  if (typeof layout !== 'string' || !(SENSITIVE_PREVIEW_LAYOUT_NAMES as readonly string[]).includes(layout))
    throw new SensitivePreviewError('SENSITIVE_PREVIEW_LAYOUT_INVALID');
  const prepared = previewDocuments(documents);
  const list = listingOf(receipt);
  const texts = new Set(prepared.map((document) => document.documentId));
  const rowsByDocument = new Map<string, SensitiveReviewRow[]>();
  const blocking: string[] = [];
  for (const row of list.rows) {
    // A row naming a file the caller did not hand in means the receipt and the
    // file set describe different cases; showing only the files we have would
    // drop occurrences silently, which is not a preview of this case.
    if (!texts.has(row.documentId)) throw new SensitivePreviewError('SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN');
    const bucket = rowsByDocument.get(row.documentId);
    if (bucket) bucket.push(row); else rowsByDocument.set(row.documentId, [row]);
    if (row.entityId === null) blocking.push(row.rowId);
  }
  if (!sourcesMatch(prepared, list.documents)) throw new SensitivePreviewError();
  const publishable = blocking.length === 0;
  if (publishable !== ((receipt as Record<string, unknown>).resolved === true))
    throw new SensitivePreviewError();

  const documents_: SensitivePreviewDocument[] = [];
  let occurrences = 0;
  let withOccurrences = 0;
  let substituted = 0;
  for (const document of prepared) {
    const rows = rowsByDocument.get(document.documentId) ?? [];
    const found = occurrencesOf(document.text, rows);
    const agent = publishable ? redactedDocument(document, found) : null;
    occurrences += found.length;
    if (found.length) withOccurrences += 1;
    // Zero on an unfinished case: there is no draft, so nothing was substituted
    // in it.  Counting the occurrences that *would* have been replaced would
    // report work the engine has not done and the Agent will not receive.
    if (publishable) for (const occurrence of found) substituted += occurrence.text.length;
    documents_.push({
      documentId: document.documentId,
      source: { text: document.text, length: document.text.length, occurrences: found },
      agent: agent === null ? null : { text: agent.text, length: agent.text.length, spans: agent.spans },
    });
  }
  const panes = panesFor(layout as SensitivePreviewLayout, publishable, blocking);
  return sensitivePreviewSchema.parse({
    previewVersion: SENSITIVE_PREVIEW_VERSION,
    resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
    reviewVersion: SENSITIVE_REVIEW_VERSION,
    layout, columns: panes.length, publishable, panes, documents: documents_,
    stats: {
      documentCount: documents_.length,
      documentWithOccurrencesCount: withOccurrences,
      occurrenceCount: occurrences,
      placedCount: list.rows.filter((row) => row.entityId !== null).length,
      blockingCount: blocking.length,
      agentDocumentCount: publishable ? documents_.length : 0,
      substitutedCharacterCount: substituted,
    },
  });
}

export const sensitivePreviewContractSchema = z.strictObject({
  schemaVersion: z.literal(1),
  previewVersion: z.literal(SENSITIVE_PREVIEW_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  audiences: z.array(z.enum(SENSITIVE_PREVIEW_AUDIENCES)).min(1),
  paneIds: z.array(z.enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  paneAudiences: z.array(z.strictObject({
    paneId: z.enum(SENSITIVE_PREVIEW_PANE_IDS), audience: z.enum(SENSITIVE_PREVIEW_AUDIENCES),
  })).min(1),
  layouts: z.array(z.strictObject({
    layout: sensitivePreviewLayoutSchema, paneIds: z.array(z.enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  })).min(1),
  defaultLayout: sensitivePreviewLayoutSchema,
  agentPaneId: z.enum(SENSITIVE_PREVIEW_PANE_IDS),
  readingPaneIds: z.array(z.enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  maxDocuments: z.literal(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  maxOccurrences: z.literal(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
  codes: z.array(sensitivePreviewCodeSchema).min(1),
  categoryIds: z.array(sensitiveCategoryIdSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Compared against the declarations above rather than against itself: a
  // checked-in JSON file is a byte-level edit, and a test comparing two files
  // could not tell a deliberate change from a corrupted one.
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.audiences, SENSITIVE_PREVIEW_AUDIENCES)) invalid('The pin disagrees about the audiences');
  if (!same(contract.paneIds, SENSITIVE_PREVIEW_PANE_IDS)) invalid('The pin omits a pane');
  const declared = Object.fromEntries(contract.paneAudiences.map((entry) => [entry.paneId, entry.audience]));
  for (const paneId of SENSITIVE_PREVIEW_PANE_IDS)
    if (declared[paneId] !== SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId])
      invalid(`The pin misplaces the boundary on the ${paneId} pane`);
  if (contract.paneAudiences.length !== SENSITIVE_PREVIEW_PANE_IDS.length)
    invalid('The pin lists a pane audience twice');
  // The Agent pane's identity is what the renderer labels, so the pin has to
  // agree with the table rather than merely with itself.
  if (SENSITIVE_PREVIEW_PANE_AUDIENCES[contract.agentPaneId] !== 'agent')
    invalid('The pin names a pane that is not the Agent one');
  for (const entry of contract.layouts) {
    if (!same(entry.paneIds, SENSITIVE_PREVIEW_LAYOUT_PANES[entry.layout]))
      invalid(`The pin disagrees about the ${entry.layout} layout`);
    // The comparison survives both layouts; a pin that dropped a reading pane
    // from one of them would let the renderer hide the Agent side.
    for (const pane of SENSITIVE_PREVIEW_READING_PANES)
      if (!entry.paneIds.includes(pane)) invalid(`The pin drops a reading pane from ${entry.layout}`);
  }
  if (contract.layouts.length !== SENSITIVE_PREVIEW_LAYOUT_NAMES.length)
    invalid('The pin omits a layout');
  if (!SENSITIVE_PREVIEW_LAYOUT_NAMES.includes(contract.defaultLayout))
    invalid('The pin names a default layout that does not exist');
  if (!same(contract.readingPaneIds, SENSITIVE_PREVIEW_READING_PANES))
    invalid('The pin disagrees about the reading panes');
  if (!same(contract.codes, sensitivePreviewCodeSchema.options)) invalid('The pin omits a refusal code');
  if (contract.categoryIds.length === 0) invalid('The pin omits the categories');
});
export type SensitivePreviewContract = z.infer<typeof sensitivePreviewContractSchema>;

export const sensitivePreviewContract: SensitivePreviewContract = {
  schemaVersion: 1,
  previewVersion: SENSITIVE_PREVIEW_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  audiences: [...SENSITIVE_PREVIEW_AUDIENCES],
  paneIds: [...SENSITIVE_PREVIEW_PANE_IDS],
  paneAudiences: SENSITIVE_PREVIEW_PANE_IDS.map((paneId) => ({
    paneId, audience: SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId],
  })),
  layouts: SENSITIVE_PREVIEW_LAYOUT_NAMES.map((layout) => ({
    layout, paneIds: [...SENSITIVE_PREVIEW_LAYOUT_PANES[layout]],
  })),
  defaultLayout: SENSITIVE_PREVIEW_DEFAULT_LAYOUT,
  agentPaneId: SENSITIVE_PREVIEW_AGENT_PANE,
  readingPaneIds: [...SENSITIVE_PREVIEW_READING_PANES],
  maxDocuments: SENSITIVE_PREVIEW_MAX_DOCUMENTS,
  maxOccurrences: SENSITIVE_PREVIEW_MAX_OCCURRENCES,
  codes: Object.keys(sensitivePreviewMessages) as SensitivePreviewCode[],
  // The catalogue is read from the shared sensitive contract so this pin cannot
  // go stale about which categories a case can carry.
  categoryIds: [...sensitiveCategoryIdSchema.options],
};
