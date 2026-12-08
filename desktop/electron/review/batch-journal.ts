// The batch ledger as the main process keeps it.
//
// `desktop/shared/batch-contract.ts` holds the vocabulary, the shapes and the
// chain structure; this module is what turns a request into an impact scope, a
// confirmed scope into decisions plus one ledger entry, and a ledger into a
// merge map.  It lives here rather than in `shared/` for the same reason
// `decision-journal.ts` does: it needs a hash, and the renderer has none.  The
// two implementations - this one and the Python engine - are compared **byte for
// byte** on the same acts by the acceptance, refusals included, so "the two
// sides agree about this case" is a measurement rather than a hope.
//
// Three things are repeated from the engine rather than imported, because
// importing them would make one board's evidence depend on another board's file:
// the token shape, the request shape, and the identity rule that says one entity
// carries one token and one token belongs to one entity.  The identity rule is
// checked here over the whole case and over the state the act would leave behind
// - not over the rows the act touches - because a batch that renamed one
// occurrence to another person's token would publish two people as one, and that
// is true even though the act changed only rows its author selected.
import { createHash } from 'node:crypto';
import {
  SENSITIVE_BATCH_AXES, SENSITIVE_BATCH_MAX_BATCHES, SENSITIVE_BATCH_MAX_VALUES,
  SENSITIVE_BATCH_MAX_VALUE_LENGTH, SENSITIVE_BATCH_MERGE_KIND, SENSITIVE_BATCH_RECORD_KEYS,
  SENSITIVE_BATCH_REQUEST_KEYS, SENSITIVE_BATCH_VERSION, SensitiveBatchError,
  sensitiveBatchAtSchema, sensitiveBatchActorSchema, sensitiveBatchJournalSchema,
  sensitiveBatchPlanSchema,
  type SensitiveBatchJournal, type SensitiveBatchPlan, type SensitiveBatchRequest,
} from '../../shared/batch-contract.ts';
import { SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISION_UNDECIDED } from '../../shared/decision-contract.ts';
import { SENSITIVE_REVIEW_RISKS } from '../../shared/review-contract.ts';
import {
  appendValidatedDecisionChanges, canonicalDecision, decisionContextDigest, decisionRows, decisionSaltFingerprint, decisionValueDigest,
  parseDecisionJournal, replayDecisions, type DecisionRow,
} from './decision-journal.ts';

export interface BatchInput { actor: string; at: string }

const TOKEN = /^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/;

interface BatchRecord {
  seq: number; batchId: string; kind: string; method: string; axis: string; values: string[];
  actor: string; at: string; affectedCount: number; scopeDigest: string; token: string | null;
  decisionSeqFrom: number; decisionSeqTo: number; decisionDigest: string;
  previousDigest: string | null; digest: string;
}

const sha256Hex = (payload: Buffer): string => createHash('sha256').update(payload).digest('hex');

// Key order must never decide whether two ledgers agree, so the digest is taken
// over a sorted encoding with no incidental whitespace - the same walk the
// engine's `json.dumps(sort_keys=True, separators=(',',':'))` performs.
export const canonicalBatch = canonicalDecision;

// The digest covers every other field, including the link back, so editing a
// batch, dropping one, renaming one or moving two of them around all break the
// chain at a place a reader can point at.
export function batchRecordDigest(record: Record<string, unknown>): string {
  const unsigned: Record<string, unknown> = {};
  for (const key of SENSITIVE_BATCH_RECORD_KEYS) if (key !== 'digest') unsigned[key] = record[key];
  return sha256Hex(Buffer.from(canonicalBatch(unsigned), 'utf8'));
}

export function parseBatchJournal(raw: unknown): SensitiveBatchJournal {
  let ledger: SensitiveBatchJournal;
  try {
    ledger = sensitiveBatchJournalSchema.parse(raw);
  } catch {
    throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
  }
  for (const record of ledger.records)
    if (batchRecordDigest(record as unknown as Record<string, unknown>) !== record.digest)
      throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
  return ledger;
}

export function newBatchJournal(resolutionVersion: unknown, salt: unknown): SensitiveBatchJournal {
  if (typeof resolutionVersion !== 'string' || resolutionVersion.length === 0) throw new SensitiveBatchError();
  return parseBatchJournal({
    batchVersion: SENSITIVE_BATCH_VERSION, decisionsVersion: SENSITIVE_DECISIONS_VERSION,
    resolutionVersion, saltFingerprint: decisionSaltFingerprint(salt), records: [],
  });
}

// The request is checked by hand rather than through the shared schema, and the
// refusals are raised in the engine's own order - kind, method, axis, values,
// the merge's shape, then the token.  A schema tells a caller *that* it failed;
// only an ordered check tells both languages to fail the *same way*, which is
// what makes "the two sides refuse the same input by the same name" a claim the
// acceptance can compare instead of a list of codes both sides happen to know
// (`values: []` and a repeated value are both `INPUT_INVALID`, not two codes).
const MAX_VALUES = SENSITIVE_BATCH_MAX_VALUES;
const MAX_VALUE_LENGTH = SENSITIVE_BATCH_MAX_VALUE_LENGTH;

function requestOf(raw: unknown): SensitiveBatchRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SensitiveBatchError();
  const entry = raw as Record<string, unknown>;
  if (Object.keys(entry).length !== SENSITIVE_BATCH_REQUEST_KEYS.length
    || SENSITIVE_BATCH_REQUEST_KEYS.some((key) => !(key in entry))) throw new SensitiveBatchError();
  const { kind, method, axis, values, token } = entry;
  if (kind !== 'merge' && kind !== 'replace') throw new SensitiveBatchError('SENSITIVE_BATCH_KIND_INVALID');
  if (method !== 'confirm' && method !== 'token') throw new SensitiveBatchError('SENSITIVE_BATCH_KIND_INVALID');
  if (!(SENSITIVE_BATCH_AXES as readonly unknown[]).includes(axis))
    throw new SensitiveBatchError('SENSITIVE_BATCH_AXIS_INVALID');
  if (!Array.isArray(values) || values.length === 0 || values.length > MAX_VALUES)
    throw new SensitiveBatchError();
  const seen = new Set<string>();
  for (const value of values) {
    // A repeated value is refused rather than de-duplicated: two callers who
    // selected the same set must produce the same batch, and "select this
    // twice" is not a way to say it once.
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_VALUE_LENGTH || seen.has(value))
      throw new SensitiveBatchError();
    seen.add(value);
  }
  // A merge of one entity with itself, or one asked to accept the engine's
  // suggestion for each side, is not a merge: the first asserts no identity,
  // and the second would leave two entities with two tokens while calling them
  // one person.
  if (kind === SENSITIVE_BATCH_MERGE_KIND
    && (axis !== 'entity' || values.length < 2 || method !== 'token'))
    throw new SensitiveBatchError('SENSITIVE_BATCH_MERGE_INCOMPLETE');
  if (method === 'token') {
    if (typeof token !== 'string' || !TOKEN.test(token))
      throw new SensitiveBatchError('SENSITIVE_BATCH_TOKEN_INVALID');
  } else if (token !== null) {
    throw new SensitiveBatchError('SENSITIVE_BATCH_TOKEN_INVALID');
  }
  return { kind, method, axis, values: values as string[],
    token: method === 'token' ? token as string : null } as SensitiveBatchRequest;
}

function selectedRows(rows: readonly DecisionRow[], request: SensitiveBatchRequest): DecisionRow[] {
  const wanted = new Set(request.values);
  if (request.axis === 'row') {
    const held = new Set(rows.map((row) => row.rowId));
    if (request.values.some((value) => !held.has(value))) throw new SensitiveBatchError('SENSITIVE_BATCH_TARGET_UNKNOWN');
    return rows.filter((row) => wanted.has(row.rowId));
  }
  if (request.axis === 'risk') {
    if (request.values.some((value) => !(SENSITIVE_REVIEW_RISKS as readonly string[]).includes(value)))
      throw new SensitiveBatchError();
    return rows.filter((row) => wanted.has(row.risk));
  }
  const field = request.axis === 'entity' ? 'entityId' : request.axis === 'category' ? 'categoryId' : 'documentId';
  const held = new Set(rows.map((row) => row[field] as string | null));
  if (request.values.some((value) => !held.has(value))) throw new SensitiveBatchError('SENSITIVE_BATCH_TARGET_UNKNOWN');
  return rows.filter((row) => wanted.has(row[field] as string));
}

// The entity an id belongs to once the declared merges are followed.  The whole
// chain is walked, because a merge of a merge is still one person; a cycle is
// refused rather than followed.
export function canonicalEntity(merges: Record<string, string>, entityId: string | null): string | null {
  if (entityId === null) return null;
  const seen = new Set<string>();
  let current = entityId;
  while (current in merges) {
    if (seen.has(current)) throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
    seen.add(current);
    current = merges[current];
  }
  return current;
}

export interface BatchState {
  merges: Record<string, string>;
  mergedGroups: { into: string; from: string[] }[];
  stats: { batchCount: number; byKind: Record<string, number>; mergedEntityCount: number; affectedCount: number };
}

function mergeEntities(merges: Record<string, string>, values: string[]) {
  const root = canonicalEntity(merges, values[0])!;
  for (const value of values.slice(1)) {
    const other = canonicalEntity(merges, value)!;
    if (other !== root) merges[other] = root;
  }
  return root;
}

// The ledger as a state: the merges it declares, and its own account of what it
// did.  A batch's decision window must name records the trail really holds, and
// the last of them must digest to what the batch recorded - without which a
// batch could claim to have produced decisions that were replaced afterwards.
export function replayBatches(batchJournal: unknown, decisionJournal: unknown): BatchState {
  const current = parseBatchJournal(batchJournal);
  const trail = parseDecisionJournal(decisionJournal);
  if (current.saltFingerprint !== trail.saltFingerprint) throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
  const merges: Record<string, string> = {};
  for (const record of current.records as unknown as BatchRecord[]) {
    const window = trail.records.slice(record.decisionSeqFrom - 1, record.decisionSeqTo);
    if (window.length !== record.affectedCount || window[window.length - 1].digest !== record.decisionDigest)
      throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
    if (record.kind === SENSITIVE_BATCH_MERGE_KIND) {
      mergeEntities(merges, record.values);
    }
  }
  const byKind: Record<string, number> = {};
  for (const record of current.records as unknown as BatchRecord[])
    byKind[record.kind] = (byKind[record.kind] ?? 0) + 1;
  const groups = new Map<string, string[]>();
  for (const alias of Object.keys(merges)) {
    const root = canonicalEntity(merges, alias)!;
    groups.set(root, [...(groups.get(root) ?? []), alias]);
  }
  return {
    merges,
    mergedGroups: [...groups.entries()].sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([into, from]) => ({ into, from: [into, ...from].sort() })),
    stats: { batchCount: current.records.length, byKind, mergedEntityCount: groups.size,
      affectedCount: (current.records as unknown as BatchRecord[])
        .reduce((total, record) => total + record.affectedCount, 0) },
  };
}

// A name for exactly what the preview enumerated.  Over the affected
// occurrences only, and over the value at each of them as well as what each
// becomes: a scope that named only row ids would still match after a row was
// decided and dropped out of the affected set, and the confirmation would then
// apply a shorter act than the one that was read.
function scopeDigestOf(items: readonly Record<string, unknown>[]): string {
  return sha256Hex(Buffer.from(canonicalBatch(items.map((item) => ({
    rowId: item.rowId, valueDigest: item.valueDigest, contextDigest: item.contextDigest,
    nextKind: item.nextKind, nextToken: item.nextToken,
  }))), 'utf8'));
}

// What a batch would change, enumerated, with nothing written anywhere.  The
// plan takes no actor and no clock, so the preview a lawyer reads and the act
// they confirm are computed by the same code from the same inputs, and the only
// thing that can move between them is the case itself - which is what makes the
// scope digest worth checking.
export function planBatch(listing: unknown, decisionJournal: unknown, batchJournal: unknown,
  rawRequest: unknown, salt: unknown): SensitiveBatchPlan {
  const request = requestOf(rawRequest);
  const rows = decisionRows(listing);
  const journal = parseDecisionJournal(decisionJournal);
  if (decisionSaltFingerprint(salt) !== journal.saltFingerprint) throw new SensitiveBatchError();
  const view = replayDecisions(decisionJournal, listing, salt);
  const entryOf = new Map(view.entries.map((entry) => [entry.rowId, entry]));
  let selected = selectedRows(rows, request);
  if (selected.length === 0) throw new SensitiveBatchError('SENSITIVE_BATCH_SELECTION_EMPTY');
  const previousMerges = replayBatches(batchJournal, decisionJournal).merges;
  const merges = { ...previousMerges };
  let mergeRoot: string | null = null;
  if (request.kind === SENSITIVE_BATCH_MERGE_KIND) {
    mergeRoot = mergeEntities(merges, request.values);
    selected = rows.filter(row => canonicalEntity(merges, row.entityId) === mergeRoot);
  }

  const affected: Record<string, unknown>[] = [];
  const unchanged: Record<string, unknown>[] = [];
  const nextOf = new Map<string, string>();
  for (const row of selected) {
    const entry = entryOf.get(row.rowId)!;
    let nextKind: 'confirm' | 'edit';
    let nextToken: string;
    if (request.method === 'confirm') {
      // There is nothing to accept here, and treating "confirm" as "keep" is
      // exactly the collapse the per-row vocabulary refuses.
      if (row.suggestedToken === null) throw new SensitiveBatchError('SENSITIVE_BATCH_UNPLACED_SELECTED');
      nextKind = 'confirm';
      nextToken = row.suggestedToken;
    } else {
      nextKind = 'edit';
      nextToken = request.token as string;
    }
    nextOf.set(row.rowId, nextToken);
    const item = {
      rowId: row.rowId, documentId: row.documentId, categoryId: row.categoryId, entityId: row.entityId,
      risk: row.risk, start: row.start, end: row.end, stateBefore: entry.state, tokenBefore: entry.token,
      nextKind, nextToken, valueDigest: decisionValueDigest(salt, row.categoryId, row.text),
      contextDigest: decisionContextDigest(row, listing, nextKind,
        nextKind === 'edit' ? nextToken : null),
    };
    // A row already carrying the token that is about to be applied is selected
    // but not changed, and the two are counted apart: "twenty matched, nineteen
    // changed" and "twenty changed" are different statements to sign.
    // Matching-word edits may have produced the same printed token with no
    // declaration of identity. The merge still changes these rows' owner.
    const ownerChanged = mergeRoot !== null && canonicalEntity(previousMerges, row.entityId) !== mergeRoot;
    if (entry.token === nextToken && !ownerChanged) unchanged.push({ ...item, reason: 'already-in-force' });
    else affected.push(item);
  }

  // An explicit occurrence override may already exist elsewhere. Check every
  // case row for collisions involving the entities or aliases this act changes.
  const ownerKey = (row: DecisionRow) => row.entityId === null
    ? `row:${row.rowId}` : `entity:${canonicalEntity(merges, row.entityId)}`;
  const changedRows = selected.filter(row => nextOf.get(row.rowId) !== entryOf.get(row.rowId)!.token);
  const changedOwners = new Set(changedRows.map(ownerKey));
  const changedTokens = new Set(changedRows.map(row => nextOf.get(row.rowId)));
  const owner = new Map<string, string>();
  const tokenOf = new Map<string, string>();
  for (const row of rows) {
    const token = nextOf.get(row.rowId) ?? entryOf.get(row.rowId)!.token;
    if (token === null) continue;
    const key = ownerKey(row);
    if (((request.kind === 'merge' || changedTokens.has(token)) && (owner.get(token) ?? key) !== key)
      || ((request.kind === 'merge' || changedOwners.has(key)) && (tokenOf.get(key) ?? token) !== token))
      throw new SensitiveBatchError('SENSITIVE_BATCH_CONFLICT');
    owner.set(token, key);
    tokenOf.set(key, token);
  }

  let undecidedAfter = 0;
  for (const row of rows) {
    const state = nextOf.has(row.rowId)
      ? (request.method === 'confirm' ? 'confirm' : 'edit') : entryOf.get(row.rowId)!.state;
    if (state === SENSITIVE_DECISION_UNDECIDED) undecidedAfter += 1;
  }
  // Spans are sorted by document and then by offset as *numbers*: sorting their
  // written form would put ten before two, and the engine sorts tuples.
  const spans = new Map<string, [string, number, number]>();
  for (const item of affected) {
    const key = `${item.documentId}\u0000${item.start}\u0000${item.end}`;
    spans.set(key, [item.documentId as string, item.start as number, item.end as number]);
  }
  const spanList = [...spans.values()].sort((left, right) =>
    left[0] !== right[0] ? (left[0] < right[0] ? -1 : 1) : left[1] !== right[1] ? left[1] - right[1] : left[2] - right[2]);
  return sensitiveBatchPlanSchema.parse({
    batchVersion: SENSITIVE_BATCH_VERSION, kind: request.kind, method: request.method,
    axis: request.axis, values: request.values, token: request.token,
    merges: Object.fromEntries(Object.entries(merges).sort(([left], [right]) => (left < right ? -1 : 1))),
    affected, unchanged, scopeDigest: scopeDigestOf(affected),
    affectedCount: affected.length, unchangedCount: unchanged.length, selectedCount: selected.length,
    documents: [...new Set(affected.map((item) => item.documentId as string))].sort(),
    categories: [...new Set(affected.map((item) => item.categoryId as string))].sort(),
    entities: [...new Set(selected.map((row) => row.entityId).filter((id): id is string => id !== null))].sort(),
    spans: spanList,
    stateBefore: view.stats.readyToPublish ? 'ready' : 'blocked',
    readyAfter: undecidedAfter === 0, undecidedBefore: view.stats.undecidedCount, undecidedAfter,
  });
}

// Apply a batch, returning both journals rather than changing either.  The scope
// digest is required and is checked before anything is written: the act that is
// recorded is the act that was previewed, or no act at all.  The decisions
// themselves are appended through the ordinary vocabulary, one record per
// affected occurrence, so a batch adds no new way for a decision to enter the
// trail - and the ledger entry that follows is what says those records were one
// act.
export function confirmBatch(listing: unknown, decisionJournal: unknown, batchJournal: unknown,
  request: unknown, scopeDigest: unknown, input: BatchInput, salt: unknown) {
  const current = parseBatchJournal(batchJournal);
  const trail = parseDecisionJournal(decisionJournal);
  if (current.saltFingerprint !== trail.saltFingerprint) throw new SensitiveBatchError();
  if (!sensitiveBatchActorSchema.safeParse(input.actor).success
    || !sensitiveBatchAtSchema.safeParse(input.at).success) throw new SensitiveBatchError();
  if (typeof scopeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(scopeDigest)) throw new SensitiveBatchError();
  const plan = planBatch(listing, decisionJournal, batchJournal, request, salt);
  if (plan.scopeDigest !== scopeDigest) throw new SensitiveBatchError('SENSITIVE_BATCH_SCOPE_STALE');
  if (plan.affectedCount === 0) throw new SensitiveBatchError('SENSITIVE_BATCH_NO_EFFECT');

  const first = trail.records.length + 1;
  // planBatch validated the final state of every affected row together. Applying
  // per-row collision checks here would inspect a half-renamed entity.
  const applied = appendValidatedDecisionChanges(trail, listing, salt, decisionRows(listing),
    plan.affected.map(item => ({ rowId: item.rowId, kind: item.nextKind,
      token: item.nextKind === 'edit' ? item.nextToken : null, revokes: null })), input.actor, input.at);
  const seq = current.records.length + 1;
  if (seq > SENSITIVE_BATCH_MAX_BATCHES) throw new SensitiveBatchError();
  const record: Record<string, unknown> = {
    seq, batchId: `batch-${String(seq).padStart(6, '0')}`, kind: plan.kind, method: plan.method,
    axis: plan.axis, values: [...plan.values], actor: input.actor, at: input.at,
    affectedCount: plan.affectedCount, scopeDigest: plan.scopeDigest, token: plan.token,
    decisionSeqFrom: first, decisionSeqTo: applied.records.length,
    decisionDigest: applied.records[applied.records.length - 1].digest,
    previousDigest: current.records.length
      ? (current.records[current.records.length - 1] as unknown as BatchRecord).digest : null,
    digest: '',
  };
  record.digest = batchRecordDigest(record);
  return {
    decisions: applied,
    batches: parseBatchJournal({ ...current, records: [...current.records, record] }),
    applied: plan,
  };
}

export const encodeBatchJournal = (ledger: unknown): Buffer =>
  Buffer.from(`${canonicalBatch(parseBatchJournal(ledger))}\n`, 'utf8');

export function decodeBatchJournal(bytes: unknown): SensitiveBatchJournal {
  if (!Buffer.isBuffer(bytes)) throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new SensitiveBatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED');
  }
  return parseBatchJournal(parsed);
}
