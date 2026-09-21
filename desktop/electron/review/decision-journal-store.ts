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
  SENSITIVE_DECISIONS_VERSION, SensitiveDecisionError,
  type SensitiveDecisionJournal,
} from '../../shared/decision-contract.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { canonicalDecision, parseDecisionJournal } from './decision-journal.ts';

const HEADER_NAME = 'decision-header.json';
const RECORD_PATTERN = /^decision-(\d{6})-([a-f0-9]{16})\.json$/;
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
  return [
    { name: HEADER_NAME, text: `${canonicalDecision({ decisionsVersion: parsed.decisionsVersion,
      resolutionVersion: parsed.resolutionVersion, saltFingerprint: parsed.saltFingerprint })}\n` },
    ...(parsed.records as unknown as { seq: number; digest: string }[]).map((record) => ({
      name: `decision-${String(record.seq).padStart(6, '0')}-${record.digest.slice(0, 16)}.json`,
      text: `${canonicalDecision(record)}\n`,
    })),
  ];
}

const headerSchema = z.strictObject({
  decisionsVersion: z.literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: z.string().min(1).max(64),
  saltFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});

export interface DecisionJournalSummary {
  readonly recordCount: number;
  readonly appendedCount: number;
  readonly headDigest: string | null;
}

interface StoredTrail {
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

// Read whatever trail this case already has.  Names that belong to another board
// are ignored; names that claim to be decisions but do not match the pattern are
// refused, because quietly skipping one would silently shorten the history -
// which is the one failure this layout exists to make impossible.
async function readTrail(broker: NativePathBroker, parent: string, parentIdentity: string): Promise<StoredTrail> {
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
    if (!name.startsWith('decision-')) continue;
    const match = RECORD_PATTERN.exec(name);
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
    records.push(record);
  }
  records.sort((left, right) => (left.seq as number) - (right.seq as number));
  return { header, records };
}

export class DecisionJournalStore {
  private readonly store: WorkspaceStore;
  private readonly fault: TrailWriteFault;

  constructor(store: WorkspaceStore, fault: TrailWriteFault = {}) {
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
    return this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const check = { anchor: parent, anchorIdentity: parentInfo.identity };
        const stored = await readTrail(broker, parent, parentInfo.identity);
        const seal = { decisionsVersion: parsed.decisionsVersion, resolutionVersion: parsed.resolutionVersion,
          saltFingerprint: parsed.saltFingerprint };
        // Built once, by the function that owns the naming rule; the seal is its
        // first entry, so neither the header write nor the record loop below spells
        // a name or a byte pattern a second time.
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
        if (stored.header === null) {
          await writeFaulted(HEADER_NAME, files[0].text);
        } else if (canonicalDecision(stored.header) !== canonicalDecision(seal)) {
          throw new SidecarError('INVALID_RESPONSE');
        }
        if (stored.records.length > parsed.records.length) throw new SidecarError('INVALID_RESPONSE');
        for (let index = 0; index < stored.records.length; index += 1)
          if (canonicalDecision(stored.records[index]) !== canonicalDecision(parsed.records[index]))
            throw new SidecarError('INVALID_RESPONSE');
        const appended = files.slice(1 + stored.records.length);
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
    return this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, '04_审计与恢复');
        const parentInfo = await broker.inspect(parent);
        if (!parentInfo.directory) throw new SidecarError('INVALID_RESPONSE');
        const stored = await readTrail(broker, parent, parentInfo.identity);
        // Records with no seal are **damaged**, not "no trail".  The seal is what
        // binds the records to a salt, to a resolution version and to each other's
        // reading; a directory that holds records without it cannot be read as an
        // empty history - and reading it as one would make the next arrival refuse
        // on a *digest* comparison, which is the wrong reason for the right
        // outcome.  Its own test is `case-review-writes.test.mjs`.
        if (stored.header === null && stored.records.length) throw new SidecarError('INVALID_RESPONSE');
        if (stored.header === null) return null;
        return parseDecisionJournal({ ...stored.header, records: stored.records });
      } catch (error) {
        if (error instanceof SensitiveDecisionError) throw new SidecarError('INVALID_RESPONSE');
        throw error;
      } finally {
        await broker.close();
      }
    });
  }
}
