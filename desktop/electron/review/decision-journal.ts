import { unicodeCodePoints, unicodeCodePointLength } from '../../shared/unicode-text.ts';
import { sourceBindingsSchema, sourcesMatch } from '../../shared/source-binding.ts';
// The decision trail as the main process keeps it.
//
// `desktop/shared/decision-contract.ts` holds the vocabulary and the shape; this
// module is what turns a decision into a record and a trail into a state, and it
// lives here rather than in `shared/` for one reason: it needs a hash, and the
// renderer has none.  The two implementations - this one and the Python engine -
// are compared **byte for byte** on the same input by the acceptance, including
// the refusals they produce, so "the two sides agree about this case" is a
// measurement rather than a hope.
//
// Rows and source offsets retain the engine's Unicode code-point coordinates.
// Scalar arrays preserve those coordinates when JavaScript composes a draft;
// lone surrogates remain invalid input.
import { createHash } from 'node:crypto';
import {
  SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISIONS_V1, SENSITIVE_DECISION_KINDS, SENSITIVE_DECISION_KEEP_KIND,
  SENSITIVE_DECISION_MAX_DOCUMENTS, SENSITIVE_DECISION_MAX_RECORDS, SENSITIVE_DECISION_MAX_SALT,
  SENSITIVE_DECISION_RECORD_KEYS, SENSITIVE_DECISION_V1_RECORD_KEYS,
  SENSITIVE_DECISION_REVOKE_KIND, SENSITIVE_DECISION_UNDECIDED,
  SensitiveDecisionError, sensitiveDecisionActorSchema, sensitiveDecisionAtSchema,
  sensitiveDecisionJournalSchema, sensitiveDecisionRowIdSchema, sensitiveDecisionTokenSchema,
  sensitiveDecisionViewSchema,
  type SensitiveDecisionJournal, type SensitiveDecisionView, type SensitiveDecisionKind,
} from '../../shared/decision-contract.ts';
import { SENSITIVE_REVIEW_RISKS, SENSITIVE_REVIEW_VERSION } from '../../shared/review-contract.ts';
import { matchingReviewRows, matchingDecisionChanges, type DecisionChange } from '../../shared/review-matching.ts';

export interface DecisionRow {
  rowId: string; documentId: string; categoryId: string; text: string; risk: string;
  start: number; end: number; entityId: string | null; suggestedToken: string | null;
}

interface DecisionRecord {
  seq: number; rowId: string; kind: string; actor: string; at: string;
  token: string | null; revokes: number | null;
  valueDigest: string; previousDigest: string | null; digest: string;
  contextDigest?: string | null;
}

export interface DecisionInput {
  rowId: string; kind: string; actor: string; at: string;
  token?: string | null; revokes?: number | null;
}

// Key order must never decide whether two trails agree.  The engine sorts keys
// and drops incidental whitespace; the same walk here, so one input digests to
// one name in both languages.
export const canonicalDecision = (value: unknown): string => JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)))
    : item);

const sha256Hex = (payload: Buffer): string => createHash('sha256').update(payload).digest('hex');

function saltOf(salt: unknown): string {
  if (typeof salt !== 'string' || salt.length === 0 || salt.length > SENSITIVE_DECISION_MAX_SALT)
    throw new SensitiveDecisionError();
  return salt;
}

// What the journal may keep about the salt: a fingerprint, never the salt.
export const decisionSaltFingerprint = (salt: unknown): string => sha256Hex(Buffer.from(saltOf(salt), 'utf8'));

// A name for a value that lets the audit check a decision without holding it.
// Salted, because an unsalted digest of a resident identity number is not a
// secret but a lookup.
export function decisionValueDigest(salt: unknown, categoryId: unknown, text: unknown): string {
  if (typeof categoryId !== 'string' || categoryId.length === 0 || typeof text !== 'string' || text.length === 0)
    throw new SensitiveDecisionError();
  return sha256Hex(Buffer.concat([Buffer.from(saltOf(salt), 'utf8'), Buffer.from([0]),
    Buffer.from(canonicalDecision({ categoryId, text }), 'utf8')]));
}

// The digest covers every other field, including the link to the previous
// record, so editing a record, dropping one, or moving two of them around all
// break the chain at a place a reader can point at.
export function decisionRecordDigest(record: Record<string, unknown>,
  version = 'contextDigest' in record ? SENSITIVE_DECISIONS_VERSION : SENSITIVE_DECISIONS_V1): string {
  const unsigned: Record<string, unknown> = {};
  const keys = version === SENSITIVE_DECISIONS_V1 ? SENSITIVE_DECISION_V1_RECORD_KEYS : SENSITIVE_DECISION_RECORD_KEYS;
  for (const key of keys) if (key !== 'digest') unsigned[key] = record[key];
  return sha256Hex(Buffer.from(canonicalDecision(unsigned), 'utf8'));
}

// Structure *and* contents.  The schema checks that the trail holds together as
// a sequence; the recomputation is the part the shared contract cannot do, and
// it is why this side is the one a stored journal is verified against.
export function parseDecisionJournal(raw: unknown): SensitiveDecisionJournal {
  let journal: SensitiveDecisionJournal;
  try {
    journal = sensitiveDecisionJournalSchema.parse(raw);
  } catch {
    throw new SensitiveDecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED');
  }
  for (const [index, record] of journal.records.entries())
    if (decisionRecordDigest(record as unknown as Record<string, unknown>,
      journal.decisionsVersion === SENSITIVE_DECISIONS_V1
        || index < journal.legacyRecordCount ? SENSITIVE_DECISIONS_V1 : SENSITIVE_DECISIONS_VERSION) !== record.digest)
      throw new SensitiveDecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED');
  return journal;
}

export function newDecisionJournal(resolutionVersion: unknown, salt: unknown): SensitiveDecisionJournal {
  if (typeof resolutionVersion !== 'string' || resolutionVersion.length === 0) throw new SensitiveDecisionError();
  return parseDecisionJournal({
    decisionsVersion: SENSITIVE_DECISIONS_VERSION, resolutionVersion,
    saltFingerprint: decisionSaltFingerprint(salt), legacyHeaderPresent: false,
    legacyRecordCount: 0, records: [],
  });
}

// Mirrors the engine's row check: only the fields a decision refers to or
// repeats, each required here rather than defaulted later, so a listing missing
// a field is refused on both sides instead of producing two different digests.
export function decisionRows(listing: unknown): DecisionRow[] {
  if (typeof listing !== 'object' || listing === null || Array.isArray(listing)) throw new SensitiveDecisionError();
  const entry = listing as Record<string, unknown>;
  if (entry.reviewVersion !== SENSITIVE_REVIEW_VERSION) throw new SensitiveDecisionError();
  if (!sourceBindingsSchema.safeParse(entry.documents).success) throw new SensitiveDecisionError();
  const rows = entry.rows as unknown;
  const stats = entry.stats as Record<string, unknown> | undefined;
  if (!Array.isArray(rows)) throw new SensitiveDecisionError();
  if (rows.length > SENSITIVE_DECISION_MAX_RECORDS)
    throw new SensitiveDecisionError('SENSITIVE_DECISION_LIMIT_EXCEEDED');
  if (!stats || typeof stats !== 'object' || stats.rowCount !== rows.length) throw new SensitiveDecisionError();
  const seen = new Set<string>();
  for (const raw of rows as Record<string, unknown>[]) {
    if (typeof raw !== 'object' || raw === null
      || !sensitiveDecisionRowIdSchema.safeParse(raw.rowId).success || seen.has(raw.rowId as string)
      || typeof raw.documentId !== 'string' || raw.documentId.length === 0
      || typeof raw.categoryId !== 'string' || raw.categoryId.length === 0
      || typeof raw.text !== 'string' || raw.text.length === 0
      || typeof raw.risk !== 'string' || !(SENSITIVE_REVIEW_RISKS as readonly string[]).includes(raw.risk)
      || typeof raw.start !== 'number' || typeof raw.end !== 'number' || !(raw.start < raw.end)
      || (raw.suggestedToken !== null && typeof raw.suggestedToken !== 'string')
      || (raw.entityId !== null && typeof raw.entityId !== 'string')) throw new SensitiveDecisionError();
    // An entity and a token come as a pair, exactly as the list layer requires.
    const placed = (raw.entityId ?? null) !== null;
    const carriesToken = (raw.suggestedToken ?? null) !== null;
    if (placed !== carriesToken) throw new SensitiveDecisionError();
    seen.add(raw.rowId as string);
  }
  return rows as DecisionRow[];
}

// The record that currently speaks for each row, in one fold.  A revoke removes
// the standing record rather than rewriting it, so the row it leaves behind is
// undecided again - not reverted to whatever was said before it, which would let
// an old statement come back into force without anyone saying so.
export function decisionContextDigest(row: DecisionRow, listing: unknown,
  kind: string, token: string | null): string | null {
  if (kind === SENSITIVE_DECISION_REVOKE_KIND) return null;
  return contextDigestsFor(decisionRows(listing))(row, kind, token);
}

function contextDigestsFor(rows: readonly DecisionRow[]) {
  const groups = new Map<string, {rowId: string; categoryId: string; text: string}[]>();
  for (const { rowId, entityId, categoryId, text } of rows) {
    const id = entityId === null ? rowId : 'entity:' + entityId;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push({ rowId, categoryId, text });
  }
  const digests = new Map<string, string>();
  return (row: DecisionRow, kind: string, token: string | null) => {
    if (kind === SENSITIVE_DECISION_REVOKE_KIND) return null;
    const group = row.entityId === null ? row.rowId : 'entity:' + row.entityId;
    let groupDigest = digests.get(group);
    if (groupDigest === undefined) {
      const members = (groups.get(group) ?? []).sort((left, right) =>
        left.rowId < right.rowId ? -1 : left.rowId > right.rowId ? 1 : 0);
      groupDigest = sha256Hex(Buffer.from(canonicalDecision(members), 'utf8'));
      digests.set(group, groupDigest);
    }
    const substitution = kind === 'keep' ? 'original' : kind === 'confirm' ? row.suggestedToken : token;
    if (substitution === null) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNPLACED');
    const substitutionDigest = sha256Hex(Buffer.from(canonicalDecision(substitution), 'utf8'));
    return sha256Hex(Buffer.from(canonicalDecision({ groupDigest, substitutionDigest }), 'utf8'));
  };
}

function effectiveRecords(records: readonly DecisionRecord[], legacyCount: number,
  rows: readonly DecisionRow[]): Map<string, DecisionRecord> {
  const effective = new Map<string, DecisionRecord>();
  const byId = new Map(rows.map((row) => [row.rowId, row]));
  const contextDigest = contextDigestsFor(rows);
  for (const [index, record] of records.entries()) {
    if (record.kind === SENSITIVE_DECISION_REVOKE_KIND) effective.delete(record.rowId);
    else if (index < legacyCount || record.contextDigest !== contextDigest(
      byId.get(record.rowId)!, record.kind, record.token)) effective.delete(record.rowId);
    else effective.set(record.rowId, record);
  }
  return effective;
}

// The entity an id belongs to once the declared merges are followed.  A merge is
// not a fact this layer can discover - it is a lawyer's statement that two ids
// were one person - so it is an input, and the only thing done with it is
// following it.  The whole chain is walked, because a merge of a merge is still
// one person; a cycle is refused rather than followed.
export function canonicalEntityId(merges: Record<string, string> | null | undefined, entityId: string | null): string | null {
  if (!merges || entityId === null) return entityId;
  const seen = new Set<string>();
  let current = entityId;
  while (current in merges) {
    if (seen.has(current)) throw new SensitiveDecisionError();
    seen.add(current);
    current = merges[current];
  }
  return current;
}

function mergesOf(raw: Record<string, string> | null | undefined): Record<string, string> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new SensitiveDecisionError();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || key.length === 0 || typeof value !== 'string' || value.length === 0)
      throw new SensitiveDecisionError();
    // Every chain is walked here rather than at the point of use, so a map that
    // cannot be followed is refused whatever the act happens to be - a cycle is
    // not a statement about anyone, and discovering that only when some other
    // row sends the rule down that path would make the refusal depend on the
    // rest of the case.
    canonicalEntityId(raw, key);
  }
  return raw;
}

// Record one decision, returning a new journal rather than changing this one:
// the caller decides when a decision becomes durable, and a function that edited
// the journal in place would make "the file on disk still holds the old state"
// indistinguishable from "the write failed".
export function appendDecision(journal: unknown, listing: unknown, salt: unknown, input: DecisionInput,
  declaredMerges?: Record<string, string> | null, scope?: 'single' | 'matching'): SensitiveDecisionJournal {
  const current = parseDecisionJournal(journal);
  if (decisionSaltFingerprint(salt) !== current.saltFingerprint) throw new SensitiveDecisionError();
  const { rowId, actor, at } = input;
  const kind = input.kind;
  const token = input.token ?? null;
  const revokes = input.revokes ?? null;
  if (typeof kind !== 'string' || !(SENSITIVE_DECISION_KINDS as readonly string[]).includes(kind))
    throw new SensitiveDecisionError('SENSITIVE_DECISION_KIND_INVALID');
  if (!sensitiveDecisionActorSchema.safeParse(actor).success || !sensitiveDecisionAtSchema.safeParse(at).success)
    throw new SensitiveDecisionError();
  const merges = mergesOf(declaredMerges);
  const rows = decisionRows(listing);
  const row = rows.find((entry) => entry.rowId === rowId);
  if (!row) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNKNOWN');

  if (kind === 'edit') {
    if (!sensitiveDecisionTokenSchema.safeParse(token).success)
      throw new SensitiveDecisionError('SENSITIVE_DECISION_TOKEN_INVALID');
    if (revokes !== null) throw new SensitiveDecisionError('SENSITIVE_DECISION_KIND_INVALID');
  } else if (kind === SENSITIVE_DECISION_REVOKE_KIND) {
    if (token !== null || typeof revokes !== 'number') throw new SensitiveDecisionError('SENSITIVE_DECISION_KIND_INVALID');
  } else if (token !== null || revokes !== null) throw new SensitiveDecisionError('SENSITIVE_DECISION_KIND_INVALID');
  // Nothing to confirm: the engine never proposed a token for this occurrence,
  // so "confirm" would silently mean "keep".  The lawyer has `keep` for that.
  if (kind === 'confirm' && row.suggestedToken === null) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNPLACED');

  const view = replayDecisions(current, listing, salt);
  if (kind === SENSITIVE_DECISION_REVOKE_KIND) {
    const standing = view.entries.find(entry => entry.rowId === rowId);
    // Revoking something that is not the standing decision is a stale click or a
    // doctored trail; either way the row would change state without the record
    // saying what it changed from.
    if (!standing || standing.seq !== revokes) throw new SensitiveDecisionError('SENSITIVE_DECISION_REVOKE_STALE');
  }
  const related = new Set(scope ? matchingReviewRows(rows, rowId).map(member => member.rowId) : [rowId]);
  const changes = scope === 'matching'
    ? matchingDecisionChanges(rows, view.entries, rowId, kind as SensitiveDecisionKind, token)
    : [{ rowId, kind: kind as SensitiveDecisionKind, token, revokes }];
  if (!changes.length) return current;
  if (kind === 'confirm' || kind === 'edit') {
    const proposed = kind === 'confirm' ? row.suggestedToken : token;
    const affected = new Set(changes.map(change => change.rowId));
    const entities = new Set(rows.filter(member => affected.has(member.rowId) && member.entityId !== null)
      .map(member => canonicalEntityId(merges, member.entityId)));
    for (const other of view.entries) {
      if (other.token === null || related.has(other.rowId)) continue;
      const sameEntity = other.entityId !== null && entities.has(canonicalEntityId(merges, other.entityId));
      if ((sameEntity && other.token !== proposed) || (!sameEntity && other.token === proposed))
        throw new SensitiveDecisionError('SENSITIVE_DECISION_TOKEN_CONFLICT');
    }
  }
  return appendValidatedDecisionChanges(current, listing, salt, rows, changes, actor, at);
}

/** Encode the changes already authorized by a single decision or a complete
 * batch plan. Neither caller mutates the journal until the entire act agrees. */
export function appendValidatedDecisionChanges(current: SensitiveDecisionJournal, listing: unknown, salt: unknown,
  rows: DecisionRow[], changes: DecisionChange[], actor: string, at: string): SensitiveDecisionJournal {
  if (current.records.length + changes.length > SENSITIVE_DECISION_MAX_RECORDS)
    throw new SensitiveDecisionError('SENSITIVE_DECISION_LIMIT_EXCEEDED');
  const byId = new Map(rows.map(member => [member.rowId, member]));
  const contextDigest = contextDigestsFor(rows);
  const records: Record<string, unknown>[] = [...current.records];
  for (const change of changes) {
    const member = byId.get(change.rowId)!;
    const record: Record<string, unknown> = {
      seq: records.length + 1, ...change, actor, at,
      valueDigest: boundValueDigest(salt, member, listing),
      contextDigest: contextDigest(member, change.kind, change.token),
      previousDigest: records.at(-1)?.digest ?? null,
    };
    record.digest = decisionRecordDigest(record);
    records.push(record);
  }
  const header = current.decisionsVersion === SENSITIVE_DECISIONS_V1
    ? { ...current, decisionsVersion: SENSITIVE_DECISIONS_VERSION, legacyHeaderPresent: true,
      legacyRecordCount: current.records.length } : current;
  return parseDecisionJournal({ ...header, records });
}

// The trail as a state a reader can act on, with every binding checked: every
// record must name a row this case has, and the digest it carries must be the
// digest of *that row's own value* - without which a decision could be lifted
// onto a different occurrence and still verify.
export function replayDecisions(journal: unknown, listing: unknown, salt: unknown): SensitiveDecisionView {
  const current = parseDecisionJournal(journal);
  saltOf(salt);
  if (decisionSaltFingerprint(salt) !== current.saltFingerprint) throw new SensitiveDecisionError();
  const rows = decisionRows(listing);
  const byId = new Map(rows.map((row) => [row.rowId, row]));
  for (const record of current.records) {
    const row = byId.get(record.rowId);
    if (!row) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNKNOWN');
    if (boundValueDigest(salt, row, listing) !== record.valueDigest)
      throw new SensitiveDecisionError('SENSITIVE_DECISION_VALUE_MISMATCH');
  }
  const legacyCount = current.decisionsVersion === SENSITIVE_DECISIONS_V1
    ? current.records.length : current.legacyRecordCount;
  const effective = effectiveRecords(current.records as unknown as DecisionRecord[], legacyCount, rows);
  const revoked = new Map<string, DecisionRecord>();
  const revisions = new Map<string, number>();
  for (const record of current.records as unknown as DecisionRecord[]) {
    revisions.set(record.rowId, (revisions.get(record.rowId) ?? 0) + 1);
    if (record.kind === SENSITIVE_DECISION_REVOKE_KIND) revoked.set(record.rowId, record);
  }
  const entries = rows.map((row) => {
    const standing = effective.get(row.rowId);
    const lastRevoked = revoked.get(row.rowId);
    return {
      rowId: row.rowId, documentId: row.documentId, categoryId: row.categoryId, risk: row.risk,
      entityId: row.entityId, placed: row.suggestedToken !== null,
      state: standing ? standing.kind : SENSITIVE_DECISION_UNDECIDED,
      token: standing?.kind === 'edit' ? standing.token : (standing?.kind === 'confirm' ? row.suggestedToken : null),
      seq: standing ? standing.seq : null,
      actor: standing ? standing.actor : null,
      at: standing ? standing.at : null,
      revokedSeq: lastRevoked ? lastRevoked.seq : null,
      revisionCount: revisions.get(row.rowId) ?? 0,
    };
  });
  const byKind: Record<string, number> = {};
  for (const record of current.records) byKind[record.kind] = (byKind[record.kind] ?? 0) + 1;
  const undecided = entries.filter((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED).length;
  return sensitiveDecisionViewSchema.parse({
    decisionsVersion: current.decisionsVersion, resolutionVersion: current.resolutionVersion,
    saltFingerprint: current.saltFingerprint, records: current.records, entries,
    stats: {
      rowCount: rows.length, recordCount: current.records.length,
      undecidedCount: undecided,
      keptCount: entries.filter((entry) => entry.state === SENSITIVE_DECISION_KEEP_KIND).length,
      settledCount: entries.length - undecided,
      unplacedCount: entries.filter((entry) => !entry.placed).length,
      unplacedSettledCount: entries.filter((entry) => !entry.placed && entry.state !== SENSITIVE_DECISION_UNDECIDED).length,
      revokedRecordCount: byKind[SENSITIVE_DECISION_REVOKE_KIND] ?? 0,
      revisedRowCount: entries.filter((entry) => entry.revisionCount > 1).length,
      byKind, readyToPublish: undecided === 0,
    },
  });
}

function preparedDocuments(raw: unknown): { documentId: string; text: string }[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > SENSITIVE_DECISION_MAX_DOCUMENTS)
    throw new SensitiveDecisionError();
  const seen = new Set<string>();
  const prepared: { documentId: string; text: string }[] = [];
  for (const entry of raw as Record<string, unknown>[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new SensitiveDecisionError();
    if (Object.keys(entry).length !== 2 || !('documentId' in entry) || !('text' in entry)) throw new SensitiveDecisionError();
    const { documentId, text } = entry as { documentId: unknown; text: unknown };
    if (typeof documentId !== 'string' || documentId.length === 0 || seen.has(documentId)
      || typeof text !== 'string') throw new SensitiveDecisionError();
    try { unicodeCodePointLength(text); } catch { throw new SensitiveDecisionError(); }
    seen.add(documentId);
    prepared.push({ documentId, text });
  }
  return prepared;
}

// The draft the decisions produce, with kept values still in it.
//
// This is where `keep` and undecided would otherwise become one thing: both
// leave the original text where it is, so the draft alone cannot tell them
// apart.  The result carries the per-row state as well as the text, and the
// acceptance checks that the kept rows and the undecided rows *add up to* every
// span left untouched - `keptCount + undecidedCount === untouchedCount` is that
// identity stated once, and one number alone would not prove which of the two it
// counted.
function boundValueDigest(salt: unknown, row: DecisionRow, listing: unknown): string {
  const parsed = sourceBindingsSchema.safeParse((listing as { documents?: unknown }).documents);
  if (!parsed.success) throw new SensitiveDecisionError();
  return sha256Hex(Buffer.from(decisionValueDigest(salt, row.categoryId, row.text) + '\n' + canonicalDecision(parsed.data), 'utf8'));
}

export function applyDecisions(documents: unknown, listing: unknown, journal: unknown, salt: unknown) {
  const view = replayDecisions(journal, listing, salt);
  const rows = decisionRows(listing);
  const prepared = preparedDocuments(documents);
  const texts = new Map(prepared.map((entry) => [entry.documentId, entry.text]));
  const stateOf = new Map(view.entries.map((entry) => [entry.rowId, entry]));
  const grouped = new Map<string, DecisionRow[]>();
  for (const row of rows) {
    if (!texts.has(row.documentId)) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNKNOWN');
    grouped.set(row.documentId, [...(grouped.get(row.documentId) ?? []), row]);
  }
  if (!sourcesMatch(prepared, (listing as { documents?: unknown }).documents)) throw new SensitiveDecisionError();
  const outcomes: Record<string, unknown>[] = [];
  const out = prepared.map((entry) => {
    const text = entry.text;
    const points = unicodeCodePoints(text);
    const pieces: string[] = [];
    let cursor = 0;
    let substitutedCount = 0;
    for (const row of grouped.get(entry.documentId) ?? []) {
      const { start, end } = row;
      if (!(start >= 0 && start < end && end <= points.length && start >= cursor) || points.slice(start, end).join('') !== row.text)
        throw new SensitiveDecisionError();
      const state = stateOf.get(row.rowId)!.state;
      let replacement: string;
      if (state === 'confirm' || state === 'edit') {
        if (state === 'confirm' && row.suggestedToken === null) throw new SensitiveDecisionError('SENSITIVE_DECISION_ROW_UNPLACED');
        replacement = stateOf.get(row.rowId)!.token as string;
        substitutedCount += 1;
      } else replacement = row.text;
      pieces.push(points.slice(cursor, start).join(''), replacement);
      cursor = end;
      outcomes.push({ rowId: row.rowId, documentId: entry.documentId, state,
        token: state === 'confirm' || state === 'edit' ? replacement : null,
        replacement, start, end });
    }
    pieces.push(points.slice(cursor).join(''));
    const joined = pieces.join('');
    return { documentId: entry.documentId, text: joined, length: unicodeCodePointLength(joined),
      substitutedCount, untouchedCount: (grouped.get(entry.documentId) ?? []).length - substitutedCount };
  });
  const stats = view.stats;
  return {
    decisionsVersion: view.decisionsVersion, resolutionVersion: view.resolutionVersion,
    state: stats.readyToPublish ? 'ready' : 'blocked',
    rows: outcomes, documents: out,
    stats: {
      rowCount: rows.length,
      substitutedCount: out.reduce((total, document) => total + document.substitutedCount, 0),
      // `keptCount` counts one act and `untouchedCount` counts a shape: a kept
      // row and an undecided row look identical in the draft, which is why the
      // two totals must not share a name.
      keptCount: rows.filter((row) => stateOf.get(row.rowId)!.state === SENSITIVE_DECISION_KEEP_KIND).length,
      untouchedCount: out.reduce((total, document) => total + document.untouchedCount, 0),
      undecidedCount: stats.undecidedCount,
      keptCharacterCount: rows.filter((row) => stateOf.get(row.rowId)!.state === SENSITIVE_DECISION_KEEP_KIND)
        .reduce((total, row) => total + unicodeCodePointLength(row.text), 0),
      undecidedCharacterCount: rows.filter((row) => stateOf.get(row.rowId)!.state === SENSITIVE_DECISION_UNDECIDED)
        .reduce((total, row) => total + unicodeCodePointLength(row.text), 0),
      readyToPublish: stats.readyToPublish,
    },
  };
}

// The trail as bytes, spelled one way in both languages.  Canonical, so
// `encode(decode(encode(j)))` is `encode(j)` byte for byte - which is what makes
// "the state survived the restart" a comparison of two byte strings rather than
// of two objects that both claim to be the same.
export const encodeDecisionJournal = (journal: unknown): Buffer =>
  Buffer.from(`${canonicalDecision(parseDecisionJournal(journal))}\n`, 'utf8');

export function decodeDecisionJournal(bytes: unknown): SensitiveDecisionJournal {
  if (!Buffer.isBuffer(bytes)) throw new SensitiveDecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED');
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new SensitiveDecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED');
  }
  return parseDecisionJournal(parsed);
}
