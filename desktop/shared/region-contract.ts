// The image-region review - where the values sit on a page, and the picture with
// them covered (`sensitive-regions-v1`), as the renderer and the acceptance read
// it.
//
// This file holds the **vocabulary**, the **shapes** and the **arithmetic**.  It
// deliberately does not hold a decoder: the renderer never paints anything - it
// shows the rectangles the engine measured and the page the engine produced - so
// what a reader can check here is that a document's coordinates and its produced
// pictures agree, not that a picture is what it claims to be.  That second claim
// belongs to whichever side decoded the pixels.
//
// The one identity this whole board exists for is stated in the shape rather than
// described beside it:
//
//     (a page has boxes) <=> (its pixels changed) <=> (it was re-encoded)
//
// A layer that redacted the text and left the picture alone would produce a
// document where the first and second disagree, and one that re-encoded every
// page without painting it would produce one where the second and third do.  So
// neither "the file changed" nor "the text was rewritten" can stand in for the
// other: `outputSha256` is recorded for an audit, and the **pixel** digests are
// what the schema compares, because re-encoding changes the file and not one
// pixel.
//
// `superRefine` carries those identities, and `z.toJSONSchema` drops it - the
// checked-in `region-preview-v1.json` is therefore a shape pin, while the rules
// are enforced at parse time on both sides.  The acceptance demonstrates each one
// being falsified rather than assuming a refinement that is never fed a lie does
// anything at all.
import { z } from 'zod';
import { PDF_OCR_MAX_PAGES, PDF_OCR_MAX_TOTAL_BYTES } from './pdf-ocr-limits.ts';
import { SENSITIVE_MAX_CASE_FINDINGS, SENSITIVE_MAX_TEXT_CHARS,
  SENSITIVE_RESOLUTION_VERSION, sensitiveCategoryIdSchema } from './sensitive-contract.ts';
import { SENSITIVE_REVIEW_RISKS, SENSITIVE_REVIEW_VERSION } from './review-contract.ts';

export const SENSITIVE_REGIONS_VERSION = 'sensitive-regions-v1';

// One rectangle of one colour.  The alpha byte is the load-bearing one: 255 says
// the value is *gone from the file*, not dimmed under a translucent box, so a
// layer that painted at 60% opacity would fail this pin while still passing "the
// box changed something".
export const SENSITIVE_REGION_FILL = [0, 0, 0, 255] as const;

export const SENSITIVE_REGION_MAX_PAGES = PDF_OCR_MAX_PAGES;
export const SENSITIVE_REGION_MAX_SIDE = 2400;
export const SENSITIVE_REGION_MAX_PIXELS = 1_000_000;
export const SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE = 2000;
export const SENSITIVE_REGION_MAX_DOCUMENTS = 64;
export const SENSITIVE_REGION_MAX_IMAGE_BYTES = 32 * 1024 * 1024;
export const SENSITIVE_REGION_MAX_TEXT = SENSITIVE_MAX_TEXT_CHARS;
export const SENSITIVE_REGION_MAX_CASE_PAGES = 4096;
export const SENSITIVE_REGION_MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
// The reader is bounded by `MAX_IMAGE_BYTES`, but the writer's output is not the
// input: it re-encodes.  That ceiling is *derived* rather than measured - the
// writer emits filter 0 and deflate, so its output cannot exceed the raw scanline
// bytes plus a fixed per-block overhead, and the raw bytes are at most
// `MAX_PIXELS` four-byte pixels plus one filter byte per row.
export const SENSITIVE_REGION_MAX_OUTPUT_BYTES = SENSITIVE_REGION_MAX_IMAGE_BYTES;
export const SENSITIVE_REGION_MAX_INDEX_BYTES = 128 * 1024 * 1024;
export const SENSITIVE_REGION_MAX_JOB_INPUT_BYTES = PDF_OCR_MAX_TOTAL_BYTES;
export const SENSITIVE_REGION_MAX_JOB_OUTPUT_BYTES = PDF_OCR_MAX_TOTAL_BYTES;
// The engine's own pattern is Python's (`\Z`), and it is pinned as that literal
// rather than as a JavaScript one: the pin is compared byte-for-byte against what
// the engine prints, and the validator below is a separate, JavaScript-valid
// expression.  Normalising the pin "for tidiness" would be the drift it exists to
// catch.
export const SENSITIVE_REGION_BLOCK_ID_PATTERN = 'p\\d{4}-b\\d{4}\\Z';

// The whole preview document, and nothing beyond it.
export const SENSITIVE_REGION_PREVIEW_KEYS = ['regionVersion', 'resolutionVersion', 'reviewVersion',
  'fill', 'publishable', 'refusalCode', 'blockingRowIds', 'materials', 'regionDigest',
  'stats'] as const;
export const SENSITIVE_REGION_MATERIAL_KEYS = ['documentId', 'text', 'pages'] as const;
export const SENSITIVE_REGION_PAGE_KEYS = ['page', 'width', 'height', 'channels', 'imageSha256',
  'blocks', 'boxes', 'occurrences', 'output', 'refusalCode'] as const;
export const SENSITIVE_REGION_BLOCK_KEYS = ['blockId', 'bbox', 'text', 'textStart', 'rowIds'] as const;
export const SENSITIVE_REGION_BOX_KEYS = ['blockId', 'page', 'bbox', 'fill', 'rowIds'] as const;
export const SENSITIVE_REGION_OCCURRENCE_KEYS = ['rowId', 'mentionId', 'categoryId', 'risk',
  'text', 'token', 'page', 'blockId', 'ocrStart', 'ocrEnd', 'bbox', 'placed'] as const;
export const SENSITIVE_REGION_OUTPUT_KEYS = ['outputSha256', 'bytes', 'image', 'boxCount',
  'boxPixelCount', 'changedPixelCount', 'filledPixelCount', 'outsideChangedPixelCount',
  'inputPixelSha256', 'outputPixelSha256', 'reencoded'] as const;
// `plannedBoxPixelCount` beside the render's `boxPixelCount` is not a redundancy:
// for a case that cannot be published the first is the area the plan covers and
// the second is zero, and one word for both would make "nothing was painted"
// indistinguishable from "nothing was planned".
export const SENSITIVE_REGION_STATS_KEYS = ['materialCount', 'pageCount', 'blockCount',
  'occurrenceCount', 'placedOccurrenceCount', 'blockingCount', 'boxCount',
  'coveredOccurrenceCount', 'plannedBoxPixelCount', 'outputPageCount', 'paintedPageCount',
  'unchangedPageCount', 'refusedPageCount', 'boxPixelCount', 'changedPixelCount',
  'filledPixelCount', 'outsideChangedPixelCount'] as const;

export const sensitiveRegionMessages = Object.freeze({
  SENSITIVE_REGION_INPUT_INVALID:
    '图片区域输入无效（材料、页面、区块或图片不符合契约），未给出坐标。',
  SENSITIVE_REGION_DOCUMENT_UNKNOWN: '输入指向本案不存在的材料，拒绝按残缺的材料作答。',
  SENSITIVE_REGION_TEXT_MISMATCH: '识别文本与区块不一致，或无文字页的图片无法确认为空白。请检查原页并重新解析。',
  SENSITIVE_REGION_SPAN_SPLIT: '发现跨过了两个识别区块，一个矩形无法同时盖住两处，拒绝作答。',
  SENSITIVE_REGION_KEEP_MASK_CONFLICT:
    '遮挡区域与明确保留的文字重叠，无法同时保留和遮挡。请检查该处的复核决定。',
  SENSITIVE_REGION_REGION_STALE: '遮框计划与当前图片或回执不符，拒绝按旧计划涂改这张图片。',
  SENSITIVE_REGION_AGENT_UNPUBLISHABLE:
    '本案仍有未定论的发现，发布稿会保留原文，因此不产出任何输出图片。',
  SENSITIVE_REGION_IMAGE_UNCHANGED:
    '遮框存在但没有任何像素被改变：文字已改而图片未改，属于本层必须拒绝的最严重情形。',
  SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED: '遮框之外的像素被改动，拒绝对未展示的区域动手。',
});
export type SensitiveRegionCode = keyof typeof sensitiveRegionMessages;
// The last two are **guards**: no well-formed case can reach them, they exist so
// that the two headline failures are named refusals rather than assertions, and
// the acceptance has to prove each load-bearing with a mutation before it can
// claim they are reachable at all.
export const SENSITIVE_REGION_GUARD_CODES = [
  'SENSITIVE_REGION_IMAGE_UNCHANGED', 'SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED',
] as const satisfies readonly SensitiveRegionCode[];
export const sensitiveRegionCodeSchema = z.enum(
  Object.keys(sensitiveRegionMessages) as [SensitiveRegionCode, ...SensitiveRegionCode[]]);

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const coordinate = z.number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bboxSchema = z.tuple([coordinate, coordinate, coordinate, coordinate]);
const blockIdSchema = z.string().regex(/^p\d{4}-b\d{4}$/);
type Bbox = readonly [number, number, number, number];

// Reused verbatim from the two layers this one sits on: a row id is a document
// and a mention, a mention is a document and an occurrence, a token is a bracket
// pair, and a document id is a filename-safe word.
export const sensitiveRegionRowIdSchema =
  z.string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
export const sensitiveRegionMentionIdSchema = z.string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
export const sensitiveRegionDocumentIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
export const sensitiveRegionTokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
export const sensitiveRegionFillSchema = z.array(z.number().int().min(0).max(255)).length(4);
const offsetSchema = z.number().int().min(0).max(SENSITIVE_REGION_MAX_TEXT);
const byteLengthSchema = z.number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES);
// Every picture in this layer is a PNG, before and after: the engine refuses
// anything whose signature is not PNG's, and the produced page is written by its
// own encoder.  Requiring the magic's base64 prefix makes "the output is a
// picture" a property of the document rather than of the field name.
const imageBase64Schema = z.string()
  .min(4).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/).startsWith('iVBORw0KGgo');

// A rectangle with no pixels is not a rectangle, and this is checked on the
// element rather than only on the document: a degenerate box would make "every
// pixel inside it is the fill" a true statement about the empty set, which is
// exactly the kind of vacuous truth this board is written to refuse.  What the
// element cannot check is that it fits *its page* - that needs the page, and the
// document-level refinement below says it there.
//
// `textStart` is where this block begins in the **material's** text, which is the
// coordinate system `ocrStart`/`ocrEnd` are expressed in.  It is carried rather
// than re-derived: a reader that wants to mark the value inside the block it was
// read from would otherwise search for the block's text and find the first block
// that happens to say the same thing.  The document-level pass below checks it.
export const sensitiveRegionBlockSchema = z.strictObject({
  blockId: blockIdSchema,
  bbox: bboxSchema,
  text: z.string().max(SENSITIVE_REGION_MAX_TEXT),
  textStart: offsetSchema,
  rowIds: z.array(sensitiveRegionRowIdSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
}).superRefine((block, ctx) => {
  if (degenerate(block.bbox))
    ctx.addIssue({ code: 'custom', message: 'A degenerate block describes no pixels' });
});
export type SensitiveRegionBlock = z.infer<typeof sensitiveRegionBlockSchema>;

export const sensitiveRegionBoxSchema = z.strictObject({
  blockId: blockIdSchema,
  page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox: bboxSchema,
  fill: sensitiveRegionFillSchema,
  rowIds: z.array(sensitiveRegionRowIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
}).superRefine((box, ctx) => {
  if (degenerate(box.bbox))
    ctx.addIssue({ code: 'custom', message: 'A degenerate box describes no pixels' });
});
export type SensitiveRegionBox = z.infer<typeof sensitiveRegionBoxSchema>;

// One occurrence: the value, where it is in the recognised text, and which
// recognised block holds it.  `ocrStart`/`ocrEnd` index the *material's* text,
// which is why the check that they point at the value is made against
// `material.text` and not against the block: a two-page document's second page
// begins at an offset that no block's own text could explain.
export const sensitiveRegionOccurrenceSchema = z.strictObject({
  rowId: sensitiveRegionRowIdSchema,
  mentionId: sensitiveRegionMentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: z.enum(SENSITIVE_REVIEW_RISKS),
  text: z.string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  token: sensitiveRegionTokenSchema.nullable(),
  page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  blockId: blockIdSchema,
  ocrStart: offsetSchema,
  ocrEnd: offsetSchema,
  bbox: bboxSchema,
  placed: z.boolean(),
});
export type SensitiveRegionOccurrence = z.infer<typeof sensitiveRegionOccurrenceSchema>;

// What the render measured, per page.  For a page with no boxes this is a report
// of *no change*: the very bytes the caller handed in, `reencoded: false`, and
// two pixel digests that are equal.  That is stated, not left absent, so "no box,
// no change" is measured on the same scale as its converse.
export const sensitiveRegionOutputSchema = z.strictObject({
  outputSha256: sha,
  bytes: byteLengthSchema,
  image: imageBase64Schema,
  boxCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  changedPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  filledPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  outsideChangedPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  inputPixelSha256: sha,
  outputPixelSha256: sha,
  reencoded: z.boolean(),
});
export type SensitiveRegionOutput = z.infer<typeof sensitiveRegionOutputSchema>;

export const sensitiveRegionPageSchema = z.strictObject({
  page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: z.number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  // 2 and 6 in PNG's own numbering: truecolour, with or without alpha.  A
  // palette or greyscale page is refused by the reader rather than converted, so
  // a four-byte fill is the widest thing this layer ever writes and a three-byte
  // one is the narrowest.
  channels: z.union([z.literal(3), z.literal(4)]),
  imageSha256: sha,
  blocks: z.array(sensitiveRegionBlockSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxes: z.array(sensitiveRegionBoxSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  occurrences: z.array(sensitiveRegionOccurrenceSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  output: sensitiveRegionOutputSchema.nullable(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
});
export type SensitiveRegionPage = z.infer<typeof sensitiveRegionPageSchema>;

export const sensitiveRegionMaterialSchema = z.strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: z.string().max(SENSITIVE_REGION_MAX_TEXT),
  pages: z.array(sensitiveRegionPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES),
});
export type SensitiveRegionMaterial = z.infer<typeof sensitiveRegionMaterialSchema>;

function regionCounts(minimum: number) {
  return {
    materialCount: z.number().int().min(minimum).max(SENSITIVE_REGION_MAX_DOCUMENTS),
    pageCount: z.number().int().min(minimum).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
    blockCount: z.number().int().min(minimum).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  };
}
export const sensitiveRegionStatsSchema = z.strictObject({
  ...regionCounts(0),
  occurrenceCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
  placedOccurrenceCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
  blockingCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
  boxCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  coveredOccurrenceCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
  plannedBoxPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_CASE_PAGES * SENSITIVE_REGION_MAX_SIDE ** 2),
  outputPageCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  paintedPageCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  unchangedPageCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  refusedPageCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  boxPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_CASE_PAGES * SENSITIVE_REGION_MAX_SIDE ** 2),
  changedPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_CASE_PAGES * SENSITIVE_REGION_MAX_SIDE ** 2),
  filledPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_CASE_PAGES * SENSITIVE_REGION_MAX_SIDE ** 2),
  outsideChangedPixelCount: z.number().int().min(0).max(SENSITIVE_REGION_MAX_CASE_PAGES * SENSITIVE_REGION_MAX_SIDE ** 2),
});

// `region.plan` is coordinates only. The engine's plan intentionally has no
// `output` or image bytes: a plan may be read before safe image export exists.
const regionPlanPageSchema = sensitiveRegionPageSchema.omit({ output: true, refusalCode: true });
const regionPlanMaterialSchema = z.strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: z.string().max(SENSITIVE_REGION_MAX_TEXT),
  pages: z.array(regionPlanPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES),
});
const regionPlanStatsSchema = sensitiveRegionStatsSchema.pick({
  materialCount: true, pageCount: true, blockCount: true, occurrenceCount: true,
  placedOccurrenceCount: true, blockingCount: true, boxCount: true,
  coveredOccurrenceCount: true, plannedBoxPixelCount: true,
}).extend(regionCounts(0));
export const sensitiveRegionPlanSchema = z.strictObject({
  regionVersion: z.literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: z.boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: z.array(sensitiveRegionRowIdSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  materials: z.array(regionPlanMaterialSchema).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha,
  stats: regionPlanStatsSchema,
}).superRefine((plan, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (plan.publishable !== (plan.blockingRowIds.length === 0)
    || plan.publishable !== (plan.refusalCode === null)) invalid('The blocking rows decide publishability');
  const pages = plan.materials.flatMap((material) => material.pages);
  const blocks = pages.flatMap((page) => page.blocks);
  const boxes = pages.flatMap((page) => page.boxes);
  const occurrences = pages.flatMap((page) => page.occurrences);
  if (plan.stats.materialCount !== plan.materials.length || plan.stats.pageCount !== pages.length
    || plan.stats.blockCount !== blocks.length || plan.stats.boxCount !== boxes.length
    || plan.stats.occurrenceCount !== occurrences.length
    || plan.stats.placedOccurrenceCount !== occurrences.filter((row) => row.placed).length
    || plan.stats.blockingCount !== plan.blockingRowIds.length
    || plan.stats.coveredOccurrenceCount !== boxes.reduce((sum, box) => sum + box.rowIds.length, 0)
    || plan.stats.plannedBoxPixelCount !== pages.reduce((sum, page) =>
      sum + regionBoxPixelCount(page.boxes), 0))
    invalid('The region counts must describe the boxes and occurrences returned');
  for (const page of pages) {
    const byId = new Map(page.blocks.map((block) => [block.blockId, block]));
    for (const box of page.boxes) {
      const block = byId.get(box.blockId);
      if (!block || box.page !== page.page || box.bbox.join() !== block.bbox.join()
        || box.fill.join() !== plan.fill.join()) invalid('A box must cover its own recognised block');
    }
  }
});
export type SensitiveRegionPlan = z.infer<typeof sensitiveRegionPlanSchema>;

export function regionBoxPixelCount(boxes: readonly { bbox: readonly number[] }[]): number {
  const edges = [...new Set(boxes.flatMap(({ bbox }) => [bbox[1], bbox[3]]))].sort((a, b) => a - b);
  let count = 0;
  for (let i = 1; i < edges.length; i++) {
    const top = edges[i - 1];
    const intervals = boxes.filter(({ bbox }) => bbox[1] <= top && bbox[3] > top)
      .map(({ bbox }) => [bbox[0], bbox[2]]).sort((a, b) => a[0] - b[0]);
    let end = 0;
    for (const [left, right] of intervals) {
      count += Math.max(0, right - Math.max(left, end)) * (edges[i] - top);
      end = Math.max(end, right);
    }
  }
  return count;
}
function degenerate(bbox: readonly number[]): boolean {
  return bbox[0] >= bbox[2] || bbox[1] >= bbox[3];
}

export const sensitiveRegionPreviewSchema = z.strictObject({
  regionVersion: z.literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: z.boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: z.array(sensitiveRegionRowIdSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  materials: z.array(sensitiveRegionMaterialSchema).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha,
  stats: sensitiveRegionStatsSchema,
}).superRefine((preview, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Publishability is the same statement said three ways, and the third is the
  // engine's only reason to withhold a picture: a case with an undecided row
  // would ship a draft still carrying the original values, so no page of it is
  // produced at all.
  if (preview.publishable !== (preview.refusalCode === null))
    invalid('A document that can be published carries no refusal, and one that cannot carries it');
  if (preview.publishable !== (preview.blockingRowIds.length === 0))
    invalid('A document is publishable exactly when nothing is blocking it');
  if (!preview.publishable && preview.refusalCode !== 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
    invalid('The only reason a page is withheld here is an unresolved case');
  if (new Set(preview.blockingRowIds).size !== preview.blockingRowIds.length)
    invalid('A row is named once, however often it was listed');
  if (preview.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid('The whole document is covered in the declared fill, not in a per-page colour');
  if (preview.fill[3] !== 255)
    invalid('A translucent fill leaves the value legible under the box');

  const totals = {boxCount: 0, covered: 0, occurrences: 0, placed: 0, blocks: 0,
    plannedBoxPixelCount: 0, outputPageCount: 0, paintedPageCount: 0, unchangedPageCount: 0,
    refusedPageCount: 0, boxPixelCount: 0, changedPixelCount: 0, filledPixelCount: 0,
    outsideChangedPixelCount: 0, pageCount: 0};
  const documents = new Set<string>();
  for (const material of preview.materials) {
    if (documents.has(material.documentId)) invalid('Two materials share one document id');
    documents.add(material.documentId);
    // The recognised text and the blocks are the same characters read twice, and
    // what ties the two coordinate systems together is *stated* rather than
    // re-derived: a block declares where it begins in the material's text, so an
    // occurrence's material-level offsets become a position inside its own block
    // by subtraction alone.  Searching for the block's text instead would find the
    // first block that happens to say the same thing, and a highlight over the
    // wrong copy of a repeated line is worse than no highlight at all.
    //
    // The check is the single running pass the engine used.  Block k begins where
    // block k-1 ended plus the newline the join inserted, the first begins at
    // zero, the last ends at the text's end, and each block's text is the text at
    // its declared place.  Together those say `blocks joined by '\n' === text`
    // *and* make every `textStart` load-bearing: a block moved by one character
    // fails here rather than silently marking the wrong run of text.
    let cursor = 0;
    for (const page of material.pages)
      for (const block of page.blocks) {
        if (block.textStart !== cursor)
          invalid('A block does not begin where the block before it ended');
        if (material.text.slice(block.textStart, block.textStart + block.text.length) !== block.text)
          invalid('A block is not the recognised text at the place it says it is');
        cursor += block.text.length + 1;
      }
    if (Math.max(0, cursor - 1) !== material.text.length)
      invalid('The recognised text is not its blocks read in order');
    // Offsets are code points in the engine and UTF-16 code units here, so a text
    // that leaves the basic plane has no single index in both languages.  The
    // engine refuses such a text by name before planning anything; this states it
    // as a property of the document rather than trusting that it did.
    if ([...material.text].length !== material.text.length)
      invalid('A character outside the basic plane has no single index in both languages');
    material.pages.forEach((page, index) => {
      totals.pageCount += 1;
      if (page.page !== index + 1) invalid('Pages are numbered by their place in the material');
      if (page.width * page.height > SENSITIVE_REGION_MAX_PIXELS)
        invalid('A page larger than the pixel ceiling is not one this layer will decode');
      const blockIds = new Map<string, Bbox>();
      const blocksById = new Map<string, (typeof page.blocks)[number]>();
      for (const block of page.blocks) {
        totals.blocks += 1;
        if (blockIds.has(block.blockId)) invalid('Two blocks on one page share an id');
        if (!block.blockId.startsWith(`p${String(page.page).padStart(4, '0')}-`))
          invalid('A block is not named after the page it is on');
        if (degenerate(block.bbox)) invalid('A degenerate block describes no pixels');
        if (block.bbox[2] > page.width || block.bbox[3] > page.height)
          invalid('A block outside its own page describes a different picture');
        blockIds.set(block.blockId, block.bbox);
        blocksById.set(block.blockId, block);
      }
      // Each box covers its recognised block. Overlaps count once in the painted area.
      const boxes = new Map<string, (typeof page.boxes)[number]>();
      const coveredPixels = regionBoxPixelCount(page.boxes);
      totals.plannedBoxPixelCount += coveredPixels;
      for (const box of page.boxes) {
        totals.boxCount += 1;
        if (box.page !== page.page) invalid('A box is filed on a page it is not on');
        if (boxes.has(box.blockId)) invalid('One block needs one box, not two');
        const blockBbox = blockIds.get(box.blockId);
        if (blockBbox === undefined) invalid('A box must be a recognised block');
        else if (blockBbox.join() !== box.bbox.join())
          invalid('The box is not the rectangle of the block it names');
        if (degenerate(box.bbox)) invalid('A degenerate box would make the fill a claim about nothing');
        if (box.bbox[2] > page.width || box.bbox[3] > page.height)
          invalid('A box outside its own page cannot be painted');
        if (box.fill.join() !== preview.fill.join())
          invalid('Every box is painted in the document fill');
        if (new Set(box.rowIds).size !== box.rowIds.length)
          invalid('A box names an occurrence once');
        boxes.set(box.blockId, box);
      }
      // The occurrences: the offsets point at the value, the block holds it, and
      // every one of them is named by exactly one box.
      const named = new Map<string, string>();
      for (const occurrence of page.occurrences) {
        totals.occurrences += 1;
        if (occurrence.placed) totals.placed += 1;
        if (occurrence.page !== page.page) invalid('An occurrence is filed on a page it is not on');
        // Inherited from the two layers above, where it is enforced on the row:
        // a value the resolution could not place has no proposed replacement.
        if (occurrence.placed !== (occurrence.token !== null))
          invalid('An occurrence with no proposed replacement cannot have been placed');
        if (material.text.slice(occurrence.ocrStart, occurrence.ocrEnd) !== occurrence.text)
          invalid('The coordinates do not point at the value they claim to describe');
        const block = blockIds.get(occurrence.blockId);
        const owner = blocksById.get(occurrence.blockId);
        if (block === undefined || owner === undefined)
          invalid('An occurrence must sit in a recognised block');
        else if (block.join() !== occurrence.bbox.join())
          invalid('The occurrence claims a rectangle its block does not have');
        // The two halves of the coordinate bridge, together: the value is in the
        // material's text at `[ocrStart, ocrEnd)`, and that range lies inside the
        // block it is filed under.  Subtracting the block's `textStart` therefore
        // indexes the value inside the block's own text - which is the only reason
        // a reader may mark it there, and the reason the block had to declare
        // `textStart` at all.
        else if (occurrence.ocrStart < owner.textStart
          || occurrence.ocrEnd > owner.textStart + owner.text.length)
          invalid('An occurrence sits outside the block it is filed under');
        const box = boxes.get(occurrence.blockId);
        if (box === undefined) invalid('Every occurrence is covered by the box over its block');
        else if (!box.rowIds.includes(occurrence.rowId))
          invalid('The box over the block does not name the occurrence it covers');
        else if (named.has(occurrence.rowId)) invalid('An occurrence is covered twice');
        else named.set(occurrence.rowId, occurrence.blockId);
        const elsewhere = [...boxes.values()].find((other) => other.rowIds.includes(occurrence.rowId));
        if (elsewhere !== undefined && elsewhere.blockId !== occurrence.blockId)
          invalid('An occurrence is named by a box over another block');
      }
      for (const box of page.boxes) totals.covered += box.rowIds.length;
      // The output: the four counts, and the equivalence the board exists for.
      const output = page.output;
      if (output === null) {
        totals.refusedPageCount += 1;
        // Coordinates are still handed back for a case that cannot be published;
        // only the picture refuses.  The asymmetry is deliberate - a clean
        // picture beside a draft still carrying the original values is harder to
        // notice than a missing one.
        if (page.refusalCode !== 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
          invalid('A page with no output is withheld for one reason only');
      } else {
        totals.outputPageCount += 1;
        if (page.refusalCode !== null) invalid('A page with an output carries no refusal');
        if (output.boxCount !== page.boxes.length)
          invalid('The render counted a different number of boxes than the page holds');
        // The headline identity, in both directions.
        if ((output.boxCount > 0) !== (output.inputPixelSha256 !== output.outputPixelSha256))
          invalid('The pixels moved exactly when there was a box to paint');
        if ((output.boxCount > 0) !== output.reencoded)
          invalid('A page is re-encoded exactly when it was painted');
        if ((output.boxCount > 0) !== (output.outputSha256 !== page.imageSha256))
          invalid('The file digest and the boxes disagree about whether the picture changed');
        // The arithmetic of the fill.  `filledPixelCount` is measured *after*
        // painting, so it is the statement that the fill really covers every pixel
        // of every box - and `changedPixelCount` is the statement that the pixels
        // under those boxes were not already black.  A page with a box and nothing
        // changed is the headline failure this board refuses, and it is stated here
        // as well as enforced in the engine, because a reader that only switched on
        // the refusal code would never see a document in which it was wrong.
        if (output.filledPixelCount !== output.boxPixelCount)
          invalid('The fill did not cover every pixel of every box');
        if (output.changedPixelCount > output.boxPixelCount)
          invalid('More pixels changed than there were pixels inside the boxes');
        if ((output.changedPixelCount > 0) !== (output.boxCount > 0))
          invalid('A box that changed no pixel is a value the picture still shows');
        if (output.boxPixelCount !== coveredPixels)
          invalid('The painted area must equal the union of the boxes');
        if (output.outsideChangedPixelCount !== 0)
          invalid('A box may not be a licence to touch the pixels around it');
        totals.paintedPageCount += output.boxCount > 0 ? 1 : 0;
        totals.unchangedPageCount += output.boxCount > 0 ? 0 : 1;
        totals.boxPixelCount += output.boxPixelCount;
        totals.changedPixelCount += output.changedPixelCount;
        totals.filledPixelCount += output.filledPixelCount;
        totals.outsideChangedPixelCount += output.outsideChangedPixelCount;
      }
    });
  }
  // The statistics are the lists' own lengths and sums, so a document cannot
  // report a total its own contents do not add up to.
  const stats = preview.stats;
  for (const [key, value] of [['materialCount', preview.materials.length],
    ['pageCount', totals.pageCount], ['blockCount', totals.blocks],
    ['occurrenceCount', totals.occurrences], ['placedOccurrenceCount', totals.placed],
    ['blockingCount', preview.blockingRowIds.length], ['boxCount', totals.boxCount],
    ['coveredOccurrenceCount', totals.covered],
    ['plannedBoxPixelCount', totals.plannedBoxPixelCount],
    ['outputPageCount', totals.outputPageCount], ['paintedPageCount', totals.paintedPageCount],
    ['unchangedPageCount', totals.unchangedPageCount],
    ['refusedPageCount', totals.refusedPageCount], ['boxPixelCount', totals.boxPixelCount],
    ['changedPixelCount', totals.changedPixelCount],
    ['filledPixelCount', totals.filledPixelCount],
    ['outsideChangedPixelCount', totals.outsideChangedPixelCount]] as const)
    if (stats[key] !== value) invalid(`The statistic ${key} disagrees with the contents it counts`);
  // Every occurrence is named by a box: a value the boxes forget is a value the
  // picture keeps.
  if (stats.coveredOccurrenceCount !== stats.occurrenceCount)
    invalid('An occurrence with no box is a value the picture still shows');
  if (totals.outputPageCount + totals.refusedPageCount !== totals.pageCount)
    invalid('Every page is either produced or withheld');
  if (totals.paintedPageCount + totals.unchangedPageCount !== totals.outputPageCount)
    invalid('Every produced page either was painted or was handed back untouched');
  // The asymmetry the board is built on: a case that cannot be published still
  // lists its coordinates and every box, and produces no picture at all.  A
  // document claiming otherwise is one where a clean picture would travel beside
  // a draft still carrying the original values.
  if (!preview.publishable && stats.outputPageCount !== 0)
    invalid('A case that cannot be published produces no page');
  // The plan's area is an upper bound on what was painted, and the two are equal
  // for a document that can be published: nothing is dropped between planning a
  // box and painting it.
  const wantedArea = preview.materials.reduce((sum, material) => sum
    + material.pages.reduce((pageSum, page) => pageSum + regionBoxPixelCount(page.boxes), 0), 0);
  if (stats.plannedBoxPixelCount !== wantedArea)
    invalid('The planned area is not the area of the boxes that were planned');
  if (stats.plannedBoxPixelCount < stats.boxPixelCount)
    invalid('More pixels were painted than were planned to be painted');
  if (preview.publishable && stats.plannedBoxPixelCount !== stats.boxPixelCount)
    invalid('A publishable document paints every box it planned');
  if (preview.publishable && stats.refusedPageCount !== 0)
    invalid('A publishable document withholds no page');
});
export type SensitiveRegionPreview = z.infer<typeof sensitiveRegionPreviewSchema>;

// The geometry the panel lays out from - coordinates in, rectangles out, no
// digest and no pixel anywhere in sight.  Both sides compute the overlay this
// way rather than by scaling a copy of the picture, so a box lands in the same
// place at any zoom; integers in permille, because a rounded percentage rendered
// on two panes would put one box in two places.
export type SensitiveRegionRect = Readonly<{ leftPermille: number; topPermille: number;
  widthPermille: number; heightPermille: number }>;
export function regionBoxRect(bbox: readonly number[], width: number, height: number): SensitiveRegionRect {
  if (!(width > 0) || !(height > 0) || bbox.length !== 4 || degenerate(bbox))
    throw new SensitiveRegionError();
  const permille = (value: number, span: number) => Math.round(1000 * value / span);
  return { leftPermille: permille(bbox[0], width), topPermille: permille(bbox[1], height),
    widthPermille: permille(bbox[2] - bbox[0], width),
    heightPermille: permille(bbox[3] - bbox[1], height) };
}

// What fraction of the document the boxes cover, in permille.  Computed from the
// rectangles and the declared page sizes, never from the pictures: the number a
// lawyer is shown as "how much of this page is black" has to be derivable from
// what was displayed beside it.
export function regionCoveragePermille(
  materials: ReadonlyArray<{ readonly pages: ReadonlyArray<{ readonly width: number;
    readonly height: number; readonly boxes: ReadonlyArray<{ readonly bbox: readonly number[] }> }> }>,
): number {
  let covered = 0, total = 0;
  for (const material of materials)
    for (const page of material.pages) {
      if (!(page.width > 0) || !(page.height > 0)) throw new SensitiveRegionError();
      total += page.width * page.height;
      for (const box of page.boxes) {
        if (degenerate(box.bbox)) throw new SensitiveRegionError();
      }
      covered += regionBoxPixelCount(page.boxes);
    }
  return total === 0 ? 0 : Math.round(1000 * covered / total);
}

export const sensitiveRegionContractSchema = z.strictObject({
  schemaVersion: z.literal(1),
  regionVersion: z.literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  codes: z.array(sensitiveRegionCodeSchema).min(1),
  guardCodes: z.array(sensitiveRegionCodeSchema).min(1),
  maxPages: z.literal(SENSITIVE_REGION_MAX_PAGES),
  maxSide: z.literal(SENSITIVE_REGION_MAX_SIDE),
  maxPixels: z.literal(SENSITIVE_REGION_MAX_PIXELS),
  maxBlocksPerPage: z.literal(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  maxDocuments: z.literal(SENSITIVE_REGION_MAX_DOCUMENTS),
  maxImageBytes: z.literal(SENSITIVE_REGION_MAX_IMAGE_BYTES),
  maxText: z.literal(SENSITIVE_REGION_MAX_TEXT),
  // Pinned as a literal rather than checked for being a string: a pin that only
  // asked "is this text" would let the engine's pattern and the validator's drift
  // apart while both still parsed.
  blockIdPattern: z.literal(SENSITIVE_REGION_BLOCK_ID_PATTERN),
  categoryIds: z.array(sensitiveCategoryIdSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Compared against the declarations above rather than against the checked-in
  // file: that file is a byte-level edit, and a test comparing two documents
  // could not tell a deliberate change from a corrupted one.
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.codes, sensitiveRegionCodeSchema.options))
    invalid('The pin omits a refusal code');
  if (!same(contract.guardCodes, SENSITIVE_REGION_GUARD_CODES))
    invalid('The pin disagrees about which refusals are guards');
  if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options))
    invalid('The pin omits a category, or names one resolution does not know');
  if (!contract.guardCodes.every((code) => sensitiveRegionCodeSchema.options.includes(code)))
    invalid('A guard that is not a code is not a guard');
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  if (contract.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid('The fill is not the declared one');
});
export type SensitiveRegionContract = z.infer<typeof sensitiveRegionContractSchema>;

export const sensitiveRegionContract: SensitiveRegionContract = {
  schemaVersion: 1, regionVersion: SENSITIVE_REGIONS_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION, reviewVersion: SENSITIVE_REVIEW_VERSION,
  fill: [...SENSITIVE_REGION_FILL],
  codes: Object.keys(sensitiveRegionMessages) as SensitiveRegionCode[],
  guardCodes: [...SENSITIVE_REGION_GUARD_CODES],
  maxPages: SENSITIVE_REGION_MAX_PAGES, maxSide: SENSITIVE_REGION_MAX_SIDE,
  maxPixels: SENSITIVE_REGION_MAX_PIXELS,
  maxBlocksPerPage: SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE,
  maxDocuments: SENSITIVE_REGION_MAX_DOCUMENTS,
  maxImageBytes: SENSITIVE_REGION_MAX_IMAGE_BYTES, maxText: SENSITIVE_REGION_MAX_TEXT,
  blockIdPattern: SENSITIVE_REGION_BLOCK_ID_PATTERN,
  categoryIds: [...sensitiveCategoryIdSchema.options],
};

export class SensitiveRegionError extends Error {
  readonly code: SensitiveRegionCode;
  constructor(code: SensitiveRegionCode = 'SENSITIVE_REGION_INPUT_INVALID') {
    super(sensitiveRegionMessages[code]);
    this.name = 'SensitiveRegionError';
    this.code = code;
  }
}
