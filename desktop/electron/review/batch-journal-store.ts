// Where the batch ledgers live on disk: one immutable file per act, in the same
// directory as the decision trail and in the same shape.
//
// `batch-journal.ts` decides what a batch is; this module decides where it goes.
// It is a deliberate copy of `decision-journal-store.ts` rather than a shared
// abstraction, and the reason is the reason the two ledgers are separate at all:
// a batch claims a *window* of decision records (`decisionSeqFrom`..`decisionSeqTo`
// plus the digest of the last of them, checked by `replayBatches`), so the batch
// files have to be separable from the decision files at the file-system level.
// Two ledgers sharing a directory is fine; two ledgers sharing a *naming scheme*
// would make "which of these is the window's owner" a question about file names.
//
//  04_审计与恢复/batch-header.json                 the case seal, written once
//  04_审计与恢复/batch-000001-<digest16>.json      one act
//  04_审计与恢复/batch-000002-<digest16>.json      the next one
//
// The four rules are the decision store's, for the same four reasons:
//
//  * a record is written with `writeNew`, so a re-used name fails instead of
//    overwriting an act somebody already confirmed;
//  * the name repeats the sequence number and the first 16 hex digits of the
//    record's own digest, so *renaming* a file is caught even though its
//    contents still verify;
//  * the header is written once and a commit carrying a different case seal is
//    refused, because two cases may never share one trail directory and a
//    different salt would digest the same value into a name that binds nothing;
//  * the on-disk records must be a *prefix* of the ledger being committed - a
//    caller holding a ledger that disagrees with the directory is not behind or
//    ahead, it is holding a different history.
//
// This is the shape the user chose for WB-03's second decision (the directory
// append, with "the disk records are a prefix of the ledger being committed" as
// the integrity rule), so that "the history was not rewritten" is a property of
// the directory rather than a discipline of the code that writes to it.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  SENSITIVE_BATCH_VERSION, SensitiveBatchError,
  type SensitiveBatchJournal,
} from '../../shared/batch-contract.ts';
// `batch-contract.ts` imports this one without re-exporting it, and the seal has
// to name the decisions version the window was taken against.
import { SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISIONS_V1 } from '../../shared/decision-contract.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { canonicalBatch, parseBatchJournal } from './batch-journal.ts';

const HEADER_NAME = 'batch-header.json';
const RECORD_PATTERN = /^batch-(\d{6})-([a-f0-9]{16})\.json$/;
const MAX_FILES = 20_008;

/** What this ledger is, in the terms the commit machinery needs.  See
 *  `DECISION_TRAIL` in `decision-journal-store.ts` for why it is exported rather
 *  than kept private: two ledgers share one directory, and "which files are this
 *  action's" has to be one rule. */
/** A batch's product is *both* trails: confirming an act appends the batch record
 *  and the decision records that act drove, so the set of files this action owns
 *  includes the decision trail.  Saying so here is what makes the batch commit's
 *  pre-state, intended state and measurement describe the same product. */
export const BATCH_TRAIL = Object.freeze({
  directory: '04_审计与恢复',
  prefixes: Object.freeze(['decision-header.json', 'decision-', HEADER_NAME, 'batch-']),
});

/** The complete ledger as the files it should be, seal first.  The one place this
 *  ledger's naming rule and byte spelling are written down. */
export function batchTrailFiles(ledger: unknown): { name: string; text: string }[] {
  const parsed = parseBatchJournal(ledger);
  return [
    { name: HEADER_NAME, text: `${canonicalBatch({ batchVersion: parsed.batchVersion,
      decisionsVersion: parsed.decisionsVersion, resolutionVersion: parsed.resolutionVersion,
      saltFingerprint: parsed.saltFingerprint })}\n` },
    ...(parsed.records as unknown as { seq: number; digest: string }[]).map((record) => ({
      name: `batch-${String(record.seq).padStart(6, '0')}-${String(record.digest).slice(0, 16)}.json`,
      text: `${canonicalBatch(record)}\n`,
    })),
  ];
}

const headerSchema = z.strictObject({
  batchVersion: z.literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: z.enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: z.string().min(1).max(64),
  saltFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});

export interface BatchJournalSummary {
  readonly recordCount: number;
  readonly appendedCount: number;
  readonly headDigest: string | null;
}

interface StoredLedger {
  readonly header: z.infer<typeof headerSchema> | null;
  readonly records: readonly Record<string, unknown>[];
}

/** A fault seam at the production write call site, for the interruption tests only.
 *
 *  A crash is not an exception, and the difference matters: what a crash leaves is a
 *  `pending` line, some of the files written and the rest not.  Reproducing that in
 *  process means *stopping the writer at a chosen file*, at the line where it would
 *  otherwise call the broker - which is where this counter is read.  It is off unless
 *  a caller arms it, it is never armed in production, and it does not model anything:
 *  the serialisation, the file writes and the recovery judgement are all the real
 *  ones, and only the number of files that get written is cut short. */
export interface TrailWriteFault { failAfterWrites?: number }

const decodeJson = (bytes: Buffer): unknown => {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new SidecarError('INVALID_RESPONSE');
  }
};

// Read whatever ledger this case already has.  Names that belong to the decision
// trail, or to any other board, are ignored; names that claim to be batches but
// do not match the pattern are refused, because skipping one quietly would
// silently shorten the history - which is the one failure this layout exists to
// make impossible.
async function readLedger(broker: NativePathBroker, parent: string, parentIdentity: string): Promise<StoredLedger> {
  const check = { anchor: parent, anchorIdentity: parentIdentity };
  const names = (await readdir(parent)).sort();
  if (names.length > MAX_FILES) throw new SidecarError('RESOURCE_LIMIT');
  let header: z.infer<typeof headerSchema> | null = null;
  const records: Record<string, unknown>[] = [];
  for (const name of names) {
    if (name === HEADER_NAME) {
      const parsed = headerSchema.safeParse(decodeJson(await broker.read(join(parent, name), check)));
      if (!parsed.success) throw new SidecarError('INVALID_RESPONSE');
      header = parsed.data;
      continue;
    }
    if (!name.startsWith('batch-')) continue;
    const match = RECORD_PATTERN.exec(name);
    if (!match) throw new SidecarError('INVALID_RESPONSE');
    const raw = decodeJson(await broker.read(join(parent, name), check));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SidecarError('INVALID_RESPONSE');
    const record = raw as Record<string, unknown>;
    // The name has to agree with the record it holds, in both the parts it
    // repeats.
    if (String(record.seq).padStart(6, '0') !== match[1]
      || typeof record.digest !== 'string' || record.digest.slice(0, 16) !== match[2])
      throw new SidecarError('INVALID_RESPONSE');
    records.push(record);
  }
  records.sort((left, right) => (left.seq as number) - (right.seq as number));
  return { header, records };
}

export class BatchJournalStore {
  private readonly store: Pick<WorkspaceStore,'transaction'>;
  private readonly fault: TrailWriteFault;

  constructor(store: Pick<WorkspaceStore,'transaction'>, fault: TrailWriteFault = {}) {
    this.store = store;
    this.fault = fault;
  }

  // Append whatever the caller's ledger has that the directory does not.
  async commit(workspaceId: string, ledger: unknown): Promise<BatchJournalSummary> {
    let parsed: SensitiveBatchJournal;
    try {
      parsed = parseBatchJournal(ledger);
    } catch {
      throw new SidecarError('INVALID_RESPONSE');
    }
    return this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const check = { anchor: parent, anchorIdentity: parentInfo.identity };
        const stored = await readLedger(broker, parent, parentInfo.identity);
        const seal = { batchVersion: parsed.batchVersion, decisionsVersion: parsed.decisionsVersion,
          resolutionVersion: parsed.resolutionVersion, saltFingerprint: parsed.saltFingerprint };
        const files = batchTrailFiles(parsed);
        let written = 0;
        const writeFaulted = async (name: string, text: string): Promise<void> => {
          if (this.fault.failAfterWrites !== undefined && written >= this.fault.failAfterWrites)
            throw new Error(`the write stopped after ${written} file(s)`);
          await broker.writeNew(join(parent, name), Buffer.from(text, 'utf8'), check);
          written += 1;
        };
        if (stored.header === null) {
          await writeFaulted(HEADER_NAME, files[0].text);
        } else if (canonicalBatch(stored.header) !== canonicalBatch(seal)) {
          throw new SidecarError('INVALID_RESPONSE');
        }
        if (stored.records.length > parsed.records.length) throw new SidecarError('INVALID_RESPONSE');
        for (let index = 0; index < stored.records.length; index += 1)
          if (canonicalBatch(stored.records[index]) !== canonicalBatch(parsed.records[index]))
            throw new SidecarError('INVALID_RESPONSE');
        const appended = files.slice(1 + stored.records.length);
        for (const file of appended) await writeFaulted(file.name, file.text);
        return { recordCount: parsed.records.length, appendedCount: appended.length,
          headDigest: parsed.records.length ? String(parsed.records[parsed.records.length - 1].digest) : null };
      } finally {
        await broker.close();
      }
    });
  }

  // The ledger as it stands: structure, sequence, links and every record's own
  // digest.  `null` means this case has no batches yet, which is not the same as
  // a broken ledger.
  async load(workspaceId: string): Promise<SensitiveBatchJournal | null> {
    return this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const stored = await readLedger(broker, parent, parentInfo.identity);
        // Records with no seal are damaged, not "no ledger" - see the same note in
        // `decision-journal-store.load`.  A directory holding acts whose seal is gone
        // cannot be read as a case that has never batched anything.
        if (stored.header === null && stored.records.length) throw new SidecarError('INVALID_RESPONSE');
        if (stored.header === null) return null;
        return parseBatchJournal({ ...stored.header, records: stored.records });
      } catch (error) {
        if (error instanceof SensitiveBatchError) throw new SidecarError('INVALID_RESPONSE');
        throw error;
      } finally {
        await broker.close();
      }
    });
  }
}
