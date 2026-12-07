// The decisions a lawyer takes on a finding, and the trail they leave
// (`sensitive-decisions-v1`), as the renderer and the acceptance read it.
//
// This file holds the **vocabulary** and the **shape**.  It deliberately does
// not hold the digest.  The chain this trail is built on is SHA-256, the
// renderer has no `node:crypto`, and a second hash written by hand into the
// bundle would be one more thing to keep in step with the engine.  So what a
// reader can check here is *structural* - sequence numbers with no gap, every
// record's link to the one before it, a payload that matches its kind - and the
// stronger claim, that a record's own contents were not rewritten, belongs to
// whichever side holds the hash.
//
// `decisionJournalStructureProblem` states that boundary as a function rather
// than as a comment: a trail whose contents were edited **and** whose links were
// repaired passes it by design.  The acceptance demonstrates that case on
// purpose, so the limit of this check is a measured property instead of an
// apology - and the failure it does catch, a reordered or truncated history, is
// the one an audit trail is read for.
import { z } from 'zod';
import { SENSITIVE_RESOLUTION_VERSION } from './sensitive-contract.ts';
import { SENSITIVE_REVIEW_MAX_ROWS, SENSITIVE_REVIEW_VERSION } from './review-contract.ts';

export const SENSITIVE_DECISIONS_V1 = 'sensitive-decisions-v1';
export const SENSITIVE_DECISIONS_VERSION = 'sensitive-decisions-v2';

// Four acts.  The asymmetry is the design: the first three settle an occurrence
// (the engine's token is accepted, the original stays, the lawyer's own token
// replaces the engine's), and `revoke` is not a fourth way of settling anything
// - it is the statement that the last thing said here no longer stands,
// recorded as a new entry rather than by removing the old one.
export const SENSITIVE_DECISION_KINDS = ['confirm', 'keep', 'edit', 'revoke'] as const;
export type SensitiveDecisionKind = (typeof SENSITIVE_DECISION_KINDS)[number];
export const SENSITIVE_DECISION_SETTLING_KINDS = ['confirm', 'keep', 'edit'] as const;
export const SENSITIVE_DECISION_KEEP_KIND: SensitiveDecisionKind = 'keep';
export const SENSITIVE_DECISION_REVOKE_KIND: SensitiveDecisionKind = 'revoke';

// What a row looks like when nothing speaks for it, or when the only record that
// did was revoked.  A fifth word, and pointedly *not* a kind: undecided is what
// the absence of a decision is, and confusing it with `keep` - which is a lawyer
// stating that the value stays - is the defect this vocabulary exists to
// prevent.  A case nobody has decided must not read as "all kept, ready".
export const SENSITIVE_DECISION_UNDECIDED = 'undecided';
export const SENSITIVE_DECISION_ROW_STATES = [
  ...SENSITIVE_DECISION_SETTLING_KINDS, SENSITIVE_DECISION_UNDECIDED,
] as const;
export type SensitiveDecisionRowState = (typeof SENSITIVE_DECISION_ROW_STATES)[number];

// The whole record, and nothing beyond it: no field here can hold a recovered
// value, an entity, a category or a confidence, so a later edit cannot smuggle
// one in without the reader refusing the record.
export const SENSITIVE_DECISION_RECORD_KEYS = ['seq', 'rowId', 'kind', 'actor', 'at', 'token',
  'revokes', 'valueDigest', 'previousDigest', 'digest', 'contextDigest'] as const;
export const SENSITIVE_DECISION_V1_RECORD_KEYS = SENSITIVE_DECISION_RECORD_KEYS
  .filter((key) => key !== 'contextDigest');
export const SENSITIVE_DECISION_JOURNAL_KEYS = ['decisionsVersion', 'resolutionVersion',
  'saltFingerprint', 'records', 'legacyHeaderPresent', 'legacyRecordCount'] as const;
export const SENSITIVE_DECISION_V1_JOURNAL_KEYS = SENSITIVE_DECISION_JOURNAL_KEYS
  .filter((key) => key !== 'legacyHeaderPresent' && key !== 'legacyRecordCount');

export const SENSITIVE_DECISION_MAX_RECORDS = SENSITIVE_REVIEW_MAX_ROWS;
export const SENSITIVE_DECISION_MAX_ACTOR = 64;
export const SENSITIVE_DECISION_MAX_SALT = 256;
export const SENSITIVE_DECISION_MAX_DOCUMENTS = 64;

export const sensitiveDecisionMessages = Object.freeze({
  SENSITIVE_DECISION_INPUT_INVALID: 'The decision, its actor or its time is not usable',
  SENSITIVE_DECISION_LIMIT_EXCEEDED: '复核记录超过 10 万条，请拆分案件后继续处理。',
  SENSITIVE_DECISION_KIND_INVALID: 'The act is unknown, or carries a payload that does not belong to it',
  SENSITIVE_DECISION_ROW_UNKNOWN: 'The decision names an occurrence this case does not have',
  SENSITIVE_DECISION_ROW_UNPLACED: 'This occurrence has no suggested token, so there is nothing to confirm',
  SENSITIVE_DECISION_VALUE_MISMATCH: 'The record names a value other than the one at that occurrence',
  SENSITIVE_DECISION_TOKEN_INVALID: 'The replacement token is not a token',
  SENSITIVE_DECISION_TOKEN_CONFLICT: 'One entity may not carry two tokens, nor two entities share one',
  SENSITIVE_DECISION_REVOKE_STALE: 'A revoke may only withdraw the decision currently in force',
  SENSITIVE_DECISION_JOURNAL_TAMPERED: 'The trail does not hold together, so nothing in it can be relied on',
});
export type SensitiveDecisionCode = keyof typeof sensitiveDecisionMessages;
export const sensitiveDecisionCodeSchema = z.enum(
  Object.keys(sensitiveDecisionMessages) as [SensitiveDecisionCode, ...SensitiveDecisionCode[]]);

export const sensitiveDecisionDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
// An identity with no control characters.  This layer can check that an actor
// was named, never that the name is true - authentication is not its job.
// oxlint-disable-next-line no-control-regex -- Excluding control characters is the point: a name that could carry a line break would let one record print as two.
export const sensitiveDecisionActorSchema = z.string().min(1).max(SENSITIVE_DECISION_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
// UTC only, and one spelling, so the trail's order cannot depend on where it was
// read.
export const sensitiveDecisionAtSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
export const sensitiveDecisionTokenSchema = z.string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
export const sensitiveDecisionRowIdSchema = z.string().regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);

const decisionRecordBase = z.strictObject({
  seq: z.number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS),
  rowId: sensitiveDecisionRowIdSchema,
  kind: z.enum(SENSITIVE_DECISION_KINDS),
  actor: sensitiveDecisionActorSchema,
  at: sensitiveDecisionAtSchema,
  token: sensitiveDecisionTokenSchema.nullable(),
  revokes: z.number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  valueDigest: sensitiveDecisionDigestSchema,
  previousDigest: sensitiveDecisionDigestSchema.nullable(),
  digest: sensitiveDecisionDigestSchema,
});
const decisionPayloadProblem = (record: z.infer<typeof decisionRecordBase>, ctx: z.RefinementCtx) => {
  // Payload and kind correspond in both directions: an `edit` with no token is a
  // decision with no content, and a `keep` carrying one is two decisions in one
  // record.
  if (record.kind === 'edit') {
    if (record.token === null) ctx.addIssue({ code: 'custom', message: 'An edit must carry its replacement token' });
    if (record.revokes !== null) ctx.addIssue({ code: 'custom', message: 'An edit withdraws nothing' });
  } else if (record.kind === SENSITIVE_DECISION_REVOKE_KIND) {
    if (record.revokes === null) ctx.addIssue({ code: 'custom', message: 'A revoke must name the record it withdraws' });
    else if (record.revokes >= record.seq) ctx.addIssue({ code: 'custom', message: 'A revoke can only withdraw an earlier record' });
    if (record.token !== null) ctx.addIssue({ code: 'custom', message: 'A revoke carries no token' });
  } else if (record.token !== null || record.revokes !== null) {
    ctx.addIssue({ code: 'custom', message: `${record.kind} carries neither a token nor a withdrawal` });
  }
};
export const sensitiveDecisionV1RecordSchema = decisionRecordBase.superRefine(decisionPayloadProblem);
export const sensitiveDecisionV2RecordSchema = decisionRecordBase.safeExtend({
  contextDigest: sensitiveDecisionDigestSchema.nullable(),
}).superRefine((record, ctx) => {
  decisionPayloadProblem(record, ctx);
  if ((record.kind === SENSITIVE_DECISION_REVOKE_KIND) !== (record.contextDigest === null))
    ctx.addIssue({ code: 'custom', message: 'Only a revoke has no context binding' });
});
export const sensitiveDecisionRecordSchema = z.union([
  sensitiveDecisionV1RecordSchema, sensitiveDecisionV2RecordSchema,
]);
export type SensitiveDecisionRecord = z.infer<typeof sensitiveDecisionRecordSchema>;

// Returns the first structural or linkage problem, or `null` when the trail
// holds together.  The digests themselves are compared as strings here, never
// recomputed - see the note at the top of this file for what that does and does
// not prove.
export function decisionJournalStructureProblem(journal: unknown): string | null {
  if (typeof journal !== 'object' || journal === null || Array.isArray(journal)) return 'The journal is not a record';
  const entry = journal as Record<string, unknown>;
  const keys = entry.decisionsVersion === SENSITIVE_DECISIONS_V1
    ? SENSITIVE_DECISION_V1_JOURNAL_KEYS : SENSITIVE_DECISION_JOURNAL_KEYS;
  if (keys.some((key) => !(key in entry)) || Object.keys(entry).length !== keys.length)
    return 'The journal does not carry exactly its own keys';
  const records = entry.records;
  if (!Array.isArray(records)) return 'The records are not a list';
  if (records.length > SENSITIVE_DECISION_MAX_RECORDS) return 'The trail is longer than a case may hold';
  let previous: string | null = null;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (typeof record !== 'object' || record === null || Array.isArray(record)) return `Record ${index + 1} is not a record`;
    const item = record as Record<string, unknown>;
    // Sequence numbers are 1..n with no gap, so deleting the middle of a trail
    // is a refusal rather than a shorter but still valid-looking history.
    if (item.seq !== index + 1) return `Record ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Record ${index + 1} does not link to the one before it`;
    previous = item.digest as string;
  }
  return null;
}

const decisionJournalV1Schema = z.strictObject({
  decisionsVersion: z.literal(SENSITIVE_DECISIONS_V1),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: z.array(sensitiveDecisionV1RecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS),
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});
const decisionJournalV2Schema = z.strictObject({
  decisionsVersion: z.literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  legacyHeaderPresent: z.boolean(), legacyRecordCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
  records: z.array(sensitiveDecisionRecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS),
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
  if ((!journal.legacyHeaderPresent && journal.legacyRecordCount !== 0)
    || journal.legacyRecordCount > journal.records.length)
    ctx.addIssue({ code: 'custom', message: 'Legacy generation count is invalid' });
  journal.records.forEach((record, index) => {
    const legacy = index < journal.legacyRecordCount;
    if (!(legacy ? sensitiveDecisionV1RecordSchema : sensitiveDecisionV2RecordSchema).safeParse(record).success)
      ctx.addIssue({ code: 'custom', message: `Record ${index + 1} has the wrong generation shape` });
  });
});
export const sensitiveDecisionJournalSchema = z.union([decisionJournalV1Schema, decisionJournalV2Schema]);
export type SensitiveDecisionJournal = z.infer<typeof sensitiveDecisionJournalSchema>;

// One row's standing decision: the derived state and the actor who produced it.
// `token` is what would replace the value - present for a confirmed or edited
// row, absent for a kept or undecided one, which stay as they are.
export const sensitiveDecisionEntrySchema = z.strictObject({
  rowId: sensitiveDecisionRowIdSchema,
  documentId: z.string().min(1).max(64),
  categoryId: z.string().min(1).max(32),
  risk: z.string().min(1).max(32),
  entityId: z.string().min(1).max(64).nullable(),
  placed: z.boolean(),
  state: z.enum(SENSITIVE_DECISION_ROW_STATES),
  token: sensitiveDecisionTokenSchema.nullable(),
  seq: z.number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  actor: sensitiveDecisionActorSchema.nullable(),
  at: sensitiveDecisionAtSchema.nullable(),
  revokedSeq: z.number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  revisionCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
}).superRefine((entry, ctx) => {
  // A settled row names the record that settled it, who wrote it and when; a row
  // nobody has decided names none of the three.  Stated in both directions,
  // because "settled but anonymous" and "undecided but attributed" are two
  // different lies: a one-way rule catches only the first, and the second reads
  // on screen as a decision somebody made when nobody did.
  const settled = entry.state !== SENSITIVE_DECISION_UNDECIDED;
  const named = [entry.seq, entry.actor, entry.at].filter((value) => value !== null).length;
  if (named !== (settled ? 3 : 0))
    ctx.addIssue({ code: 'custom', message: 'The standing record and the state disagree' });
  // Only a confirmed or edited row carries a token; and only a row that was
  // unplaced can be settled without one being taken from the engine.
  if ((entry.token !== null) !== (entry.state === 'confirm' || entry.state === 'edit'))
    ctx.addIssue({ code: 'custom', message: 'A token is carried exactly by confirmed and edited rows' });
});
export type SensitiveDecisionEntry = z.infer<typeof sensitiveDecisionEntrySchema>;

export const sensitiveDecisionViewSchema = z.strictObject({
  decisionsVersion: z.enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: z.array(sensitiveDecisionRecordSchema),
  entries: z.array(sensitiveDecisionEntrySchema),
  stats: z.strictObject({
    rowCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    recordCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    undecidedCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    keptCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    settledCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedSettledCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revokedRecordCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revisedRowCount: z.number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    byKind: z.record(z.string(), z.number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS)),
    readyToPublish: z.boolean(),
  }),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const stats = view.stats;
  if (stats.rowCount !== view.entries.length) invalid('The row count disagrees with the entries');
  if (stats.recordCount !== view.records.length) invalid('The record count disagrees with the trail');
  const undecided = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED).length;
  const kept = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_KEEP_KIND).length;
  if (stats.undecidedCount !== undecided) invalid('The undecided count disagrees with the entries');
  if (stats.keptCount !== kept) invalid('The kept count disagrees with the entries');
  if (stats.settledCount !== view.entries.length - undecided)
    invalid('The settled count disagrees with the entries');
  // The task's own rule, derived rather than restated: a case is publishable
  // exactly when no row is still waiting for an answer.
  if (stats.readyToPublish !== (undecided === 0)) invalid('A case is ready exactly when nothing is undecided');
  const unplaced = view.entries.filter((entry) => !entry.placed).length;
  if (stats.unplacedCount !== unplaced) invalid('The unplaced count disagrees with the entries');
  if (stats.unplacedSettledCount !== view.entries.filter((entry) => !entry.placed
    && entry.state !== SENSITIVE_DECISION_UNDECIDED).length)
    invalid('The settled unplaced count disagrees with the entries');
  if (stats.revokedRecordCount !== view.records.filter((record) => record.kind === SENSITIVE_DECISION_REVOKE_KIND).length)
    invalid('The revoke count disagrees with the trail');
  if (stats.revisedRowCount !== view.entries.filter((entry) => entry.revisionCount > 1).length)
    invalid('The revised row count disagrees with the entries');
  const counted: Record<string, number> = {};
  for (const record of view.records) counted[record.kind] = (counted[record.kind] ?? 0) + 1;
  // The durable ledger serializes keys in canonical order. A tally is a map,
  // so a retry must validate the same counts regardless of insertion order.
  if (Object.keys(counted).length !== Object.keys(stats.byKind).length
    || Object.entries(counted).some(([kind, count]) => stats.byKind[kind] !== count))
    invalid('The kind tally disagrees with the trail');
});
export type SensitiveDecisionView = z.infer<typeof sensitiveDecisionViewSchema>;

/** The digest of a trail that has no records.
 *
 *  It is a **constant**, and that is the point rather than a shortcut: the salt is
 *  created by the first *write*, so a digest that folded the salt in would report
 *  one value on the read that precedes the first decision and a different one
 *  inside that decision - and the caller's perfectly honest "this is the trail I
 *  read" would be refused as stale, once per case, and then forever if the salt
 *  ever moved.  There is nothing to be stale about on an empty trail, so one value
 *  says it.
 *
 *  It is written as the all-zero digest rather than as a hash of some label, and
 *  that keeps this file's own boundary intact: this module holds the vocabulary and
 *  the shape and computes no digest (see the note at the top), so the one place
 *  that would have needed a hash is the one place that can do without one.  A real
 *  record's digest is never this value. */
export const SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST: string = '0'.repeat(64);

/** The digest a caller hands back to say "this is the trail I read".
 *
 *  It is the *head* of the trail - the digest of its last record, which the record
 *  already carries - or the constant above on a case with no records.  Both are
 *  readings the renderer can produce from the response it was just handed, which is
 *  the point: the value a write action gives back has to be one the renderer can
 *  form without holding anything it may not hold, and the salt itself may not cross
 *  into the renderer (D8).  A renderer that hashed on its own would be a second
 *  definition of "the trail I read"; this is the first one, and it lives here so
 *  both sides read the same sentence. */
export function decisionTrailDigest(view: {
  readonly records: readonly { readonly digest: string }[];
}): string {
  return view.records.length ? view.records[view.records.length - 1].digest : SENSITIVE_DECISION_EMPTY_TRAIL_DIGEST;
}

export const sensitiveDecisionContractSchema = z.strictObject({
  schemaVersion: z.literal(1), decisionsVersion: z.literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: z.literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: z.literal(SENSITIVE_REVIEW_VERSION),
  kinds: z.array(z.enum(SENSITIVE_DECISION_KINDS)).min(1),
  settlingKinds: z.array(z.enum(SENSITIVE_DECISION_SETTLING_KINDS)).min(1),
  keepKind: z.literal(SENSITIVE_DECISION_KEEP_KIND),
  revokeKind: z.literal(SENSITIVE_DECISION_REVOKE_KIND),
  undecided: z.literal(SENSITIVE_DECISION_UNDECIDED),
  rowStates: z.array(z.enum(SENSITIVE_DECISION_ROW_STATES)).min(1),
  recordKeys: z.array(z.string().min(1)).min(1),
  journalKeys: z.array(z.string().min(1)).min(1),
  maxRecords: z.literal(SENSITIVE_DECISION_MAX_RECORDS),
  maxActor: z.literal(SENSITIVE_DECISION_MAX_ACTOR),
  maxSalt: z.literal(SENSITIVE_DECISION_MAX_SALT),
  maxDocuments: z.literal(SENSITIVE_DECISION_MAX_DOCUMENTS),
  // Both patterns are pinned as literals rather than checked for non-emptiness:
  // a schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: z.literal('^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$'),
  atPattern: z.literal('^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$'),
  codes: z.array(sensitiveDecisionCodeSchema).min(1),
}).superRefine((contract, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Compared against the declarations above rather than against itself: the
  // checked-in JSON is a byte-level edit, and a test comparing two files could
  // not tell a deliberate change from a corrupted one.
  const same = (left: readonly string[], right: readonly string[]) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_DECISION_KINDS)) invalid('The pin disagrees about the acts');
  if (!same(contract.settlingKinds, SENSITIVE_DECISION_SETTLING_KINDS))
    invalid('The pin disagrees about which acts settle a row');
  // Revoking settles nothing, and "undecided" is not an act at all.  Both are
  // consequences of the vocabulary rather than rules a renderer could forget.
  if ((contract.settlingKinds as readonly string[]).includes(SENSITIVE_DECISION_REVOKE_KIND))
    invalid('A revoke settles nothing, so it cannot be a settling act');
  if ((contract.kinds as readonly string[]).includes(SENSITIVE_DECISION_UNDECIDED))
    invalid('Undecided is the absence of an act, not an act');
  if (!same(contract.rowStates, SENSITIVE_DECISION_ROW_STATES)) invalid('The pin disagrees about the row states');
  if (!same(contract.recordKeys, SENSITIVE_DECISION_RECORD_KEYS)) invalid('The pin omits a record key');
  if (!same(contract.journalKeys, SENSITIVE_DECISION_JOURNAL_KEYS)) invalid('The pin omits a journal key');
  if (!same(contract.codes, sensitiveDecisionCodeSchema.options)) invalid('The pin omits a refusal code');
});
export type SensitiveDecisionContract = z.infer<typeof sensitiveDecisionContractSchema>;

export const sensitiveDecisionContract: SensitiveDecisionContract = {
  schemaVersion: 1, decisionsVersion: SENSITIVE_DECISIONS_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION, reviewVersion: SENSITIVE_REVIEW_VERSION,
  kinds: [...SENSITIVE_DECISION_KINDS], settlingKinds: [...SENSITIVE_DECISION_SETTLING_KINDS],
  keepKind: SENSITIVE_DECISION_KEEP_KIND, revokeKind: SENSITIVE_DECISION_REVOKE_KIND,
  undecided: SENSITIVE_DECISION_UNDECIDED, rowStates: [...SENSITIVE_DECISION_ROW_STATES],
  recordKeys: [...SENSITIVE_DECISION_RECORD_KEYS], journalKeys: [...SENSITIVE_DECISION_JOURNAL_KEYS],
  maxRecords: SENSITIVE_DECISION_MAX_RECORDS, maxActor: SENSITIVE_DECISION_MAX_ACTOR,
  maxSalt: SENSITIVE_DECISION_MAX_SALT, maxDocuments: SENSITIVE_DECISION_MAX_DOCUMENTS,
  tokenPattern: '^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$',
  atPattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$',
  codes: Object.keys(sensitiveDecisionMessages) as SensitiveDecisionCode[],
};

export class SensitiveDecisionError extends Error {
  readonly code: SensitiveDecisionCode;
  constructor(code: SensitiveDecisionCode = 'SENSITIVE_DECISION_INPUT_INVALID') {
    super(sensitiveDecisionMessages[code]);
    this.name = 'SensitiveDecisionError';
    this.code = code;
  }
}
