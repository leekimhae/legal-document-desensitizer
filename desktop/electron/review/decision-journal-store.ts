// Where the decision trail lives on disk: one immutable file per record.
//
// The engine decides what a decision is; this module decides where it goes.  The
// layout is append-only at the *file system* level rather than by rewriting a
// document, because that is the only shape in which "the history was not
// rewritten" is a property of the directory instead of a property of the code
// that writes it:
//
//   04_审计与恢复/decision-header.json                  the case seal, written once
//   04_审计与恢复/decision-000001-<digest16>.json       one decision
//   04_审计与恢复/decision-000002-<digest16>.json       the next one, including revokes
//
// Three rules follow, and each of them is a refusal rather than a repair:
//
// * a record is written with `writeNew`, so a re-used name fails instead of
//   overwriting a decision someone already made;
// * the file name repeats the sequence number and the first 16 hex digits of the
//   record's digest, so *renaming* a file is caught even though its contents
//   still verify - a trail whose files can be renamed is a trail whose order can
//   be argued with;
// * the header (version, resolution, salt fingerprint) is written once, and a
//   commit carrying a different case seal is refused: two cases may never share
//   one trail directory, and a different salt would digest the same value into a
//   name that binds nothing.
//
// A revoke is appended like any other record, so the file count only ever grows.
// Replaying the directory is what `desktop/electron/review/decision-journal.ts`
// does with the bytes this module reads back, and "the state survived the
// restart" is measured as exactly that: write, close everything, read the
// directory again, and compare the replayed state.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  SENSITIVE_DECISIONS_VERSION, SENSITIVE_DECISIONS_V1, SensitiveDecisionError,
  type SensitiveDecisionJournal,
} from '../../shared/decision-contract.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { canonicalDecision, parseDecisionJournal } from './decision-journal.ts';
import { ensureDecisionWitness, readDecisionWitness,
  type DecisionWitness } from './decision-generation-witness.ts';

const HEADER_NAME = 'decision-header.json';
const V2_HEADER_NAME = 'decision-v2-header.json';
const RECORD_PATTERN = /^decision-(\d{6})-([a-f0-9]{16})\.json$/;
const V2_RECORD_PATTERN = /^decision-v2-(\d{6})-([a-f0-9]{16})\.json$/;
const MAX_FILES = 20_008;

/** What this trail is, in the terms the commit machinery needs: where it lives,
 *  which name is the seal, and which prefix marks its records.  Exported because
 *  `append-store.ts` has to be able to say "the files belonging to *this* action"
 *  over a directory two ledgers share - and a second spelling of that rule is how
 *  the reader and the writer would come to disagree about which files are whose. */
export const DECISION_TRAIL = Object.freeze({
  directory: '04_审计与恢复', prefixes: Object.freeze([HEADER_NAME, 'decision-']),
});

/** The complete trail as the files it should be, header first.  This is the one
 *  place the naming rule and the byte spelling are written down, and both the
 *  writer here and the append commit build their files from it: a name that said
 *  `<seq>` in one place and zero-padded it in the other would make the directory
 *  hold a record nobody could look up by name. */
export function decisionTrailFiles(journal: unknown): { name: string; text: string }[] {
  const parsed = parseDecisionJournal(journal);
  const seal = (version: string) => `${canonicalDecision({ decisionsVersion: version,
    resolutionVersion: parsed.resolutionVersion, saltFingerprint: parsed.saltFingerprint })}\n`;
  const files = (records: readonly { seq: number; digest: string }[], prefix: string) => records.map((record) => ({
    name: `${prefix}${String(record.seq).padStart(6, '0')}-${record.digest.slice(0, 16)}.json`,
    text: `${canonicalDecision(record)}\n`,
  }));
  if (parsed.decisionsVersion === SENSITIVE_DECISIONS_V1)
    return [{ name: HEADER_NAME, text: seal(SENSITIVE_DECISIONS_V1) },
      ...files(parsed.records, 'decision-')];
  return [
    ...(parsed.legacyHeaderPresent ? [
      { name: HEADER_NAME, text: seal(SENSITIVE_DECISIONS_V1) },
      ...files(parsed.records.slice(0, parsed.legacyRecordCount), 'decision-'),
    ] : []),
    { name: V2_HEADER_NAME, text: seal(SENSITIVE_DECISIONS_VERSION) },
    ...files(parsed.records.slice(parsed.legacyRecordCount), 'decision-v2-'),
  ];
}

const headerSchema = z.strictObject({
  decisionsVersion: z.enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: z.string().min(1).max(64),
  saltFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});

export interface DecisionJournalSummary {
  readonly recordCount: number;
  readonly appendedCount: number;
  readonly headDigest: string | null;
}

interface StoredTrail {
  readonly v1Header: z.infer<typeof headerSchema> | null;
  readonly v1Records: readonly Record<string, unknown>[];
  readonly v2Header: z.infer<typeof headerSchema> | null;
  readonly v2Records: readonly Record<string, unknown>[];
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

// Read whatever trail this case already has.  Names that belong to another board
// are ignored; names that claim to be decisions but do not match the pattern are
// refused, because quietly skipping one would silently shorten the history -
// which is the one failure this layout exists to make impossible.
async function readTrail(broker: NativePathBroker, parent: string, parentIdentity: string): Promise<StoredTrail> {
  const check = { anchor: parent, anchorIdentity: parentIdentity };
  const names = (await readdir(parent)).sort();
  if (names.length > MAX_FILES) throw new SidecarError('RESOURCE_LIMIT');
  let v1Header: z.infer<typeof headerSchema> | null = null;
  let v2Header: z.infer<typeof headerSchema> | null = null;
  const v1Records: Record<string, unknown>[] = [];
  const v2Records: Record<string, unknown>[] = [];
  for (const name of names) {
    if (name === HEADER_NAME || name === V2_HEADER_NAME) {
      const parsed = headerSchema.safeParse(decodeJson(await broker.read(join(parent, name), check)));
      const expected = name === HEADER_NAME ? SENSITIVE_DECISIONS_V1 : SENSITIVE_DECISIONS_VERSION;
      if (!parsed.success || parsed.data.decisionsVersion !== expected) throw new SidecarError('INVALID_RESPONSE');
      if (name === HEADER_NAME) v1Header = parsed.data;
      else v2Header = parsed.data;
      continue;
    }
    if (!name.startsWith('decision-')) continue;
    const v2 = name.startsWith('decision-v2-');
    const match = (v2 ? V2_RECORD_PATTERN : RECORD_PATTERN).exec(name);
    if (!match) throw new SidecarError('INVALID_RESPONSE');
    const raw = decodeJson(await broker.read(join(parent, name), check));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SidecarError('INVALID_RESPONSE');
    const record = raw as Record<string, unknown>;
    // The name has to agree with the record it holds, in both the parts it
    // repeats.  A renamed file still verifies as a record; it must not verify as
    // *this* record in *this* position.
    if (String(record.seq).padStart(6, '0') !== match[1]
      || typeof record.digest !== 'string' || record.digest.slice(0, 16) !== match[2])
      throw new SidecarError('INVALID_RESPONSE');
    (v2 ? v2Records : v1Records).push(record);
  }
  v1Records.sort((left, right) => (left.seq as number) - (right.seq as number));
  v2Records.sort((left, right) => (left.seq as number) - (right.seq as number));
  return { v1Header, v1Records, v2Header, v2Records };
}

function witnessFor(workspaceId: string, saltFingerprint: string, stored: StoredTrail): DecisionWitness {
  return { schemaVersion: 1, currentGeneration: 2, workspaceId, saltFingerprint,
    v1HeaderPresent: stored.v1Header !== null, v1RecordCount: stored.v1Records.length,
    v1HeadDigest: stored.v1Records.length
      ? stored.v1Records[stored.v1Records.length - 1].digest as string : null };
}

function same(left: unknown, right: unknown): boolean {
  return canonicalDecision(left) === canonicalDecision(right);
}

export class DecisionJournalStore {
  private readonly store: Pick<WorkspaceStore,'transaction'>;
  private readonly fault: TrailWriteFault;

  constructor(store: Pick<WorkspaceStore,'transaction'>, fault: TrailWriteFault = {}) {
    this.store = store;
    this.fault = fault;
  }

  // Append whatever the caller's trail has that the directory does not.
  //
  // The on-disk records must be a *prefix* of the trail being committed.  A
  // caller holding a trail that disagrees with the directory is not "behind" or
  // "ahead" - it is holding a different history, and appending to it would
  // produce a directory that no single reader could verify.
  async commit(workspaceId: string, journal: unknown): Promise<DecisionJournalSummary> {
    let parsed: SensitiveDecisionJournal;
    try {
      parsed = parseDecisionJournal(journal);
    } catch {
      throw new SidecarError('INVALID_RESPONSE');
    }
    if (parsed.decisionsVersion !== SENSITIVE_DECISIONS_VERSION)
      throw new SidecarError('INVALID_RESPONSE');
    return this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const check = { anchor: parent, anchorIdentity: parentInfo.identity };
        const stored = await readTrail(broker, parent, parentInfo.identity);
        if ((stored.v1Header === null && stored.v1Records.length)
          || (stored.v2Header === null && stored.v2Records.length)
          || (stored.v1Header !== null) !== parsed.legacyHeaderPresent
          || stored.v1Records.length !== parsed.legacyRecordCount)
          throw new SidecarError('INVALID_RESPONSE');
        const v1Seal = { decisionsVersion: SENSITIVE_DECISIONS_V1,
          resolutionVersion: parsed.resolutionVersion, saltFingerprint: parsed.saltFingerprint };
        const v2Seal = { ...v1Seal, decisionsVersion: SENSITIVE_DECISIONS_VERSION };
        if ((stored.v1Header !== null && !same(stored.v1Header, v1Seal))
          || (stored.v2Header !== null && !same(stored.v2Header, v2Seal)))
          throw new SidecarError('INVALID_RESPONSE');
        for (let index = 0; index < stored.v1Records.length; index += 1)
          if (!same(stored.v1Records[index], parsed.records[index])) throw new SidecarError('INVALID_RESPONSE');
        const newRecords = parsed.records.slice(parsed.legacyRecordCount);
        if (stored.v2Records.length > newRecords.length) throw new SidecarError('INVALID_RESPONSE');
        for (let index = 0; index < stored.v2Records.length; index += 1)
          if (!same(stored.v2Records[index], newRecords[index])) throw new SidecarError('INVALID_RESPONSE');
        if (stored.v1Header) {
          try { parseDecisionJournal({ ...stored.v1Header, records: stored.v1Records }); }
          catch { throw new SidecarError('INVALID_RESPONSE'); }
        }
        const witness = await readDecisionWitness(caseRoot);
        if (witness.kind === 'damaged'
          || (witness.kind === 'absent' && stored.v2Header !== null)
          || (witness.kind === 'ok' && stored.v2Header === null))
          throw new SidecarError('INVALID_RESPONSE');
        const expected = witnessFor(workspaceId, parsed.saltFingerprint, stored);
        if (witness.kind === 'ok' && !same(witness.record, expected))
          throw new SidecarError('INVALID_RESPONSE');
        const files = decisionTrailFiles(parsed);
        // Every file this commit writes goes through `writeFaulted`, so the seam is
        // at the call site rather than around it and the count is of real writes.
        let written = 0;
        const writeFaulted = async (name: string, text: string): Promise<void> => {
          if (this.fault.failAfterWrites !== undefined && written >= this.fault.failAfterWrites)
            throw new Error(`the write stopped after ${written} file(s)`);
          await broker.writeNew(join(parent, name), Buffer.from(text, 'utf8'), check);
          written += 1;
        };
        // `append-files` has already written its pending intent. The independent
        // witness is promoted before the first v2 header or record.
        const ensured = await ensureDecisionWitness(caseRoot, expected);
        if (ensured.kind !== 'ok')
          throw new SidecarError('INVALID_RESPONSE');
        if (stored.v2Header === null)
          await writeFaulted(V2_HEADER_NAME, files.find((file) => file.name === V2_HEADER_NAME)!.text);
        const appended = files.filter((file) => V2_RECORD_PATTERN.test(file.name))
          .slice(stored.v2Records.length);
        for (const file of appended) await writeFaulted(file.name, file.text);
        return { recordCount: parsed.records.length, appendedCount: appended.length,
          headDigest: parsed.records.length ? parsed.records[parsed.records.length - 1].digest : null };
      } finally {
        await broker.close();
      }
    });
  }

  // The trail as it stands, verified as far as a trail can be without a case in
  // hand: structure, sequence, links and every record's own digest.  `null` means
  // this case has no decisions yet, which is not the same as a broken trail.
  async load(workspaceId: string): Promise<SensitiveDecisionJournal | null> {
    try {
      return await this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const stored = await readTrail(broker, parent, parentInfo.identity);
        if ((stored.v1Header === null && stored.v1Records.length)
          || (stored.v2Header === null && stored.v2Records.length))
          throw new SidecarError('INVALID_RESPONSE');
        const witness = await readDecisionWitness(caseRoot);
        if (witness.kind === 'damaged'
          || (witness.kind === 'absent' && stored.v2Header !== null)
          || (witness.kind === 'ok' && stored.v2Header === null))
          throw new SidecarError('INVALID_RESPONSE');
        const v1 = stored.v1Header
          ? parseDecisionJournal({ ...stored.v1Header, records: stored.v1Records }) : null;
        if (witness.kind === 'absent') return v1;
        if (!same(witness.record, witnessFor(workspaceId, witness.record.saltFingerprint, stored)))
          throw new SidecarError('INVALID_RESPONSE');
        if (stored.v2Header!.saltFingerprint !== witness.record.saltFingerprint
          || (v1 && (v1.saltFingerprint !== stored.v2Header!.saltFingerprint
            || v1.resolutionVersion !== stored.v2Header!.resolutionVersion)))
          throw new SidecarError('INVALID_RESPONSE');
        return parseDecisionJournal({ ...stored.v2Header,
          legacyHeaderPresent: stored.v1Header !== null,
          legacyRecordCount: stored.v1Records.length,
          records: [...stored.v1Records, ...stored.v2Records] });
      } catch (error) {
        if (error instanceof SensitiveDecisionError) throw new SidecarError('INVALID_RESPONSE');
        throw error;
      } finally {
        await broker.close();
      }
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new SidecarError('INVALID_RESPONSE');
      throw error;
    }
  }
}
