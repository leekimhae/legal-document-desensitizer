// Batch review - merging entities and replacing in bulk (`sensitive-batch-v1`),
// as the renderer and the acceptance read it.
//
// This file holds the **vocabulary**, the **shapes** and the **chain**.  It
// deliberately does not hold the digest, for the same reason
// `decision-contract.ts` does not: the ledger is chained with SHA-256, the
// renderer has no `node:crypto`, and a second hash written by hand into the
// bundle would be one more thing to keep in step with the engine.  What a reader
// can check here is structural - a batch's method and its payload agreeing, the
// sequence numbers having no gap, every record linking to the one before it -
// and the stronger claim, that a batch really produced the decisions it names,
// belongs to whichever side holds the hash and the trail.
//
// The impact scope is a **shape with identities in it**, not a count.  A plan
// carries the affected occurrences, the ones it matched but would not change,
// and a digest over the first set; `selectedCount` is required to be the sum of
// the two, so a plan that reported "ten selected, seven changed" without naming
// the three would not parse.  That is the same discipline the findings list used
// for rows it may not hide, applied to rows a batch may not quietly skip.
import { z } from 'zod';
import { SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISIONS_V1 } from './decision-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from './sensitive-contract.ts';
import { SENSITIVE_REVIEW_RISKS, SENSITIVE_REVIEW_VERSION } from './review-contract.ts';

export const SENSITIVE_BATCH_VERSION = 'sensitive-batch-v1';

// Two acts.  Both expand into ordinary decisions, and they differ in what they
// assert: a replace changes what a set of occurrences becomes, a merge
// additionally asserts that two entity ids were one person all along.
export const SENSITIVE_BATCH_KINDS = ['merge', 'replace'] as const;
export type SensitiveBatchKind = (typeof SENSITIVE_BATCH_KINDS)[number];
export const SENSITIVE_BATCH_MERGE_KIND: SensitiveBatchKind = 'merge';
export const SENSITIVE_BATCH_REPLACE_KIND: SensitiveBatchKind = 'replace';

// How the target is named: `confirm` accepts whatever the engine proposed for
// each occurrence, so one act can carry twenty different tokens; `token` names
// one replacement for all of them.
export const SENSITIVE_BATCH_METHODS = ['confirm', 'token'] as const;
export type SensitiveBatchMethod = (typeof SENSITIVE_BATCH_METHODS)[number];

export const SENSITIVE_BATCH_AXES = ['entity', 'category', 'document', 'row', 'risk'] as const;
export type SensitiveBatchAxis = (typeof SENSITIVE_BATCH_AXES)[number];

export const SENSITIVE_BATCH_REQUEST_KEYS = ['kind', 'method', 'axis', 'values', 'token'] as const;
// The whole batch record, and nothing beyond it: `values` holds ids and
// `scopeDigest` a digest of ids, values and digests - no field here can hold the
// text of an occurrence.
export const SENSITIVE_BATCH_RECORD_KEYS = ['seq', 'batchId', 'kind', 'method', 'axis', 'values',
  'actor', 'at', 'affectedCount', 'scopeDigest', 'token', 'decisionSeqFrom', 'decisionSeqTo',
  'decisionDigest', 'previousDigest', 'digest'] as const;
export const SENSITIVE_BATCH_JOURNAL_KEYS = ['batchVersion', 'decisionsVersion', 'resolutionVersion',
  'saltFingerprint', 'records'] as const;

export const SENSITIVE_BATCH_MAX_BATCHES = 20_000;
export const SENSITIVE_BATCH_MAX_VALUES = 10_000;
export const SENSITIVE_BATCH_MAX_VALUE_LENGTH = 128;
export const SENSITIVE_BATCH_MAX_ACTOR = 64;
export const SENSITIVE_BATCH_MAX_SALT = 256;

export const sensitiveBatchMessages = Object.freeze({
  SENSITIVE_BATCH_INPUT_INVALID: 'The batch, its selector, its actor or its time is not usable',
  SENSITIVE_BATCH_KIND_INVALID: 'The act or the method is unknown',
  SENSITIVE_BATCH_AXIS_INVALID: 'The selector names an axis this case cannot be selected by',
  SENSITIVE_BATCH_TARGET_UNKNOWN: 'The selector names something this case does not have',
  SENSITIVE_BATCH_SELECTION_EMPTY: 'The selector is well formed but no occurrence is at it',
  SENSITIVE_BATCH_MERGE_INCOMPLETE: 'A merge needs two distinct entities and one shared token',
  SENSITIVE_BATCH_TOKEN_INVALID: 'The replacement token is not a token',
  SENSITIVE_BATCH_UNPLACED_SELECTED: 'An occurrence with no suggested token cannot be confirmed',
  SENSITIVE_BATCH_CONFLICT: 'One entity may not carry two tokens, nor two entities share one',
  SENSITIVE_BATCH_NO_EFFECT: 'Every selected occurrence already carries what the act would apply',
  SENSITIVE_BATCH_SCOPE_STALE: 'The occurrences this act would change are not the ones that were shown',
  SENSITIVE_BATCH_JOURNAL_TAMPERED: 'The ledger does not hold together, so nothing in it can be relied on',
});
export type SensitiveBatchCode = keyof typeof sensitiveBatchMessages;
export const sensitiveBatchCodeSchema = z.enum(
  Object.keys(sensitiveBatchMessages) as [SensitiveBatchCode, ...SensitiveBatchCode[]]);

export const sensitiveBatchDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
// oxlint-disable-next-line no-control-regex -- Excluding control characters is the point: a name that could carry a line break would let one record print as two.
export const sensitiveBatchActorSchema = z.string().min(1).max(SENSITIVE_BATCH_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
export const sensitiveBatchAtSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
export const sensitiveBatchTokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
// A batch's name is a function of its place in the ledger, so renaming one is a
// rewrite like any other and not an edit of a free-form label.
export const sensitiveBatchIdSchema = z.string().regex(/^batch-\d{6}$/);
export const sensitiveBatchValueSchema = z.string().min(1).max(SENSITIVE_BATCH_MAX_VALUE_LENGTH);

export const sensitiveBatchRequestSchema = z.strictObject({
  kind: z.enum(SENSITIVE_BATCH_KINDS),
  method: z.enum(SENSITIVE_BATCH_METHODS),
  axis: z.enum(SENSITIVE_BATCH_AXES),
  values: z.array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  token: sensitiveBatchTokenSchema.nullable(),
}).superRefine((request, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (new Set(request.values).size !== request.values.length)
    invalid('A repeated value is not a way of saying it once');
  // Payload and method correspond in both directions: a batch that accepts the
  // engine's suggestions carries no replacement of its own, and a batch that
  // names one must name one.
  if ((request.method === 'token') !== (request.token !== null))
    invalid('A named token is carried exactly by the method that names one');
  if (request.kind === SENSITIVE_BATCH_MERGE_KIND
    && (request.axis !== 'entity' || request.values.length < 2 || request.method !== 'token'))
    invalid('A merge needs two distinct entities and one shared token');
});
export type SensitiveBatchRequest = z.infer<typeof sensitiveBatchRequestSchema>;

export const sensitiveBatchRecordSchema = z.strictObject({
  seq: z.number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  batchId: sensitiveBatchIdSchema,
  kind: z.enum(SENSITIVE_BATCH_KINDS),
  method: z.enum(SENSITIVE_BATCH_METHODS),
  axis: z.enum(SENSITIVE_BATCH_AXES),
  values: z.array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  actor: sensitiveBatchActorSchema,
  at: sensitiveBatchAtSchema,
  // A recorded batch always changed something: an act that changed nothing is
  // refused when it is asked for, so a ledger entry claiming zero is a record of
  // something that could not have happened.
  affectedCount: z.number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  scopeDigest: sensitiveBatchDigestSchema,
  token: sensitiveBatchTokenSchema.nullable(),
  decisionSeqFrom: z.number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionSeqTo: z.number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionDigest: sensitiveBatchDigestSchema,
  previousDigest: sensitiveBatchDigestSchema.nullable(),
  digest: sensitiveBatchDigestSchema,
}).superRefine((record, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if ((record.method === 'token') !== (record.token !== null))
    invalid('A named token is carried exactly by the method that names one');
  if (new Set(record.values).size !== record.values.length)
    invalid('A repeated value is not a way of saying it once');
  if (record.kind === SENSITIVE_BATCH_MERGE_KIND
    && (record.axis !== 'entity' || record.values.length < 2 || record.method !== 'token'))
    invalid('A merge needs two distinct entities and one shared token');
  if (record.batchId !== `batch-${String(record.seq).padStart(6, '0')}`)
    invalid('A batch is named by its place in the ledger');
  // The decisions a batch produced are a contiguous run of the trail starting at
  // `decisionSeqFrom`, so an act that named a window it could not have written
  // does not parse.
  if (record.decisionSeqTo !== record.decisionSeqFrom + record.affectedCount - 1)
    invalid('The decision window does not match the number of occurrences changed');
});
export type SensitiveBatchRecord = z.infer<typeof sensitiveBatchRecordSchema>;

// Returns the first structural or linkage problem, or `null` when the ledger
// holds together.  The digests themselves are compared as strings here, never
// recomputed - see the note at the top of this file for what that does and does
// not prove.
export function batchLedgerStructureProblem(ledger: unknown): string | null {
  if (typeof ledger !== 'object' || ledger === null || Array.isArray(ledger)) return 'The ledger is not a record';
  const entry = ledger as Record<string, unknown>;
  if (SENSITIVE_BATCH_JOURNAL_KEYS.some((key) => !(key in entry))
    || Object.keys(entry).length !== SENSITIVE_BATCH_JOURNAL_KEYS.length)
    return 'The ledger does not carry exactly its own keys';
  const records = entry.records;
  if (!Array.isArray(records)) return 'The records are not a list';
  if (records.length > SENSITIVE_BATCH_MAX_BATCHES) return 'The ledger is longer than a case may hold';
  let previous: string | null = null;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (typeof record !== 'object' || record === null || Array.isArray(record))
      return `Batch ${index + 1} is not a record`;
    const item = record as Record<string, unknown>;
    if (item.seq !== index + 1) return `Batch ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Batch ${index + 1} does not link to the one before it`;
    previous = item.digest as string;
  }
  return null;
}

export const sensitiveBatchJournalSchema = z.strictObject({
  batchVersion: z.literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: z.enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveBatchDigestSchema,
  records: z.array(sensitiveBatchRecordSchema).max(SENSITIVE_BATCH_MAX_BATCHES),
}).superRefine((ledger, ctx) => {
  const problem = batchLedgerStructureProblem(ledger);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});
export type SensitiveBatchJournal = z.infer<typeof sensitiveBatchJournalSchema>;

// What one occurrence will become.  `stateBefore` and `tokenBefore` are read
// from the trail; `nextKind` and `nextToken` are what the act would write.
export const sensitiveBatchItemSchema = z.strictObject({
  rowId: z.string().min(1).max(80),
  documentId: z.string().min(1).max(64),
  categoryId: z.string().min(1).max(32),
  entityId: z.string().min(1).max(64).nullable(),
  risk: z.enum(SENSITIVE_REVIEW_RISKS),
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  stateBefore: z.string().min(1).max(32),
  tokenBefore: sensitiveBatchTokenSchema.nullable(),
  nextKind: z.enum(['confirm', 'edit']),
  nextToken: sensitiveBatchTokenSchema,
  valueDigest: sensitiveBatchDigestSchema,
  contextDigest: sensitiveBatchDigestSchema,
});
export type SensitiveBatchItem = z.infer<typeof sensitiveBatchItemSchema>;

export const sensitiveBatchPlanSchema = z.strictObject({
  batchVersion: z.literal(SENSITIVE_BATCH_VERSION),
  kind: z.enum(SENSITIVE_BATCH_KINDS),
  method: z.enum(SENSITIVE_BATCH_METHODS),
  axis: z.enum(SENSITIVE_BATCH_AXES),
  values: z.array(sensitiveBatchValueSchema).min(1),
  token: sensitiveBatchTokenSchema.nullable(),
  merges: z.record(z.string().min(1), z.string().min(1)),
  affected: z.array(sensitiveBatchItemSchema),
  unchanged: z.array(sensitiveBatchItemSchema.extend({ reason: z.literal('already-in-force') })),
  scopeDigest: sensitiveBatchDigestSchema,
  affectedCount: z.number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  unchangedCount: z.number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  selectedCount: z.number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  documents: z.array(z.string().min(1)),
  categories: z.array(z.string().min(1)),
  entities: z.array(z.string().min(1)),
  spans: z.array(z.tuple([z.string().min(1), z.number().int(), z.number().int()])),
  stateBefore: z.enum(['ready', 'blocked']),
  readyAfter: z.boolean(),
  undecidedBefore: z.number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  undecidedAfter: z.number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
}).superRefine((plan, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // The scope is an enumeration, and these three identities are what make it one
  // rather than a summary: the counts are the lists' lengths, and what a
  // selector matched is the changed plus the unchanged - so a plan cannot report
  // a total that its own lists do not add up to.
  if (plan.affectedCount !== plan.affected.length) invalid('The affected count disagrees with the enumeration');
  if (plan.unchangedCount !== plan.unchanged.length) invalid('The unchanged count disagrees with the enumeration');
  if (plan.selectedCount !== plan.affectedCount + plan.unchangedCount)
    invalid('What matched is what changes plus what is already in force');
  if (plan.undecidedAfter > plan.undecidedBefore || plan.readyAfter !== (plan.undecidedAfter === 0))
    invalid('A case is ready exactly when nothing is undecided, and a batch settles rows rather than opening them');
});
export type SensitiveBatchPlan = z.infer<typeof sensitiveBatchPlanSchema>;

export const sensitiveBatchContractSchema = z.strictObject({
  schemaVersion: z.literal(1), batchVersion: z.literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: z.literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  kinds: z.array(z.enum(SENSITIVE_BATCH_KINDS)).min(1),
  methods: z.array(z.enum(SENSITIVE_BATCH_METHODS)).min(1),
  axes: z.array(z.enum(SENSITIVE_BATCH_AXES)).min(1),
  // The two acts are validated as an enum and then required to be *different
  // words* by the refinement below, rather than each by its own literal: a
  // literal pair makes the comparison unreachable at the type level, so the rule
  // would be a comment wearing a condition's clothes.  The accepted set is the
  // same either way - `merge` for one, `replace` for the other - but here the
  // "two words" rule is the thing that actually refuses it.
  mergeKind: z.enum(SENSITIVE_BATCH_KINDS),
  replaceKind: z.enum(SENSITIVE_BATCH_KINDS),
  confirmMethod: z.literal('confirm'), tokenMethod: z.literal('token'),
  requestKeys: z.array(z.string().min(1)).min(1),
  recordKeys: z.array(z.string().min(1)).min(1),
  journalKeys: z.array(z.string().min(1)).min(1),
  maxBatches: z.literal(SENSITIVE_BATCH_MAX_BATCHES),
  maxValues: z.literal(SENSITIVE_BATCH_MAX_VALUES),
  maxValueLength: z.literal(SENSITIVE_BATCH_MAX_VALUE_LENGTH),
  maxActor: z.literal(SENSITIVE_BATCH_MAX_ACTOR),
  maxSalt: z.literal(SENSITIVE_BATCH_MAX_SALT),
  // The patterns are pinned as literals rather than checked for non-emptiness: a
  // schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: z.literal('^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$'),
  atPattern: z.literal('^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$'),
  batchIdPattern: z.literal('^batch-\\d{6}$'),
  codes: z.array(sensitiveBatchCodeSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Compared against the declarations above rather than against itself: the
  // checked-in JSON is a byte-level edit, and a test comparing two files could
  // not tell a deliberate change from a corrupted one.
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_BATCH_KINDS)) invalid('The pin disagrees about the acts');
  if (!same(contract.methods, SENSITIVE_BATCH_METHODS)) invalid('The pin disagrees about the methods');
  if (!same(contract.axes, SENSITIVE_BATCH_AXES)) invalid('The pin disagrees about the axes');
  if (!same(contract.requestKeys, SENSITIVE_BATCH_REQUEST_KEYS)) invalid('The pin omits a request key');
  if (!same(contract.recordKeys, SENSITIVE_BATCH_RECORD_KEYS)) invalid('The pin omits a record key');
  if (!same(contract.journalKeys, SENSITIVE_BATCH_JOURNAL_KEYS)) invalid('The pin omits a ledger key');
  if (!same(contract.codes, sensitiveBatchCodeSchema.options)) invalid('The pin omits a refusal code');
  // Two acts, and one of them is not a synonym for the other: a merge asserts an
  // identity a replace does not, so a vocabulary that listed the same word twice
  // would be claiming a distinction it does not have.
  if (contract.mergeKind === contract.replaceKind) invalid('The two acts must be two words');
});
export type SensitiveBatchContract = z.infer<typeof sensitiveBatchContractSchema>;

export const sensitiveBatchContract: SensitiveBatchContract = {
  schemaVersion: 1, batchVersion: SENSITIVE_BATCH_VERSION,
  decisionsVersion: SENSITIVE_DECISIONS_VERSION, resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  kinds: [...SENSITIVE_BATCH_KINDS], methods: [...SENSITIVE_BATCH_METHODS],
  axes: [...SENSITIVE_BATCH_AXES], mergeKind: SENSITIVE_BATCH_MERGE_KIND,
  replaceKind: SENSITIVE_BATCH_REPLACE_KIND, confirmMethod: 'confirm', tokenMethod: 'token',
  requestKeys: [...SENSITIVE_BATCH_REQUEST_KEYS], recordKeys: [...SENSITIVE_BATCH_RECORD_KEYS],
  journalKeys: [...SENSITIVE_BATCH_JOURNAL_KEYS],
  maxBatches: SENSITIVE_BATCH_MAX_BATCHES, maxValues: SENSITIVE_BATCH_MAX_VALUES,
  maxValueLength: SENSITIVE_BATCH_MAX_VALUE_LENGTH, maxActor: SENSITIVE_BATCH_MAX_ACTOR,
  maxSalt: SENSITIVE_BATCH_MAX_SALT,
  tokenPattern: '^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$',
  atPattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$',
  batchIdPattern: '^batch-\\d{6}$',
  codes: Object.keys(sensitiveBatchMessages) as SensitiveBatchCode[],
};

export class SensitiveBatchError extends Error {
  readonly code: SensitiveBatchCode;
  constructor(code: SensitiveBatchCode = 'SENSITIVE_BATCH_INPUT_INVALID') {
    super(sensitiveBatchMessages[code]);
    this.name = 'SensitiveBatchError';
    this.code = code;
  }
}
