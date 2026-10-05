import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { atomicWrite } from '../workspace/atomic-file.ts';
import { exists } from '../workspace/recovery-io.ts';
import { PathError } from '../paths/native-broker.ts';

export const DECISION_WITNESS_SECTION = '00_任务配置';
export const DECISION_WITNESS_NAME = 'decision-generation.json';
export const DECISION_WITNESS_RELATIVE = `${DECISION_WITNESS_SECTION}/${DECISION_WITNESS_NAME}`;

export interface DecisionWitness {
  schemaVersion: 1;
  currentGeneration: 2;
  workspaceId: string;
  saltFingerprint: string;
  v1HeaderPresent: boolean;
  v1RecordCount: number;
  v1HeadDigest: string | null;
}

const HEX = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_.-]{1,64}$/;
const KEYS = ['currentGeneration', 'saltFingerprint', 'schemaVersion',
  'v1HeadDigest', 'v1HeaderPresent', 'v1RecordCount', 'workspaceId'];
const pathOf = (root: string): string => join(root, DECISION_WITNESS_SECTION, DECISION_WITNESS_NAME);

export function decisionWitnessText(record: DecisionWitness): string {
  return `${JSON.stringify(Object.fromEntries(Object.entries(record)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)))}\n`;
}

function classify(value: unknown): DecisionWitness | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).sort().join() !== KEYS.join()
    || raw.schemaVersion !== 1 || raw.currentGeneration !== 2
    || typeof raw.workspaceId !== 'string' || !ID.test(raw.workspaceId)
    || typeof raw.saltFingerprint !== 'string' || !HEX.test(raw.saltFingerprint)
    || typeof raw.v1HeaderPresent !== 'boolean'
    || typeof raw.v1RecordCount !== 'number' || !Number.isInteger(raw.v1RecordCount)
    || raw.v1RecordCount < 0 || raw.v1RecordCount > 20_000
    || (raw.v1HeadDigest !== null && (typeof raw.v1HeadDigest !== 'string' || !HEX.test(raw.v1HeadDigest)))
    || (!raw.v1HeaderPresent && (raw.v1RecordCount !== 0 || raw.v1HeadDigest !== null))
    || (raw.v1RecordCount === 0) !== (raw.v1HeadDigest === null)) return null;
  return raw as unknown as DecisionWitness;
}

export type DecisionWitnessRead =
  | { kind: 'absent' }
  | { kind: 'damaged' }
  | { kind: 'ok'; record: DecisionWitness };

export async function readDecisionWitness(root: string): Promise<DecisionWitnessRead> {
  const path = pathOf(root);
  if (!(await exists(path))) return { kind: 'absent' };
  let text: string;
  try { text = (await readFile(path)).toString('utf8'); }
  catch { return { kind: 'damaged' }; }
  if (!text.endsWith('\n') || text.includes('\r') || text.slice(0, -1).includes('\n'))
    return { kind: 'damaged' };
  let parsed: unknown;
  try { parsed = JSON.parse(text.slice(0, -1)); }
  catch { return { kind: 'damaged' }; }
  const record = classify(parsed);
  return record && decisionWitnessText(record) === text
    ? { kind: 'ok', record } : { kind: 'damaged' };
}

export type DecisionWitnessEnsure = { kind: 'ok'; created: boolean } | { kind: 'refused' };

/** Only the writer may call this, under the case lock, after the append intent is
 * durable and before it writes the v2 header. Readers use readDecisionWitness. */
export async function ensureDecisionWitness(root: string, expected: DecisionWitness): Promise<DecisionWitnessEnsure> {
  if (!classify(expected)) return { kind: 'refused' };
  const existing = await readDecisionWitness(root);
  if (existing.kind === 'damaged') return { kind: 'refused' };
  if (existing.kind === 'ok') return decisionWitnessText(existing.record) === decisionWitnessText(expected)
    ? { kind: 'ok', created: false } : { kind: 'refused' };
  try { await atomicWrite(pathOf(root), decisionWitnessText(expected), 'create'); }
  catch (error) {
    if (!(error instanceof PathError) || error.code !== 'PATH_COLLISION') throw error;
    const reread = await readDecisionWitness(root);
    return reread.kind === 'ok' && decisionWitnessText(reread.record) === decisionWitnessText(expected)
      ? { kind: 'ok', created: false } : { kind: 'refused' };
  }
  return { kind: 'ok', created: true };
}
