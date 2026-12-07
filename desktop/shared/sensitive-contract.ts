import { unicodeCodePointLength, unicodeScalarTextSchema } from './unicode-text.ts';
import { z } from 'zod';

// `sensitive-policy-v2`: the lawyer chooses which categories are redacted, and
// the engine answers only for those.  T05.3 completes the catalogue - all twelve
// categories are now selectable - so the *policy* contract changed too, not just
// the rule set: `{'enabled': ['name']}` used to be a named refusal and is now a
// valid request, and a v1 receipt's `disabled` list no longer names every
// category.  The same document would mean two different things, which is exactly
// the case the version exists to make visible.
//
// `sensitive-rules-v3` is the rule set *after* T05.3 added the six legal
// entities: two more evidence properties (`lexicon`, `structure`) and seven more
// variants, so a receipt produced under v2 carries an evidence record the new
// schema rejects.
//
// `sensitive-rules-v4` is the rule set *after* T05.6 added the red-team fold.
// The rules themselves are unchanged - the fold sits in front of them, in the
// scanner - but the receipt is not: every finding now carries a `fold` property
// naming the shape fold its span contains, and the scan receipt carries
// `foldingVersion` plus the nesting account.  A v3 receipt has no such property,
// which is again exactly the difference the version makes visible.
//
// The catalogue below is pinned to the Python source of truth by
// `contracts/sensitive/category-catalog-v1.json`, and the variant table by
// `contracts/sensitive/rule-variants-v1.json`.  Both sides are tested against
// the pins, so the workbench can never offer a category the engine would
// silently ignore or display a variant the engine never emits.
export const SENSITIVE_POLICY_VERSION = 'sensitive-policy-v2';
export const SENSITIVE_MAX_TEXT_CHARS = 10_000_000;
export const SENSITIVE_MAX_DOCUMENT_FINDINGS = 50_000;
export const SENSITIVE_MAX_CASE_FINDINGS = 100_000;
export const SENSITIVE_MAX_CASE_DOCUMENTS = 64;
// v5: case-local declared aliases, rare role names, address tails, and OCR ID
// guesses demoted to candidates. Old decisions must not silently bind new spans.
export const SENSITIVE_RULE_SET_VERSION = 'sensitive-rules-v5';
// Historical receipts retain their own generation. This is a read vocabulary,
// not permission for new scanners or callers to choose a previous generation.
export const supportedRecognitionVersionSchema = z.enum(['sensitive-rules-v4', SENSITIVE_RULE_SET_VERSION]);
// T05.6.  The workbench never folds anything: it only names the fold a finding's
// span contains, so what has to agree across languages is the vocabulary.
export const SENSITIVE_FOLDING_VERSION = 'sensitive-folding-v1';
// A variant named `-unverified` claims that a checked property failed; any other
// variant claims verification.  The receipt contract enforces the equivalence in
// both directions, so the name and the flag cannot drift apart.
export const SENSITIVE_UNVERIFIED_SUFFIX = '-unverified';

export const sensitiveCategoryIdSchema = z.enum(['id_card', 'credit_code', 'bank_card', 'plate',
  'phone', 'email', 'name', 'organization', 'court', 'case_number', 'address', 'account']);
export type SensitiveCategoryId = z.infer<typeof sensitiveCategoryIdSchema>;

// Every catalogue entry is selectable as of T05.3, and the `implemented` flag
// stays on the entry because a future category must be declarable before its
// rule lands.  The Python side asserts at import that the flag and the rule
// registry agree, so "declared but unimplemented" can be refused by name rather
// than producing a clean-looking scan for a category nobody scanned.
export const sensitiveCategorySchema = z.strictObject({ id: sensitiveCategoryIdSchema, label: z.string().min(1).max(32),
  tokenLabel: z.string().min(1).max(32), priority: z.number().int().min(1).max(1000), implemented: z.literal(true),
  description: z.string().min(1).max(200) });
export const sensitiveCategoryCatalogSchema = z.strictObject({ schemaVersion: z.literal(1),
  policyVersion: z.literal(SENSITIVE_POLICY_VERSION), ruleSetVersion: z.literal(SENSITIVE_RULE_SET_VERSION),
  categories: z.array(sensitiveCategorySchema).min(1).max(64) }).superRefine((catalog, ctx) => {
  // Catalogue order is scan order, so priority order and unique ids are part of
  // the contract, not a formatting detail.
  const priorities = catalog.categories.map((entry) => entry.priority);
  if (new Set(priorities).size !== priorities.length) ctx.addIssue({ code: 'custom', message: 'Duplicate category priority' });
  if (priorities.join() !== [...priorities].sort((a, b) => a - b).join()) ctx.addIssue({ code: 'custom', message: 'Catalogue is not in priority order' });
  const ids = catalog.categories.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Duplicate category id' });
  // The catalogue must carry exactly the declared categories: a shorter list
  // would let the workbench forget a category rather than offer it, and an extra
  // one would promise a rule the engine does not have.
  if (ids.join() !== sensitiveCategoryIdSchema.options.join())
    ctx.addIssue({ code: 'custom', message: 'Catalogue is not the declared category list in order' });
});
export type SensitiveCategoryCatalog = z.infer<typeof sensitiveCategoryCatalogSchema>;
export type SensitiveCatalogEntry = SensitiveCategoryCatalog['categories'][number];

export const sensitivePolicySchema = z.strictObject({ policyVersion: z.literal(SENSITIVE_POLICY_VERSION),
  enabled: z.array(sensitiveCategoryIdSchema).min(1).max(sensitiveCategoryIdSchema.options.length) })
  .superRefine((policy, ctx) => {
    if (new Set(policy.enabled).size !== policy.enabled.length)
      ctx.addIssue({ code: 'custom', message: 'Category selected twice' });
  });
export type SensitivePolicy = z.infer<typeof sensitivePolicySchema>;

// A category the engine has no rule for is never a silent pass: selecting it is
// a named refusal (product principle 4.2, fail closed).
// A category the engine has no rule for is never a silent pass: selecting it is
// a named refusal (product principle 4.2, fail closed).  Since T05.3 every
// declared category is implemented, so `SENSITIVE_CATEGORY_NOT_IMPLEMENTED` is
// kept rather than deleted: it is the shared vocabulary of the two engines, and
// the refusal is data-driven (see `decideSensitivePolicy`), so the moment a
// catalogue entry declares `implemented: false` the refusal works again without
// anyone re-inventing it.
export const sensitivePolicyMessages = Object.freeze({
  SENSITIVE_POLICY_INVALID: '脱敏类别设置无效，未开始扫描。',
  SENSITIVE_POLICY_EMPTY: '至少需要选择一个脱敏类别。',
  SENSITIVE_CATEGORY_UNKNOWN: '选择中包含未知的脱敏类别。',
  SENSITIVE_CATEGORY_NOT_IMPLEMENTED: '该脱敏类别尚未实现，启用它会得到一份未扫描过该类别的结果，因此不允许启用。',
});export type SensitivePolicyCode = keyof typeof sensitivePolicyMessages;
export const sensitivePolicyCodeSchema = z.enum(Object.keys(sensitivePolicyMessages) as [SensitivePolicyCode, ...SensitivePolicyCode[]]);
export const sensitiveScanMessages = Object.freeze({
  SENSITIVE_TEXT_INVALID: '材料正文不可用，请重新解析相关材料后再运行识别。',
  SENSITIVE_SCAN_LIMIT_EXCEEDED: '识别数据超出处理上限。每份材料最多 1000 万字、5 万条命中，全案最多 64 份材料、10 万条命中。请拆分材料或分案后重试。',
});
export const sensitiveScanCodeSchema = z.enum(Object.keys(sensitiveScanMessages) as
  [keyof typeof sensitiveScanMessages, ...(keyof typeof sensitiveScanMessages)[]]);
export type SensitiveScanCode = z.infer<typeof sensitiveScanCodeSchema>;

// T05.2 evidence, extended by T05.3.  Checked properties, each tri-state:
// `valid` (the rule looked and the candidate satisfied it), `failed` (the rule
// looked and it did not) and `not-applicable` (this category carries no such
// property).  `failed` only ever appears for an *integrity* property - a check
// character - because a failed *definitional* field means the run is not an
// entity of this kind and the rule module drops it instead of reporting it.
export const sensitiveEvidenceStateSchema = z.enum(['valid', 'failed', 'not-applicable']);
export const sensitiveContextStateSchema = z.enum(['confirmed', 'none', 'vetoed']);
// T05.6.  Which shape fold a finding's span contains: `none` when the raw text
// carried it, otherwise the highest-priority fold touching those bytes.  An
// observation about the span, not a claim of necessity - the landline rule
// tolerates its own separator, so switching the space fold off leaves that find
// in place with a different attribution; necessity is measured by re-running
// with one fold disabled.  Not a checked property - a document is written one
// way or another, it does not "pass" being written - so it is excluded from the
// derivation of `verified`, exactly as `context` is.
export const sensitiveFoldStateSchema = z.enum(['none', 'space', 'newline', 'ocr', 'traditional']);
export const SENSITIVE_FOLD_STATES = ['none', 'space', 'newline', 'ocr', 'traditional'] as const;
// The checked properties, plus `context` which the scanner appends.  Named here
// rather than only inside the record so the pinned variant table can be
// constrained to the same vocabulary: a table advertising an evidence key the
// contract does not know about would be a promise nothing can keep.
//
// `lexicon` and `structure` are what the open-set legal entities check: the word
// list that was consulted (a surname, a legal-form suffix, a case-type code) and
// the layers that were verified (a trade name plus a legal form, four address
// levels).  Without them six of the twelve categories would report "nothing was
// checked" for a finding they recognised only because they checked something.
export const SENSITIVE_EVIDENCE_KEYS = ['checksum', 'date', 'plan', 'lexicon', 'structure', 'context', 'fold'] as const;
export const SENSITIVE_EVIDENCE_STATES = ['valid', 'failed', 'not-applicable'] as const;
export const SENSITIVE_CONTEXT_STATES = ['confirmed', 'none', 'vetoed'] as const;
export type SensitiveEvidenceState = z.infer<typeof sensitiveEvidenceStateSchema>;
export const sensitiveEvidenceSchema = z.strictObject({ checksum: sensitiveEvidenceStateSchema,
  date: sensitiveEvidenceStateSchema, plan: sensitiveEvidenceStateSchema,
  lexicon: sensitiveEvidenceStateSchema, structure: sensitiveEvidenceStateSchema,
  context: sensitiveContextStateSchema, fold: sensitiveFoldStateSchema });
export type SensitiveEvidence = z.infer<typeof sensitiveEvidenceSchema>;

// The pinned variant table, mirrored from the Python rule modules.  `verified` is
// a property of the variant (it is what the `-unverified` suffix means), and the
// confidence is the fixed permille the receipt must carry for it.
export const sensitiveRuleVariantSchema = z.strictObject({ categoryId: sensitiveCategoryIdSchema,
  variant: z.string().min(1).max(32).regex(/^[a-z0-9-]+$/),
  confidencePermille: z.number().int().min(1).max(1000), verified: z.boolean() })
  .superRefine((entry, ctx) => {
    if (entry.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === entry.verified)
      ctx.addIssue({ code: 'custom', message: 'Variant name disagrees with its verified flag' });
  });
export const sensitiveRuleVariantsSchema = z.strictObject({ schemaVersion: z.literal(1),
  ruleSetVersion: z.literal(SENSITIVE_RULE_SET_VERSION),
  variants: z.array(sensitiveRuleVariantSchema).min(1).max(64),
  // Constrained to the contract's own vocabulary, so the table cannot promise an
  // evidence key, an evidence state or a context state the receipt schema would
  // then reject.
  evidence: z.array(z.enum(SENSITIVE_EVIDENCE_KEYS)).min(1).max(16),
  evidenceStates: z.array(sensitiveEvidenceStateSchema).min(1).max(16),
  contextStates: z.array(sensitiveContextStateSchema).min(1).max(16),
  foldStates: z.array(sensitiveFoldStateSchema).min(1).max(16) })
  .superRefine((table, ctx) => {
    const keys = table.variants.map((entry) => `${entry.categoryId}:${entry.variant}`);
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', message: 'Duplicate rule variant' });
    // Every selectable category must declare at least one variant that claims
    // verification, otherwise a category could only ever produce doubtful finds.
    for (const categoryId of sensitiveCategoryIdSchema.options)
      if (!table.variants.some((entry) => entry.categoryId === categoryId && entry.verified))
        ctx.addIssue({ code: 'custom', message: `No verified variant for ${categoryId}` });
    // Vocabulary lists must name every value, not merely avoid unknown ones: a
    // table that omitted `date` would tell the renderer a property is never
    // checked, which is a different claim from "this candidate passed it".
    if (SENSITIVE_EVIDENCE_KEYS.some((key) => !table.evidence.includes(key)))
      ctx.addIssue({ code: 'custom', message: 'The evidence vocabulary omits a checked property' });
    if (SENSITIVE_EVIDENCE_STATES.some((state) => !table.evidenceStates.includes(state)))
      ctx.addIssue({ code: 'custom', message: 'The evidence states omit a state' });
    if (SENSITIVE_CONTEXT_STATES.some((state) => !table.contextStates.includes(state)))
      ctx.addIssue({ code: 'custom', message: 'The context states omit a state' });
    if (SENSITIVE_FOLD_STATES.some((state) => !table.foldStates.includes(state)))
      ctx.addIssue({ code: 'custom', message: 'The fold states omit a state' });
  });
export const sensitiveRuleVariants: SensitiveRuleVariants = {
  schemaVersion: 1, ruleSetVersion: SENSITIVE_RULE_SET_VERSION,
  // Sorted, because the Python side serialises these tuples with `sorted()`; the
  // three-way check compares them as sets and the pin stores them in that order.
  // Derived rather than retyped so the table cannot drift from the vocabulary.
  evidence: [...SENSITIVE_EVIDENCE_KEYS].sort(),
  evidenceStates: [...SENSITIVE_EVIDENCE_STATES].sort(),
  contextStates: [...SENSITIVE_CONTEXT_STATES].sort(),
  foldStates: [...SENSITIVE_FOLD_STATES].sort(),
  variants: [
    { categoryId: 'id_card', variant: 'id18', confidencePermille: 970, verified: true },
    { categoryId: 'id_card', variant: 'id18-unverified', confidencePermille: 380, verified: false },
    { categoryId: 'id_card', variant: 'id15', confidencePermille: 700, verified: true },
    { categoryId: 'credit_code', variant: 'credit-code', confidencePermille: 980, verified: true },
    { categoryId: 'credit_code', variant: 'credit-code-unverified', confidencePermille: 400, verified: false },
    { categoryId: 'credit_code', variant: 'credit-code-lower', confidencePermille: 880, verified: true },
    { categoryId: 'credit_code', variant: 'credit-code-lower-unverified', confidencePermille: 360, verified: false },
    { categoryId: 'bank_card', variant: 'grouped', confidencePermille: 900, verified: true },
    { categoryId: 'bank_card', variant: 'grouped-unverified', confidencePermille: 500, verified: false },
    { categoryId: 'bank_card', variant: 'plain', confidencePermille: 760, verified: true },
    { categoryId: 'plate', variant: 'new-energy', confidencePermille: 700, verified: true },
    { categoryId: 'plate', variant: 'standard', confidencePermille: 650, verified: true },
    { categoryId: 'plate', variant: 'embassy', confidencePermille: 620, verified: true },
    { categoryId: 'phone', variant: 'mobile-cn', confidencePermille: 660, verified: true },
    { categoryId: 'phone', variant: 'mobile', confidencePermille: 620, verified: true },
    { categoryId: 'phone', variant: 'landline-extension', confidencePermille: 620, verified: true },
    { categoryId: 'phone', variant: 'landline', confidencePermille: 560, verified: true },
    { categoryId: 'email', variant: 'email', confidencePermille: 820, verified: true },
    // T05.3 entities.  None of them carries a check character and none of them
    // can be demoted: a run either has the layers the category requires or it is
    // not an entity of that kind.  The two address variants are not a demotion
    // either - they distinguish an address with a street or a house number from
    // one that only names administrative levels, which is a poorer locator.
    { categoryId: 'name', variant: 'name-role', confidencePermille: 880, verified: true },
    { categoryId: 'organization', variant: 'org-legal-form', confidencePermille: 820, verified: true },
    { categoryId: 'organization', variant: 'org-declared-alias', confidencePermille: 700, verified: true },
    { categoryId: 'court', variant: 'court-name', confidencePermille: 860, verified: true },
    { categoryId: 'case_number', variant: 'case-number', confidencePermille: 900, verified: true },
    { categoryId: 'address', variant: 'address-detail', confidencePermille: 840, verified: true },
    { categoryId: 'address', variant: 'address-area', confidencePermille: 620, verified: true },
    { categoryId: 'account', variant: 'account-number', confidencePermille: 700, verified: true },
  ],
};
export type SensitiveRuleVariants = z.infer<typeof sensitiveRuleVariantsSchema>;

// The checks every finding carries, named rather than inlined, because two
// schemas run them: the scan's finding and the resolution's *placed* finding.
// They are the properties that make a finding a finding - positions that agree
// with the text, a variant name that agrees with `verified`, and evidence that
// agrees with it too - so neither schema may quietly stop running them, and a
// schema that widened one field must not lose them on the way.
interface FindingProperties {
  start: number; end: number; length: number; text: string; variant: string; verified: boolean;
  evidence: SensitiveEvidence;
}
function findingChecks(finding: FindingProperties, ctx: z.RefinementCtx): void {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (finding.end - finding.start !== finding.length) invalid('Finding positions disagree with its text');
  if (unicodeCodePointLength(finding.text) !== finding.length) invalid('Finding positions disagree with its text');
  // `verified` is derived from the evidence rather than stored beside it, so the
  // two can never disagree: it means "no checked property failed".
  const checked = ['checksum', 'date', 'plan'] as const;
  if (finding.verified !== checked.every((key) => finding.evidence[key] !== 'failed'))
    invalid('verified disagrees with the evidence');
  // The variant name states the claim, in both directions: an `-unverified`
  // variant must be unverified and any other variant must be verified.
  if (finding.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === finding.verified)
    invalid('variant name disagrees with verified');
  // A vetoed candidate is dropped by the scanner, so it can never be reported;
  // carrying `vetoed` here would mean the drop did not happen.
  if (finding.evidence.context === 'vetoed') invalid('a vetoed candidate must not be reported');
}

export const sensitiveFindingSchema = z.strictObject({
  categoryId: sensitiveCategoryIdSchema, ruleId: z.string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/), variant: z.string().min(1).max(32),
  // Code-point offsets, not UTF-16 units.  The Python engine owns the
  // numbering; a renderer that indexes a JavaScript string directly must
  // convert, and the conversion is asserted by the engine's own test.
  start: z.number().int().min(0).max(SENSITIVE_MAX_TEXT_CHARS), end: z.number().int().min(1).max(SENSITIVE_MAX_TEXT_CHARS), length: z.number().int().min(1).max(SENSITIVE_MAX_TEXT_CHARS),
  text: unicodeScalarTextSchema(1, SENSITIVE_MAX_TEXT_CHARS), contextBefore: unicodeScalarTextSchema(0, 24), contextAfter: unicodeScalarTextSchema(0, 24),
  suggestedToken: z.string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/), confidencePermille: z.number().int().min(1).max(1000),
  evidence: sensitiveEvidenceSchema, verified: z.boolean() })
  .superRefine(findingChecks);
export type SensitiveFinding = z.infer<typeof sensitiveFindingSchema>;

/** The per-text statistics block.  Extracted rather than restated so that the
 *  case-level receipt below can require the same block for every document it
 *  reports: two copies of a counter are two counters that can drift apart. */
const sensitiveScanStatsSchema = z.strictObject({ findingCount: z.number().int().min(0).max(SENSITIVE_MAX_DOCUMENT_FINDINGS),
    verifiedCount: z.number().int().min(0).max(SENSITIVE_MAX_DOCUMENT_FINDINGS), unverifiedCount: z.number().int().min(0).max(SENSITIVE_MAX_DOCUMENT_FINDINGS),
    supersededCount: z.number().int().min(0),
    supersededByCategory: z.partialRecord(sensitiveCategoryIdSchema, z.number().int().min(1)),
    vetoedCount: z.number().int().min(0),
    vetoedByCategory: z.partialRecord(sensitiveCategoryIdSchema, z.number().int().min(1)),
    // T05.6.  A candidate that lost a claim is either nested inside the finding
    // that claimed it or merely overlapping its start, and the nested ones are
    // listed so a reader can see what covered what.  `nestedCandidates` is
    // capped, which is what `nestedTruncated` exists to say.
    nestedCount: z.number().int().min(0).max(SENSITIVE_MAX_DOCUMENT_FINDINGS),
    nestedTruncated: z.boolean(), overlapCount: z.number().int().min(0),
    nestedCandidates: z.array(z.strictObject({ categoryId: sensitiveCategoryIdSchema,
      start: z.number().int().min(0).max(SENSITIVE_MAX_TEXT_CHARS), end: z.number().int().min(1).max(SENSITIVE_MAX_TEXT_CHARS),
      claimedByCategoryId: sensitiveCategoryIdSchema })).max(SENSITIVE_MAX_DOCUMENT_FINDINGS),
    byCategory: z.partialRecord(sensitiveCategoryIdSchema, z.number().int().min(1).max(SENSITIVE_MAX_DOCUMENT_FINDINGS)) });
export type SensitiveScanStats = z.infer<typeof sensitiveScanStatsSchema>;

/** The checks that hold for one scanned text, whatever text it is: the counters
 *  agree with the list they count, the nesting account closes, and every span
 *  lies inside the text that was scanned.  Shared by the single-text receipt and
 *  by each document of the case-level receipt, because both carry the same
 *  `findings`/`stats`/`textLength` triple and a check applied to one of them
 *  only would be a check the other can walk past.
 *
 *  The enabled/disabled identity is deliberately *not* here: which categories
 *  were on is a property of the run, not of the text, so only the receipt that
 *  reports the split can check it. */
function scanTextChecks(receipt: { findings: SensitiveFinding[]; stats: SensitiveScanStats;
  textLength: number }, ctx: z.RefinementCtx): void {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (receipt.findings.length !== receipt.stats.findingCount) invalid('Finding count disagrees with the list');
  const verified = receipt.findings.filter((finding) => finding.verified).length;
  if (verified !== receipt.stats.verifiedCount) invalid('Verified count disagrees with the list');
  if (receipt.findings.length - verified !== receipt.stats.unverifiedCount)
    invalid('Unverified count disagrees with the list');
  if (receipt.stats.vetoedCount < Object.values(receipt.stats.vetoedByCategory).reduce((sum, count) => sum + count, 0))
    invalid('Per-category veto counts exceed the total');
  if (receipt.stats.nestedCount !== receipt.stats.nestedCandidates.length)
    invalid('Nested count disagrees with the list');
  // Every candidate that lost a claim is accounted for as one of the two kinds.
  // The identity only holds while the list is complete, which is why the
  // truncation flag is part of the contract rather than a note in a document.
  if (!receipt.stats.nestedTruncated
      && receipt.stats.supersededCount !== receipt.stats.nestedCount + receipt.stats.overlapCount)
    invalid('Superseded candidates are neither nested nor overlapping');
  let cursor = -1;
  for (const finding of receipt.findings) {
    if (finding.start <= cursor) return invalid('Findings overlap or are out of order');
    if (finding.end > receipt.textLength) return invalid('Finding lies outside the scanned text');
    cursor = finding.end;
  }
  // Validated findings are ordered and disjoint. Locate the last finding
  // starting at or before each nested span, even if the nested list is unordered.
  for (const nested of receipt.stats.nestedCandidates) {
    if (nested.end > receipt.textLength) return invalid('A nested candidate lies outside the scanned text');
    let low = 0;
    let high = receipt.findings.length;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if (receipt.findings[mid].start <= nested.start) low = mid + 1;
      else high = mid;
    }
    if (low === 0 || receipt.findings[low - 1].end < nested.end)
      return invalid('A nested candidate is not inside any reported finding');
  }
  // Key order is not part of the contract: the Python side serialises sorted,
  // so the comparison is by key set and value.
  const counted: Record<string, number> = {};
  for (const finding of receipt.findings) counted[finding.categoryId] = (counted[finding.categoryId] ?? 0) + 1;
  const reported = receipt.stats.byCategory as Record<string, number | undefined>;
  const keys = [...new Set([...Object.keys(counted), ...Object.keys(reported)])].sort();
  if (keys.some((key) => counted[key] !== (reported[key] ?? 0))) invalid('Per-category counts disagree with the list');
}

/** Which categories were on is a property of the *run*, not of the text, so only
 *  a receipt that reports the split can check it: every category is on exactly
 *  one side of it.  Shared by the single-text receipt and the case-level one,
 *  which reports the split once for the whole run. */
function scanCategorySplitChecks(receipt: { enabled: SensitiveCategoryId[]; disabled: SensitiveCategoryId[] },
  ctx: z.RefinementCtx): void {
  const all = [...receipt.enabled, ...receipt.disabled];
  if (new Set(all).size !== all.length) ctx.addIssue({ code: 'custom', message: 'A category is both enabled and disabled' });
  if (all.length !== sensitiveCategoryIdSchema.options.length)
    ctx.addIssue({ code: 'custom', message: 'Every category must be enabled or disabled' });
}

export const sensitiveScanReceiptSchema = z.strictObject({ ruleSetVersion: supportedRecognitionVersionSchema,
  policyVersion: z.literal(SENSITIVE_POLICY_VERSION), foldingVersion: z.literal(SENSITIVE_FOLDING_VERSION),
  textLength: z.number().int().min(0).max(SENSITIVE_MAX_TEXT_CHARS),
  enabled: z.array(sensitiveCategoryIdSchema).min(1), disabled: z.array(sensitiveCategoryIdSchema),
  findings: z.array(sensitiveFindingSchema).max(SENSITIVE_MAX_DOCUMENT_FINDINGS),
  stats: sensitiveScanStatsSchema }).superRefine((receipt, ctx) => {
  scanTextChecks(receipt, ctx);
  scanCategorySplitChecks(receipt, ctx);
  if (receipt.ruleSetVersion === 'sensitive-rules-v4' && receipt.findings.some(f => f.variant === 'org-declared-alias'))
    ctx.addIssue({ code: 'custom', message: 'The declared-alias variant requires rules v5' });
});
export type SensitiveScanReceipt = z.infer<typeof sensitiveScanReceiptSchema>;

/** One document as the *case* receipt reports it: the five fields
 *  `sidecar_worker.case_scan` projects out of the engine's own single-text
 *  receipt for that document - which document it is, how long its text was, a
 *  digest of that text, its findings, and their counters.
 *
 *  The ruleset/policy/folding versions and the enabled/disabled split are
 *  deliberately absent, because they are properties of the *run* rather than of
 *  the text: the container binds them through `requestDigest` and
 *  `resultPayload.policyDigest` (§4.7.2), so repeating them once per document
 *  would be a second copy that can disagree with the first. */
export const caseScanDocumentReceiptSchema = z.strictObject({ documentId: z.string().min(1).max(64),
  textLength: z.number().int().min(0).max(SENSITIVE_MAX_TEXT_CHARS), textSha256: z.string().regex(/^[0-9a-f]{64}$/),
  findings: z.array(sensitiveFindingSchema).max(SENSITIVE_MAX_DOCUMENT_FINDINGS), stats: sensitiveScanStatsSchema })
  .superRefine(scanTextChecks);
export type CaseScanDocumentReceipt = z.infer<typeof caseScanDocumentReceiptSchema>;

/** §5.3.2: `scan.run` scans the case's documents, so its receipt is a
 *  case-level object and **not** `sensitiveScanReceiptSchema` - that one
 *  describes a single scanned text and is what
 *  `contracts/sensitive/sensitive-scan-receipt-v1.json` pins, and the offline
 *  acceptance harnesses keep reading it as such.
 *
 *  The split into two layers is the whole point: what is true of one text
 *  (`textLength`, its own `findings` and counters) stays inside `documents[]`,
 *  and what is true of the run (`ruleSetVersion`, `policyVersion`,
 *  `foldingVersion`, the enabled/disabled split) is said once, beside the list.
 *  A receipt that carried the run's identity only inside every entry would say it
 *  N times and could disagree with itself; one that omitted it could not be read
 *  after the rule set moved.
 *
 *  `min(1)` because a scan without a document is not a scan: the engine refuses
 *  an empty document list (`_case_documents`), so an empty `documents` array is
 *  a receipt no run can produce and is refused here rather than stored. */
const caseScanReceiptFields = {
  ruleSetVersion: supportedRecognitionVersionSchema,
  policyVersion: z.literal(SENSITIVE_POLICY_VERSION),
  foldingVersion: z.literal(SENSITIVE_FOLDING_VERSION),
  enabled: z.array(sensitiveCategoryIdSchema).min(1), disabled: z.array(sensitiveCategoryIdSchema),
  documents: z.array(caseScanDocumentReceiptSchema).min(1).max(SENSITIVE_MAX_CASE_DOCUMENTS),
};
export const caseScanReceiptSchema = z.strictObject(caseScanReceiptFields).superRefine((receipt, ctx) => {
  scanCategorySplitChecks(receipt, ctx);
  if (receipt.documents.reduce((total, doc) => total + doc.findings.length, 0) > SENSITIVE_MAX_CASE_FINDINGS)
    ctx.addIssue({ code: 'custom', message: 'The case exceeds the scan finding limit' });
  if (receipt.ruleSetVersion === 'sensitive-rules-v4' && receipt.documents.some(d => d.findings.some(f => f.variant === 'org-declared-alias')))
    ctx.addIssue({ code: 'custom', message: 'The declared-alias variant requires rules v5' });
});
export type CaseScanReceipt = z.infer<typeof caseScanReceiptSchema>;

export type SensitivePolicyDecision = { ok: true; enabled: SensitiveCategoryId[]; disabled: SensitiveCategoryId[] }
  | { ok: false; code: SensitivePolicyCode };

// Mirrors `categories.resolve_policy`: named refusal, catalogue-ordered output.
// The catalogue is a parameter so the refusal for a declared-but-unimplemented
// entry is decided by the catalogue data rather than by a list retyped here -
// and so it stays testable at a time when every declared category is
// implemented.
export function decideSensitivePolicy(raw: unknown,
  catalogue: SensitiveCategoryCatalog = sensitiveCategoryCatalog): SensitivePolicyDecision {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== 'policyVersion' && key !== 'enabled')) return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
  if ('policyVersion' in record && record.policyVersion !== SENSITIVE_POLICY_VERSION) return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
  const enabled = record.enabled;
  if (!Array.isArray(enabled)) return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
  if (enabled.length === 0) return { ok: false, code: 'SENSITIVE_POLICY_EMPTY' };
  const chosen: SensitiveCategoryId[] = [];
  for (const value of enabled) {
    if (typeof value !== 'string') return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
    if (!sensitiveCategoryIdSchema.safeParse(value).success) return { ok: false, code: 'SENSITIVE_CATEGORY_UNKNOWN' };
    if (!catalogue.categories.find((entry) => entry.id === value)?.implemented)
      return { ok: false, code: 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED' };
    if (chosen.includes(value as SensitiveCategoryId)) return { ok: false, code: 'SENSITIVE_POLICY_INVALID' };
    chosen.push(value as SensitiveCategoryId);
  }
  const enabledInCatalogueOrder = catalogue.categories.map((entry) => entry.id).filter((id) => chosen.includes(id));
  return { ok: true, enabled: enabledInCatalogueOrder,
    disabled: catalogue.categories.map((entry) => entry.id).filter((id) => !chosen.includes(id)) };
}

// Mirrors `desensitizer_core.sensitive.categories.CATEGORIES`.  The Python
// catalogue is the source of truth for the rules; this copy exists so the
// renderer can render the choice without a round trip, and the checked-in
// `category-catalog-v1.json` is the pin that fails a test if either side moves
// alone.
export const sensitiveCategoryCatalog: SensitiveCategoryCatalog = {
  schemaVersion: 1, policyVersion: SENSITIVE_POLICY_VERSION, ruleSetVersion: SENSITIVE_RULE_SET_VERSION,
  categories: [
    { id: 'id_card', label: '身份证号', tokenLabel: '身份证', priority: 10, implemented: true,
      description: '居民身份证号码：18 位（末位可为 X）或 15 位旧证号，校验行政区划码、出生日期与 ISO 7064 MOD 11-2 校验位' },
    { id: 'credit_code', label: '统一社会信用代码', tokenLabel: '信用代码', priority: 20, implemented: true,
      description: '18 位统一社会信用代码（GB 32100-2015 字符集），校验 MOD 31-2 校验位' },
    { id: 'bank_card', label: '银行卡号', tokenLabel: '银行卡', priority: 30, implemented: true,
      description: '银行卡号：15–19 位，可含每 4 位一个空格或连字符，校验 Luhn 校验位' },
    { id: 'plate', label: '车牌号', tokenLabel: '车牌', priority: 40, implemented: true,
      description: '车牌号码：普通、新能源与使领馆号牌，校验省份字与号牌字母表' },
    { id: 'phone', label: '电话', tokenLabel: '电话', priority: 50, implemented: true,
      description: '电话号码：手机号（含 +86）与固定电话（含区号和分机），校验区号结构与本地号长度' },
    { id: 'email', label: '电子邮箱', tokenLabel: '邮箱', priority: 60, implemented: true,
      description: '电子邮件地址，校验本地部分、域名与顶级域结构' },
    { id: 'name', label: '姓名', tokenLabel: '姓名', priority: 70, implemented: true,
      description: '自然人姓名：姓氏词表＋称谓标签＋非姓名用字边界；无称谓的姓氏开头词组不报告，已写「某」的姓名不重复脱敏' },
    { id: 'organization', label: '企业名称', tokenLabel: '企业', priority: 80, implemented: true,
      description: '企业与社会组织名称：须有字号与组织形式后缀（公司、事务所、合伙企业、协会等）；无字号的国家机关名称不在本类' },
    { id: 'court', label: '法院名称', tokenLabel: '法院', priority: 90, implemented: true,
      description: '人民法院与专门法院名称：须有法院后缀与层级、行政区划或专门化限定语' },
    { id: 'case_number', label: '案号', tokenLabel: '案号', priority: 100, implemented: true,
      description: '法院案号：（年度）＋法院代字＋案件类型代字＋编号＋号，校验年份窗口与案件类型代字表' },
    { id: 'address', label: '地址', tokenLabel: '地址', priority: 110, implemented: true,
      description: '住所地、经常居住地等地址：须两级以上行政区划，或一级行政区划加道路／村组／门牌，或道路加门牌' },
    { id: 'account', label: '银行账户', tokenLabel: '账户', priority: 120, implemented: true,
      description: '银行账户及其他支付账号：8–32 位数字（可分组），须有账号类标签；补上裸数字串且非 Luhn 时银行卡类别丢弃的那一档' },
  ],
};

// ---------------------------------------------------------------------------
// T05.4 - cross-file entity resolution (`sensitive-resolution-v1`)
// ---------------------------------------------------------------------------
//
// The layer rests on one asymmetry.  Eleven categories identify by *value*: the
// same `110101198503050039` in two files is one person, so grouping those is
// arithmetic rather than judgement.  `name` identifies by *surface*, and one
// surface can belong to two people, so it is the only category that can produce a
// question the machine must not answer on the lawyer's behalf.  Hence two lists
// that partition the catalogue, and the import-time check below asserting it -
// the same invariant the Python engine asserts, so neither side can declare a
// category that resolution would then silently ignore.
export const SENSITIVE_RESOLUTION_VERSION = 'sensitive-resolution-v1';
export const SENSITIVE_NORMALIZATION_VERSION = 'resolution-normalization-v1';
// An anchor must sit in the same sentence as the name it anchors, and a sentence
// ends at one of these - never at a comma, because a legal sentence lists one
// person's identifiers comma-separated (`被告人张三，身份证号…，账号…`).
export const SENSITIVE_RESOLUTION_SEGMENT_BREAKS = ['。', '！', '？', '；', '\n', '\r'] as const;
export const SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP = 40;

export const SENSITIVE_IDENTITY_CATEGORY_IDS = ['id_card', 'credit_code', 'bank_card', 'plate', 'phone',
  'email', 'organization', 'court', 'case_number', 'address', 'account'] as const;
export const SENSITIVE_AMBIGUOUS_CATEGORY_IDS = ['name'] as const;
// Only a resident ID anchors a person: one person, one ID card.  Anchoring on the
// remaining personal identifiers would split one person across their own ID card
// and their own bank account - the opposite of what unification is for.
export const SENSITIVE_ANCHOR_CATEGORY_IDS = ['id_card'] as const;

const identityCategories = new Set<string>(SENSITIVE_IDENTITY_CATEGORY_IDS);
const ambiguousCategories = new Set<string>(SENSITIVE_AMBIGUOUS_CATEGORY_IDS);
if ([...identityCategories, ...ambiguousCategories].sort().join() !== [...sensitiveCategoryIdSchema.options].sort().join()
  || SENSITIVE_IDENTITY_CATEGORY_IDS.some((id) => ambiguousCategories.has(id))
  || SENSITIVE_ANCHOR_CATEGORY_IDS.some((id) => !identityCategories.has(id)))
  throw new Error('SENSITIVE_RESOLUTION_CATEGORY_MISMATCH');

export const sensitiveResolutionBasisSchema = z.enum(['identity', 'surface', 'anchor', 'decision']);
export const sensitiveResolutionOutcomeSchema = z.enum(['identity', 'single', 'split', 'conflict']);
export const sensitiveConflictKindSchema = z.enum(['ambiguous-name']);
export const sensitiveDecisionKindSchema = z.enum(['partition']);
export type SensitiveResolutionBasis = z.infer<typeof sensitiveResolutionBasisSchema>;
export type SensitiveResolutionOutcome = z.infer<typeof sensitiveResolutionOutcomeSchema>;

// The refusal vocabulary of the resolution layer.  `SENSITIVE_RESOLUTION_INCOMPLETE`
// is the one that matters most: merging two people and splitting one person are
// both false statements, so a case that still holds an unanswered conflict is
// reported as unresolved rather than given a token on a guess.
export const sensitiveResolutionMessages = Object.freeze({
  SENSITIVE_RESOLUTION_INPUT_INVALID: '案件材料无效（文书编号重复、键集合不符或正文不是文本），未开始跨文件解析。',
  SENSITIVE_RESOLUTION_LIMIT_EXCEEDED: '分组数据超出处理上限。全案最多处理 10 万条命中，数据大小也受处理容量限制。请拆分案件后重新识别和分组。',
  SENSITIVE_RESOLUTION_DECISION_INVALID: '律师决定无效：只接受按类别分组的分组决定，且同一类别只能有一份完整重述。',
  SENSITIVE_RESOLUTION_DECISION_UNKNOWN: '律师决定引用了本次案件里不存在的发现。',
  SENSITIVE_RESOLUTION_DECISION_CONFLICT: '同一类别收到了两份决定，无法确定以哪一份为准。',
  SENSITIVE_RESOLUTION_INCOMPLETE: '案件存在尚未由律师决定的同名冲突，不能输出代称。',
});
export type SensitiveResolutionCode = keyof typeof sensitiveResolutionMessages;
export const sensitiveResolutionCodeSchema = z.enum(Object.keys(sensitiveResolutionMessages) as [SensitiveResolutionCode, ...SensitiveResolutionCode[]]);

const sensitiveMentionIdPattern = /^[A-Za-z0-9_-]+:\d+$/;
const sensitiveEntityIdPattern = /^[a-z_]+-\d{1,6}$/;
const sensitiveTokenPattern = /^【[^【】\n]{1,20}\d{1,6}】$/;
const sensitiveMentionIdSchema = z.string().min(3).max(80).regex(sensitiveMentionIdPattern);
const sensitiveEntityIdSchema = z.string().min(3).max(64).regex(sensitiveEntityIdPattern);

// One decision per category, and partial: mentions it does not list keep the
// engine's own placement, so a decision is a *complete restatement* of intent for
// that category rather than a patch that would have to be replayed in order.  The
// vocabulary is a single operation on purpose - a name the engine merged can be
// split by listing the parts, names it split can be merged by listing them
// together, and an abstention is completed by placing what it left open.
export const sensitiveResolutionDecisionSchema = z.strictObject({ kind: sensitiveDecisionKindSchema,
  clusters: z.array(z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS))
    .min(1).max(SENSITIVE_MAX_CASE_FINDINGS) })
  .superRefine((decision, ctx) => {
    const listed = decision.clusters.flat();
    if (listed.length > SENSITIVE_MAX_CASE_FINDINGS)
      ctx.addIssue({ code: 'too_big', origin: 'array', maximum: SENSITIVE_MAX_CASE_FINDINGS, inclusive: true,
        path: ['clusters'], message: 'The decision exceeds the mention limit' });
    if (new Set(listed).size !== listed.length)
      ctx.addIssue({ code: 'custom', message: 'A mention is placed in two groups' });
  });
export type SensitiveResolutionDecision = z.infer<typeof sensitiveResolutionDecisionSchema>;

// A resolved finding is a scan finding plus "which entity this occurrence turned
// out to be" - the same record extended, not a second parallel shape the renderer
// would have to learn separately.  `safeExtend` is required rather than `extend`
// because one field really does change meaning: a scan always proposes a
// per-document token, while a resolution has nothing to propose for an occurrence
// it abstained on, so `suggestedToken` becomes nullable.  The token pattern is
// untouched, so a token that *is* present means the same thing in both records.
// Rebuilt from the scan finding's own shape rather than derived with
// `safeExtend`, because the token field is deliberately *widened* here and zod
// refuses that both ways: `extend` will not overwrite a key on a schema carrying
// refinements, `omit` will not take one off such a schema, and `safeExtend` -
// the API those errors point at - refuses at the type level to accept an override
// whose shape differs from the field it replaces, so the widening types as
// `never`.  Spreading the shape and naming the two additions keeps the field
// order, keeps strictness (an unknown key is still refused), and runs the very
// same `findingChecks` the scan finding runs.  `.runtime/probe/t061-resolved-
// finding.mjs` pins that both schemas still refuse bad positions, a variant name
// that disagrees with `verified`, a vetoed candidate and an unknown key.
export const sensitiveResolvedFindingSchema = z.strictObject({
  ...sensitiveFindingSchema.shape,
  mentionId: sensitiveMentionIdSchema,
  entityId: sensitiveEntityIdSchema.nullable(),
  // Either a case-wide token or nothing.  The scanner's per-document token is
  // deliberately *not* a fallback: it numbers by position inside one document, so
  // two documents would print the same token for two different people.
  suggestedToken: z.string().min(3).max(40).regex(sensitiveTokenPattern).nullable() })
  .superRefine(findingChecks)
  .superRefine((finding, ctx) => {
    if ((finding.entityId === null) !== (finding.suggestedToken === null))
      ctx.addIssue({ code: 'custom', message: 'An entity id and a token must be present or absent together' });
  });
export type SensitiveResolvedFinding = z.infer<typeof sensitiveResolvedFindingSchema>;

export const sensitiveResolutionEntitySchema = z.strictObject({ entityId: sensitiveEntityIdSchema,
  categoryId: sensitiveCategoryIdSchema, ordinal: z.number().int().min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
  token: z.string().min(3).max(40).regex(sensitiveTokenPattern), basis: sensitiveResolutionBasisSchema,
  surfaceForms: z.array(unicodeScalarTextSchema(1, SENSITIVE_MAX_TEXT_CHARS)).min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
  mentionIds: z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
  documentIds: z.array(z.string().min(1).max(64)).min(1).max(64) })
  .superRefine((entity, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (entity.entityId !== `${entity.categoryId}-${entity.ordinal}`) invalid('Entity id disagrees with its category and ordinal');
    // `basis` is what related the mentions.  An identity category is related by its
    // value and by nothing else; an ambiguous one is related by an identifier, by
    // its spelling alone, or by the lawyer's decision.
    if ((entity.basis === 'identity') !== identityCategories.has(entity.categoryId)) invalid('Basis disagrees with the category');
    if (new Set(entity.mentionIds).size !== entity.mentionIds.length) invalid('A mention appears twice in one entity');
    if (new Set(entity.documentIds).size !== entity.documentIds.length) invalid('A document appears twice in one entity');
  });
export type SensitiveResolutionEntity = z.infer<typeof sensitiveResolutionEntitySchema>;

export const sensitiveResolutionGroupSchema = z.strictObject({ groupId: z.string().min(3).max(64).regex(/^[a-z_]+#\d+$/),
  categoryId: sensitiveCategoryIdSchema, outcome: sensitiveResolutionOutcomeSchema,
  mentionIds: z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
  entityIds: z.array(sensitiveEntityIdSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  unresolvedMentionIds: z.array(sensitiveMentionIdSchema).max(SENSITIVE_MAX_CASE_FINDINGS) })
  .superRefine((group, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    // A group is one spelling of one category.  It is `conflict` exactly when some
    // of its occurrences were left without an entity, and every other outcome means
    // all of them were placed.
    if ((group.outcome === 'conflict') !== (group.unresolvedMentionIds.length > 0))
      invalid('Outcome disagrees with the unresolved mentions');
    if (group.outcome === 'single' && group.entityIds.length !== 1) invalid('A single group must carry exactly one entity');
    if (group.outcome === 'identity' && group.entityIds.length !== 1) invalid('An identity group must carry exactly one entity');
    if (group.outcome === 'split' && group.entityIds.length < 2) invalid('A split group must carry at least two entities');
  });
export type SensitiveResolutionGroup = z.infer<typeof sensitiveResolutionGroupSchema>;

// An abstention, shaped so the lawyer can answer it in one pass.  `candidateGroups`
// is what the identifier evidence already separates and `mentionIds` are the
// occurrences that fit more than one of them; neither is an entity, they are the
// proposal a decision has to confirm or replace.  `reason` names no surface string,
// so an evidence artifact may quote it.
export const sensitiveResolutionConflictSchema = z.strictObject({ conflictId: z.string().min(2).max(32).regex(/^c\d+$/),
  kind: sensitiveConflictKindSchema, categoryId: sensitiveCategoryIdSchema,
  mentionIds: z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS),
  candidateGroups: z.array(z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS)).min(2).max(SENSITIVE_MAX_CASE_FINDINGS),
  reason: z.string().min(1).max(500) })
  .superRefine((conflict, ctx) => {
    if (!ambiguousCategories.has(conflict.categoryId))
      ctx.addIssue({ code: 'custom', message: 'Only an ambiguous category can conflict' });
    if (new Set(conflict.mentionIds).size !== conflict.mentionIds.length)
      ctx.addIssue({ code: 'custom', message: 'A conflicting mention is listed twice' });
  });
export type SensitiveResolutionConflict = z.infer<typeof sensitiveResolutionConflictSchema>;

export const sensitiveResolutionDocumentSchema = z.strictObject({ textSha256: z.string().regex(/^[a-f0-9]{64}$/), documentId: z.string().min(1).max(64),
  textLength: z.number().int().min(0).max(SENSITIVE_MAX_TEXT_CHARS),
  findings: z.array(sensitiveResolvedFindingSchema).max(SENSITIVE_MAX_DOCUMENT_FINDINGS) })
  .superRefine((document, ctx) => {
    let cursor = -1;
    for (const finding of document.findings) {
      if (finding.start <= cursor) { ctx.addIssue({ code: 'custom', message: 'Findings overlap or are out of order' }); break; }
      if (finding.end > document.textLength) { ctx.addIssue({ code: 'custom', message: 'Finding lies outside the scanned text' }); break; }
      cursor = finding.end;
    }
  });

// The echoed decision, as it appears on the receipt: what the lawyer asserted,
// recorded even when it agreed with the engine.  Distinct from the request shape
// because a receipt states one grouping per category, not the cluster list.
export const sensitiveResolutionDecisionEchoSchema = z.strictObject({ kind: sensitiveDecisionKindSchema,
  categoryId: sensitiveCategoryIdSchema, mentionIds: z.array(sensitiveMentionIdSchema).min(1).max(SENSITIVE_MAX_CASE_FINDINGS) });

export const sensitiveResolutionReceiptSchema = z.strictObject({
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  normalizationVersion: z.literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: supportedRecognitionVersionSchema, policyVersion: z.literal(SENSITIVE_POLICY_VERSION),
  enabled: z.array(sensitiveCategoryIdSchema).min(1),
  documents: z.array(sensitiveResolutionDocumentSchema).min(1).max(SENSITIVE_MAX_CASE_DOCUMENTS),
  groups: z.array(sensitiveResolutionGroupSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  entities: z.array(sensitiveResolutionEntitySchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  conflicts: z.array(sensitiveResolutionConflictSchema).max(SENSITIVE_MAX_CASE_FINDINGS),
  decisions: z.array(sensitiveResolutionDecisionEchoSchema).max(12),
  resolved: z.boolean(),
  stats: z.strictObject({ documentCount: z.number().int().min(1).max(64),
    mentionCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS), entityCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
    conflictCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS), unresolvedMentionCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS),
    unifiedEntityCount: z.number().int().min(0).max(SENSITIVE_MAX_CASE_FINDINGS), decisionCount: z.number().int().min(0).max(12),
    byCategory: z.partialRecord(sensitiveCategoryIdSchema, z.number().int().min(1).max(SENSITIVE_MAX_CASE_FINDINGS)),
    mentionsByCategory: z.partialRecord(sensitiveCategoryIdSchema, z.number().int().min(1).max(SENSITIVE_MAX_CASE_FINDINGS)),
    basisCounts: z.partialRecord(sensitiveResolutionBasisSchema, z.number().int().min(1).max(SENSITIVE_MAX_CASE_FINDINGS)) }),
}).superRefine((receipt, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const findings = receipt.documents.flatMap((document) => document.findings);
  if (findings.length > SENSITIVE_MAX_CASE_FINDINGS) invalid('The case exceeds the mention limit');
  if (receipt.ruleSetVersion === 'sensitive-rules-v4' && findings.some(f => f.variant === 'org-declared-alias'))
    invalid('The declared-alias variant requires rules v5');
  // A case is resolved exactly when nothing was left open, so the headline flag can
  // never disagree with the list of questions it summarises.
  if (receipt.resolved !== (receipt.conflicts.length === 0)) invalid('resolved disagrees with the conflict list');
  if (new Set(receipt.documents.map((document) => document.documentId)).size !== receipt.documents.length)
    invalid('Two documents share one id');
  if (new Set(findings.map((finding) => finding.mentionId)).size !== findings.length) invalid('Two findings share one mention id');
  // Every mention is either placed in exactly one entity or listed as open - never
  // both, never neither.
  const placed = receipt.entities.flatMap((entity) => entity.mentionIds);
  const open = receipt.conflicts.flatMap((conflict) => conflict.mentionIds);
  if (new Set(placed).size !== placed.length) invalid('A mention belongs to two entities');
  if (new Set(open).size !== open.length) invalid('A mention is left open twice');
  if (placed.length + open.length !== findings.length) invalid('Mentions are neither placed nor left open');
  const owned = new Map(receipt.entities.flatMap((entity) => entity.mentionIds.map((id) => [id, entity] as const)));
  for (const finding of findings) {
    const entity = owned.get(finding.mentionId);
    if ((entity === undefined) !== (finding.entityId === null)) invalid('A finding and its entity disagree about whether it was placed');
    else if (entity !== undefined && (finding.entityId !== entity.entityId || finding.suggestedToken !== entity.token))
      invalid('A finding names an entity or token that does not own it');
  }
  // Case-wide uniqueness is the whole point of the layer: two people can never
  // print the same token, and a token always says which category and ordinal it is.
  const tokens = receipt.entities.map((entity) => entity.token);
  if (new Set(tokens).size !== tokens.length) invalid('Two entities share one token');
  const labels = new Map(sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.tokenLabel] as const));
  const ordinals = new Map<string, number>();
  for (const entity of receipt.entities) {
    if (entity.token !== `【${labels.get(entity.categoryId)}${entity.ordinal}】`) invalid('A token disagrees with its entity ordinal');
    if (!receipt.enabled.includes(entity.categoryId)) invalid('An entity was reported for a category that was not enabled');
    const seen = (ordinals.get(entity.categoryId) ?? 0) + 1;
    if (entity.ordinal !== seen) invalid('Entity ordinals are not 1..n in order');
    ordinals.set(entity.categoryId, seen);
  }
  // Groups partition the mentions, and a conflict is one of them restated: the
  // questions a lawyer is asked are exactly the groups that were left open.
  const grouped = receipt.groups.flatMap((group) => group.mentionIds);
  if (new Set(grouped).size !== grouped.length) invalid('A mention appears in two groups');
  if (grouped.length !== findings.length) invalid('Groups do not account for every mention');
  const openGroups = receipt.groups.filter((group) => group.outcome === 'conflict');
  if (openGroups.length !== receipt.conflicts.length) invalid('The conflict list and the open groups disagree');
  const sets = new Set(openGroups.map((group) => [...group.unresolvedMentionIds].sort().join()));
  for (const conflict of receipt.conflicts)
    if (!sets.has([...conflict.mentionIds].sort().join())) invalid('A conflict does not restate an open group');
  for (const decision of receipt.decisions)
    if (!ambiguousCategories.has(decision.categoryId)) invalid('A decision was recorded for an identity category');
  if (new Set(receipt.decisions.map((decision) => decision.categoryId)).size !== receipt.decisions.length)
    invalid('Two decisions were recorded for one category');
  const stats = receipt.stats;
  if (stats.documentCount !== receipt.documents.length) invalid('Document count disagrees with the list');
  if (stats.mentionCount !== findings.length) invalid('Mention count disagrees with the findings');
  if (stats.entityCount !== receipt.entities.length) invalid('Entity count disagrees with the list');
  if (stats.conflictCount !== receipt.conflicts.length) invalid('Conflict count disagrees with the list');
  if (stats.unresolvedMentionCount !== open.length) invalid('Unresolved count disagrees with the open mentions');
  if (stats.unifiedEntityCount !== receipt.entities.filter((entity) => entity.documentIds.length > 1).length)
    invalid('Unified count disagrees with the entities spanning documents');
  if (stats.decisionCount !== receipt.decisions.length) invalid('Decision count disagrees with the list');
  // Key order is not part of the contract (the Python side serialises sorted), so
  // the counts are compared by key set and value.
  const agrees = (tally: Record<string, number>, reported: Record<string, number | undefined>): boolean =>
    [...new Set([...Object.keys(tally), ...Object.keys(reported)])]
      .every((key) => (tally[key] ?? 0) === (reported[key] ?? 0));
  const tally = (pick: (entity: SensitiveResolutionEntity) => string): Record<string, number> => {
    const counted: Record<string, number> = {};
    for (const entity of receipt.entities) counted[pick(entity)] = (counted[pick(entity)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(tally((entity) => entity.categoryId), stats.byCategory))
    invalid('Per-category entity counts disagree with the list');
  const mentionTally: Record<string, number> = {};
  for (const finding of findings) mentionTally[finding.categoryId] = (mentionTally[finding.categoryId] ?? 0) + 1;
  if (!agrees(mentionTally, stats.mentionsByCategory)) invalid('Per-category mention counts disagree with the findings');
  if (!agrees(tally((entity) => entity.basis), stats.basisCounts)) invalid('Basis counts disagree with the list');
});
export type SensitiveResolutionReceipt = z.infer<typeof sensitiveResolutionReceiptSchema>;

export type SensitiveDecisionOutcome = { ok: true; partitions: Partial<Record<SensitiveCategoryId, string[][]>> }
  | { ok: false; code: SensitiveResolutionCode };
export type SensitiveMentionRef = { mentionId: string; categoryId: SensitiveCategoryId };

// Mirrors `resolution._decisions`, so the interface can refuse a malformed decision
// before a round trip that might otherwise partly apply it - and so that the three
// decision refusals are reachable in this language rather than being a vocabulary
// nothing here can produce.  Every refusal is deliberate: an unknown mention, a
// mention of a second category, a duplicate, a second decision for one category and
// a decision about an identity category all mean honouring the request would be
// guessing what the lawyer meant.
export function decideSensitiveDecisions(raw: unknown, mentions: readonly SensitiveMentionRef[]): SensitiveDecisionOutcome {
  if (!Array.isArray(raw)) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
  if (raw.length === 0) return { ok: true, partitions: {} };
  const byMention = new Map(mentions.map((mention) => [mention.mentionId, mention] as const));
  const partitions: Partial<Record<SensitiveCategoryId, string[][]>> = {};
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
    const record = entry as Record<string, unknown>;
    if (Object.keys(record).sort().join() !== 'clusters,kind') return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
    if (record.kind !== 'partition') return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
    const clusters = record.clusters;
    if (!Array.isArray(clusters) || clusters.length === 0) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
    let categoryId: SensitiveCategoryId | null = null;
    const listed = new Set<string>();
    const resolved: string[][] = [];
    for (const cluster of clusters) {
      if (!Array.isArray(cluster) || cluster.length === 0) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
      const group: string[] = [];
      for (const mentionId of cluster) {
        if (typeof mentionId !== 'string') return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_UNKNOWN' };
        const mention = byMention.get(mentionId);
        if (mention === undefined) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_UNKNOWN' };
        if (categoryId === null) categoryId = mention.categoryId;
        else if (mention.categoryId !== categoryId) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
        if (listed.has(mentionId)) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
        listed.add(mentionId);
        group.push(mentionId);
      }
      resolved.push(group);
    }
    // An identity category is separated by its value, so a decision about one would
    // contradict the only thing the category is built on.
    if (categoryId === null || !ambiguousCategories.has(categoryId)) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_INVALID' };
    if (categoryId in partitions) return { ok: false, code: 'SENSITIVE_RESOLUTION_DECISION_CONFLICT' };
    partitions[categoryId] = resolved;
  }
  return { ok: true, partitions };
}

export const sensitiveResolutionContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION), normalizationVersion: z.literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: z.literal(SENSITIVE_RULE_SET_VERSION),
  identityCategoryIds: z.array(sensitiveCategoryIdSchema).min(1), ambiguousCategoryIds: z.array(sensitiveCategoryIdSchema).min(1),
  anchorCategoryIds: z.array(sensitiveCategoryIdSchema).min(1),
  bases: z.array(sensitiveResolutionBasisSchema).min(1), outcomes: z.array(sensitiveResolutionOutcomeSchema).min(1),
  conflictKinds: z.array(sensitiveConflictKindSchema).min(1), decisionKinds: z.array(sensitiveDecisionKindSchema).min(1),
  anchorMaxGap: z.number().int().min(1).max(10_000), segmentBreaks: z.array(z.string().min(1).max(2)).min(1),
  codes: z.array(sensitiveResolutionCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    // The pin is validated against the declarations above, not merely against
    // itself: a hand-edit that dropped a category from any one list, or moved a
    // category to the other side, is a byte-level edit of a checked-in file and a
    // comparison between two files could never catch it.  The declarations are in
    // turn asserted to partition the catalogue at import, so the partition does not
    // need restating here.
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.identityCategoryIds, SENSITIVE_IDENTITY_CATEGORY_IDS))
      invalid('The pin disagrees with the declared value-identified categories');
    if (!same(contract.ambiguousCategoryIds, SENSITIVE_AMBIGUOUS_CATEGORY_IDS))
      invalid('The pin disagrees with the declared ambiguous categories');
    if (!same(contract.anchorCategoryIds, SENSITIVE_ANCHOR_CATEGORY_IDS))
      invalid('The pin disagrees with the declared anchor categories');
    if (!same(contract.bases, sensitiveResolutionBasisSchema.options)) invalid('The pin omits a basis');
    if (!same(contract.outcomes, sensitiveResolutionOutcomeSchema.options)) invalid('The pin omits an outcome');
    if (!same(contract.conflictKinds, sensitiveConflictKindSchema.options)) invalid('The pin omits a conflict kind');
    if (!same(contract.decisionKinds, sensitiveDecisionKindSchema.options)) invalid('The pin omits a decision kind');
    if (!same(contract.codes, sensitiveResolutionCodeSchema.options)) invalid('The pin omits a refusal code');
    if (!same(contract.segmentBreaks, SENSITIVE_RESOLUTION_SEGMENT_BREAKS)) invalid('The pin omits a sentence break');
    if (contract.anchorMaxGap !== SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP) invalid('The pin disagrees about the anchor window');
  });
export type SensitiveResolutionContract = z.infer<typeof sensitiveResolutionContractSchema>;

// Mirrors `resolution.contract()`; `contracts/sensitive/entity-resolution-v1.json`
// is the pin that fails a test if the Python engine and this document move apart.
export const sensitiveResolutionContract: SensitiveResolutionContract = {
  schemaVersion: 1, resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  normalizationVersion: SENSITIVE_NORMALIZATION_VERSION, ruleSetVersion: SENSITIVE_RULE_SET_VERSION,
  identityCategoryIds: [...SENSITIVE_IDENTITY_CATEGORY_IDS],
  ambiguousCategoryIds: [...SENSITIVE_AMBIGUOUS_CATEGORY_IDS],
  anchorCategoryIds: [...SENSITIVE_ANCHOR_CATEGORY_IDS],
  bases: [...sensitiveResolutionBasisSchema.options].sort(),
  outcomes: [...sensitiveResolutionOutcomeSchema.options].sort(),
  conflictKinds: [...sensitiveConflictKindSchema.options],
  decisionKinds: [...sensitiveDecisionKindSchema.options],
  anchorMaxGap: SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP,
  segmentBreaks: [...SENSITIVE_RESOLUTION_SEGMENT_BREAKS],
  // `Object.keys` widens to `string[]`, and the schema wants the code union; the
  // cast is the same one `sensitiveReviewMessages` uses, and the contract test
  // that compares this list with the schema's own options is what keeps it
  // honest rather than the type.
  codes: Object.keys(sensitiveResolutionMessages) as SensitiveResolutionCode[],
};

// ---------------------------------------------------------------------------
// T05.5 - the case mapping vault.
//
// T05.4 hands back a token for every value it placed.  The mapping from token
// back to value is the one artefact that undoes the redaction, so it is sealed
// under a key derived for one case alone: `HKDF-SHA256` over a random per-case
// salt, with the case id in the derivation *and* in the associated data, and the
// mapping encrypted with AES-256-GCM.
//
// Two claims belong to this language as much as to the engine, which is why they
// are declared here rather than only pinned: a receipt cannot carry a secret
// (`sensitiveVaultReceiptSchema` has no field a salt or a value could go in), and
// the publish area is refused by name (`classifyVaultTarget`, whose codes the
// interface can therefore produce rather than merely know about).
export const SENSITIVE_VAULT_VERSION = 'sensitive-vault-v1';
export const SENSITIVE_VAULT_KDF_VERSION = 'vault-kdf-v1';
export const SENSITIVE_VAULT_CIPHER_VERSION = 'vault-cipher-v1';
// 16/12/16 is the AES-GCM parameter set every implementation defaults to, and 32
// is the cipher's own key size: neither is a policy choice this package could
// justify changing without a new cipher version.
export const SENSITIVE_VAULT_SALT_BYTES = 16;
export const SENSITIVE_VAULT_NONCE_BYTES = 12;
export const SENSITIVE_VAULT_TAG_BYTES = 16;
export const SENSITIVE_VAULT_KEY_BYTES = 32;
export const SENSITIVE_VAULT_MASTER_MIN_BYTES = 32;
export const SENSITIVE_VAULT_MAX_RECORDS = SENSITIVE_MAX_CASE_FINDINGS;
export const SENSITIVE_VAULT_MAX_VALUES = SENSITIVE_MAX_CASE_FINDINGS;
export const SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES = 30 * 1024 * 1024;
export const SENSITIVE_VAULT_RECORD_KINDS = ['mapping'] as const;
export const SENSITIVE_VAULT_BASES = ['findings', 'records'] as const;
// The two workspace directories this layer names.  `03_实体与映射` is the section
// T02.1 reserved for exactly this artefact; `02_Agent脱敏材料` is the Agent publish
// area, which is the one place a sealed mapping must never be written, because a
// file there is a file the Agent can read.
export const SENSITIVE_MAPPING_SECTION = '03_实体与映射';
export const SENSITIVE_PUBLISH_ROOT_NAME = '02_Agent脱敏材料';
export const SENSITIVE_VAULT_SECRET_LABELS = ['master', 'salt', 'nonce', 'key', 'ciphertext', 'value'] as const;
export const SENSITIVE_VAULT_ENVELOPE_FIELDS = ['cipherVersion', 'ciphertext', 'caseId', 'kdfVersion',
  'kind', 'nonce', 'plaintextBytes', 'recordCount', 'salt', 'tag', 'valueCount', 'vaultVersion'] as const;
// The associated data, as parts rather than as a printf template: a template would
// let a reader disagree about whether it shows a control character or four
// characters, and this string is a security boundary.
export const SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS = ['vaultVersion', 'kind', 'caseId'] as const;
export const SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR = 'U+001F';

export const sensitiveVaultReceiptSchema = z.strictObject({ schemaVersion: z.literal(1),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION), kdfVersion: z.literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: z.literal(SENSITIVE_VAULT_CIPHER_VERSION),
  caseId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/),
  kind: z.enum(SENSITIVE_VAULT_RECORD_KINDS),
  recordCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  plaintextBytes: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  ciphertextBytes: z.number().int().min(0).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  saltBytes: z.literal(SENSITIVE_VAULT_SALT_BYTES), nonceBytes: z.literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: z.literal(SENSITIVE_VAULT_TAG_BYTES),
  saltSha256: z.string().regex(/^[0-9a-f]{64}$/), nonceSha256: z.string().regex(/^[0-9a-f]{64}$/),
  envelopeSha256: z.string().regex(/^[0-9a-f]{64}$/) })
  // A receipt has to describe an envelope that could exist.  Under
  // `vault-cipher-v1` the ciphertext is exactly as long as the plaintext, because
  // GCM is a stream cipher; a receipt claiming otherwise describes an envelope
  // this engine cannot produce.  The acceptance leans on that equality as the
  // part an inflating encoding could not satisfy, so it must not be something the
  // receipt schema would happily carry.  `toJSONSchema` drops this refinement
  // (JSON Schema cannot express it), so it is enforced where it matters - at
  // parse time, by the validator the renderer and the acceptance both use.
  .refine((receipt) => receipt.ciphertextBytes === receipt.plaintextBytes,
    { message: '密文长度必须等于明文长度：vault-cipher-v1 是流式密码，两者相差即为不可能的信封' });
export type SensitiveVaultReceipt = z.infer<typeof sensitiveVaultReceiptSchema>;

// The refusal vocabulary.  Five codes are about the sealing itself; two are the
// leak paths, and they are named separately because "this would have leaked" and
// "this is the wrong folder" are different conversations to have with a lawyer.
export const sensitiveVaultMessages = Object.freeze({
  SENSITIVE_VAULT_INPUT_INVALID: '映射封存输入无效（条目、类别或案件编号不符），未产生任何密文。',
  SENSITIVE_VAULT_KEY_MISSING: '缺少案件主密钥或密钥长度不足，拒绝封存或开封——不降级、不明文落盘。',
  SENSITIVE_VAULT_NONCE_REUSED: '同一案件密钥下重复使用了随机数，已拒绝：重复随机数会使 AES-GCM 失去保密性。',
  SENSITIVE_VAULT_AUTH_FAILED: '密文校验失败：密钥不对、案件不对或字节被改动，均不返回任何明文。',
  SENSITIVE_VAULT_REALM_MISMATCH: '信封不属于本案（案件编号、版本或盐不一致），拒绝开封。',
  SENSITIVE_VAULT_LIMIT_EXCEEDED: '映射数据超出封存上限。最多支持 10 万条映射、10 万个原值和 30 MiB 明文。',
  SENSITIVE_VAULT_PUBLISH_FORBIDDEN: '目标位于 Agent 发布区，拒绝写入：密封映射不得进入 Agent 可读目录。',
  SENSITIVE_VAULT_TARGET_FORBIDDEN: '目标不是内部区的「实体与映射」分节，拒绝写入。',
  SENSITIVE_VAULT_SECRET_IN_LOG: '日志记录携带了密钥材料或还原值，已整条丢弃而不是打码。',
});
export type SensitiveVaultCode = keyof typeof sensitiveVaultMessages;
export const sensitiveVaultCodeSchema = z.enum(Object.keys(sensitiveVaultMessages) as [SensitiveVaultCode, ...SensitiveVaultCode[]]);

// The passphrase record's own refusal vocabulary, mirroring the `codes` array of
// `contracts/sensitive/passphrase-kdf-v1.json`.  It is a *separate* set from
// `sensitiveVaultMessages` because it belongs to a separate contract: the vault
// pin's `codes` is closed too, and its `superRefine` fails if a name is added
// there, so folding these six into it would make two contracts disagree about one
// file.  Both sides can raise them - Main, which owns the record (§3.4.2.1 of the
// design), and the engine, which reads one - so the case channel's code union has
// to admit them; that is done by putting this table into `caseErrorMessages`
// (`case-contract.ts`), whose keys *are* the owned set.
export const sensitivePassphraseMessages = Object.freeze({
  SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID: '口令不是可派生的输入（为空、超过上限或不是字节），拒绝派生主秘密。',
  SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID: '口令派生参数不在允许范围内，拒绝派生主秘密。',
  SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID: '本案的口令盐记录不合法（字段集、盐或盐摘要对不上），拒绝派生——不会改用默认参数继续。',
  SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING: '本案缺少口令盐记录，拒绝封存：已经封印过的案子不会另造一把盐把损坏掩盖成第一次。',
  SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED: '口令盐记录声明的派生算法不受本版本支持，拒绝派生（这是"该升级"，不是"文件坏了"）。',
  SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED: '口令盐与信封盐相同，域分离被破坏，拒绝派生。',
});
export type SensitivePassphraseCode = keyof typeof sensitivePassphraseMessages;
export const sensitivePassphraseCodeSchema = z.enum(Object.keys(sensitivePassphraseMessages) as
  [SensitivePassphraseCode, ...SensitivePassphraseCode[]]);

export type SensitiveVaultTarget = { ok: true; section: typeof SENSITIVE_MAPPING_SECTION }
  | { ok: false; code: SensitiveVaultCode };

// Mirrors `vault.assert_mapping_target`, for the same reason `decideSensitiveDecisions`
// mirrors the decision check: the two leak refusals have to be reachable here, or
// they are a vocabulary with no implementation behind it.  The order is part of the
// contract - the publish area is refused *before* the section is looked for, so a
// path that is wrong in both ways reports the one that would have leaked.
export function classifyVaultTarget(path: string, publishRoot = SENSITIVE_PUBLISH_ROOT_NAME,
  section = SENSITIVE_MAPPING_SECTION): SensitiveVaultTarget {
  const parts = String(path).split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..'))
    return { ok: false, code: 'SENSITIVE_VAULT_TARGET_FORBIDDEN' };
  if (parts.some((part) => part.toLowerCase() === publishRoot.toLowerCase()))
    return { ok: false, code: 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN' };
  const at = parts.indexOf(section);
  if (at < 0 || at === parts.length - 1) return { ok: false, code: 'SENSITIVE_VAULT_TARGET_FORBIDDEN' };
  return { ok: true, section: SENSITIVE_MAPPING_SECTION };
}

export const sensitiveVaultContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION), kdfVersion: z.literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: z.literal(SENSITIVE_VAULT_CIPHER_VERSION),
  kdf: z.literal('HKDF-SHA256'), cipher: z.literal('AES-256-GCM'),
  saltBytes: z.literal(SENSITIVE_VAULT_SALT_BYTES), nonceBytes: z.literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: z.literal(SENSITIVE_VAULT_TAG_BYTES), keyBytes: z.literal(SENSITIVE_VAULT_KEY_BYTES),
  masterMinBytes: z.literal(SENSITIVE_VAULT_MASTER_MIN_BYTES),
  recordKinds: z.array(z.enum(SENSITIVE_VAULT_RECORD_KINDS)).min(1),
  bases: z.array(z.enum(SENSITIVE_VAULT_BASES)).min(1),
  categoryIds: z.array(sensitiveCategoryIdSchema).min(1),
  maxRecords: z.literal(SENSITIVE_VAULT_MAX_RECORDS), maxValues: z.literal(SENSITIVE_VAULT_MAX_VALUES),
  maxPlaintextBytes: z.literal(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  mappingSection: z.literal(SENSITIVE_MAPPING_SECTION), publishRootName: z.literal(SENSITIVE_PUBLISH_ROOT_NAME),
  secretLabels: z.array(z.enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  envelopeFields: z.array(z.string().min(1)).min(1),
  associatedDataParts: z.array(z.enum(SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)).min(1),
  associatedDataSeparator: z.literal(SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR),
  codes: z.array(sensitiveVaultCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    // Compared against the declarations above rather than against itself: a
    // checked-in JSON file is a byte-level edit, and a test comparing two files
    // could not tell a deliberate change from a corrupted one.
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.recordKinds, SENSITIVE_VAULT_RECORD_KINDS)) invalid('The pin disagrees about the record kinds');
    if (!same(contract.bases, SENSITIVE_VAULT_BASES)) invalid('The pin disagrees about the vault bases');
    if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options)) invalid('The pin omits a category');
    if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid('The pin omits a secret label');
    if (!same(contract.envelopeFields, SENSITIVE_VAULT_ENVELOPE_FIELDS)) invalid('The pin disagrees about the envelope fields');
    if (!same(contract.associatedDataParts, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)) invalid('The pin disagrees about the associated data');
    if (!same(contract.codes, sensitiveVaultCodeSchema.options)) invalid('The pin omits a refusal code');
  });
export type SensitiveVaultContract = z.infer<typeof sensitiveVaultContractSchema>;

// Mirrors `vault.contract()`; `contracts/sensitive/mapping-vault-v1.json` is the
// pin that fails a test if the Python engine and this document move apart.
export const sensitiveVaultContract: SensitiveVaultContract = {
  schemaVersion: 1, vaultVersion: SENSITIVE_VAULT_VERSION, kdfVersion: SENSITIVE_VAULT_KDF_VERSION,
  cipherVersion: SENSITIVE_VAULT_CIPHER_VERSION, kdf: 'HKDF-SHA256', cipher: 'AES-256-GCM',
  saltBytes: SENSITIVE_VAULT_SALT_BYTES, nonceBytes: SENSITIVE_VAULT_NONCE_BYTES,
  tagBytes: SENSITIVE_VAULT_TAG_BYTES, keyBytes: SENSITIVE_VAULT_KEY_BYTES,
  masterMinBytes: SENSITIVE_VAULT_MASTER_MIN_BYTES,
  recordKinds: [...SENSITIVE_VAULT_RECORD_KINDS], bases: [...SENSITIVE_VAULT_BASES],
  categoryIds: [...sensitiveCategoryIdSchema.options],
  maxRecords: SENSITIVE_VAULT_MAX_RECORDS, maxValues: SENSITIVE_VAULT_MAX_VALUES,
  maxPlaintextBytes: SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES,
  mappingSection: SENSITIVE_MAPPING_SECTION, publishRootName: SENSITIVE_PUBLISH_ROOT_NAME,
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS], envelopeFields: [...SENSITIVE_VAULT_ENVELOPE_FIELDS],
  associatedDataParts: [...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS],
  associatedDataSeparator: SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR,
  codes: Object.keys(sensitiveVaultMessages) as SensitiveVaultCode[],
};

// ---------------------------------------------------------------------------
// T08.1 - mapping integrity verification (`sensitive-integrity-v1`).
//
// T05.4 minted a token per entity and T05.5 sealed the table that turns a token
// back into a value.  T08.1 asks whether either can be trusted, and the answer is
// never readable - it is *recomputed*.  Three claims, one per clause of the task:
//
//   * tokens   - a token identifies one entity case-wide, so two entities sharing
//                one, or a token whose ordinal belongs to nobody, are faults;
//   * envelope - GCM's tag is the checksum, so the check is a re-seal of the
//                recovered plaintext rather than a comparison against a stored
//                digest;
//   * binding  - the envelope belongs to this case, by key *and* by associated
//                data, and the two are asked separately because the key refuses
//                first and would otherwise hide the associated data's answer.
//
// The vocabulary is declared here rather than only pinned, for the same reason
// the vault's is: the renderer has to be able to name what went wrong, and a
// code the interface cannot produce is a vocabulary with no implementation.
// `tokenLabels` is the one entry that is *data* rather than vocabulary - it is
// what lets a renderer say "this token names the wrong kind of thing" without a
// second copy of the catalogue here, and the pin is what keeps it the catalogue's
// labels rather than a retyped list.
export const SENSITIVE_INTEGRITY_VERSION = 'sensitive-integrity-v1';
export const SENSITIVE_TOKEN_UNIQUENESS_VERSION = 'token-uniqueness-v1';
export const SENSITIVE_ENVELOPE_INTEGRITY_VERSION = 'envelope-integrity-v1';
export const SENSITIVE_CASE_BINDING_VERSION = 'case-binding-v1';
export const SENSITIVE_INTEGRITY_CLAIMS = ['tokens', 'envelope', 'binding'] as const;
export const SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS = 3;
export const SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS = 40;

export const sensitiveIntegrityClaimSchema = z.enum(SENSITIVE_INTEGRITY_CLAIMS);

export const sensitiveIntegrityMessages = Object.freeze({
  SENSITIVE_INTEGRITY_INPUT_INVALID: '完整性校验请求无效，未开始校验。',
  SENSITIVE_INTEGRITY_KEY_MISSING: '缺少案件主密钥或密钥长度不足，无法校验密文校验和——不降级为「未校验」。',
  SENSITIVE_INTEGRITY_CLAIM_UNKNOWN: '要求校验的项不属于本层能回答的三项之一。',
  SENSITIVE_INTEGRITY_ENTITY_INVALID: '实体条目或文书条目结构无效，无法判断代称唯一性。',
  SENSITIVE_INTEGRITY_TOKEN_MALFORMED: '代称形状不成立（不是「【类别N】」形式），不能写入脱敏稿。',
  SENSITIVE_INTEGRITY_TOKEN_DUPLICATE: '两个实体共用一个代称，映射无法区分该代称代表哪个值。',
  SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH: '代称中的字样不是它所属类别的字样，指错了对象种类。',
  SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH: '代称序号与实体序号不一致，或某类别的序号不是 1..n。',
  SENSITIVE_INTEGRITY_FINDING_UNPAIRED: '某处发现带有实体编号却没有代称（或相反），两者必须同进同出。',
  SENSITIVE_INTEGRITY_FINDING_ORPHANED: '某处发现指向实体表中不存在的实体编号。',
  SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH: '某处发现印出的代称或类别与其所属实体不一致。',
  SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH: '信封整体与其签发时的摘要不一致。',
  SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT: '契约声明的关联数据组成与引擎实际使用的不一致。',
});
export type SensitiveIntegrityCode = keyof typeof sensitiveIntegrityMessages;
export const sensitiveIntegrityCodeSchema = z.enum(Object.keys(sensitiveIntegrityMessages) as
  [SensitiveIntegrityCode, ...SensitiveIntegrityCode[]]);

// The code sets the validator may report, split the way the layer splits its
// subject: what a token table can be wrong about, and what an envelope can.  A
// caller that checked only the first would report a tampered ciphertext as a
// token fault, so the split is diagnostic rather than decorative.
export const SENSITIVE_TOKEN_ISSUE_CODES = [
  'SENSITIVE_INTEGRITY_ENTITY_INVALID', 'SENSITIVE_INTEGRITY_TOKEN_MALFORMED',
  'SENSITIVE_INTEGRITY_TOKEN_DUPLICATE', 'SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH',
  'SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH', 'SENSITIVE_INTEGRITY_FINDING_UNPAIRED',
  'SENSITIVE_INTEGRITY_FINDING_ORPHANED', 'SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH',
] as const;
export const SENSITIVE_ENVELOPE_ISSUE_CODES = [
  'SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH', 'SENSITIVE_VAULT_AUTH_FAILED',
  'SENSITIVE_VAULT_REALM_MISMATCH', 'SENSITIVE_VAULT_INPUT_INVALID',
  'SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT',
] as const;
// Every issue code the Python layer can return, as one tuple.  The list spans
// two vocabularies on purpose: the vault's own refusals are passed through by
// name rather than paraphrased, because `SENSITIVE_VAULT_AUTH_FAILED` *is* the
// checksum refusal and renaming it would lose the word the rest of the product
// uses.  So the schema below is the union, and the integrity-only code schema is
// kept for the codes this layer mints itself.
export const SENSITIVE_INTEGRITY_ISSUE_CODES = [
  ...SENSITIVE_TOKEN_ISSUE_CODES, ...SENSITIVE_ENVELOPE_ISSUE_CODES,
] as const;
export const sensitiveIntegrityIssueCodeSchema = z.union([sensitiveIntegrityCodeSchema,
  sensitiveVaultCodeSchema]);

export const sensitiveIntegrityContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  integrityVersion: z.literal(SENSITIVE_INTEGRITY_VERSION),
  tokenUniquenessVersion: z.literal(SENSITIVE_TOKEN_UNIQUENESS_VERSION),
  envelopeIntegrityVersion: z.literal(SENSITIVE_ENVELOPE_INTEGRITY_VERSION),
  caseBindingVersion: z.literal(SENSITIVE_CASE_BINDING_VERSION),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION), cipherVersion: z.literal(SENSITIVE_VAULT_CIPHER_VERSION),
  claims: z.array(sensitiveIntegrityClaimSchema).min(1),
  tokenMinChars: z.literal(SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS),
  tokenMaxChars: z.literal(SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS),
  tokenLabels: z.array(z.strictObject({ categoryId: sensitiveCategoryIdSchema,
    tokenLabel: z.string().min(1).max(32) })).min(1),
  tokenIssueCodes: z.array(sensitiveIntegrityCodeSchema).min(1),
  issueCodes: z.array(sensitiveIntegrityIssueCodeSchema).min(1),
  inputCodes: z.array(sensitiveIntegrityCodeSchema).min(1),
  vaultCodes: z.array(sensitiveVaultCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    // Compared against the declarations above rather than against itself: the
    // pin is a checked-in JSON file, and a test comparing two files could not
    // tell a deliberate change from a corrupted one.
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.claims, SENSITIVE_INTEGRITY_CLAIMS)) invalid('The pin omits a claim');
    if (!same(contract.tokenIssueCodes, SENSITIVE_TOKEN_ISSUE_CODES)) invalid('The pin omits a token issue code');
    if (!same(contract.issueCodes, SENSITIVE_INTEGRITY_ISSUE_CODES)) invalid('The pin omits an issue code');
    // Every issue code must have a sentence: a code the interface cannot render
    // is a refusal the lawyer would see as an empty message.  The vault's codes
    // are rendered by the vault's own table, which is why the lookup spans both -
    // requiring an integrity sentence for `SENSITIVE_VAULT_AUTH_FAILED` would
    // have meant either a second copy of the sentence or a code that cannot be
    // displayed.
    if (SENSITIVE_INTEGRITY_ISSUE_CODES.some((code) => !(code in sensitiveIntegrityMessages)
      && !(code in sensitiveVaultMessages)))
      invalid('An issue code has no message');
    // The label table must be the catalogue's own labels, in catalogue order: a
    // retyped list would let a token be reported as mislabelled for naming the
    // category it actually belongs to.
    if (contract.tokenLabels.length !== sensitiveCategoryCatalog.categories.length)
      invalid('The pin does not cover every category');
    for (const entry of sensitiveCategoryCatalog.categories) {
      const pinned = contract.tokenLabels.find((item) => item.categoryId === entry.id);
      if (pinned === undefined || pinned.tokenLabel !== entry.tokenLabel)
        invalid(`The pin disagrees about the label for ${entry.id}`);
    }
    if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid('The pin omits a vault code');
  });
export type SensitiveIntegrityContract = z.infer<typeof sensitiveIntegrityContractSchema>;

// Mirrors `verify.contract()`; `contracts/sensitive/mapping-integrity-v1.json` is
// the pin that fails a test if the Python engine and this document move apart.
export const sensitiveIntegrityContract: SensitiveIntegrityContract = {
  schemaVersion: 1, integrityVersion: SENSITIVE_INTEGRITY_VERSION,
  tokenUniquenessVersion: SENSITIVE_TOKEN_UNIQUENESS_VERSION,
  envelopeIntegrityVersion: SENSITIVE_ENVELOPE_INTEGRITY_VERSION,
  caseBindingVersion: SENSITIVE_CASE_BINDING_VERSION,
  vaultVersion: SENSITIVE_VAULT_VERSION, cipherVersion: SENSITIVE_VAULT_CIPHER_VERSION,
  claims: [...SENSITIVE_INTEGRITY_CLAIMS],
  tokenMinChars: SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS,
  tokenMaxChars: SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS,
  tokenLabels: sensitiveCategoryCatalog.categories.map((entry) => ({ categoryId: entry.id,
    tokenLabel: entry.tokenLabel })),
  tokenIssueCodes: [...SENSITIVE_TOKEN_ISSUE_CODES],
  issueCodes: [...SENSITIVE_INTEGRITY_ISSUE_CODES],
  inputCodes: Object.keys(sensitiveIntegrityMessages)
    .filter((code) => code.startsWith('SENSITIVE_INTEGRITY_')
      && ['SENSITIVE_INTEGRITY_INPUT_INVALID', 'SENSITIVE_INTEGRITY_KEY_MISSING',
        'SENSITIVE_INTEGRITY_CLAIM_UNKNOWN'].includes(code)) as SensitiveIntegrityCode[],
  vaultCodes: Object.keys(sensitiveVaultMessages) as SensitiveVaultCode[],
};

// The token predicates, mirrored so the interface can refuse a malformed token
// before a round trip - and so the one trap this layer has is refused in *both*
// languages.  `Number.isInteger(Number(digits))` would accept `１` (U+FF11), and
// the Python side checks the code points by hand for exactly that reason, so the
// loop below is the same check and a token one language rejects cannot be accepted
// by the other.
//
// The label must *be* one of the catalogue's, not merely "not a bracket": a
// pattern that only forbids brackets accepts `【姓名-1】`, a token naming no
// category, which would render as a placeholder for nothing.
const SENSITIVE_TOKEN_LABEL_SET = new Set(sensitiveCategoryCatalog.categories.map((entry) => entry.tokenLabel));

export function tokenParts(token: unknown): { label: string; ordinal: number } | null {
  if (typeof token !== 'string') return null;
  // The length is counted in code points, as the engine's `len` counts them: a
  // token is bracketed CJK, so a UTF-16 length would disagree about the bound.
  const points = Array.from(token);
  if (points.length < SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS
    || points.length > SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS) return null;
  if (points[0] !== '【' || points[points.length - 1] !== '】') return null;
  const body = points.slice(1, -1);
  if (body.length === 0 || body.includes('【') || body.includes('】') || body.includes('\n')) return null;
  let cut = body.length;
  while (cut > 0 && body[cut - 1] >= '0' && body[cut - 1] <= '9') cut -= 1;
  const label = body.slice(0, cut).join('');
  const digits = body.slice(cut).join('');
  if (label.length === 0 || digits.length === 0 || digits.length > 6) return null;
  if (!SENSITIVE_TOKEN_LABEL_SET.has(label)) return null;
  const ordinal = Number(digits);
  return ordinal >= 1 ? { label, ordinal } : null;
}

// T08.2 - the dedicated recovery flow (`sensitive-recovery-v1`).
//
// Every other layer in this file turns something into a token or tells you
// whether a file can be trusted.  This one is the only place a *value* comes
// back out, so its contract is mostly about who is allowed to ask.  F09 names
// four requirements and they are the four `steps` below:
//
//   warning          - composed by the engine, never accepted from the caller,
//                      because a caller-supplied warning can be an empty string
//                      and an empty warning is one that was never shown;
//   confirmation     - acknowledging *this* warning, which means carrying the
//                      warning body: a digest can be copied, a body cannot be
//                      produced by someone who was never shown one;
//   internal-output  - the destination is judged before the key is derived, so a
//                      forbidden path is refused without a plaintext existing;
//   fail-safe-close  - staged then renamed, key dropped on every exit.
//
// The messages are declared as a `Record` over the code tuple rather than as an
// object the code tuple is derived from.  The direction matters: this way a code
// added without a sentence is a type error, whereas the other way round it would
// be a code that renders as an empty line in front of the lawyer.
export const SENSITIVE_RECOVERY_VERSION = 'sensitive-recovery-v1';
export const SENSITIVE_RECOVERY_WARNING_VERSION = 'recovery-warning-v1';
export const SENSITIVE_RECOVERY_GRANT_VERSION = 'recovery-grant-v1';
export const SENSITIVE_RECOVERY_RECEIPT_VERSION = 'recovery-receipt-v1';
export const SENSITIVE_RECOVERY_SECTION = '04_审计与恢复';
export const SENSITIVE_RECOVERED_NAME = 'recovered-mapping.json';
export const SENSITIVE_RECOVERY_STAGING_SUFFIX = '.staging';
export const SENSITIVE_RECOVERY_CHECKPOINTS = ['plaintext-staged'] as const;
export const SENSITIVE_RECOVERY_STEPS = ['warning', 'confirmation', 'internal-output',
  'fail-safe-close'] as const;
export const SENSITIVE_RECOVERY_WARNING_FACTS = ['reveals-real-identities', 'identity-count',
  'stays-internal', 'is-recorded', 'no-sharing'] as const;

export type SensitiveRecoveryStep = typeof SENSITIVE_RECOVERY_STEPS[number];

export const SENSITIVE_RECOVERY_CODES = [
  'SENSITIVE_RECOVERY_INPUT_INVALID', 'SENSITIVE_RECOVERY_SESSION_CLOSED',
  'SENSITIVE_RECOVERY_WARNING_ABSENT', 'SENSITIVE_RECOVERY_WARNING_DRIFT',
  'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED', 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH',
  'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY', 'SENSITIVE_RECOVERY_GRANT_UNKNOWN',
  'SENSITIVE_RECOVERY_GRANT_SPENT', 'SENSITIVE_RECOVERY_REALM_MISMATCH',
  'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN', 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN',
  'SENSITIVE_RECOVERY_DECRYPT_FAILED', 'SENSITIVE_RECOVERY_WRITE_FAILED',
] as const;
export type SensitiveRecoveryCode = typeof SENSITIVE_RECOVERY_CODES[number];

export const sensitiveRecoveryMessages: Readonly<Record<SensitiveRecoveryCode, string>> =
  Object.freeze({
    SENSITIVE_RECOVERY_INPUT_INVALID: '恢复请求无效（案件编号、主密钥或回调不合法），未开始恢复。',
    SENSITIVE_RECOVERY_SESSION_CLOSED: '恢复会话已关闭；关闭后不再接受确认或写入，需重新开始流程。',
    SENSITIVE_RECOVERY_WARNING_ABSENT: '确认未附上警示内容；只有摘要不能算作已经看过警示。',
    SENSITIVE_RECOVERY_WARNING_DRIFT: '所附警示内容与其摘要不符，警示已被改动，拒绝确认。',
    SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED: '缺少律师确认（摘要或确认人），不能恢复。',
    SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH: '确认指向的是另一份警示，不是本次恢复的警示。',
    SENSITIVE_RECOVERY_CONFIRMATION_REPLAY: '同一份警示只能确认一次。',
    SENSITIVE_RECOVERY_GRANT_UNKNOWN: '该确认凭据不是本次会话签发的，拒绝恢复。',
    SENSITIVE_RECOVERY_GRANT_SPENT: '该确认凭据已被使用；失败即关闭，需重新确认。',
    SENSITIVE_RECOVERY_REALM_MISMATCH: '凭据或信封所指的案件与本次恢复的案件不一致。',
    SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN: '目标在发布区，恢复明文绝不写入发布区。',
    SENSITIVE_RECOVERY_TARGET_FORBIDDEN:
      '目标不在内部区「审计与恢复」分节，或文件名不是约定的恢复文件名。',
    SENSITIVE_RECOVERY_DECRYPT_FAILED:
      '解密失败（校验和不符或密钥不匹配），已安全终止且未写出任何内容。',
    SENSITIVE_RECOVERY_WRITE_FAILED: '写入内部区失败，已丢弃暂存文件且未留下部分内容。',
  });

export const sensitiveRecoveryCodeSchema = z.enum(SENSITIVE_RECOVERY_CODES);
export const sensitiveRecoveryStepSchema = z.enum(SENSITIVE_RECOVERY_STEPS);

export type SensitiveRecoveryTarget = { ok: true; section: typeof SENSITIVE_RECOVERY_SECTION }
  | { ok: false; code: SensitiveRecoveryCode };

// Mirrors `recovery.classify_target`, which delegates to the vault's classifier.
// The order is part of the contract and is the same order the vault keeps: the
// publish area is refused *before* the section is looked for, so a path that is
// wrong in both ways reports the one that would have leaked.  The file name is
// checked last and is not decoration - one name in one place is what keeps "where
// did the plaintext go" a question about the design rather than about history.
export function classifyRecoveryTarget(path: string, publishRoot = SENSITIVE_PUBLISH_ROOT_NAME,
  section = SENSITIVE_RECOVERY_SECTION, fileName = SENSITIVE_RECOVERED_NAME): SensitiveRecoveryTarget {
  const parts = String(path).split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..'))
    return { ok: false, code: 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN' };
  if (parts.some((part) => part.toLowerCase() === publishRoot.toLowerCase()))
    return { ok: false, code: 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN' };
  const at = parts.indexOf(section);
  if (at < 0 || at === parts.length - 1) return { ok: false, code: 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN' };
  if (parts[parts.length - 1] !== fileName) return { ok: false, code: 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN' };
  return { ok: true, section: SENSITIVE_RECOVERY_SECTION };
}

export type SensitiveAuditTarget = { ok: true; section: typeof SENSITIVE_AUDIT_SECTION }
  | { ok: false; code: SensitiveAuditCode };

// Mirrors `audit.classify_target`, which delegates the ordering to the vault's
// classifier and checks the file name itself - the vault knows the recovery file's
// name and not this one.  Kept here for the same reason the recovery twin exists:
// the destination question has to be answerable without a round trip, and an
// answer table over paths is a measurement only if both sides can be asked.
//
// The publish area is refused first, and it is refused under this layer's own
// code rather than the vault's: `SENSITIVE_AUDIT_TARGET_FORBIDDEN` is what a
// caller of this layer sees, which is why the Python side raises it here instead
// of letting the vault's code travel.
export function classifyAuditTarget(path: string, publishRoot = SENSITIVE_PUBLISH_ROOT_NAME,
  section = SENSITIVE_AUDIT_SECTION, fileName = SENSITIVE_AUDIT_NAME): SensitiveAuditTarget {
  const parts = String(path).split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..'))
    return { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' };
  if (parts.some((part) => part.toLowerCase() === publishRoot.toLowerCase()))
    return { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' };
  const at = parts.indexOf(section);
  if (at < 0 || at === parts.length - 1) return { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' };
  if (parts[parts.length - 1] !== fileName) return { ok: false, code: 'SENSITIVE_AUDIT_TARGET_FORBIDDEN' };
  return { ok: true, section: SENSITIVE_AUDIT_SECTION };
}

export const sensitiveRecoveryContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  recoveryVersion: z.literal(SENSITIVE_RECOVERY_VERSION),
  warningVersion: z.literal(SENSITIVE_RECOVERY_WARNING_VERSION),
  grantVersion: z.literal(SENSITIVE_RECOVERY_GRANT_VERSION),
  receiptVersion: z.literal(SENSITIVE_RECOVERY_RECEIPT_VERSION),
  recoverySection: z.literal(SENSITIVE_RECOVERY_SECTION),
  recoveredName: z.literal(SENSITIVE_RECOVERED_NAME),
  stagingSuffix: z.literal(SENSITIVE_RECOVERY_STAGING_SUFFIX),
  checkpoints: z.array(z.enum(SENSITIVE_RECOVERY_CHECKPOINTS)).min(1),
  steps: z.array(sensitiveRecoveryStepSchema).min(1),
  warningFacts: z.array(z.enum(SENSITIVE_RECOVERY_WARNING_FACTS)).min(1),
  warningTemplates: z.record(z.enum(SENSITIVE_RECOVERY_WARNING_FACTS), z.string().min(1)),
  categories: z.array(sensitiveCategoryIdSchema).min(1),
  codes: z.array(sensitiveRecoveryCodeSchema).min(1),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: z.array(sensitiveVaultCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.codes, SENSITIVE_RECOVERY_CODES)) invalid('The pin omits a recovery code');
    if (!same(contract.steps, SENSITIVE_RECOVERY_STEPS)) invalid('The pin omits a step');
    if (!same(contract.warningFacts, SENSITIVE_RECOVERY_WARNING_FACTS))
      invalid('The pin omits a warning fact');
    // A fact with no sentence is a fact the lawyer is never told, and a sentence
    // for no fact is text nobody asked for.  Both directions are refused here
    // because the engine asserts the same equality at import.
    if (!same(Object.keys(contract.warningTemplates), SENSITIVE_RECOVERY_WARNING_FACTS))
      invalid('The warning does not say exactly the facts it declares');
    // recoverySection is already constrained to the internal destination by
    // z.literal above; other destinations are rejected before this refinement.
    // The two leak-adjacent steps have to be present by name: a pin that dropped
    // `internal-output` would leave the ordering that makes it meaningful.
    for (const required of ['warning', 'internal-output', 'fail-safe-close'] as const) {
      if (!contract.steps.includes(required)) invalid(`The flow no longer declares ${required}`);
    }
    if (SENSITIVE_RECOVERY_CODES.some((code) => sensitiveRecoveryMessages[code].length === 0))
      invalid('A recovery code has no sentence');
    if (!same(contract.categories, sensitiveCategoryCatalog.categories.map((entry) => entry.id)))
      invalid('The pin does not cover every category');
    if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid('The pin omits a vault code');
  });
export type SensitiveRecoveryContract = z.infer<typeof sensitiveRecoveryContractSchema>;

// The warning sentences, mirrored so the interface can render the warning without
// a round trip.  Chinese, and the count placeholder is left in rather than
// substituted: the pin holds the templates because the numbers are data that
// arrive from the envelope, and a pin holding one particular rendering would be
// pinning a sample.  `renderRecoveryWarning` below is the shared substitution, so
// the two languages can be compared *after* rendering rather than before.
export const sensitiveRecoveryWarningTemplates = Object.freeze({
  'reveals-real-identities': '本次恢复会把代称还原为真实身份，明文将出现在内部工作区。',
  'identity-count': '将被还原的条目数为 %d 项，涉及 %d 个取值。',
  'stays-internal': `恢复结果只写入内部区「${SENSITIVE_RECOVERY_SECTION}」，不会写入发布区，也不会进入 Agent 可读目录。`,
  'is-recorded': '本次恢复与确认人将被记入审计。',
  'no-sharing': '恢复结果不得对外提供；确需交付，请另行重新发布。',
});

// Mirrors `recovery.warning_lines`.  Present so the renderer's text can be
// compared with the engine's character by character: if the two substituted
// differently, the digest the lawyer acknowledged would describe text they were
// never shown, which is the failure the warning digest exists to prevent.
export function renderRecoveryWarning(recordCount: number, valueCount: number):
Readonly<Record<typeof SENSITIVE_RECOVERY_WARNING_FACTS[number], string>> {
  const rendered = {} as Record<string, string>;
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS) {
    const template = sensitiveRecoveryWarningTemplates[fact];
    rendered[fact] = template.includes('%d')
      ? template.replace('%d', String(recordCount)).replace('%d', String(valueCount))
      : template;
  }
  return rendered as Readonly<Record<typeof SENSITIVE_RECOVERY_WARNING_FACTS[number], string>>;
}

// Mirrors `recovery.contract()`; `contracts/sensitive/recovery-flow-v1.json` is
// the pin that fails a test if the Python engine and this document move apart.
export const sensitiveRecoveryContract: SensitiveRecoveryContract = {
  schemaVersion: 1, recoveryVersion: SENSITIVE_RECOVERY_VERSION,
  warningVersion: SENSITIVE_RECOVERY_WARNING_VERSION,
  grantVersion: SENSITIVE_RECOVERY_GRANT_VERSION,
  receiptVersion: SENSITIVE_RECOVERY_RECEIPT_VERSION,
  recoverySection: SENSITIVE_RECOVERY_SECTION, recoveredName: SENSITIVE_RECOVERED_NAME,
  stagingSuffix: SENSITIVE_RECOVERY_STAGING_SUFFIX,
  checkpoints: [...SENSITIVE_RECOVERY_CHECKPOINTS], steps: [...SENSITIVE_RECOVERY_STEPS],
  warningFacts: [...SENSITIVE_RECOVERY_WARNING_FACTS],
  warningTemplates: { ...sensitiveRecoveryWarningTemplates },
  categories: sensitiveCategoryCatalog.categories.map((entry) => entry.id),
  codes: [...SENSITIVE_RECOVERY_CODES], vaultVersion: SENSITIVE_VAULT_VERSION,
  vaultCodes: Object.keys(sensitiveVaultMessages) as SensitiveVaultCode[],
};

// T08.3 - the privacy audit log (`sensitive-audit-v1`).
//
// F09's third sentence is that the version relation stays auditable, and this is
// the layer that outlives the session.  It is the only layer in this file that
// writes a *durable record*, and a record is the one thing a later fix cannot
// take back - a log line carrying a client's name is a disclosure that happened,
// not a bug to be repaired.  So the contract is mostly a list of what may not
// appear, and the three clauses of the task are the three `steps` below:
//
//   identifiers-only   - an entry is a closed set of typed fields.  An unknown
//                        key is a refused build, not an extra key downstream
//                        readers have to remember to ignore; and the three
//                        fields that carry caller text are bounded, so none of
//                        them is free text wearing a schema;
//   scrub-before-write - the screen runs on the way in, over the engine's own
//                        secret vocabulary and over what is structurally a
//                        protected datum, and it reports kinds and positions
//                        rather than the values it removed;
//   append-internally  - one entry is one line, the destination is judged by the
//                        vault's classifier before anything is opened, and the
//                        log lands in the internal area and never in the publish
//                        area.
//
// The outcomes are four rather than two on purpose: `refused` and `failed` are
// different answers to the question a reader is asking - whether the product
// declined to act or tried and did not manage it - and `abstained` is its own
// fact again, the one this engine reports when it will not guess.
export const SENSITIVE_AUDIT_VERSION = 'sensitive-audit-v1';
export const SENSITIVE_AUDIT_ENTRY_VERSION = 'audit-entry-v1';
export const SENSITIVE_AUDIT_SECTION = '04_审计与恢复';
export const SENSITIVE_AUDIT_NAME = 'audit-log.jsonl';
export const SENSITIVE_AUDIT_REDACTION = '[已屏蔽]';
export const SENSITIVE_AUDIT_STEPS = ['identifiers-only', 'scrub-before-write',
  'append-internally'] as const;
export const SENSITIVE_AUDIT_FIELD_KINDS = ['identifier', 'action', 'outcome'] as const;
export const SENSITIVE_AUDIT_FIELD_RULES = ['no-document-text', 'no-key-material',
  'no-restored-value', 'no-absolute-path', 'closed-set'] as const;

export type SensitiveAuditStep = typeof SENSITIVE_AUDIT_STEPS[number];

// The closed field list, with the kind of each field.  Written as pairs rather
// than as two lists so that a field cannot be added to one without the other,
// which is the drift the engine's import-time assertion also refuses.
export const SENSITIVE_AUDIT_FIELDS = [
  { name: 'entryVersion', kind: 'outcome' }, { name: 'caseId', kind: 'identifier' },
  { name: 'actor', kind: 'identifier' }, { name: 'action', kind: 'action' },
  { name: 'outcome', kind: 'outcome' }, { name: 'occurredAt', kind: 'outcome' },
  { name: 'correlationId', kind: 'identifier' }, { name: 'objectId', kind: 'identifier' },
  { name: 'categoryId', kind: 'identifier' }, { name: 'recordCount', kind: 'outcome' },
  { name: 'redactedCount', kind: 'outcome' }, { name: 'redactionLabels', kind: 'outcome' },
] as const satisfies readonly { name: string; kind: typeof SENSITIVE_AUDIT_FIELD_KINDS[number] }[];

export const SENSITIVE_AUDIT_ACTIONS = ['case-opened', 'documents-imported', 'text-scanned',
  'entities-resolved', 'mapping-sealed', 'review-decided', 'release-planned',
  'release-published', 'mapping-verified', 'mapping-recovered'] as const;
export const SENSITIVE_AUDIT_OUTCOMES = ['succeeded', 'refused', 'failed',
  'abstained'] as const;
// The three fields that carry caller text are the three the screen touches.  The
// engine derives the same set from its `_scrubbable`; declaring it here as well
// means a renderer can show which fields are bounded without a round trip, and
// the cross-language check compares the two rather than trusting either.
export const SENSITIVE_AUDIT_SCRUBBED_FIELDS = ['actor', 'objectId',
  'correlationId'] as const;
export const SENSITIVE_AUDIT_POLICY_FIELDS = ['mode', 'reduction', 'internalOnly'] as const;
// The structural shapes the screen removes.  Deliberately shape patterns rather
// than the scanner's validated rules: a mistyped resident ID is still a resident
// ID on a page a lawyer will read, so a log line has to be cleaned even when the
// number would fail a check digit.  Over-eagerness costs a replaced substring.
export const SENSITIVE_AUDIT_STRUCTURAL_LABELS = ['id-card', 'bank-card', 'mobile',
  'telephone', 'e-mail', 'case-number', 'unified-code'] as const;

export const SENSITIVE_AUDIT_CODES = [
  'SENSITIVE_AUDIT_INPUT_INVALID', 'SENSITIVE_AUDIT_FIELD_UNKNOWN',
  'SENSITIVE_AUDIT_ACTION_UNKNOWN', 'SENSITIVE_AUDIT_OUTCOME_UNKNOWN',
  'SENSITIVE_AUDIT_ACTOR_INVALID', 'SENSITIVE_AUDIT_OBJECT_ID_INVALID',
  'SENSITIVE_AUDIT_CORRELATION_INVALID', 'SENSITIVE_AUDIT_TIME_INVALID',
  'SENSITIVE_AUDIT_COUNT_INVALID', 'SENSITIVE_AUDIT_TARGET_FORBIDDEN',
  'SENSITIVE_AUDIT_WRITE_FAILED',
] as const;
export type SensitiveAuditCode = typeof SENSITIVE_AUDIT_CODES[number];

export const sensitiveAuditMessages: Readonly<Record<SensitiveAuditCode, string>> =
  Object.freeze({
    SENSITIVE_AUDIT_INPUT_INVALID: '审计条目无效（案件编号或类别不在允许范围），未记录。',
    SENSITIVE_AUDIT_FIELD_UNKNOWN: '审计条目带有本层不认识的字段，拒绝记录。',
    SENSITIVE_AUDIT_ACTION_UNKNOWN: '动作不在允许列表内，拒绝记录。',
    SENSITIVE_AUDIT_OUTCOME_UNKNOWN: '结果不在允许列表内，拒绝记录。',
    SENSITIVE_AUDIT_ACTOR_INVALID: '操作人标识为空、含换行或超出长度上限，拒绝记录。',
    SENSITIVE_AUDIT_OBJECT_ID_INVALID: '对象标识为空、含换行或超出长度上限，拒绝记录。',
    SENSITIVE_AUDIT_CORRELATION_INVALID: '关联编号含不允许的字符或超出长度上限，拒绝记录。',
    SENSITIVE_AUDIT_TIME_INVALID: '发生时间不是约定格式（UTC ISO-8601），拒绝记录。',
    SENSITIVE_AUDIT_COUNT_INVALID: '计数不是非负整数或超出上限，拒绝记录。',
    SENSITIVE_AUDIT_TARGET_FORBIDDEN: '审计日志只能写入内部区「审计与恢复」，且文件名必须固定。',
    SENSITIVE_AUDIT_WRITE_FAILED: '写入审计日志失败，未留下半行内容。',
  });

export const sensitiveAuditCodeSchema = z.enum(SENSITIVE_AUDIT_CODES);
export const sensitiveAuditActionSchema = z.enum(SENSITIVE_AUDIT_ACTIONS);
export const sensitiveAuditOutcomeSchema = z.enum(SENSITIVE_AUDIT_OUTCOMES);
export const sensitiveAuditFieldKindSchema = z.enum(SENSITIVE_AUDIT_FIELD_KINDS);

// The shape patterns, mirrored from `audit.STRUCTURAL_PATTERNS`.  The two
// languages must agree on what "recognisably a protected datum" means, because
// the same rule decides whether a line a renderer shows has been cleaned - and a
// renderer that disagreed with the engine would either show a value the engine
// removed or hide one it kept.
const AUDIT_STRUCTURAL_PATTERNS: readonly [string, RegExp][] = [
  ['id-card', /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g],
  ['bank-card', /(?<!\d)\d{16,19}(?!\d)/g],
  ['mobile', /(?<!\d)1[3-9]\d{9}(?!\d)/g],
  ['telephone', /(?<!\d)0\d{2,3}[-\s]?\d{7,8}(?!\d)/g],
  ['e-mail', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['case-number', /[（(]\d{4}[）)][^\s，。；、）)]{0,20}?\d+\s*号/g],
  ['unified-code', /(?<![0-9A-Z])[0-9A-HJ-NPQRTUWXY]{18}(?![0-9A-Z])/g],
];
// The catch-all for an unbroken run of 40+ characters.  Last, because running it
// first would eat a bank card before the structural pass could say what it had
// been - the label a reader needs is not "opaque token" but "bank card".
const AUDIT_OPAQUE_PATTERN = /[A-Za-z0-9+/=_-]{40,}/g;

export type SensitiveAuditRedaction = { text: string; labels: readonly string[];
  count: number };

// Mirrors `audit.scrub` for the two passes a renderer can run without the engine's
// secret vocabulary.  The vault's redactor is not reproduced here: the master key
// never reaches the renderer, so it could not be - which is why the engine's own
// screen is the authority and this function exists only so the *structural*
// half can be compared across languages and shown to a user before a round trip.
export function scrubAuditText(text: string): SensitiveAuditRedaction {
  if (typeof text !== 'string') return { text: '', labels: [], count: 0 };
  const spans: { start: number; end: number; label: string }[] = [];
  for (const [label, pattern] of [...AUDIT_STRUCTURAL_PATTERNS, ['opaque-token', AUDIT_OPAQUE_PATTERN] as const]) {
    const scan = new RegExp(pattern.source, pattern.flags);
    for (const match of text.matchAll(scan))
      spans.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length, label });
  }
  if (spans.length === 0) return { text, labels: [], count: 0 };
  const merged: { start: number; end: number; label: string }[] = [];
  for (const span of spans.sort((left, right) => left.start - right.start || right.end - left.end)) {
    const last = merged[merged.length - 1];
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      last.label = `${last.label}|${span.label}`;
    } else merged.push({ ...span });
  }
  const labels = new Set<string>();
  let out = '', cursor = 0;
  for (const span of merged) {
    out += text.slice(cursor, span.start) + SENSITIVE_AUDIT_REDACTION;
    cursor = span.end;
    for (const label of span.label.split('|')) labels.add(label);
  }
  out += text.slice(cursor);
  return { text: out, labels: [...labels].sort(), count: merged.length };
}

export const sensitiveAuditContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  auditVersion: z.literal(SENSITIVE_AUDIT_VERSION),
  entryVersion: z.literal(SENSITIVE_AUDIT_ENTRY_VERSION),
  auditSection: z.literal(SENSITIVE_AUDIT_SECTION),
  auditName: z.literal(SENSITIVE_AUDIT_NAME),
  appendTempSuffix: z.literal('.writing'),
  steps: z.array(z.enum(SENSITIVE_AUDIT_STEPS)).min(1),
  fieldRules: z.array(z.enum(SENSITIVE_AUDIT_FIELD_RULES)).min(1),
  fields: z.array(z.strictObject({ name: z.string().min(1),
    kind: sensitiveAuditFieldKindSchema })).min(1),
  // The fields the screen covers, declared here as well so a reader can check
  // "which fields may carry text" against the pin without a round trip.  Without
  // this key in the schema the pin could drop it entirely and still validate,
  // which would leave the second clause with nothing in the pin to point at.
  scrubbedFields: z.array(z.enum(SENSITIVE_AUDIT_SCRUBBED_FIELDS)).min(1),
  policyFields: z.array(z.enum(SENSITIVE_AUDIT_POLICY_FIELDS)).min(1),
  actions: z.array(sensitiveAuditActionSchema).min(1),
  outcomes: z.array(sensitiveAuditOutcomeSchema).min(1),
  secretLabels: z.array(z.enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  redaction: z.literal(SENSITIVE_AUDIT_REDACTION),
  limits: z.strictObject({ actorChars: z.number().int().positive(),
    objectChars: z.number().int().positive(),
    correlationChars: z.number().int().positive(),
    redactionLabels: z.number().int().positive(),
    recordCount: z.number().int().positive() }),
  structuralLabels: z.array(z.enum(SENSITIVE_AUDIT_STRUCTURAL_LABELS)).min(1),
  codes: z.array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: z.array(sensitiveVaultCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.codes, SENSITIVE_AUDIT_CODES)) invalid('The pin omits an audit code');
    if (!same(contract.actions, SENSITIVE_AUDIT_ACTIONS)) invalid('The pin omits an action');
    if (!same(contract.outcomes, SENSITIVE_AUDIT_OUTCOMES)) invalid('The pin omits an outcome');
    if (!same(contract.steps, SENSITIVE_AUDIT_STEPS)) invalid('The pin omits a step');
    if (!same(contract.structuralLabels, SENSITIVE_AUDIT_STRUCTURAL_LABELS))
      invalid('The pin omits a structural pattern');
    // The field table is the first clause, and the way it stops being a claim
    // about a paragraph is by being compared with the language's own list.  A pin
    // that quietly dropped `objectId` would leave "identifiers only" describing a
    // smaller set of identifiers than the engine writes.
    if (!same(contract.fields.map((field) => field.name),
      SENSITIVE_AUDIT_FIELDS.map((field) => field.name)))
      invalid('The pin omits an audit field');
    if (new Set(contract.fields.map((field) => field.kind)).size
      !== SENSITIVE_AUDIT_FIELD_KINDS.length)
      invalid('A field kind is unrepresented in the pin');
    // The five field rules are what "only identifiers, actions and outcomes"
    // means once it is written down, and the three scrubbed fields are the
    // second clause's scope.  Both were declared in the schema's shape and
    // neither was compared with the language's own list, so a pin could lose
    // `no-document-text` or `actor` and still validate - a shape that is
    // checked for its type but never for its contents is a shape that only
    // looks pinned.
    if (!same(contract.fieldRules, SENSITIVE_AUDIT_FIELD_RULES))
      invalid('The pin omits a field rule');
    if (!same(contract.scrubbedFields, SENSITIVE_AUDIT_SCRUBBED_FIELDS))
      invalid('The pin omits a scrubbed field');
    if (!same(contract.policyFields, SENSITIVE_AUDIT_POLICY_FIELDS))
      invalid('The pin omits a policy field');
    // The three clauses have to be present by name: a pin that dropped
    // `scrub-before-write` would still validate as a shorter list, and the clause
    // this layer exists for is exactly the one a shorter list would lose.
    for (const required of ['identifiers-only', 'scrub-before-write'] as const)
      if (!contract.steps.includes(required)) invalid(`The log no longer declares ${required}`);
    // The one thing that must never be true of the destination, and the same
    // refusal the vault's classifier makes first.
    if ((contract.auditSection as string) === SENSITIVE_PUBLISH_ROOT_NAME)
      invalid('The audit section is the publish area');
    if (SENSITIVE_AUDIT_CODES.some((code) => sensitiveAuditMessages[code].length === 0))
      invalid('An audit code has no sentence');
    if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid('The pin omits a secret label');
    if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid('The pin omits a vault code');
  });
export type SensitiveAuditContract = z.infer<typeof sensitiveAuditContractSchema>;

// Mirrors `audit.contract()`; `contracts/sensitive/audit-log-v1.json` is the pin
// that fails a test the moment either side moves alone.
export const sensitiveAuditContract: SensitiveAuditContract = {
  schemaVersion: 1, auditVersion: SENSITIVE_AUDIT_VERSION,
  entryVersion: SENSITIVE_AUDIT_ENTRY_VERSION,
  auditSection: SENSITIVE_AUDIT_SECTION, auditName: SENSITIVE_AUDIT_NAME,
  appendTempSuffix: '.writing',
  steps: [...SENSITIVE_AUDIT_STEPS], fieldRules: [...SENSITIVE_AUDIT_FIELD_RULES],
  fields: SENSITIVE_AUDIT_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  scrubbedFields: [...SENSITIVE_AUDIT_SCRUBBED_FIELDS],
  policyFields: [...SENSITIVE_AUDIT_POLICY_FIELDS],
  actions: [...SENSITIVE_AUDIT_ACTIONS], outcomes: [...SENSITIVE_AUDIT_OUTCOMES],
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS],
  redaction: SENSITIVE_AUDIT_REDACTION,
  limits: { actorChars: 64, objectChars: 128, correlationChars: 64,
    redactionLabels: 8, recordCount: 100_000 },
  structuralLabels: [...SENSITIVE_AUDIT_STRUCTURAL_LABELS],
  codes: [...SENSITIVE_AUDIT_CODES], vaultVersion: SENSITIVE_VAULT_VERSION,
  vaultCodes: Object.keys(sensitiveVaultMessages) as SensitiveVaultCode[],
};

// ---------------------------------------------------------------------------
// T08.4 - the lawyer's signature over a published version
// ---------------------------------------------------------------------------
//
// T08.3 records the *acts*; this records the **claim**: not "the release was
// published" but "*this reviewer* approved *this version*, under *these rules*,
// against *this safety report*, over *these bytes*".  The four things are four
// kinds of thing, which is why the field table below is grouped by kind and why
// each of the four clauses is paired with the kind that answers for it - a flat
// list of thirteen names could not answer "where is the safety report answered".
//
// Three of the four are claims about other documents and the engine re-derives
// each instead of copying it: the rule version is read out of the catalogue, the
// safety report is refused in three distinguishable states (absent /
// contradicting the manifest / self-consistent and saying no), and the material
// root is recomputed from the bytes on disk rather than taken from the manifest
// it is checking.  A fifth refusal exists for the fourth clause: a release is
// signed **once**, so a second record for a version that already has one is not
// another signature but an amendment.
//
// The reviewer is where this layer diverges from T08.3 on purpose, and the
// screen policy table is where that divergence is written down.  There the screen
// rewrites and the cleaned value is recorded, because an audit line narrates and
// a scrubbed narration is still true.  A signature asserts *who*, so the screen is
// a gate for the reviewer: a value it touches is refused rather than laundered,
// and the reviewer is an identifier rather than a name (`张三` fails the shape and
// is refused, which is the point; `13800138000` passes the shape and is caught by
// the screen).
export const SENSITIVE_SIGN_VERSION = 'sensitive-signature-v1';
export const SENSITIVE_SIGN_RECORD_VERSION = 'release-signature-v1';
export const SENSITIVE_SIGN_SECTION = '04_审计与恢复';
export const SENSITIVE_SIGN_NAME = 'release-signatures.jsonl';
export const SENSITIVE_SIGN_MANIFEST_NAME = 'manifest.json';
export const SENSITIVE_SIGN_TEMP_SUFFIX = '.writing';
export const SENSITIVE_SIGN_STEPS = ['reviewer-recorded', 'rules-version-recorded',
  'report-attested', 'materials-rehashed'] as const;
export const SENSITIVE_SIGN_FIELD_KINDS = ['release', 'signer', 'rules', 'report',
  'materials', 'identifier', 'outcome'] as const;
export const SENSITIVE_SIGN_FIELD_RULES = ['no-document-text', 'no-key-material',
  'no-restored-value', 'no-absolute-path', 'closed-set'] as const;
export const SENSITIVE_SIGN_SCREEN_POLICIES = ['refuse', 'rewrite'] as const;
// The two shapes, as source text rather than as `RegExp` objects, so the pin and
// the engine's own `re.compile(...).pattern` are the same string.  Both fields have
// the *same* alphabet, which is deliberate and is the reason the policy table is
// the interesting part of this layer: the reviewer and the correlation handle are
// shape-identical, and the only thing that separates them is what happens when the
// screen finds something.
export const SENSITIVE_SIGN_REVIEWER_PATTERN = '^[A-Za-z0-9._-]{1,64}$';
export const SENSITIVE_SIGN_CORRELATION_PATTERN = '^[A-Za-z0-9._-]{1,64}$';

export type SensitiveSignStep = typeof SENSITIVE_SIGN_STEPS[number];
export type SensitiveSignFieldKind = typeof SENSITIVE_SIGN_FIELD_KINDS[number];
export type SensitiveSignScreenPolicy = typeof SENSITIVE_SIGN_SCREEN_POLICIES[number];

// The closed field list, with the kind of each field.  Written as pairs rather
// than as two lists so that a field cannot be added to one without the other,
// which is the drift the engine's import-time assertion also refuses.
export const SENSITIVE_SIGN_FIELDS = [
  { name: 'recordVersion', kind: 'outcome' }, { name: 'releaseId', kind: 'release' },
  { name: 'manifestDigest', kind: 'release' }, { name: 'reviewer', kind: 'signer' },
  { name: 'ruleSetVersion', kind: 'rules' }, { name: 'policyVersion', kind: 'rules' },
  { name: 'reportDigest', kind: 'report' }, { name: 'reportDocumentCount', kind: 'report' },
  { name: 'reportRefusedCount', kind: 'report' },
  { name: 'materialCount', kind: 'materials' }, { name: 'materialRoot', kind: 'materials' },
  { name: 'signedAt', kind: 'outcome' }, { name: 'correlationId', kind: 'identifier' },
] as const satisfies readonly { name: string; kind: SensitiveSignFieldKind }[];

// The four clauses of the task, in the order the task states them, paired with
// the kind of field that answers for each.  This is the one table that makes
// "all four were recorded" checkable, and it travels in the pin because a reader
// has to be able to check it without a round trip through the implementation.
export const SENSITIVE_SIGN_STEP_KINDS = [
  { step: 'reviewer-recorded', kind: 'signer' },
  { step: 'rules-version-recorded', kind: 'rules' },
  { step: 'report-attested', kind: 'report' },
  { step: 'materials-rehashed', kind: 'materials' },
] as const satisfies readonly { step: SensitiveSignStep; kind: SensitiveSignFieldKind }[];

// The two fields the screen touches, and what happens when it finds something.
// Splitting the two policies is what keeps "the screen ran" from being the whole
// story: the same screen, applied to the same input, launders one field and
// refuses the other, and only the second behaviour can support a claim about who.
export const SENSITIVE_SIGN_SCRUBBED_FIELDS = ['reviewer', 'correlationId'] as const;
export const SENSITIVE_SIGN_SCREEN_POLICY = [
  { field: 'reviewer', policy: 'refuse' },
  { field: 'correlationId', policy: 'rewrite' },
] as const satisfies readonly { field: typeof SENSITIVE_SIGN_SCRUBBED_FIELDS[number];
  policy: SensitiveSignScreenPolicy }[];

// The vocabularies of the documents this layer reads.  Pinned rather than assumed
// so that a manifest or a report which grew a key this layer would ignore is a
// refusal rather than a silently narrower reading - the failure mode being a
// signature that looks complete because the part it did not read was invisible.
export const SENSITIVE_SIGN_MANIFEST_KEYS = ['schemaVersion', 'releaseVersion', 'releaseId',
  'entries', 'counts', 'contentDigest', 'provenance'] as const;
export const SENSITIVE_SIGN_PROVENANCE_KEYS = ['sourcePlanDigest', 'indexDigest',
  'reportDigest'] as const;
export const SENSITIVE_SIGN_MATERIAL_KEYS = ['path', 'byteSize', 'digest'] as const;
export const SENSITIVE_SIGN_REPORT_KEYS = ['schemaVersion', 'publishVersion', 'releaseId',
  'documents', 'findings', 'byKind', 'byFamily', 'stats', 'reportDigest'] as const;
export const SENSITIVE_SIGN_REPORT_STATS_KEYS = ['documentCount', 'converged',
  'refusedReferenceCount'] as const;

export const SENSITIVE_SIGN_CODES = [
  'SENSITIVE_SIGN_INPUT_INVALID', 'SENSITIVE_SIGN_FIELD_UNKNOWN',
  'SENSITIVE_SIGN_REVIEWER_INVALID', 'SENSITIVE_SIGN_CORRELATION_INVALID',
  'SENSITIVE_SIGN_TIME_INVALID', 'SENSITIVE_SIGN_MANIFEST_INVALID',
  'SENSITIVE_SIGN_REPORT_ABSENT', 'SENSITIVE_SIGN_REPORT_DRIFT',
  'SENSITIVE_SIGN_REPORT_BLOCKED', 'SENSITIVE_SIGN_MATERIAL_MISSING',
  'SENSITIVE_SIGN_MATERIAL_MISMATCH', 'SENSITIVE_SIGN_ALREADY_SIGNED',
  'SENSITIVE_SIGN_LEDGER_INVALID', 'SENSITIVE_SIGN_LEDGER_TRUNCATED', 'SENSITIVE_SIGN_TARGET_FORBIDDEN',
  'SENSITIVE_SIGN_WRITE_FAILED',
] as const;
export type SensitiveSignCode = typeof SENSITIVE_SIGN_CODES[number];

export const sensitiveSignMessages: Readonly<Record<SensitiveSignCode, string>> =
  Object.freeze({
    SENSITIVE_SIGN_INPUT_INVALID: '签署请求无效，未记录。',
    SENSITIVE_SIGN_FIELD_UNKNOWN: '签署记录带有本层不认识的字段，拒绝记录。',
    SENSITIVE_SIGN_REVIEWER_INVALID: '复核人必须是标识（不是姓名），且不得包含被屏蔽的内容或超出长度上限；拒绝记录。',
    SENSITIVE_SIGN_CORRELATION_INVALID: '关联编号含不允许的字符或超出长度上限，拒绝记录。',
    SENSITIVE_SIGN_TIME_INVALID: '签署时间不是约定格式（UTC ISO-8601），拒绝记录。',
    SENSITIVE_SIGN_MANIFEST_INVALID: '版本清单的形状不是本层认识的那一份，拒绝签署。',
    SENSITIVE_SIGN_REPORT_ABSENT: '没有安全报告，无法签署。',
    SENSITIVE_SIGN_REPORT_DRIFT: '安全报告与清单互相矛盾（报告自身摘要、所属版本或清单绑定不一致），拒绝签署。',
    SENSITIVE_SIGN_REPORT_BLOCKED: '安全报告本身自洽，但列出了阻断项（未收敛或存在被拒引用），拒绝签署。',
    SENSITIVE_SIGN_MATERIAL_MISSING: '清单声明的材料在版本目录里找不到，或路径不落在版本目录内，拒绝签署。',
    SENSITIVE_SIGN_MATERIAL_MISMATCH: '材料的字节数或摘要与清单声明不一致，拒绝签署。',
    SENSITIVE_SIGN_ALREADY_SIGNED: '该发布版本已经有一份签署记录，本层不接受第二次签署。',
    SENSITIVE_SIGN_LEDGER_INVALID: '签署台账存在但读不出来，无法证明该版本尚未签署，拒绝写入。',
    SENSITIVE_SIGN_LEDGER_TRUNCATED: '签署台账最后一行不完整，已保留原始内容并暂停签署；请先核验台账，不会自动截断。',
    SENSITIVE_SIGN_TARGET_FORBIDDEN: '签署台账只能写入内部区「审计与恢复」，且文件名必须固定。',
    SENSITIVE_SIGN_WRITE_FAILED: '写入签署台账失败，请核验台账状态；不会自动重试或删改已有内容。',
  });

export const sensitiveSignCodeSchema = z.enum(SENSITIVE_SIGN_CODES);
export const sensitiveSignStepSchema = z.enum(SENSITIVE_SIGN_STEPS);
export const sensitiveSignFieldKindSchema = z.enum(SENSITIVE_SIGN_FIELD_KINDS);
export const sensitiveSignScreenPolicySchema = z.enum(SENSITIVE_SIGN_SCREEN_POLICIES);

export type SensitiveSignTarget = { ok: true; section: typeof SENSITIVE_SIGN_SECTION }
  | { ok: false; code: SensitiveSignCode };

// Mirrors `signature.classify_target`, which delegates the *ordering* to the
// vault's classifier - the publish area is refused before the section is looked
// for - and checks the file name itself.  Both halves are reproduced here because
// the destination question has to be answerable without a round trip, and an
// answer table over paths is a measurement only if both sides can be asked.  Both
// of the vault's refusals map onto this layer's single code: a caller of this
// layer has one question, and two answers to it would be two places to drift.
export function classifySignatureTarget(path: string,
  publishRoot = SENSITIVE_PUBLISH_ROOT_NAME, section = SENSITIVE_SIGN_SECTION,
  fileName = SENSITIVE_SIGN_NAME): SensitiveSignTarget {
  const parts = String(path).split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..'))
    return { ok: false, code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' };
  if (parts.some((part) => part.toLowerCase() === publishRoot.toLowerCase()))
    return { ok: false, code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' };
  const at = parts.indexOf(section);
  if (at < 0 || at === parts.length - 1)
    return { ok: false, code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' };
  if (parts[parts.length - 1] !== fileName)
    return { ok: false, code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' };
  return { ok: true, section: SENSITIVE_SIGN_SECTION };
}

export type SensitiveSignReviewer = { ok: true; reviewer: string }
  | { ok: false; code: SensitiveSignCode };

// Mirrors `signature.classify_reviewer`.  Exposed because whether a candidate
// reviewer is acceptable is a judgement a form has to make as the lawyer types,
// and a twin that disagreed with the engine would ship a field that accepts what
// the engine refuses.  Shape first, then the screen, in that order and for the
// same reasons as the engine: the shape is what makes this an identifier rather
// than a name, and the screen is what catches an identifier-shaped telephone
// number.  The screen here is `scrubAuditText`, whose structural half is already
// the vault-free half the renderer can run - the secret vocabulary never reaches
// the renderer, which is why the engine's own screen remains the authority.
export function classifySignatureReviewer(value: string): SensitiveSignReviewer {
  if (typeof value !== 'string'
    || !new RegExp(SENSITIVE_SIGN_REVIEWER_PATTERN).test(value))
    return { ok: false, code: 'SENSITIVE_SIGN_REVIEWER_INVALID' };
  return scrubAuditText(value).count > 0
    ? { ok: false, code: 'SENSITIVE_SIGN_REVIEWER_INVALID' }
    : { ok: true, reviewer: value };
}

export const sensitiveSignatureContractSchema = z.strictObject({ schemaVersion: z.literal(1),
  signVersion: z.literal(SENSITIVE_SIGN_VERSION),
  recordVersion: z.literal(SENSITIVE_SIGN_RECORD_VERSION),
  signatureSection: z.literal(SENSITIVE_SIGN_SECTION),
  signatureName: z.literal(SENSITIVE_SIGN_NAME),
  signatureTempSuffix: z.literal(SENSITIVE_SIGN_TEMP_SUFFIX),
  manifestName: z.literal(SENSITIVE_SIGN_MANIFEST_NAME),
  steps: z.array(sensitiveSignStepSchema).min(1),
  stepKinds: z.array(z.strictObject({ step: sensitiveSignStepSchema,
    kind: sensitiveSignFieldKindSchema })).min(1),
  fieldRules: z.array(z.enum(SENSITIVE_SIGN_FIELD_RULES)).min(1),
  fields: z.array(z.strictObject({ name: z.string().min(1),
    kind: sensitiveSignFieldKindSchema })).min(1),
  fieldKinds: z.array(sensitiveSignFieldKindSchema).min(1),
  scrubbedFields: z.array(z.enum(SENSITIVE_SIGN_SCRUBBED_FIELDS)).min(1),
  screenPolicy: z.array(z.strictObject({ field: z.enum(SENSITIVE_SIGN_SCRUBBED_FIELDS),
    policy: sensitiveSignScreenPolicySchema })).min(1),
  // The two shapes travel as their source text, and the schema closes over them
  // for the same reason it closes over the field table: a pin that kept a
  // `reviewer` field but lost the pattern that makes it an identifier would still
  // have the shape of a complete document while accepting a personal name.
  reviewerPattern: z.literal(SENSITIVE_SIGN_REVIEWER_PATTERN),
  correlationPattern: z.literal(SENSITIVE_SIGN_CORRELATION_PATTERN),
  manifestKeys: z.array(z.enum(SENSITIVE_SIGN_MANIFEST_KEYS)).min(1),
  provenanceKeys: z.array(z.enum(SENSITIVE_SIGN_PROVENANCE_KEYS)).min(1),
  materialKeys: z.array(z.enum(SENSITIVE_SIGN_MATERIAL_KEYS)).min(1),
  reportKeys: z.array(z.enum(SENSITIVE_SIGN_REPORT_KEYS)).min(1),
  reportStatsKeys: z.array(z.enum(SENSITIVE_SIGN_REPORT_STATS_KEYS)).min(1),
  limits: z.strictObject({ reviewerChars: z.number().int().positive(),
    correlationChars: z.number().int().positive(),
    materials: z.number().int().positive(),
    materialBytes: z.number().int().positive(),
    digestChars: z.number().int().positive() }),
  redaction: z.literal(SENSITIVE_AUDIT_REDACTION),
  ruleSetVersion: z.literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: z.literal(SENSITIVE_POLICY_VERSION),
  codes: z.array(sensitiveSignCodeSchema).min(1),
  auditCodes: z.array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: z.literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: z.array(sensitiveVaultCodeSchema).min(1) })
  .superRefine((contract, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    const same = (left: readonly string[], right: readonly string[]) =>
      [...left].sort().join() === [...right].sort().join();
    if (!same(contract.codes, SENSITIVE_SIGN_CODES)) invalid('The pin omits a signature code');
    if (!same(contract.steps, SENSITIVE_SIGN_STEPS)) invalid('The pin omits a step');
    if (!same(contract.fieldKinds, SENSITIVE_SIGN_FIELD_KINDS))
      invalid('The pin omits a field kind');
    // The field table is the first clause, and the way it stops being a claim
    // about a paragraph is by being compared with the language's own list.  A pin
    // that quietly dropped `reviewer` would leave "records the reviewer" naming a
    // smaller record than the engine writes.
    if (!same(contract.fields.map((field) => field.name),
      SENSITIVE_SIGN_FIELDS.map((field) => field.name)))
      invalid('The pin omits a signature field');
    if (new Set(contract.fields.map((field) => field.kind)).size
      !== SENSITIVE_SIGN_FIELD_KINDS.length)
      invalid('A field kind is unrepresented in the pin');
    // The clause table is the task itself.  Comparing it clause-by-clause rather
    // than as two lists is what catches a clause whose *kind* was swapped - a
    // report answered by a release field would still be four rows with four
    // distinct kinds, and the contradiction would be invisible.
    if (contract.stepKinds.length !== SENSITIVE_SIGN_STEP_KINDS.length)
      invalid('The pin omits a clause');
    for (const pair of SENSITIVE_SIGN_STEP_KINDS) {
      const carried = contract.stepKinds.find((entry) => entry.step === pair.step);
      if (!carried || carried.kind !== pair.kind)
        invalid(`The pin answers ${pair.step} with the wrong kind of field`);
    }
    // Every clause has to be answered by at least one field of its own kind, so a
    // clause cannot be retired by keeping the pair and deleting its field.
    for (const pair of SENSITIVE_SIGN_STEP_KINDS)
      if (!contract.fields.some((field) => field.kind === pair.kind))
        invalid(`No field answers ${pair.step}`);
    // The four kinds the task names are present, and named rather than counted:
    // a table with four kinds could have four the task never asked for.
    for (const kind of ['signer', 'rules', 'report', 'materials'] as const)
      if (!contract.fieldKinds.includes(kind)) invalid(`The pin omits the ${kind} kind`);
    // The field rules and the screen's scope were declared in the schema's shape
    // and, if not compared here, a pin could keep the shape and lose the content -
    // which is the difference between a shape that is pinned and one that only
    // looks pinned.
    if (!same(contract.fieldRules, SENSITIVE_SIGN_FIELD_RULES))
      invalid('The pin omits a field rule');
    if (!same(contract.scrubbedFields, SENSITIVE_SIGN_SCRUBBED_FIELDS))
      invalid('The pin omits a scrubbed field');
    if (contract.screenPolicy.length !== SENSITIVE_SIGN_SCREEN_POLICY.length)
      invalid('The pin omits a screen policy');
    for (const entry of SENSITIVE_SIGN_SCREEN_POLICY) {
      const carried = contract.screenPolicy.find((item) => item.field === entry.field);
      if (!carried || carried.policy !== entry.policy)
        invalid(`The pin gives ${entry.field} the wrong screen policy`);
    }
    if (!same(contract.manifestKeys, SENSITIVE_SIGN_MANIFEST_KEYS))
      invalid('The pin omits a manifest key');
    if (!same(contract.provenanceKeys, SENSITIVE_SIGN_PROVENANCE_KEYS))
      invalid('The pin omits a provenance key');
    if (!same(contract.materialKeys, SENSITIVE_SIGN_MATERIAL_KEYS))
      invalid('The pin omits a material key');
    if (!same(contract.reportKeys, SENSITIVE_SIGN_REPORT_KEYS))
      invalid('The pin omits a report key');
    if (!same(contract.reportStatsKeys, SENSITIVE_SIGN_REPORT_STATS_KEYS))
      invalid('The pin omits a report statistic');
    // The three states of the report clause are the second-hardest thing to get
    // right here, and a pin that kept only two of them would still look complete:
    // ABSENT and DRIFT are the obvious pair, and BLOCKED is the one that carries
    // the F07 acceptance.
    for (const code of ['SENSITIVE_SIGN_REPORT_ABSENT', 'SENSITIVE_SIGN_REPORT_DRIFT',
      'SENSITIVE_SIGN_REPORT_BLOCKED'] as const)
      if (!contract.codes.includes(code)) invalid(`The report clause lost ${code}`);
    // The reviewer's gate is the whole of the first clause's divergence from
    // T08.3, so its policy is named rather than left to the table.
    if (!contract.screenPolicy.some((entry) => entry.field === 'reviewer'
      && entry.policy === 'refuse'))
      invalid('The reviewer is no longer gated');
    // A shape that is declared but never exercised is the difference between a
    // pinned shape and one that only looks pinned, so the two patterns are tested
    // against the boundary they exist to draw.  The reviewer's has to refuse a
    // personal name and a space while accepting an identifier - the first is what
    // makes this field an identifier rather than a name, and the second is the
    // spelling a workbench will really produce.
    if (new RegExp(contract.reviewerPattern).test('张三'))
      invalid('The reviewer pattern accepts a personal name');
    if (!new RegExp(contract.reviewerPattern).test('lawyer-001'))
      invalid('The reviewer pattern rejects an identifier');
    if (new RegExp(contract.reviewerPattern).test('lawyer 001'))
      invalid('The reviewer pattern accepts a space');
    // The handle's pattern is the audit layer's own, referenced rather than
    // restated, because a handle that passed here but failed in the audit log
    // would break the correlation the two records exist for.
    if (contract.correlationPattern !== contract.reviewerPattern)
      invalid('The signature handle is judged by a different shape than the audit log');
    // The one thing that must never be true of the destination, and the same
    // refusal the vault's classifier makes first.
    if ((contract.signatureSection as string) === SENSITIVE_PUBLISH_ROOT_NAME)
      invalid('The signature section is the publish area');
    if (SENSITIVE_SIGN_CODES.some((code) => sensitiveSignMessages[code].length === 0))
      invalid('A signature code has no sentence');
    if (!same(contract.auditCodes, SENSITIVE_AUDIT_CODES))
      invalid('The pin omits an audit code');
    if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options))
      invalid('The pin omits a vault code');
  });
export type SensitiveSignatureContract = z.infer<typeof sensitiveSignatureContractSchema>;

// Mirrors `signature.contract()`; `contracts/sensitive/release-signature-v1.json` is
// the pin that fails a test the moment either side moves alone.
export const sensitiveSignatureContract: SensitiveSignatureContract = {
  schemaVersion: 1, signVersion: SENSITIVE_SIGN_VERSION,
  recordVersion: SENSITIVE_SIGN_RECORD_VERSION,
  signatureSection: SENSITIVE_SIGN_SECTION, signatureName: SENSITIVE_SIGN_NAME,
  signatureTempSuffix: SENSITIVE_SIGN_TEMP_SUFFIX,
  manifestName: SENSITIVE_SIGN_MANIFEST_NAME,
  steps: [...SENSITIVE_SIGN_STEPS],
  stepKinds: SENSITIVE_SIGN_STEP_KINDS.map((pair) => ({ step: pair.step, kind: pair.kind })),
  fieldRules: [...SENSITIVE_SIGN_FIELD_RULES],
  fields: SENSITIVE_SIGN_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  fieldKinds: [...SENSITIVE_SIGN_FIELD_KINDS],
  scrubbedFields: [...SENSITIVE_SIGN_SCRUBBED_FIELDS],
  screenPolicy: SENSITIVE_SIGN_SCREEN_POLICY.map((entry) => ({ field: entry.field,
    policy: entry.policy })),
  reviewerPattern: SENSITIVE_SIGN_REVIEWER_PATTERN,
  correlationPattern: SENSITIVE_SIGN_CORRELATION_PATTERN,
  manifestKeys: [...SENSITIVE_SIGN_MANIFEST_KEYS],
  provenanceKeys: [...SENSITIVE_SIGN_PROVENANCE_KEYS],
  materialKeys: [...SENSITIVE_SIGN_MATERIAL_KEYS],
  reportKeys: [...SENSITIVE_SIGN_REPORT_KEYS],
  reportStatsKeys: [...SENSITIVE_SIGN_REPORT_STATS_KEYS],
  limits: { reviewerChars: 64, correlationChars: 64, materials: 4096,
    materialBytes: 1_048_576, digestChars: 64 },
  redaction: SENSITIVE_AUDIT_REDACTION,
  ruleSetVersion: SENSITIVE_RULE_SET_VERSION, policyVersion: SENSITIVE_POLICY_VERSION,
  codes: [...SENSITIVE_SIGN_CODES], auditCodes: [...SENSITIVE_AUDIT_CODES],
  vaultVersion: SENSITIVE_VAULT_VERSION,
  vaultCodes: Object.keys(sensitiveVaultMessages) as SensitiveVaultCode[],
};
