// The safe-Markdown contract (`safe-markdown-v1`, T07.1).
//
// This is the other half of `python-core/desensitizer_core/publish/safe_markdown.py`:
// the same vocabulary, the same key tuples and the same bounds, stated once per
// language and compared key by key by the acceptance.  The renderer never
// sanitises anything - it only has to agree with the engine about what a report
// *is*, so a report the engine could not have produced is a document it refuses
// to draw.
//
// `z.toJSONSchema` drops every `superRefine`, and this layer puts its whole point
// there:
//
//   * the four families and the eight kinds are a partition - every finding's
//     family is its kind's family, and both tallies add up to the finding count;
//   * a finding's removals are sorted, disjoint and inside the finding, and the
//     deleted length is their sum rather than a number beside them;
//   * a finding's coordinates index *its own round's* text, which is why a round
//     states its input and output lengths and why the rounds chain;
//   * a hidden character is reported by a codepoint that is one of the codepoints
//     this layer removes, so a report cannot claim a zero-width space where the
//     engine would have seen an ordinary letter;
//   * no field of a finding can hold the removed text: the only free strings are
//     an id, a scheme and an element name, and the last two are pinned to
//     lowercase tokens;
//   * every offset is a Unicode code point rather than a UTF-16 unit, because the
//     engine counts the way Python does and this layer removes astral characters.
//     `applyRemovals` below is where that rule is executable, and it is the only
//     function here that touches a string.
//
// Those are JSON-Schema-inexpressible and are enforced at parse time on both
// sides.  The acceptance feeds each one a lie rather than trusting a refinement
// that is never asked anything.
import { z } from 'zod';

export const SAFE_MARKDOWN_VERSION = 'safe-markdown-v1';

export const SAFE_MARKDOWN_FAMILIES = ['egress', 'hidden', 'uri', 'resource'] as const;
export type SafeMarkdownFamily = (typeof SAFE_MARKDOWN_FAMILIES)[number];
export const SAFE_MARKDOWN_FAMILY_LABELS: Readonly<Record<SafeMarkdownFamily, string>> =
  Object.freeze({ egress: '外链', hidden: '隐藏数据', uri: '危险 URI', resource: '目录外资源引用' });

export const SAFE_MARKDOWN_KINDS = [
  'external-link', 'external-image', 'bare-url',
  'html-comment', 'invisible-character', 'hidden-element',
  'dangerous-uri', 'out-of-directory-reference',
] as const;
export type SafeMarkdownKind = (typeof SAFE_MARKDOWN_KINDS)[number];
export const SAFE_MARKDOWN_KIND_FAMILY: Readonly<Record<SafeMarkdownKind, SafeMarkdownFamily>> =
  Object.freeze({
    'external-link': 'egress', 'external-image': 'egress', 'bare-url': 'egress',
    'html-comment': 'hidden', 'invisible-character': 'hidden', 'hidden-element': 'hidden',
    'dangerous-uri': 'uri', 'out-of-directory-reference': 'resource',
  });

export const SAFE_MARKDOWN_EXTERNAL_SCHEMES =
  ['ftp', 'ftps', 'http', 'https', 'mailto', 'ws', 'wss'] as const;
export const SAFE_MARKDOWN_DANGEROUS_SCHEMES = [
  'about', 'blob', 'chrome', 'data', 'file', 'filesystem', 'jar', 'javascript', 'livescript',
  'mocha', 'ms-excel', 'ms-msdt', 'ms-powerpoint', 'ms-word', 'res', 'resource', 'search-ms',
  'shell', 'tcl', 'vbscript', 'view-source', 'wyciwyg',
] as const;
export const SAFE_MARKDOWN_BARE_SCHEMES = ['ftp', 'ftps', 'http', 'https', 'ws', 'wss'] as const;
export const SAFE_MARKDOWN_ALLOWED_EXTENSIONS = ['jpg', 'json', 'md', 'png'] as const;
export const SAFE_MARKDOWN_DISGUISES =
  ['entity', 'invisible', 'percent', 'whitespace'] as const;
export type SafeMarkdownDisguise = (typeof SAFE_MARKDOWN_DISGUISES)[number];
export const SAFE_MARKDOWN_ACTIVE_ELEMENTS = [
  'applet', 'audio', 'base', 'button', 'canvas', 'embed', 'form', 'frame', 'frameset', 'iframe',
  'input', 'link', 'math', 'meta', 'noscript', 'object', 'portal', 'script', 'source', 'style',
  'svg', 'template', 'track', 'video',
] as const;
export const SAFE_MARKDOWN_VOID_ELEMENTS = [
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source',
  'track', 'wbr',
] as const;
export const SAFE_MARKDOWN_HIDING_ATTRIBUTES = ['hidden', 'inert'] as const;
export const SAFE_MARKDOWN_DESTINATION_ATTRIBUTES =
  ['action', 'data', 'formaction', 'href', 'poster', 'src', 'srcset', 'xlink:href'] as const;

// The same table the engine removes by, as inclusive ranges.  Two languages
// agreeing on seventeen ranges is a claim a reader can check; two languages
// agreeing on 488 numbers is not - so the pin carries the ranges and the count
// is derived from them on both sides.
export const SAFE_MARKDOWN_INVISIBLE_RANGES: readonly (readonly [number, number])[] = Object.freeze([
  [0x0000, 0x0008], [0x000B, 0x000D], [0x000E, 0x001F], [0x007F, 0x007F],
  [0x0080, 0x009F], [0x00AD, 0x00AD], [0x061C, 0x061C], [0x180E, 0x180E],
  [0x200B, 0x200F], [0x202A, 0x202E], [0x2060, 0x206F], [0xFEFF, 0xFEFF],
  [0xFFF9, 0xFFFB], [0x1D173, 0x1D17A], [0xFE00, 0xFE0F],
  [0xE0000, 0xE007F], [0xE0100, 0xE01EF],
].map((range) => [range[0], range[1]] as const));

export function isInvisibleCodepoint(codepoint: number): boolean {
  return SAFE_MARKDOWN_INVISIBLE_RANGES.some(([start, end]) => codepoint >= start && codepoint <= end);
}

export const SAFE_MARKDOWN_MAX_DOCUMENTS = 64;
export const SAFE_MARKDOWN_MAX_TEXT_CHARACTERS = 32 * 1024 * 1024;
export const SAFE_MARKDOWN_MAX_FINDINGS = 100_000;
export const SAFE_MARKDOWN_MAX_ROUNDS = 8;

export const SAFE_MARKDOWN_RELEASE_ID_PATTERN =
  '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
export const SAFE_MARKDOWN_DOCUMENT_PATH_PATTERN =
  '^versions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
  + '/documents/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.md$';
export const SAFE_MARKDOWN_ELEMENT_NAME_PATTERN = '^[a-z][a-z0-9-]{0,31}$';
export const SAFE_MARKDOWN_SCHEME_PATTERN = '^[a-z][a-z0-9+.-]{0,31}$';

export const safeMarkdownMessages = Object.freeze({
  SENSITIVE_PUBLISH_INPUT_INVALID: '文档列表、文档编号或正文形状不合法',
  SENSITIVE_PUBLISH_RELEASE_INVALID: 'releaseId 不是 v4 UUID',
  SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE: '同一个 release 里出现了两个相同 documentId',
  SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE: '文档路径不在该 release 的 documents/ 下',
  SENSITIVE_PUBLISH_TEXT_TOO_LONG: '正文长度超过上限',
  SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS: '文档数超过上限',
  SENSITIVE_PUBLISH_TOO_MANY_FINDINGS: '待清除项数超过上限',
  SENSITIVE_PUBLISH_NOT_CONVERGED: '在轮次上限内没有读到不再变化的文本',
  SENSITIVE_PUBLISH_REMOVALS_OVERLAP: '删除区间互相重叠，输出无从定义',
  SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED: '两遍删除算法给出的安全文本不一致',
});
export type SafeMarkdownCode = keyof typeof safeMarkdownMessages;
export const SAFE_MARKDOWN_GUARD_CODES =
  ['SENSITIVE_PUBLISH_REMOVALS_OVERLAP', 'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED'] as const;
export const safeMarkdownCodeSchema = z.enum(
  Object.keys(safeMarkdownMessages) as [SafeMarkdownCode, ...SafeMarkdownCode[]]);

const shas = z.string().regex(/^[a-f0-9]{64}$/);
const offsetSchema = z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS);
const documentIdSchema = z.string().min(1).max(64);
const roundNumberSchema = z.number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS);
const familySchema = z.enum(SAFE_MARKDOWN_FAMILIES);
const kindSchema = z.enum(SAFE_MARKDOWN_KINDS);

const removalShape = { start: offsetSchema, end: offsetSchema };
export const SAFE_MARKDOWN_REMOVAL_KEYS = Object.keys(removalShape) as readonly string[];
export const safeMarkdownRemovalSchema = z.strictObject(removalShape);

const findingShape = {
  documentId: documentIdSchema,
  round: roundNumberSchema,
  kind: kindSchema,
  family: familySchema,
  start: offsetSchema,
  end: offsetSchema,
  length: z.number().int().min(1).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  removals: z.array(safeMarkdownRemovalSchema).min(1).max(16),
  codepoint: z.number().int().min(0).max(0x10FFFF).nullable(),
  scheme: z.string().max(32).regex(new RegExp(SAFE_MARKDOWN_SCHEME_PATTERN)).nullable(),
  disguises: z.array(z.enum(SAFE_MARKDOWN_DISGUISES)).min(1).max(4).nullable(),
  element: z.string().max(32).regex(new RegExp(SAFE_MARKDOWN_ELEMENT_NAME_PATTERN)).nullable(),
  unterminated: z.boolean().nullable(),
};
export const SAFE_MARKDOWN_FINDING_KEYS = Object.keys(findingShape) as readonly string[];
export const safeMarkdownFindingSchema = z.strictObject(findingShape).superRefine((finding, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (finding.family !== SAFE_MARKDOWN_KIND_FAMILY[finding.kind])
    invalid('A finding belongs to its kind\u2019s family, not to a family of its own choosing');
  if (finding.length !== finding.end - finding.start)
    invalid('A finding is as long as the span it names');
  let cursor = finding.start;
  for (const span of finding.removals) {
    if (span.start < cursor || span.end < span.start || span.end > finding.end)
      invalid('The removals are ordered, disjoint and inside the finding');
    cursor = span.end;
  }
  if (finding.removals.reduce((total, span) => total + (span.end - span.start), 0) > finding.length)
    invalid('A finding cannot delete more than it spans');
  if (finding.codepoint === null) {
    if (finding.kind === 'invisible-character') invalid('A hidden character names its codepoint');
  } else {
    if (finding.kind !== 'invisible-character')
      invalid('Only a hidden character carries a codepoint');
    if (!isInvisibleCodepoint(finding.codepoint))
      invalid('A codepoint outside this layer\u2019s own table is not invisible here');
  }
  if (finding.scheme !== null && !['external-link', 'external-image', 'dangerous-uri']
    .includes(finding.kind)) invalid('A scheme belongs to a destination that was refused for it');
  if (finding.disguises !== null
    && !['external-link', 'external-image', 'dangerous-uri', 'out-of-directory-reference']
      .includes(finding.kind)) invalid('A disguise belongs to a reference, not to a hidden character');
  if (finding.element !== null
    && ['invisible-character', 'bare-url', 'html-comment'].includes(finding.kind))
    invalid('An HTML element is not an invisible character, a bare URL or a comment');
  if (finding.unterminated === true && !['html-comment', 'hidden-element'].includes(finding.kind))
    invalid('Only a construct that has a body can be unterminated');
});
export type SafeMarkdownFinding = z.infer<typeof safeMarkdownFindingSchema>;

const roundShape = {
  round: roundNumberSchema,
  inputLength: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  outputLength: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  findingCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  keptReferenceCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  refusedReferenceCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  inputDigest: shas,
  outputDigest: shas,
};
export const SAFE_MARKDOWN_ROUND_KEYS = Object.keys(roundShape) as readonly string[];
export const safeMarkdownRoundSchema = z.strictObject(roundShape);

const documentStatsShape = {
  sourceCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  safeCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  removedCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  findingCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  kindCount: z.number().int().min(0).max(SAFE_MARKDOWN_KINDS.length),
  familyCount: z.number().int().min(0).max(SAFE_MARKDOWN_FAMILIES.length),
  rounds: z.number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  converged: z.boolean(),
  keptReferenceCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  refusedReferenceCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  referenceCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
};
export const SAFE_MARKDOWN_STATS_KEYS = Object.keys(documentStatsShape) as readonly string[];
export const safeMarkdownDocumentStatsSchema = z.strictObject(documentStatsShape);

const documentShape = {
  documentId: documentIdSchema,
  path: z.string().max(256).regex(new RegExp(SAFE_MARKDOWN_DOCUMENT_PATH_PATTERN)),
  sourceLength: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  sourceDigest: shas,
  safeLength: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  safeDigest: shas,
  rounds: z.number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  roundDetails: z.array(safeMarkdownRoundSchema).min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  findings: z.array(safeMarkdownFindingSchema).max(SAFE_MARKDOWN_MAX_FINDINGS),
  stats: safeMarkdownDocumentStatsSchema,
  converged: z.boolean(),
};
export const SAFE_MARKDOWN_DOCUMENT_KEYS = Object.keys(documentShape) as readonly string[];
export const safeMarkdownDocumentSchema =
  z.strictObject(documentShape).superRefine((document, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (document.rounds !== document.roundDetails.length)
      invalid('A document states every pass it made, including the one that found nothing');
    document.roundDetails.forEach((detail, index) => {
      if (detail.round !== index + 1)
        invalid('The passes are numbered from one without gaps');
      const next = document.roundDetails[index + 1];
      if (next && detail.outputLength !== next.inputLength)
        invalid('A pass reads what the pass before it produced');
      if (next && detail.outputDigest !== next.inputDigest)
        invalid('A pass reads the text the pass before it wrote');
      const own = document.findings.filter((finding) => finding.round === detail.round);
      if (own.length !== detail.findingCount)
        invalid('A pass found as many things as it lists');
      if (own.reduce((total, finding) => total
        + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0)
        !== detail.removedCharacterCount)
        invalid('What a pass deleted is the sum of what it says it deleted');
      if (detail.inputLength - detail.removedCharacterCount !== detail.outputLength)
        invalid('A pass deletes characters and adds none');
      for (const finding of own) {
        if (finding.documentId !== document.documentId)
          invalid('A finding belongs to the document it is listed under');
        if (finding.end > detail.inputLength)
          invalid('A finding indexes the text of its own pass');
      }
      for (const finding of own)
        if (finding.start > detail.inputLength)
          invalid('A finding starts inside the text of its own pass');
    });
    const last = document.roundDetails[document.roundDetails.length - 1];
    if (document.converged !== (last.findingCount === 0))
      invalid('The pass is a fixed point exactly when its last read found nothing more');
    if (!document.converged)
      invalid('A sanitised document must reach a fixed point, not stop early');
    const removed = document.findings.reduce((total, finding) => total
      + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0);
    if (document.stats.removedCharacterCount !== removed)
      invalid('A document deleted as much as its findings say it did');
    if (document.sourceLength - document.stats.removedCharacterCount !== document.safeLength)
      invalid('The safe text is the source with the removals taken out');
    if (document.stats.sourceCharacterCount !== document.sourceLength
      || document.stats.safeCharacterCount !== document.safeLength)
      invalid('The statistics restate the lengths they are named after');
    if (document.stats.findingCount !== document.findings.length)
      invalid('A document found as many things as it lists');
    if (document.stats.rounds !== document.rounds
      || document.stats.converged !== document.converged)
      invalid('A document\u2019s statistics restate its own passes');
    if (document.stats.kindCount
      !== new Set(document.findings.map((finding) => finding.kind)).size)
      invalid('The kinds a document saw are the kinds it lists');
    if (document.stats.familyCount
      !== new Set(document.findings.map((finding) => finding.family)).size)
      invalid('The families a document saw are the families it lists');
    if (document.stats.keptReferenceCount + document.stats.refusedReferenceCount
      !== document.stats.referenceCount)
      invalid('A reference was either kept or refused');
  });
export type SafeMarkdownDocument = z.infer<typeof safeMarkdownDocumentSchema>;

const byKindShape = {
  kind: kindSchema,
  family: familySchema,
  count: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
};
export const SAFE_MARKDOWN_BY_KIND_KEYS = Object.keys(byKindShape) as readonly string[];
export const safeMarkdownByKindSchema = z.strictObject(byKindShape);

const byFamilyShape = {
  family: familySchema,
  label: z.string().min(2).max(12),
  count: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: z.number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
};
export const SAFE_MARKDOWN_BY_FAMILY_KEYS = Object.keys(byFamilyShape) as readonly string[];
export const safeMarkdownByFamilySchema = z.strictObject(byFamilyShape);

const reportStatsShape = {
  ...documentStatsShape,
  documentCount: z.number().int().min(1).max(SAFE_MARKDOWN_MAX_DOCUMENTS),
};
export const SAFE_MARKDOWN_REPORT_STATS_KEYS = Object.keys(reportStatsShape) as readonly string[];
export const safeMarkdownReportStatsSchema = z.strictObject(reportStatsShape);

const reportShape = {
  schemaVersion: z.literal(1),
  publishVersion: z.literal(SAFE_MARKDOWN_VERSION),
  releaseId: z.string().regex(new RegExp(SAFE_MARKDOWN_RELEASE_ID_PATTERN)),
  documents: z.array(safeMarkdownDocumentSchema).min(1).max(SAFE_MARKDOWN_MAX_DOCUMENTS),
  findings: z.array(safeMarkdownFindingSchema).max(SAFE_MARKDOWN_MAX_FINDINGS),
  byKind: z.array(safeMarkdownByKindSchema).length(SAFE_MARKDOWN_KINDS.length),
  byFamily: z.array(safeMarkdownByFamilySchema).length(SAFE_MARKDOWN_FAMILIES.length),
  stats: safeMarkdownReportStatsSchema,
  reportDigest: shas,
};
export const SAFE_MARKDOWN_REPORT_KEYS = Object.keys(reportShape) as readonly string[];
export const safeMarkdownReportSchema = z.strictObject(reportShape).superRefine((report, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const ids = report.documents.map((document) => document.documentId);
  if (new Set(ids).size !== ids.length) invalid('One document may not be reported twice');
  for (const document of report.documents)
    if (!document.path.startsWith(`versions/${report.releaseId}/`))
      invalid('Every document is addressed inside this release');
  const listed = report.documents.flatMap((document) => document.findings);
  if (listed.length !== report.findings.length
    || listed.some((finding, index) => JSON.stringify(finding) !== JSON.stringify(report.findings[index])))
    invalid('The findings are exactly the findings of the documents, in order');
  // The whole vocabulary is listed, zeroes included, and in the layer's own
  // order - an omitted kind would make "nothing of this kind was there" and
  // "this kind was never looked for" the same reading.
  report.byKind.forEach((entry, index) => {
    if (entry.kind !== SAFE_MARKDOWN_KINDS[index])
      invalid('The kinds are listed in the vocabulary\u2019s own order');
    const own = report.findings.filter((finding) => finding.kind === entry.kind);
    if (own.length !== entry.count) invalid('A per-kind count is the length of its own list');
    if (entry.family !== SAFE_MARKDOWN_KIND_FAMILY[entry.kind])
      invalid('A per-kind row carries the kind\u2019s own family');
    if (own.reduce((total, finding) => total
      + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0)
      !== entry.removedCharacterCount)
      invalid('A per-kind tally is the sum of what it names');
  });
  report.byFamily.forEach((entry, index) => {
    if (entry.family !== SAFE_MARKDOWN_FAMILIES[index])
      invalid('The families are listed in the vocabulary\u2019s own order');
    if (entry.label !== SAFE_MARKDOWN_FAMILY_LABELS[entry.family])
      invalid('A family carries this layer\u2019s own label for it');
    const own = report.findings.filter((finding) => finding.family === entry.family);
    if (own.length !== entry.count) invalid('A per-family count is the length of its own list');
    if (own.reduce((total, finding) => total
      + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0)
      !== entry.removedCharacterCount)
      invalid('A per-family tally is the sum of what it names');
  });
  const summed = (pick: (document: SafeMarkdownDocument) => number) =>
    report.documents.reduce((total, document) => total + pick(document), 0);
  if (report.stats.documentCount !== report.documents.length)
    invalid('The report counts the documents it carries');
  if (report.stats.findingCount !== report.findings.length)
    invalid('The report counts the findings it carries');
  for (const key of ['sourceCharacterCount', 'safeCharacterCount', 'removedCharacterCount',
    'keptReferenceCount', 'refusedReferenceCount', 'referenceCount'] as const)
    if (report.stats[key] !== summed((document) => document.stats[key]))
      invalid('The report\u2019s totals are the sums of its documents');
  if (report.stats.rounds !== Math.max(...report.documents.map((document) => document.rounds)))
    invalid('The report states the longest chain of passes any document needed');
  if (report.stats.converged !== report.documents.every((document) => document.converged))
    invalid('The report converged when every document did');
  if (report.stats.kindCount
    !== new Set(report.findings.map((finding) => finding.kind)).size)
    invalid('The kinds the report saw are the kinds it lists');
  if (report.stats.familyCount
    !== new Set(report.findings.map((finding) => finding.family)).size)
    invalid('The families the report saw are the families it lists');
  if (report.stats.findingCount !== report.byKind.reduce((total, entry) => total + entry.count, 0)
    || report.stats.findingCount
      !== report.byFamily.reduce((total, entry) => total + entry.count, 0))
    invalid('The two tallies and the finding list are the same number of findings');
  if (report.stats.sourceCharacterCount - report.stats.removedCharacterCount
    !== report.stats.safeCharacterCount)
    invalid('The safe text is the source with the removals taken out');
});
export type SafeMarkdownReport = z.infer<typeof safeMarkdownReportSchema>;

export const safeMarkdownContractSchema = z.strictObject({
  schemaVersion: z.literal(1),
  publishVersion: z.literal(SAFE_MARKDOWN_VERSION),
  families: z.array(z.enum(SAFE_MARKDOWN_FAMILIES)),
  familyLabels: z.array(z.string()),
  kinds: z.array(z.enum(SAFE_MARKDOWN_KINDS)),
  kindFamily: z.record(z.enum(SAFE_MARKDOWN_KINDS), z.enum(SAFE_MARKDOWN_FAMILIES)),
  documentKeys: z.array(z.string()), roundKeys: z.array(z.string()),
  findingKeys: z.array(z.string()), removalKeys: z.array(z.string()),
  byKindKeys: z.array(z.string()), byFamilyKeys: z.array(z.string()),
  statsKeys: z.array(z.string()), reportStatsKeys: z.array(z.string()),
  reportKeys: z.array(z.string()),
  externalSchemes: z.array(z.string()), dangerousSchemes: z.array(z.string()),
  bareSchemes: z.array(z.string()), allowedExtensions: z.array(z.string()),
  disguises: z.array(z.string()), activeElements: z.array(z.string()),
  voidElements: z.array(z.string()), hidingAttributes: z.array(z.string()),
  destinationAttributes: z.array(z.string()),
  invisibleRanges: z.array(z.array(z.number().int()).length(2)),
  invisibleCodepointCount: z.number().int().min(0),
  releaseIdPattern: z.string(), documentPathPattern: z.string(),
  elementNamePattern: z.string(), schemePattern: z.string(),
  maxDocuments: z.number().int(), maxTextCharacters: z.number().int(),
  maxFindings: z.number().int(), maxRounds: z.number().int(),
  codes: z.array(z.string()), guardCodes: z.array(z.string()),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const same = (left: readonly string[], right: readonly string[]) =>
    left.length === right.length && left.every((value, index) => value === right[index]);
  // A key tuple in the pin has to be the shape it describes.  Without this the
  // pin is a list of arrays that nobody has ever asked a question about, and a
  // shape that gained a key would leave the pin quietly wrong.
  const tuples: readonly (readonly [readonly string[], readonly string[]])[] = [
    [contract.removalKeys, SAFE_MARKDOWN_REMOVAL_KEYS],
    [contract.findingKeys, SAFE_MARKDOWN_FINDING_KEYS],
    [contract.roundKeys, SAFE_MARKDOWN_ROUND_KEYS],
    [contract.statsKeys, SAFE_MARKDOWN_STATS_KEYS],
    [contract.reportStatsKeys, SAFE_MARKDOWN_REPORT_STATS_KEYS],
    [contract.documentKeys, SAFE_MARKDOWN_DOCUMENT_KEYS],
    [contract.byKindKeys, SAFE_MARKDOWN_BY_KIND_KEYS],
    [contract.byFamilyKeys, SAFE_MARKDOWN_BY_FAMILY_KEYS],
    [contract.reportKeys, SAFE_MARKDOWN_REPORT_KEYS],
  ];
  if (!tuples.every(([pinned, declared]) => same(pinned, declared)))
    invalid('A key tuple in the pin is not the shape it describes');
  if (!same(contract.kinds, SAFE_MARKDOWN_KINDS)
    || !same(contract.families, SAFE_MARKDOWN_FAMILIES))
    invalid('The pin\u2019s vocabulary is this layer\u2019s vocabulary');
  if (!same(contract.familyLabels, SAFE_MARKDOWN_FAMILIES
    .map((family) => SAFE_MARKDOWN_FAMILY_LABELS[family])))
    invalid('The pin\u2019s family labels are this layer\u2019s own labels');
  if (contract.codes.length !== Object.keys(safeMarkdownMessages).length
    || !contract.codes.every((code) => code in safeMarkdownMessages))
    invalid('The pin\u2019s refusal vocabulary is this layer\u2019s refusal vocabulary');
  if (!contract.guardCodes.every((code) => contract.codes.includes(code)))
    invalid('A guard is a refusal code, told apart by name rather than by being outside the list');
  if (contract.guardCodes.length !== SAFE_MARKDOWN_GUARD_CODES.length)
    invalid('The pin states which codes are guards');
  if (contract.invisibleCodepointCount !== SAFE_MARKDOWN_INVISIBLE_RANGES
    .reduce((total, [start, end]) => total + (end - start + 1), 0))
    invalid('The pin\u2019s invisible-character count is its own ranges, counted');
});
export type SafeMarkdownContract = z.infer<typeof safeMarkdownContractSchema>;

export const safeMarkdownContract: SafeMarkdownContract = {
  schemaVersion: 1,
  publishVersion: SAFE_MARKDOWN_VERSION,
  families: [...SAFE_MARKDOWN_FAMILIES],
  familyLabels: SAFE_MARKDOWN_FAMILIES.map((family) => SAFE_MARKDOWN_FAMILY_LABELS[family]),
  kinds: [...SAFE_MARKDOWN_KINDS],
  kindFamily: SAFE_MARKDOWN_KINDS.reduce((table, kind) => {
    table[kind] = SAFE_MARKDOWN_KIND_FAMILY[kind];
    return table;
  }, {} as Record<SafeMarkdownKind, SafeMarkdownFamily>),
  documentKeys: [...SAFE_MARKDOWN_DOCUMENT_KEYS],
  roundKeys: [...SAFE_MARKDOWN_ROUND_KEYS],
  findingKeys: [...SAFE_MARKDOWN_FINDING_KEYS],
  removalKeys: [...SAFE_MARKDOWN_REMOVAL_KEYS],
  byKindKeys: [...SAFE_MARKDOWN_BY_KIND_KEYS],
  byFamilyKeys: [...SAFE_MARKDOWN_BY_FAMILY_KEYS],
  statsKeys: [...SAFE_MARKDOWN_STATS_KEYS],
  reportStatsKeys: [...SAFE_MARKDOWN_REPORT_STATS_KEYS],
  reportKeys: [...SAFE_MARKDOWN_REPORT_KEYS],
  externalSchemes: [...SAFE_MARKDOWN_EXTERNAL_SCHEMES],
  dangerousSchemes: [...SAFE_MARKDOWN_DANGEROUS_SCHEMES],
  bareSchemes: [...SAFE_MARKDOWN_BARE_SCHEMES],
  allowedExtensions: [...SAFE_MARKDOWN_ALLOWED_EXTENSIONS],
  disguises: [...SAFE_MARKDOWN_DISGUISES],
  activeElements: [...SAFE_MARKDOWN_ACTIVE_ELEMENTS],
  voidElements: [...SAFE_MARKDOWN_VOID_ELEMENTS],
  hidingAttributes: [...SAFE_MARKDOWN_HIDING_ATTRIBUTES],
  destinationAttributes: [...SAFE_MARKDOWN_DESTINATION_ATTRIBUTES],
  invisibleRanges: SAFE_MARKDOWN_INVISIBLE_RANGES.map((range) => [range[0], range[1]]),
  invisibleCodepointCount: SAFE_MARKDOWN_INVISIBLE_RANGES
    .reduce((total, [start, end]) => total + (end - start + 1), 0),
  releaseIdPattern: SAFE_MARKDOWN_RELEASE_ID_PATTERN,
  documentPathPattern: SAFE_MARKDOWN_DOCUMENT_PATH_PATTERN,
  elementNamePattern: SAFE_MARKDOWN_ELEMENT_NAME_PATTERN,
  schemePattern: SAFE_MARKDOWN_SCHEME_PATTERN,
  maxDocuments: SAFE_MARKDOWN_MAX_DOCUMENTS,
  maxTextCharacters: SAFE_MARKDOWN_MAX_TEXT_CHARACTERS,
  maxFindings: SAFE_MARKDOWN_MAX_FINDINGS,
  maxRounds: SAFE_MARKDOWN_MAX_ROUNDS,
  guardCodes: [...SAFE_MARKDOWN_GUARD_CODES],
  codes: Object.keys(safeMarkdownMessages) as SafeMarkdownCode[],
};

export class SafeMarkdownError extends Error {
  readonly code: SafeMarkdownCode;
  constructor(code: SafeMarkdownCode = 'SENSITIVE_PUBLISH_INPUT_INVALID') {
    super(safeMarkdownMessages[code]);
    this.name = 'SafeMarkdownError';
    this.code = code;
  }
}

// The second, independent derivation of the safe text from a report, used by the
// acceptance and by any reader that wants to check the engine rather than trust
// it.  It lives here because it is the contract's own statement - "the safe text
// is the source minus the removals" - in executable form, and it is deliberately
// the only place in this file that touches a string.
//
// **Every offset in this contract is a Unicode code point, not a UTF-16 unit.**
// The engine is Python, where `len('🙂') === 1`; a JavaScript string indexes the
// same character as two units, so `source.slice(start, end)` would silently be
// off by one for every astral character before the construct - and this layer
// removes exactly such characters (U+E0000 tag characters, U+1D173 musical
// controls, U+E0100 variation selectors), so the mistake would land on the one
// case the layer exists for.  Indexing through `Array.from` is therefore the
// rule, not a detail: a reader who highlights `source.slice(finding.start,
// finding.end)` will highlight the wrong characters and has no way to notice.
export function applyRemovals(source: string, removals: readonly { start: number; end: number }[]): string {
  const points = Array.from(source);
  const ordered = [...removals].sort((left, right) => left.start - right.start);
  let out = '';
  let cursor = 0;
  for (const span of ordered) {
    if (span.start < cursor || span.end < span.start) throw new SafeMarkdownError('SENSITIVE_PUBLISH_REMOVALS_OVERLAP');
    out += points.slice(cursor, span.start).join('');
    cursor = span.end;
  }
  return out + points.slice(cursor).join('');
}
