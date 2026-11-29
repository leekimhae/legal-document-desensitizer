import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sensitiveManualJournalSchema, type SensitiveManualJournal } from '../../shared/manual-contract.ts';
import { canonicalDecision, decisionSaltFingerprint, decisionValueDigest } from './decision-journal.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';

const DIRECTORY = '04_审计与恢复';
const HEADER = 'manual-header.json';
const RECORD = /^manual-(\d{6})-([a-f0-9]{16})\.json$/;
export const MANUAL_TRAIL = Object.freeze({ directory: DIRECTORY, prefixes: Object.freeze([HEADER, 'manual-']) });

const canonical = (value: unknown): string => canonicalDecision(value as never);
const digest = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');
const invalid = (): never => { throw new SidecarError('INVALID_RESPONSE'); };

/** A rule stores the digest of its actual anchor spelling, which may contain
 * layout breaks. There are at most 27 spellings of a four-character name. */
export function manualOwnsReviewValue(rule: { categoryId: string; valueDigest: string },
  row: { categoryId: string; text: string }, salt: string): boolean {
  if (rule.categoryId !== row.categoryId) return false;
  const matches = (text: string) => decisionValueDigest(salt, row.categoryId, text) === rule.valueDigest;
  if (matches(row.text)) return true;
  if (row.categoryId !== 'name'
    || !/^\p{Script=Han}(?:(?:\r?\n)?\p{Script=Han}){1,3}$/u.test(row.text)) return false;
  const [first, ...rest] = Array.from(row.text.replace(/\r?\n/g, ''));
  let spellings = [first];
  for (const character of rest)
    spellings = spellings.flatMap(prefix => ['', '\n', '\r\n'].map(wrap => prefix + wrap + character));
  return spellings.some(matches);
}

/** Count confirmed tokens without running a worker or writing intermediate files.
 * The actual restore replays each active rule against the verified documents. */
export function activeManualTokens(journal: SensitiveManualJournal, reviewVersion: string, salt: string): string[] {
  if (decisionSaltFingerprint(salt) !== journal.saltFingerprint || journal.reviewVersion !== reviewVersion) return invalid();
  const rules = new Map<string, { token: string; seq: number; valueDigest: string; kept: boolean }>();
  for (const row of journal.records) {
    if (row.kind === 'add' && row.token) {
      rules.set(row.ruleId, { token: row.token, seq: row.seq, valueDigest: row.valueDigest, kept: false });
      continue;
    }
    const rule = rules.get(row.ruleId);
    if (!rule || rule.seq !== row.revokes || rule.valueDigest !== row.valueDigest ||
      (row.kind === 'keep' && rule.kept) || (row.kind === 'restore' && !rule.kept)) return invalid();
    if (row.kind === 'revoke') rules.delete(row.ruleId);
    else rule.kept = row.kind === 'keep';
  }
  return [...rules.values()].filter(rule => !rule.kept).map(rule => rule.token);
}

export function manualTrailFiles(input: unknown): { name: string; text: string }[] {
  const journal = sensitiveManualJournalSchema.parse(input);
  const { records, ...header } = journal;
  return [{ name: HEADER, text: `${canonical(header)}\n` }, ...records.map((record) => ({
    name: `manual-${String(record.seq).padStart(6, '0')}-${record.digest.slice(0, 16)}.json`,
    text: `${canonical(record)}\n`,
  }))];
}

async function read(broker: NativePathBroker, caseRoot: string): Promise<SensitiveManualJournal | null> {
  const parent = join(caseRoot, DIRECTORY);
  const info = await broker.inspect(parent);
  if (!info.directory) return invalid();
  const names = (await readdir(parent)).filter((name) => name === HEADER || name.startsWith('manual-')).sort();
  if (names.length > 2001) return invalid();
  if (!names.length) return null;
  if (!names.includes(HEADER)) return invalid();
  const check = { anchor: parent, anchorIdentity: info.identity };
  const parse = async (name: string): Promise<unknown> => {
    const bytes = await broker.read(join(parent, name), check);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { return invalid(); }
  };
  const header = await parse(HEADER);
  const records: unknown[] = [];
  for (const name of names.filter((entry) => entry !== HEADER)) {
    const match = RECORD.exec(name);
    if (!match) return invalid();
    const record = await parse(name);
    if (!record || typeof record !== 'object' || Array.isArray(record)) return invalid();
    const row = record as Record<string, unknown>;
    if (row.seq !== records.length + 1 || row.digest !== digest(Object.fromEntries(
      Object.entries(row).filter(([key]) => key !== 'digest')))
      || String(row.seq).padStart(6, '0') !== match[1]
      || String(row.digest).slice(0, 16) !== match[2]) return invalid();
    records.push(row);
  }
  const parsed = sensitiveManualJournalSchema.safeParse({ ...(header as object), records });
  return parsed.success ? parsed.data : invalid();
}

export class ManualJournalStore {
  private readonly store: Pick<WorkspaceStore,'transaction'>;
  constructor(store: Pick<WorkspaceStore,'transaction'>) { this.store = store; }

  async load(workspaceId: string): Promise<SensitiveManualJournal | null> {
    try {
      return await this.store.transaction(workspaceId, async ({ caseRoot }) => {
        const broker = new NativePathBroker();
        try { return await read(broker, caseRoot); }
        finally { await broker.close(); }
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return invalid();
      throw error;
    }
  }

  async commit(workspaceId: string, input: unknown): Promise<void> {
    const journal = sensitiveManualJournalSchema.parse(input);
    await this.store.transaction(workspaceId, async ({ caseRoot }) => {
      const broker = new NativePathBroker();
      try {
        const parent = join(caseRoot, DIRECTORY);
        const info = await broker.inspect(parent);
        if (!info.directory) return invalid();
        const check = { anchor: parent, anchorIdentity: info.identity };
        const current = await read(broker, caseRoot);
        const previous = current?.records ?? [];
        if (previous.length > journal.records.length) return invalid();
        if (current && canonical({ ...current, records: [] }) !== canonical({ ...journal, records: [] })) return invalid();
        for (let index = 0; index < previous.length; index += 1)
          if (canonical(previous[index]) !== canonical(journal.records[index])) return invalid();
        const files = manualTrailFiles(journal);
        if (!current) await broker.writeNew(join(parent, HEADER), Buffer.from(files[0].text), check);
        for (const file of files.slice(previous.length + 1))
          await broker.writeNew(join(parent, file.name), Buffer.from(file.text), check);
      } finally { await broker.close(); }
    });
  }
}
