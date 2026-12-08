import { unicodeCodePoints, unicodeCodePointLength, unicodeScalarTextSchema } from './unicode-text.ts';
import { PDF_OCR_MAX_PAGES } from './pdf-ocr-limits.ts';
// The hand-written word rules (`sensitive-manual-v1`), as the renderer and the
// acceptance read them.
//
// This layer is the one place in the engine where the lawyer, not a rule, decides
// what an occurrence is: they select words the engine never named, choose what to
// call them, and choose how far the rule reaches.  So this file holds the
// **vocabulary** (the three scopes and the sixteen refusals), the **shapes** (a
// plan, a trail, a draft) and the **arithmetic** (paragraphs, and where a hit sits
// in them) - and nothing that decides anything.
//
// Three identities are stated in the shapes rather than described beside them, and
// `z.toJSONSchema` drops every `superRefine`, so the checked-in documents are shape
// pins while the rules below are enforced at parse time on both sides:
//
//     the paragraphs tile the text            (`'\n'.join(paragraphs) === text`)
//     a hit's segments rejoin to its text     (through the newlines between them)
//     the token pieces are the hits, in order (one token per hit, nothing else)
//
// The first two are the paragraph reading: a selection's coordinates index the
// material's own text, and the screen that shows a selection has to show *where*
// it is.  Getting that wrong is quiet - a run of text is still a run of text -
// which is why the segments are re-derived here from the hit's coordinates and
// required to rejoin the hit's own words, rather than trusted as a list the engine
// happened to compute the same way.
//
// The third is the headline prohibition of this board in its manual-rule form.  A
// rule says "these words are gone"; a draft whose token pieces do not correspond
// one-for-one, in order, to the hits of that rule is a draft where the words are
// still there or where something else moved.  Because the draft carries no copy of
// the original text - the original is the material's, and putting it in the
// artifact would be the leak this whole product exists to prevent - the schema can
// state the correspondence but not the "nothing else changed" half of it.  That
// half is the engine's own guard (`PLAIN_TEXT_CHANGED`), measured by the
// acceptance with a mutation rather than promised here.
import { z } from 'zod';
import { SENSITIVE_RESOLUTION_VERSION, sensitiveCategoryIdSchema } from './sensitive-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from './review-contract.ts';

export const SENSITIVE_MANUAL_VERSION = 'sensitive-manual-v1';

// Three scopes, and the label each carries on screen.  A scope is not a
// preference: it decides which occurrences are enumerated, and the three
// enumerations differ in ways the lawyer can see.
export const SENSITIVE_MANUAL_SCOPES = ['this-occurrence', 'from-here-on', 'every-material', 'every-unmarked'] as const;
export type SensitiveManualScope = (typeof SENSITIVE_MANUAL_SCOPES)[number];
export const SENSITIVE_MANUAL_SCOPE_LABELS: Readonly<Record<SensitiveManualScope, string>> =
  Object.freeze({ 'this-occurrence': '仅本处', 'from-here-on': '当前位置及后文', 'every-material': '全部材料',
    'every-unmarked': '全案未识别处' });
export const SENSITIVE_MANUAL_THIS_SCOPE = 'this-occurrence';
export const SENSITIVE_MANUAL_AFTER_SCOPE = 'from-here-on';
export const SENSITIVE_MANUAL_ALL_SCOPE = 'every-material';

// Two kinds of record.  A rule is added; a revoke is a *new* record saying an
// added rule no longer stands, so the trail grows and "who withdrew this, and
// when" has an answer.
export const SENSITIVE_MANUAL_RECORD_KINDS = ['add', 'revoke', 'keep', 'restore'] as const;
export type SensitiveManualRecordKind = (typeof SENSITIVE_MANUAL_RECORD_KINDS)[number];
export const SENSITIVE_MANUAL_ADD_KIND = 'add';
export const SENSITIVE_MANUAL_REVOKE_KIND = 'revoke';

export const SENSITIVE_MANUAL_MAX_RULES = 2000;
export const SENSITIVE_MANUAL_MAX_HITS_PER_RULE = 2000;
export const SENSITIVE_MANUAL_MAX_SELECTION_LENGTH = 200;
export const SENSITIVE_MANUAL_MAX_DOCUMENTS = 64;
export const SENSITIVE_MANUAL_MAX_ACTOR = 64;
export const SENSITIVE_MANUAL_MAX_SALT = 256;
export const SENSITIVE_MANUAL_MAX_TEXT = 10_000_000;
export const SENSITIVE_MANUAL_MAX_SALT_FINGERPRINT = 64;

// Pinned as literals rather than checked for being strings: a pin that only asked
// "is this text" would let the engine's pattern and the validator's drift apart
// while both still parsed.  `tokenPattern` is the engine's own spelling, `\n` and
// the two separators included.
export const SENSITIVE_MANUAL_TOKEN_PATTERN = '^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$';
export const SENSITIVE_MANUAL_AT_PATTERN = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$';
export const SENSITIVE_MANUAL_RULE_ID_PATTERN = '^rule-\\d{6}$';

// The sixteen refusals, in the engine's own order.  Fourteen answer an input the
// caller could have got wrong, one per thing they could have got wrong; the last
// two are **guards**, declared here so that the two headline failures are named
// refusals rather than assertions, and the acceptance has to prove each
// load-bearing with a mutation before claiming either is reachable at all.
export const sensitiveManualMessages = Object.freeze({
  SENSITIVE_MANUAL_INPUT_INVALID: '手工选词请求的形状不对',
  SENSITIVE_MANUAL_SCOPE_INVALID: '作用范围不是三种之一',
  SENSITIVE_MANUAL_CATEGORY_INVALID: '这个类别没有对应的识别规则',
  SENSITIVE_MANUAL_DOCUMENT_UNKNOWN: '选区所在的材料不属于本案',
  SENSITIVE_MANUAL_SELECTION_INVALID: '选区为空、越界、过长，或起止落在换行上',
  SENSITIVE_MANUAL_TOKEN_INVALID: '代称不是「【标签＋序号】」的形状',
  SENSITIVE_MANUAL_TOKEN_TAKEN: '这个代称已经代表另一个值',
  SENSITIVE_MANUAL_ENTITY_PARTIAL: '命中只盖住了既有实体的一部分——只遮一半，剩下的仍是那个值',
  SENSITIVE_MANUAL_RULE_OVERLAP: '两条规则覆盖了同一段文字',
  SENSITIVE_MANUAL_HITS_OVERLAP: '同一条规则的命中互相重叠：这个词出现在它自己里面，先拼接哪一处不可发明',
  SENSITIVE_MANUAL_RULE_UNKNOWN: '规则点名的材料不属于本案',
  SENSITIVE_MANUAL_RULE_STALE: '规则记录的坐标或命中与现在的材料不符——这条规则被挪到了别的字上',
  SENSITIVE_MANUAL_REVOKE_STALE: '撤销的是一条已经不在效的规则',
  SENSITIVE_MANUAL_HIT_NOT_REPLACED: '命中说这些字没了，草稿里还看得见',
  SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED: '改动了两条命中之间的文字',
  SENSITIVE_MANUAL_JOURNAL_TAMPERED: '日记的结构或前后链接不成立',
});
export type SensitiveManualCode = keyof typeof sensitiveManualMessages;
export const SENSITIVE_MANUAL_GUARD_CODES = [
  'SENSITIVE_MANUAL_HIT_NOT_REPLACED', 'SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED',
] as const satisfies readonly SensitiveManualCode[];
export const sensitiveManualCodeSchema = z.enum(
  Object.keys(sensitiveManualMessages) as [SensitiveManualCode, ...SensitiveManualCode[]]);
export const sensitiveManualScopeSchema = z.enum(SENSITIVE_MANUAL_SCOPES);
export const sensitiveManualRecordKindSchema = z.enum(SENSITIVE_MANUAL_RECORD_KINDS);

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------
// Each shape is declared as a plain object and the schema is built from it, so the
// key tuple a pin publishes and the shape a validator enforces are one declaration
// read twice rather than two lists that have to be kept in step by hand.
const shas = z.string().regex(/^[a-f0-9]{64}$/);
const textSchema = unicodeScalarTextSchema(1, SENSITIVE_MANUAL_MAX_TEXT);
// Offsets index Unicode scalar values in the material on both sides.
// The renderer converts DOM UTF-16 selections before these coordinates travel.
const offsetSchema = z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT);
const pageNumberSchema = z.number().int().min(1).max(PDF_OCR_MAX_PAGES);
// Repeated from the review contract rather than imported: the two spellings are
// held together by the row ids that actually travel through both layers, and this
// layer must not become a reason for another layer's file to move.
const rowIdSchema = z.string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema = z.string().min(1).max(64);
const tokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const actorSchema = z.string().min(1).max(SENSITIVE_MANUAL_MAX_ACTOR)
  .regex(/^[^\u0000-\u001f\u007f\u2028\u2029]{1,64}$/);
const atSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const ruleIdSchema = z.string().regex(/^rule-\d{6}$/);
const categorySchema = sensitiveCategoryIdSchema;

// What the lawyer asks for.  The selection's *text* is not here: it is whatever
// those coordinates hold, and the engine reads it from the material so a caller
// cannot describe a selection as words it is not.
const requestShape = {
  documentId: documentIdSchema,
  start: offsetSchema,
  end: offsetSchema,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema.nullable(),
};
export const SENSITIVE_MANUAL_REQUEST_KEYS = Object.keys(requestShape) as readonly string[];
export const sensitiveManualRequestSchema = z.strictObject(requestShape);

// A paragraph, as the material's own coordinates: `textStart` is where it begins
// in the material's text, so a reader slices the paragraph out rather than
// searching for it - and searching is what would put a repeated line's selection
// on the wrong copy.
const paragraphShape = {
  index: z.number().int().min(0).max(100_000),
  textStart: offsetSchema,
  length: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
};
export const SENSITIVE_MANUAL_PARAGRAPH_KEYS = Object.keys(paragraphShape) as readonly string[];
export const sensitiveManualParagraphSchema = z.strictObject(paragraphShape);

// A declared page of the material.  Optional per material, and when declared it
// must partition the text: a map with a hole in it would let a hit be reported as
// being on no page at all, and one with an overlap would report it twice.
const pageShape = { page: pageNumberSchema, start: offsetSchema, end: offsetSchema };
export const SENSITIVE_MANUAL_PAGE_KEYS = Object.keys(pageShape) as readonly string[];
export const sensitiveManualPageSchema = z.strictObject(pageShape);

// The part of a selection that lies inside one paragraph.  Both halves of the pair
// are in the *material's* coordinates, which is what lets a screen mark the value
// inside the paragraph it belongs to rather than inside the first paragraph that
// says the same thing.
const segmentShape = {
  paragraphIndex: z.number().int().min(0).max(100_000),
  start: offsetSchema,
  end: offsetSchema,
};
export const SENSITIVE_MANUAL_SEGMENT_KEYS = Object.keys(segmentShape) as readonly string[];
export const sensitiveManualSegmentSchema = z.strictObject(segmentShape);

const selectionShape = {
  documentId: documentIdSchema,
  start: offsetSchema,
  end: offsetSchema,
  text: textSchema,
  length: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  paragraphCount: z.number().int().min(1).max(100_000),
  pages: z.array(pageNumberSchema).max(PDF_OCR_MAX_PAGES),
};
export const SENSITIVE_MANUAL_SELECTION_KEYS = Object.keys(selectionShape) as readonly string[];
export const sensitiveManualSelectionSchema = z.strictObject(selectionShape);

// What this selection should be called, and where that name came from.  The first
// answer is the interesting one: words that already carry a token in this case are
// offered *that* token, because the same value redacted twice under two names is
// the disclosure the resolution layer spent T05.4 preventing.
const tokenFieldShape = {
  categoryId: categorySchema,
  suggested: tokenSchema,
  suggestedFrom: z.enum(['existing', 'minted']),
  effective: tokenSchema,
  source: z.enum(['existing', 'minted', 'lawyer']),
};
export const SENSITIVE_MANUAL_TOKEN_KEYS = Object.keys(tokenFieldShape) as readonly string[];
export const sensitiveManualTokenFieldSchema = z.strictObject(tokenFieldShape).superRefine((token, ctx) => {
  // A name the lawyer typed is theirs; a name nobody typed is one of the two the
  // layer can produce, and `suggestedFrom` is which one.
  if (token.source !== 'lawyer' && token.source !== token.suggestedFrom)
    ctx.addIssue({ code: 'custom', message: 'A token is either the lawyer\'s or the one that was suggested' });
});

// A hit: the words a rule reached, at the material's own coordinates, and the
// paragraphs it fell into.
const hitShape = {
  documentId: documentIdSchema,
  start: offsetSchema,
  end: offsetSchema,
  text: textSchema,
  pages: z.array(pageNumberSchema).max(PDF_OCR_MAX_PAGES),
  firstParagraph: z.number().int().min(0).max(100_000),
  lastParagraph: z.number().int().min(0).max(100_000),
  segments: z.array(sensitiveManualSegmentSchema).min(1).max(100_000),
};
export const SENSITIVE_MANUAL_HIT_KEYS = Object.keys(hitShape) as readonly string[];
export const sensitiveManualHitSchema = z.strictObject(hitShape);

// A value the engine already found, swallowed whole by a hit.  It is reported
// rather than counted as one more thing covered, because the answer to "you only
// took half of it" is "take all of it" - and taking all of it means this occurrence
// was already the engine's.
const subsumedShape = {
  documentId: documentIdSchema,
  rowId: rowIdSchema,
  start: offsetSchema,
  end: offsetSchema,
};
export const SENSITIVE_MANUAL_SUBSUMED_KEYS = Object.keys(subsumedShape) as readonly string[];
export const sensitiveManualSubsumedSchema = z.strictObject(subsumedShape);

const materialShape = {
  documentId: documentIdSchema,
  text: textSchema,
  paragraphs: z.array(sensitiveManualParagraphSchema).min(1).max(100_000),
  pages: z.array(sensitiveManualPageSchema).min(1).max(PDF_OCR_MAX_PAGES).nullable(),
  hits: z.array(sensitiveManualHitSchema).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
};
export const SENSITIVE_MANUAL_MATERIAL_KEYS = Object.keys(materialShape) as readonly string[];
export const sensitiveManualMaterialSchema = z.strictObject(materialShape);

// A per-material count.  One shape, two readings, and the difference is enforced
// where it is true rather than baked in here.  A **plan** lists only the materials
// its rule reached, so every row it carries is non-zero - and the plan's refine says
// so.  A **draft** lists every material of the case, because "this rule reached one
// of three" is a fact about the draft's own scope; a rule that reached one material
// therefore leaves zero rows beside it, and those zeros are the draft's account of
// what it did not touch.  Pinning `min(1)` here made the draft of a one-material
// rule a parse failure until this board's own crossing case produced one.
const byMaterialShape = {
  documentId: documentIdSchema,
  hitCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
};
export const SENSITIVE_MANUAL_BY_MATERIAL_KEYS = Object.keys(byMaterialShape) as readonly string[];
export const sensitiveManualByMaterialSchema = z.strictObject(byMaterialShape);

const planStatsShape = {
  caseMaterialCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  affectedMaterialCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  paragraphCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS * 100_000),
  hitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  crossMaterial: z.boolean(),
  crossMaterialHitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumedRowCount: z.number().int().min(0).max(100_000),
  selectionLength: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  redactedCharacterCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_TEXT),
};
export const SENSITIVE_MANUAL_PLAN_STATS_KEYS = Object.keys(planStatsShape) as readonly string[];
export const sensitiveManualPlanStatsSchema = z.strictObject(planStatsShape);

const planShape = {
  manualVersion: z.literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  scope: sensitiveManualScopeSchema,
  scopeLabel: z.string().min(2).max(12),
  selection: sensitiveManualSelectionSchema,
  token: sensitiveManualTokenFieldSchema,
  materials: z.array(sensitiveManualMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  byMaterial: z.array(sensitiveManualByMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  hitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  affectedMaterialCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  crossMaterialHitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumed: z.array(sensitiveManualSubsumedSchema).max(100_000),
  planDigest: shas,
  stats: sensitiveManualPlanStatsSchema,
};
export const SENSITIVE_MANUAL_PLAN_KEYS = Object.keys(planShape) as readonly string[];
export const sensitiveManualPlanSchema = z.strictObject(planShape).superRefine((plan, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (plan.scopeLabel !== SENSITIVE_MANUAL_SCOPE_LABELS[plan.scope])
    invalid('A plan is labelled with the scope it was asked for');
  const documents = new Map<string, (typeof plan.materials)[number]>();
  for (const material of plan.materials) {
    const points = unicodeCodePoints(material.text);
    if (documents.has(material.documentId)) invalid('Two materials share one document id');
    documents.set(material.documentId, material);
    // The paragraphs *are* the text, read in one pass, and this is the running
    // pass: paragraph k begins where k-1 ended plus the newline the join inserted,
    // the first begins at zero, the last ends at the text's end, and each one's
    // words are the text at its own place.  Together those say the paragraphs tile
    // the text, and they make every `textStart` load-bearing rather than decorative.
    let cursor = 0;
    material.paragraphs.forEach((paragraph, index) => {
      if (paragraph.index !== index) invalid('Paragraphs are numbered by their place in the material');
      if (paragraph.textStart !== cursor) invalid('A paragraph does not begin where the one before it ended');
      cursor = paragraph.textStart + paragraph.length + 1;
    });
    if (cursor - 1 !== points.length)
      invalid('The paragraphs are not the text split on its newlines');
    if (material.pages !== null) {
      let pageCursor = 0;
      material.pages.forEach((page, index) => {
        if (page.page !== index + 1) invalid('Pages are numbered by their place in the material');
        if (page.start !== pageCursor || page.end <= page.start || page.end > points.length)
          invalid('A page map that does not partition the text reports a hit on no page, or on two');
        pageCursor = page.end;
      });
      if (pageCursor !== points.length) invalid('The page map does not reach the end of the text');
    }
    // A rule's hits land on the material once each and never overlap: two hits over
    // one character would leave the draft depending on which was spliced first.
    material.hits.forEach((hit, index) => {
      if (hit.documentId !== material.documentId) invalid('A hit is filed under a material it is not in');
      if (!(hit.start < hit.end) || hit.end > points.length)
        invalid('A hit that is empty or past the end of its material describes nothing');
      if (points.slice(hit.start, hit.end).join('') !== hit.text)
        invalid('A hit is not the material\'s words at the coordinates it reports');
      const segments = manualHitSegments(material.paragraphs, hit.start, hit.end);
      if (JSON.stringify(segments) !== JSON.stringify(hit.segments))
        invalid('A hit\'s segments are not the pieces of it that lie inside a paragraph');
      // The two statements below index into the segment list, so they are made only
      // when there is one.  A falsified hit with no pieces is already refused above,
      // and a validator that *throws* on its way to reporting would take the caller
      // down instead of naming the lie - which this board's own falsification table
      // found, and which is the difference between a refusal and a crash.
      if (hit.segments.length > 0) {
        if (hit.segments[0].paragraphIndex !== hit.firstParagraph
          || hit.segments.at(-1)!.paragraphIndex !== hit.lastParagraph)
          invalid('A hit says it begins and ends in paragraphs its segments do not name');
        if (hit.segments[0].start !== hit.start || hit.segments.at(-1)!.end !== hit.end)
          invalid('A hit\'s segments do not rejoin to the hit');
      }
      if (JSON.stringify(hit.pages) !== JSON.stringify(manualPagesOf(material.pages, hit.start, hit.end)))
        invalid('A hit reports a page the material\'s own map does not put it on');
      if (index > 0 && material.hits[index - 1].end > hit.start)
        invalid('Two hits of one rule overlap, so the draft would depend on the splice order');
    });
  }
  const selection = plan.selection;
  const chosen = documents.get(selection.documentId);
  if (chosen === undefined) invalid('The selection is in a material this plan does not carry');
  else {
    if (unicodeCodePoints(chosen.text).slice(selection.start, selection.end).join('') !== selection.text)
      invalid('The selection is not the material\'s words at the coordinates it reports');
    if (selection.end - selection.start !== selection.length)
      invalid('A selection\'s length is not the distance between its ends');
    const segments = manualHitSegments(chosen.paragraphs, selection.start, selection.end);
    if (segments.length !== selection.paragraphCount)
      invalid('A selection\'s paragraph count is not how many paragraphs its segments touch');
    if (segments.length === 0) invalid('A selection that touches no paragraph has nowhere to be shown');
    if (selection.start === selection.end) invalid('A selection of no characters selects nothing');
    if (JSON.stringify(selection.pages) !== JSON.stringify(manualPagesOf(chosen.pages, selection.start, selection.end)))
      invalid('A selection reports a page the material\'s own map does not put it on');
  }
  // The counts are the enumeration's own lengths rather than a tally kept beside
  // it: an act whose reach is estimated is an act whose reach nobody read.
  const listed = plan.materials.flatMap((material) => material.hits);
  const counted = plan.byMaterial.reduce((total, entry) => total + entry.hitCount, 0);
  if (plan.hitCount !== listed.length || plan.hitCount !== counted)
    invalid('The hit count is not the length of the enumeration it summarises');
  if (plan.crossMaterialHitCount !== listed.length) invalid('The cross-material count is not the enumeration either');
  if (plan.affectedMaterialCount !== plan.materials.length)
    invalid('A material with a hit is exactly one that appears in the materials list');
  // ...and the other direction of that sentence: a plan that carried a material it
  // did not reach would report a reach it does not have, and every count beside it
  // would still add up.
  if (plan.materials.some((material) => material.hits.length === 0))
    invalid('A plan that lists a material it did not reach reports a reach it does not have');
  if (plan.materials.length === 0) invalid('A plan that reached nothing is not a plan');
  for (const entry of plan.byMaterial) {
    const material = documents.get(entry.documentId);
    if (material === undefined) invalid('A per-material count names a material the plan does not carry');
    else {
      if (material.hits.length !== entry.hitCount)
        invalid('A per-material count is not that material\'s hits');
      const characters = material.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (characters !== entry.redactedCharacterCount)
        invalid('A per-material character count is not the characters its hits cover');
    }
  }
  if (new Set(plan.byMaterial.map((entry) => entry.documentId)).size !== plan.byMaterial.length)
    invalid('A material is counted once');
  const rowIds = plan.subsumed.map((entry) => entry.rowId);
  if (new Set(rowIds).size !== rowIds.length) invalid('A row is reported once, however many hits swallowed it');
  for (const entry of plan.subsumed) {
    const material = documents.get(entry.documentId);
    const inside = material !== undefined && material.hits.some((hit) =>
      hit.start <= entry.start && entry.end <= hit.end);
    // Half of a value is still the value: a manual hit may contain an occurrence
    // whole, never partly, and this is where that is stated about the ones it did.
    if (!inside) invalid('A subsumed row is not wholly inside a hit of its own material');
  }
  if (plan.stats.subsumedRowCount !== plan.subsumed.length)
    invalid('The subsumed count is not the list of rows it summarises');
  const stats = plan.stats;
  if (stats.affectedMaterialCount !== plan.affectedMaterialCount) invalid('Two counts of the same thing disagree');
  if (stats.crossMaterial !== (plan.affectedMaterialCount > 1))
    invalid('A plan crosses materials exactly when it reached more than one');
  if (stats.hitCount !== plan.hitCount || stats.crossMaterialHitCount !== plan.crossMaterialHitCount)
    invalid('The statistics are not the sums of what they summarise');
  if (stats.paragraphCount !== plan.materials.reduce((total, material) => total + material.paragraphs.length, 0))
    invalid('The paragraph count is not the paragraphs that were listed');
  if (stats.selectionLength !== selection.length) invalid('The two lengths of one selection disagree');
  const characters = listed.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters)
    invalid('The character count is not the characters the hits cover');
  if (stats.caseMaterialCount < plan.materials.length)
    invalid('A plan cannot reach more materials than the case has');
});

// ---------------------------------------------------------------------------
// The trail, and the draft
// ---------------------------------------------------------------------------
// A record carries no field that can hold the selected words - the value is named
// by a salted digest, exactly as a decision names it.  The token *is* carried, and
// deliberately: it is the published replacement, not the secret, and a trail that
// could not say what a rule produced could not reproduce the draft.
const recordShape = {
  seq: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  ruleId: ruleIdSchema,
  kind: sensitiveManualRecordKindSchema,
  documentId: documentIdSchema.nullable(),
  start: offsetSchema.nullable(),
  end: offsetSchema.nullable(),
  categoryId: categorySchema.nullable(),
  scope: sensitiveManualScopeSchema.nullable(),
  token: tokenSchema.nullable(),
  actor: actorSchema,
  at: atSchema,
  valueDigest: shas,
  hitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE).nullable(),
  hitDigest: shas.nullable(),
  revokes: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable(),
  previousDigest: shas.nullable(),
  digest: shas,
};
export const SENSITIVE_MANUAL_RECORD_KEYS = Object.keys(recordShape) as readonly string[];
export const sensitiveManualRecordSchema = z.strictObject(recordShape).superRefine((record, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Payload and kind correspond in both directions: an `add` with no selection is a
  // rule with no content, and one carrying a `revokes` is two records in one.
  const payload = [record.documentId, record.start, record.end, record.categoryId, record.scope,
    record.token, record.hitCount, record.hitDigest];
  if (record.kind === SENSITIVE_MANUAL_ADD_KIND) {
    if (payload.some((value) => value === null)) invalid('An added rule with no selection is a rule with no content');
    if (record.revokes !== null) invalid('An added rule that withdraws something is two records in one');
    if (record.ruleId !== `rule-${String(record.seq).padStart(6, '0')}`)
      invalid('A rule\'s name is a function of the place in the trail that created it');
  } else {
    if (payload.some((value) => value !== null)) invalid('A withdrawal carries no selection of its own');
    if (record.revokes === null || record.revokes >= record.seq)
      invalid('A withdrawal reaches back no further than the record before it');
    if (record.ruleId !== `rule-${String(record.revokes).padStart(6, '0')}`)
      invalid('The two spellings of the rule a withdrawal names have to agree');
  }
});

const journalShape = {
  manualVersion: z.literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: shas,
  records: z.array(sensitiveManualRecordSchema).max(SENSITIVE_MANUAL_MAX_RULES),
};
export const SENSITIVE_MANUAL_JOURNAL_KEYS = Object.keys(journalShape) as readonly string[];
export const sensitiveManualJournalSchema = z.strictObject(journalShape).superRefine((journal, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  let previous: string | null = null;
  journal.records.forEach((record, index) => {
    // Sequence numbers are 1..n with no gap, so deleting the middle of a trail is a
    // refusal rather than a shorter but still valid-looking history.
    if (record.seq !== index + 1) invalid('A trail whose sequence numbers have a gap is not a history');
    if (record.previousDigest !== previous) invalid('A record does not link to the record before it');
    previous = record.digest;
  });
});

// The draft's pieces.  `pieces` is not decoration: a draft that is only a string
// cannot be asked whether the words between the hits are still the words it
// started with.
const pieceShape = {
  kind: z.enum(['plain', 'token']),
  ruleId: ruleIdSchema.nullable(),
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT),
};
export const SENSITIVE_MANUAL_PIECE_KEYS = Object.keys(pieceShape) as readonly string[];
export const sensitiveManualPieceSchema = z.strictObject(pieceShape).superRefine((piece, ctx) => {
  if ((piece.kind === 'token') !== (piece.ruleId !== null))
    ctx.addIssue({ code: 'custom', message: 'A token piece names the rule that produced it, and a plain one names none' });
  if (piece.kind === 'token' && unicodeCodePointLength(piece.text) === 0)
    ctx.addIssue({ code: 'custom', message: 'A token replaces words with something' });
});

const draftDocumentShape = {
  documentId: documentIdSchema,
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT),
  length: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  pieces: z.array(sensitiveManualPieceSchema).min(1).max(2 * SENSITIVE_MANUAL_MAX_HITS_PER_RULE + 1),
  replacedHitCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  plainCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  tokenCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
};
export const SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS = Object.keys(draftDocumentShape) as readonly string[];
export const sensitiveManualDraftDocumentSchema = z.strictObject(draftDocumentShape);

const draftRuleShape = {
  ruleId: ruleIdSchema,
  seq: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  inForce: z.boolean(),
  documentId: documentIdSchema,
  start: offsetSchema,
  end: offsetSchema,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema,
  hitCount: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  valueDigest: shas,
  revokedBy: z.number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable(),
};
export const SENSITIVE_MANUAL_DRAFT_RULE_KEYS = Object.keys(draftRuleShape) as readonly string[];
export const sensitiveManualDraftRuleSchema = z.strictObject(draftRuleShape).superRefine((rule, ctx) => {
  // Withdrawing a rule is what puts it out of force; nothing else in this layer
  // does, so the two fields are the same statement said twice.
  if (rule.inForce !== (rule.revokedBy === null))
    ctx.addIssue({ code: 'custom', message: 'A rule is in force exactly when nothing withdrew it' });
  if (!(rule.start < rule.end)) ctx.addIssue({ code: 'custom', message: 'A rule selects no characters' });
});

const draftHitShape = {
  ruleId: ruleIdSchema,
  documentId: documentIdSchema,
  start: offsetSchema,
  end: offsetSchema,
  text: textSchema,
};
export const SENSITIVE_MANUAL_DRAFT_HIT_KEYS = Object.keys(draftHitShape) as readonly string[];
export const sensitiveManualDraftHitSchema = z.strictObject(draftHitShape);

const draftStatsShape = {
  ruleCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  inForceCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  revokedCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  hitCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedHitCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedRuleCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  tokenCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  plainCharacterCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  draftLength: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  sourceLength: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  unplacedRowCount: z.number().int().min(0).max(100_000),
  affectedMaterialCount: z.number().int().min(0).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
};
export const SENSITIVE_MANUAL_DRAFT_STATS_KEYS = Object.keys(draftStatsShape) as readonly string[];
export const sensitiveManualDraftStatsSchema = z.strictObject(draftStatsShape);

const draftShape = {
  manualVersion: z.literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  documents: z.array(sensitiveManualDraftDocumentSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  rules: z.array(sensitiveManualDraftRuleSchema).max(SENSITIVE_MANUAL_MAX_RULES),
  hits: z.array(sensitiveManualDraftHitSchema).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  keptHits: z.array(sensitiveManualDraftHitSchema).min(1)
    .max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE).optional(),
  byMaterial: z.array(sensitiveManualByMaterialSchema).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  stats: sensitiveManualDraftStatsSchema,
};
export const SENSITIVE_MANUAL_DRAFT_KEYS = Object.keys(draftShape) as readonly string[];
export const sensitiveManualDraftSchema = z.strictObject(draftShape).superRefine((draft, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const rules = new Map<string, (typeof draft.rules)[number]>();
  draft.rules.forEach((rule) => {
    if (rules.has(rule.ruleId)) invalid('Two rules share one id');
    rules.set(rule.ruleId, rule);
  });
  const inForce = new Set([...rules.values()].filter((rule) => rule.inForce).map((rule) => rule.ruleId));
  const documents = new Map<string, (typeof draft.documents)[number]>();
  for (const document of draft.documents) {
    if (documents.has(document.documentId)) invalid('Two documents share one id');
    documents.set(document.documentId, document);
    if (document.pieces.map((piece) => piece.text).join('') !== document.text)
      invalid('A draft is not its pieces read in order');
    if (unicodeCodePointLength(document.text) !== document.length) invalid('A draft\'s length is not the length of its text');
    // The headline, in its manual-rule form: one token piece per hit, in order,
    // carrying that rule's token.  A draft where a hit has no piece is a draft that
    // still shows words the rule claims are gone.
    const mine = draft.hits.filter((hit) => hit.documentId === document.documentId)
      .slice().sort((left, right) => left.start - right.start);
    const pieces = document.pieces.filter((piece) => piece.kind === 'token');
    if (JSON.stringify(pieces.map((piece) => piece.ruleId)) !== JSON.stringify(mine.map((hit) => hit.ruleId)))
      invalid('The tokens in a draft are not the hits of that material, in order');
    pieces.forEach((piece, index) => {
      const rule = piece.ruleId === null ? undefined : rules.get(piece.ruleId);
      if (rule === undefined) invalid('A token piece names a rule the draft does not carry');
      else if (piece.text !== rule.token) invalid('A token piece is not the token of the rule that produced it');
      if (index < mine.length && piece.text !== rules.get(mine[index].ruleId)?.token)
        invalid('A hit was replaced by a token belonging to another rule');
    });
    if (document.replacedHitCount !== mine.length)
      invalid('A draft\'s replaced-hit count is not the hits of that material');
    const characters = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
    if (document.redactedCharacterCount !== characters)
      invalid('A draft\'s character count is not the characters its hits cover');
    const plain = document.pieces.filter((piece) => piece.kind === 'plain')
      .reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document.plainCharacterCount !== plain) invalid('The plain pieces are not the characters they say they are');
    const tokens = pieces.reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document.tokenCharacterCount !== tokens) invalid('The token pieces are not the characters they say they are');
    if (document.length !== document.plainCharacterCount + document.tokenCharacterCount)
      invalid('A draft is its plain characters and its tokens and nothing else');
    for (const hit of mine) {
      if (!inForce.has(hit.ruleId)) invalid('A draft redacts with a rule that is not in force');
      if (!(hit.start < hit.end)) invalid('A draft reports a hit that covers no characters');
    }
  }
  for (const hit of draft.hits) {
    if (!documents.has(hit.documentId)) invalid('A hit is filed under a document the draft does not carry');
    if (!inForce.has(hit.ruleId)) invalid('A draft carries a hit of a rule that is not in force');
  }
  const keptByRule = new Map<string, number>();
  for (const hit of draft.keptHits ?? []) {
    const rule = rules.get(hit.ruleId);
    if (!rule || rule.inForce || !documents.has(hit.documentId) || hit.start >= hit.end
      || unicodeCodePointLength(hit.text) !== hit.end - hit.start) invalid('Invalid kept manual occurrence');
    keptByRule.set(hit.ruleId, (keptByRule.get(hit.ruleId) ?? 0) + 1);
  }
  for (const [ruleId, count] of keptByRule) {
    if (rules.get(ruleId)?.hitCount !== count) invalid('A kept rule must retain all its occurrences');
  }
  // The draft's per-material account has to be the draft's own materials, one row
  // each, carrying that material's hits and nobody else's.  Its zeros matter: a
  // material no rule in force reached is a row of zeros rather than an absent row,
  // and "the rule reached one of three materials" is only readable from the three.
  const counted = new Map<string, (typeof draft.byMaterial)[number]>();
  for (const entry of draft.byMaterial) {
    if (counted.has(entry.documentId)) invalid('A draft counts a material twice');
    counted.set(entry.documentId, entry);
    const document = documents.get(entry.documentId);
    if (document === undefined) invalid('A draft counts a material it does not carry');
    else {
      const mine = draft.hits.filter((hit) => hit.documentId === entry.documentId);
      if (entry.hitCount !== mine.length) invalid('A draft\'s per-material count is not that material\'s hits');
      const characters = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (entry.redactedCharacterCount !== characters)
        invalid('A draft\'s per-material character count is not what its hits cover');
    }
  }
  for (const document of draft.documents)
    if (!counted.has(document.documentId))
      invalid('A draft that leaves a material out of its own account is a smaller case than it is');
  const stats = draft.stats;
  if (stats.ruleCount !== draft.rules.length) invalid('The rule count is not the rules that were listed');
  if (stats.inForceCount !== inForce.size) invalid('The in-force count is not the rules still standing');
  if (stats.revokedCount !== stats.ruleCount - stats.inForceCount)
    invalid('The withdrawn rules are the ones that are not in force, and there are no others');
  if (stats.replacedRuleCount !== stats.inForceCount) invalid('Only a rule in force replaces anything');
  if (stats.hitCount !== draft.hits.length) invalid('The hit count is not the hits that were listed');
  if (stats.replacedHitCount !== draft.hits.length) invalid('Every hit of a rule in force is replaced');
  if (stats.tokenCount !== draft.hits.length) invalid('One token per hit, and one hit per token');
  const characters = draft.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters) invalid('The character count is not what the hits cover');
  if (stats.draftLength !== draft.documents.reduce((total, document) => total + document.length, 0))
    invalid('The draft length is not the lengths of the documents');
  if (stats.plainCharacterCount !== draft.documents.reduce((total, document) => total + document.plainCharacterCount, 0))
    invalid('The plain characters are not the documents\' own');
  // There is deliberately no "a draft is no longer than the source" rule here.  It
  // is a tempting one - redaction sounds like removal - and it is simply false: a
  // token is a fixed five-ish characters while the value it replaces may be two
  // (`张三`), so replacing words with their tokens can make the draft *longer*.  The
  // rule lived here until the crossing case in this board's own test produced a
  // 34-character source and a 35-character draft, and the two numbers are printed
  // beside each other on the screen precisely so that a reader can see the direction
  // for themselves rather than infer it from a bound.
  if (stats.affectedMaterialCount !== draft.documents.length)
    invalid('Every material of the case is in the draft, whether or not a rule reached it');
  if (stats.ruleCount !== rules.size) invalid('The count of rules is not the number of rules');
});

// The types the renderer reads the two documents through.  Derived from the schemas
// rather than written out beside them, so a field added to a shape reaches the panel
// as a compile error instead of as a property that is silently undefined - which,
// for a screen whose whole job is to print coordinates, is the difference between
// "the panel does not show it" and "the panel shows `undefined`".
export type SensitiveManualTokenField = z.infer<typeof sensitiveManualTokenFieldSchema>;
export type SensitiveManualHit = z.infer<typeof sensitiveManualHitSchema>;
export type SensitiveManualSubsumed = z.infer<typeof sensitiveManualSubsumedSchema>;
export type SensitiveManualMaterial = z.infer<typeof sensitiveManualMaterialSchema>;
export type SensitiveManualSelection = z.infer<typeof sensitiveManualSelectionSchema>;
export type SensitiveManualPlan = z.infer<typeof sensitiveManualPlanSchema>;
export type SensitiveManualRecord = z.infer<typeof sensitiveManualRecordSchema>;
export type SensitiveManualJournal = z.infer<typeof sensitiveManualJournalSchema>;
export type SensitiveManualPiece = z.infer<typeof sensitiveManualPieceSchema>;
export type SensitiveManualDraftDocument = z.infer<typeof sensitiveManualDraftDocumentSchema>;
export type SensitiveManualDraftRule = z.infer<typeof sensitiveManualDraftRuleSchema>;
export type SensitiveManualDraftHit = z.infer<typeof sensitiveManualDraftHitSchema>;
export type SensitiveManualDraft = z.infer<typeof sensitiveManualDraftSchema>;

// ---------------------------------------------------------------------------
// The arithmetic both languages compute
// ---------------------------------------------------------------------------
export type SensitiveManualParagraph = Readonly<{ index: number; textStart: number; length: number }>;
export type SensitiveManualSegment = Readonly<{ paragraphIndex: number; start: number; end: number }>;

// The paragraphs, in one running pass: the text split on newlines, empty ones
// included, so the join puts it back exactly.  Written here rather than re-derived
// from the engine's list so the two can be *compared* - a screen that split the
// text differently would put a selection in the wrong paragraph while every offset
// on it still looked plausible.
export function manualParagraphsOf(text: string): readonly SensitiveManualParagraph[] {
  const points = unicodeCodePoints(text);
  const paragraphs: SensitiveManualParagraph[] = [];
  let start = 0;
  for (let index = 0; index < points.length; index += 1) {
    if (points[index] === '\n') {
      paragraphs.push({ index: paragraphs.length, textStart: start, length: index - start });
      start = index + 1;
    }
  }
  paragraphs.push({ index: paragraphs.length, textStart: start, length: points.length - start });
  return paragraphs;
}

// The pieces of `[start, end)` that lie inside a paragraph, in order.  An empty
// paragraph contributes nothing - it has no characters to be part of a selection -
// so a selection that crosses a blank line has two segments rather than three, and
// the segments rejoin to the selection through the newlines between them.
export function manualHitSegments(
  paragraphs: ReadonlyArray<SensitiveManualParagraph>, start: number, end: number,
): readonly SensitiveManualSegment[] {
  const segments: SensitiveManualSegment[] = [];
  for (const paragraph of paragraphs) {
    const low = Math.max(start, paragraph.textStart);
    const high = Math.min(end, paragraph.textStart + paragraph.length);
    if (low < high) segments.push({ paragraphIndex: paragraph.index, start: low, end: high });
  }
  return segments;
}

// Which declared pages a range touches - derived from the map, never taken on
// trust.  A material with no map puts its hits on no page rather than on page one.
export function manualPagesOf(
  pages: ReadonlyArray<{ readonly page: number; readonly start: number; readonly end: number }> | null,
  start: number, end: number,
): readonly number[] {
  if (pages === null) return [];
  return pages.filter((page) => page.start < end && start < page.end).map((page) => page.page);
}

// The text with a set of ranges cut out - what a draft's plain pieces must be.  The
// ranges must be ordered and disjoint; anything else has no single reading, which is
// why this throws rather than sorting them.
export function manualPlainOf(text: string, ranges: ReadonlyArray<{ readonly start: number; readonly end: number }>): string {
  const points = unicodeCodePoints(text);
  let cursor = 0;
  let plain = '';
  for (const range of ranges) {
    if (range.start < cursor || range.end < range.start || range.end > points.length)
      throw new SensitiveManualError('SENSITIVE_MANUAL_INPUT_INVALID');
    plain += points.slice(cursor, range.start).join('');
    cursor = range.end;
  }
  return plain + points.slice(cursor).join('');
}

// How many characters a rule reaches, per material, and in total - the number the
// lawyer is shown beside the scope, computed from the enumeration's own lengths.
export function manualReachOf(plan: {
  readonly materials: ReadonlyArray<{ readonly documentId: string;
    readonly hits: ReadonlyArray<{ readonly start: number; readonly end: number }> }>;
}): Readonly<{ total: number; byMaterial: ReadonlyArray<Readonly<{ documentId: string; characters: number }>> }> {
  const byMaterial = plan.materials.map((material) => ({ documentId: material.documentId,
    characters: material.hits.reduce((total, hit) => total + (hit.end - hit.start), 0) }));
  return { total: byMaterial.reduce((total, entry) => total + entry.characters, 0), byMaterial };
}

// ---------------------------------------------------------------------------
// The pin
// ---------------------------------------------------------------------------
export const sensitiveManualContractSchema = z.strictObject({
  schemaVersion: z.literal(1),
  manualVersion: z.literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  scopes: z.array(sensitiveManualScopeSchema).min(1),
  scopeLabels: z.array(z.string().min(2)).length(SENSITIVE_MANUAL_SCOPES.length),
  thisScope: z.literal(SENSITIVE_MANUAL_THIS_SCOPE),
  afterScope: z.literal(SENSITIVE_MANUAL_AFTER_SCOPE),
  allScope: z.literal(SENSITIVE_MANUAL_ALL_SCOPE),
  recordKinds: z.array(sensitiveManualRecordKindSchema).min(1),
  addKind: z.literal(SENSITIVE_MANUAL_ADD_KIND),
  revokeKind: z.literal(SENSITIVE_MANUAL_REVOKE_KIND),
  requestKeys: z.array(z.string().min(1)).min(1),
  planKeys: z.array(z.string().min(1)).min(1),
  selectionKeys: z.array(z.string().min(1)).min(1),
  tokenKeys: z.array(z.string().min(1)).min(1),
  materialKeys: z.array(z.string().min(1)).min(1),
  paragraphKeys: z.array(z.string().min(1)).min(1),
  pageKeys: z.array(z.string().min(1)).min(1),
  segmentKeys: z.array(z.string().min(1)).min(1),
  hitKeys: z.array(z.string().min(1)).min(1),
  subsumedKeys: z.array(z.string().min(1)).min(1),
  byMaterialKeys: z.array(z.string().min(1)).min(1),
  planStatsKeys: z.array(z.string().min(1)).min(1),
  recordKeys: z.array(z.string().min(1)).min(1),
  journalKeys: z.array(z.string().min(1)).min(1),
  draftKeys: z.array(z.string().min(1)).min(1),
  pieceKeys: z.array(z.string().min(1)).min(1),
  draftDocumentKeys: z.array(z.string().min(1)).min(1),
  draftRuleKeys: z.array(z.string().min(1)).min(1),
  draftHitKeys: z.array(z.string().min(1)).min(1),
  draftStatsKeys: z.array(z.string().min(1)).min(1),
  maxRules: z.literal(SENSITIVE_MANUAL_MAX_RULES),
  maxHitsPerRule: z.literal(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  maxSelectionLength: z.literal(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  maxDocuments: z.literal(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  maxActor: z.literal(SENSITIVE_MANUAL_MAX_ACTOR),
  maxSalt: z.literal(SENSITIVE_MANUAL_MAX_SALT),
  tokenPattern: z.literal(SENSITIVE_MANUAL_TOKEN_PATTERN),
  atPattern: z.literal(SENSITIVE_MANUAL_AT_PATTERN),
  ruleIdPattern: z.literal(SENSITIVE_MANUAL_RULE_ID_PATTERN),
  guardCodes: z.array(sensitiveManualCodeSchema).min(1),
  codes: z.array(sensitiveManualCodeSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.scopes, SENSITIVE_MANUAL_SCOPES)) invalid('The pin omits a scope');
  if (!same(contract.scopeLabels, SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope])))
    invalid('The pin\'s labels are not the labels of the scopes it lists');
  if (!same(contract.recordKinds, SENSITIVE_MANUAL_RECORD_KINDS)) invalid('The pin omits a kind of record');
  if (!same(contract.codes, sensitiveManualCodeSchema.options)) invalid('The pin omits a refusal code');
  if (!same(contract.guardCodes, SENSITIVE_MANUAL_GUARD_CODES))
    invalid('The pin disagrees about which refusals are guards');
  if (!contract.guardCodes.every((code) => sensitiveManualCodeSchema.options.includes(code)))
    invalid('A guard that is not a code is not a guard');
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  // Each key tuple is compared against the shape it describes, so a field added to
  // a shape without the pin following it is a failing parse rather than a silently
  // shorter contract.
  const tuples: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
    [contract.requestKeys, SENSITIVE_MANUAL_REQUEST_KEYS],
    [contract.planKeys, SENSITIVE_MANUAL_PLAN_KEYS],
    [contract.selectionKeys, SENSITIVE_MANUAL_SELECTION_KEYS],
    [contract.tokenKeys, SENSITIVE_MANUAL_TOKEN_KEYS],
    [contract.materialKeys, SENSITIVE_MANUAL_MATERIAL_KEYS],
    [contract.paragraphKeys, SENSITIVE_MANUAL_PARAGRAPH_KEYS],
    [contract.pageKeys, SENSITIVE_MANUAL_PAGE_KEYS],
    [contract.segmentKeys, SENSITIVE_MANUAL_SEGMENT_KEYS],
    [contract.hitKeys, SENSITIVE_MANUAL_HIT_KEYS],
    [contract.subsumedKeys, SENSITIVE_MANUAL_SUBSUMED_KEYS],
    [contract.byMaterialKeys, SENSITIVE_MANUAL_BY_MATERIAL_KEYS],
    [contract.planStatsKeys, SENSITIVE_MANUAL_PLAN_STATS_KEYS],
    [contract.recordKeys, SENSITIVE_MANUAL_RECORD_KEYS],
    [contract.journalKeys, SENSITIVE_MANUAL_JOURNAL_KEYS],
    [contract.draftKeys, SENSITIVE_MANUAL_DRAFT_KEYS],
    [contract.pieceKeys, SENSITIVE_MANUAL_PIECE_KEYS],
    [contract.draftDocumentKeys, SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
    [contract.draftRuleKeys, SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
    [contract.draftHitKeys, SENSITIVE_MANUAL_DRAFT_HIT_KEYS],
    [contract.draftStatsKeys, SENSITIVE_MANUAL_DRAFT_STATS_KEYS],
  ];
  if (!tuples.every(([pinned, declared]) => same(pinned, declared)))
    invalid('A key tuple in the pin is not the shape it describes');
});
export type SensitiveManualContract = z.infer<typeof sensitiveManualContractSchema>;

export const sensitiveManualContract: SensitiveManualContract = {
  schemaVersion: 1, manualVersion: SENSITIVE_MANUAL_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION, resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  scopes: [...SENSITIVE_MANUAL_SCOPES],
  scopeLabels: SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope]),
  thisScope: SENSITIVE_MANUAL_THIS_SCOPE, afterScope: SENSITIVE_MANUAL_AFTER_SCOPE,
  allScope: SENSITIVE_MANUAL_ALL_SCOPE,
  recordKinds: [...SENSITIVE_MANUAL_RECORD_KINDS],
  addKind: SENSITIVE_MANUAL_ADD_KIND, revokeKind: SENSITIVE_MANUAL_REVOKE_KIND,
  requestKeys: [...SENSITIVE_MANUAL_REQUEST_KEYS], planKeys: [...SENSITIVE_MANUAL_PLAN_KEYS],
  selectionKeys: [...SENSITIVE_MANUAL_SELECTION_KEYS], tokenKeys: [...SENSITIVE_MANUAL_TOKEN_KEYS],
  materialKeys: [...SENSITIVE_MANUAL_MATERIAL_KEYS], paragraphKeys: [...SENSITIVE_MANUAL_PARAGRAPH_KEYS],
  pageKeys: [...SENSITIVE_MANUAL_PAGE_KEYS], segmentKeys: [...SENSITIVE_MANUAL_SEGMENT_KEYS],
  hitKeys: [...SENSITIVE_MANUAL_HIT_KEYS], subsumedKeys: [...SENSITIVE_MANUAL_SUBSUMED_KEYS],
  byMaterialKeys: [...SENSITIVE_MANUAL_BY_MATERIAL_KEYS], planStatsKeys: [...SENSITIVE_MANUAL_PLAN_STATS_KEYS],
  recordKeys: [...SENSITIVE_MANUAL_RECORD_KEYS], journalKeys: [...SENSITIVE_MANUAL_JOURNAL_KEYS],
  draftKeys: [...SENSITIVE_MANUAL_DRAFT_KEYS], pieceKeys: [...SENSITIVE_MANUAL_PIECE_KEYS],
  draftDocumentKeys: [...SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
  draftRuleKeys: [...SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
  draftHitKeys: [...SENSITIVE_MANUAL_DRAFT_HIT_KEYS], draftStatsKeys: [...SENSITIVE_MANUAL_DRAFT_STATS_KEYS],
  maxRules: SENSITIVE_MANUAL_MAX_RULES, maxHitsPerRule: SENSITIVE_MANUAL_MAX_HITS_PER_RULE,
  maxSelectionLength: SENSITIVE_MANUAL_MAX_SELECTION_LENGTH,
  maxDocuments: SENSITIVE_MANUAL_MAX_DOCUMENTS, maxActor: SENSITIVE_MANUAL_MAX_ACTOR,
  maxSalt: SENSITIVE_MANUAL_MAX_SALT,
  tokenPattern: SENSITIVE_MANUAL_TOKEN_PATTERN, atPattern: SENSITIVE_MANUAL_AT_PATTERN,
  ruleIdPattern: SENSITIVE_MANUAL_RULE_ID_PATTERN,
  guardCodes: [...SENSITIVE_MANUAL_GUARD_CODES],
  codes: Object.keys(sensitiveManualMessages) as SensitiveManualCode[],
};

export class SensitiveManualError extends Error {
  readonly code: SensitiveManualCode;
  constructor(code: SensitiveManualCode = 'SENSITIVE_MANUAL_INPUT_INVALID') {
    super(sensitiveManualMessages[code]);
    this.name = 'SensitiveManualError';
    this.code = code;
  }
}
