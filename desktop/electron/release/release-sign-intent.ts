import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { releaseSignedSchema } from '../../shared/release-actions-contract.ts';
import { canonicalJson } from '../case/commit-container.ts';
import { appendLine, readLedger } from '../case/commit-store.ts';
import {appendStorageAdmission} from '../case/case-storage.ts';
import {signaturePublicationBindingSchema,type SignaturePublicationBinding} from '../../shared/signature-v2-contract.ts';
import { admit, buildRow, foldLedger, nextSeq, serializeRow, IDEMPOTENCY_MAX_ROWS,
  type LedgerRow } from '../case/idempotency-ledger.ts';
import { exists } from '../workspace/recovery-io.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { ReleaseSignInput } from './release-sign-controller.ts';
import { signatureCalculationSchema } from './release-sign-engine-session.ts';

export const SIGNATURE_ARTIFACT = '04_审计与恢复/release-signatures.jsonl';
const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const refuse = (code: string): never => { throw new SidecarError(code); };
export function signRequestDigest(input: ReleaseSignInput,binding?:SignaturePublicationBinding): string {
  const { requestId: _requestId, clientToken: _token, ...semantic } = input;
  return sha(canonicalJson(binding?{...semantic,publicationBinding:binding}:semantic));
}
export async function readSignatureLedger(broker: NativePathBroker, caseRoot: string): Promise<Buffer | null> {
  const path = join(caseRoot, ...SIGNATURE_ARTIFACT.split('/'));
  if (!await exists(path)) return null;
  const root = await broker.inspect(caseRoot);
  return await broker.read(path, { anchor: caseRoot, anchorIdentity: root.identity, maxBytes: 1_048_576 });
}
async function rowsInLock(broker: NativePathBroker, root: string): Promise<LedgerRow[]> {
  const reading = await readLedger(broker, root);
  if (!reading.ok) return refuse(reading.code);
  return reading.rows;
}
function accepted(row: LedgerRow) {
  const result = releaseSignedSchema.safeParse(row.acceptedResult.result);
  const line = row.acceptedResult.line;
  if (!result.success || typeof line !== 'string') return refuse('IDEMPOTENCY_DIVERGENCE');
  const calculation = signatureCalculationSchema.safeParse({ line, record: JSON.parse(line) });
  if (!calculation.success || row.intendedWriteBytes !== Buffer.byteLength(line) ||
      row.intendedWriteDigest !== sha(Buffer.from(line))) return refuse('IDEMPOTENCY_DIVERGENCE');
  const record = calculation.data.record;
  if (result.data.releaseId !== record.releaseId || result.data.manifestSha256 !== record.manifestDigest ||
      result.data.safetyReportDigest !== record.reportDigest || result.data.reviewer !== record.reviewer ||
      result.data.signedAt !== record.signedAt || result.data.recordDigest !== record.recordDigest)
    return refuse('IDEMPOTENCY_DIVERGENCE');
  return { result: result.data, line: Buffer.from(line) };
}
function observesSegment(row: LedgerRow, bytes: Buffer | null): boolean {
  const expected = accepted(row);
  const offset = row.preStateBytes ?? 0;
  if (bytes === null || bytes.length < offset + expected.line.length) return false;
  const prefix = bytes.subarray(0, offset);
  if (row.preStateDigest !== null && sha(prefix) !== row.preStateDigest) return false;
  return bytes.subarray(offset, offset + expected.line.length).equals(expected.line);
}

/** Append intents use the existing row/admission/CAS primitives in the same
 * case critical section. Recovery compares the exact appended segment and its
 * old prefix, so later signatures do not erase a prior intent's proof. */
export async function openSignIntent(broker: NativePathBroker, caseRoot: string, input: ReleaseSignInput,binding?:SignaturePublicationBinding) {
  if(binding)signaturePublicationBindingSchema.parse(binding);
  const storageCode=await appendStorageAdmission(broker,caseRoot,input.workspaceId,input.clientToken);
  if(storageCode)return refuse(storageCode);
  let rows = await rowsInLock(broker, caseRoot);
  const before = await readSignatureLedger(broker, caseRoot);
  const fold = foldLedger(rows);
  async function settle(row: LedgerRow, state: 'committed' | 'abandoned'): Promise<void> {
    rows = await rowsInLock(broker, caseRoot);
    if (foldLedger(rows).settled.has(row.operationId)) return;
    if (rows.length >= IDEMPOTENCY_MAX_ROWS) return refuse('IDEMPOTENCY_LIMIT');
    const payload = state === 'committed' ? accepted(row).result : {};
    await appendLine(broker, caseRoot, serializeRow(buildRow({ ...row, seq: nextSeq(rows), state,
      artifactBytes: state === 'committed' ? row.intendedWriteBytes : null,
      artifactDigest: state === 'committed' ? row.intendedWriteDigest : null,
      resultPayload: payload, stableDigest: state === 'committed' ? sha(canonicalJson(payload)) : null,
      settledAt: new Date().toISOString() })));
  }
  for (const row of fold.pending.filter(row => row.workspaceId === input.workspaceId && row.action === 'release.sign')) {
    if (observesSegment(row, before)) await settle(row, 'committed');
    else if ((before === null && row.preStateDigest === null) ||
             (before !== null && before.length === row.preStateBytes && sha(before) === row.preStateDigest))
      await settle(row, 'abandoned');
    else return refuse('IDEMPOTENCY_INDETERMINATE');
  }
  // Validate the whole ledger, including unrelated releases, before any replay.
  if (before !== null && before.length > 0) {
    // Keep truncation outside the parser catch: malformed complete JSON is a
    // different refusal. Preserve the original ledger; record no raw content.
    if (before.at(-1) !== 10) {
      const anchor = await broker.inspect(caseRoot);
      const receipt = { schemaVersion: 1, action: 'release.sign',
        code: 'SENSITIVE_SIGN_LEDGER_TRUNCATED', requestId: input.requestId,
        detectedAt: new Date().toISOString(), ledgerBytes: before.length, ledgerSha256: sha(before) };
      await broker.writeNew(join(caseRoot, '04_审计与恢复', `signature-refusal-${randomUUID()}.json`),
        Buffer.from(JSON.stringify(receipt) + '\n'),
        { anchor: caseRoot, anchorIdentity: anchor.identity });
      return refuse('SENSITIVE_SIGN_LEDGER_TRUNCATED');
    }
    try {
      const ids = new Set<string>();
      for (const text of new TextDecoder('utf-8', { fatal: true }).decode(before).slice(0, -1).split('\n')) {
        const reading = signatureCalculationSchema.safeParse({ line: `${text}\n`, record: JSON.parse(text) });
        if(!reading.success)return refuse('SENSITIVE_SIGN_LEDGER_INVALID');
        const record=reading.data.record,key=record.recordVersion==='release-signature-v2'
          ?[record.recordVersion,record.workspaceId,record.epochId,record.headDigest].join(':'):record.releaseId;
        if(ids.has(key))return refuse('SENSITIVE_SIGN_LEDGER_INVALID');ids.add(key);
      }
    } catch { return refuse('SENSITIVE_SIGN_LEDGER_INVALID'); }
  }
  rows = await rowsInLock(broker, caseRoot);
  const requestDigest = signRequestDigest(input,binding);
  const decision = admit(foldLedger(rows), { workspaceId: input.workspaceId, action: input.action,
    token: input.clientToken, requestDigest });
  if (decision.kind === 'token-reused') return refuse('IDEMPOTENCY_TOKEN_REUSED');
  if (decision.kind === 'limit' || rows.length + 2 > IDEMPOTENCY_MAX_ROWS) return refuse('IDEMPOTENCY_LIMIT');
  if (decision.kind !== 'proceed' && decision.kind !== 'replay') return refuse('IDEMPOTENCY_INDETERMINATE');
  const replay = decision.kind === 'replay' ? accepted(decision.row).result : null;
  if (decision.kind === 'replay' && (!observesSegment(decision.row, before) ||
      decision.row.stableDigest !== sha(canonicalJson(replay)))) return refuse('IDEMPOTENCY_DIVERGENCE');
  let pending: LedgerRow | null = null;
  const operationId = randomUUID();
  return { replay, before, operationId,hasPending:()=>pending!==null,
    async begin(raw: unknown, inputDigest: string): Promise<void> {
      if (replay !== null || pending !== null) return refuse('DUPLICATE_IN_FLIGHT');
      const parsed = signatureCalculationSchema.safeParse(raw);
      if (!parsed.success) return refuse('INVALID_RESPONSE');
      const record = parsed.data.record;
      if(binding&&(record.recordVersion!=='release-signature-v2'||Object.entries(binding).some(([key,value])=>
        record[key as keyof SignaturePublicationBinding]!==value)))return refuse('INVALID_RESPONSE');
      if(!binding&&record.recordVersion!=='release-signature-v1')return refuse('INVALID_RESPONSE');
      const result = releaseSignedSchema.parse({ releaseId: record.releaseId,
        manifestSha256: record.manifestDigest, safetyReportDigest: record.reportDigest,
        reviewer: record.reviewer, signedAt: record.signedAt, recordDigest: record.recordDigest });
      if (result.releaseId !== input.releaseId || result.manifestSha256 !== input.manifestSha256 ||
          result.safetyReportDigest !== input.safetyReportDigest || result.reviewer !== input.reviewer)
        return refuse('INVALID_RESPONSE');
      const current = await readSignatureLedger(broker, caseRoot);
      if ((current === null) !== (before === null) ||
          current !== null && before !== null && !current.equals(before)) return refuse('PATH_CHANGED');
      rows = await rowsInLock(broker, caseRoot);
      pending = buildRow({ schemaVersion: 2, seq: nextSeq(rows), token: input.clientToken,
        workspaceId: input.workspaceId, action: input.action, operationId, requestDigest,
        inputDigest, preStateDigest: before === null ? null : sha(before), preStateBytes: before?.length ?? null,
        commitKind: 'append', intendedWriteBytes: Buffer.byteLength(parsed.data.line),
        intendedWriteDigest: sha(Buffer.from(parsed.data.line)), acceptedResult: { result, line: parsed.data.line },
        state: 'pending', artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
        requestId: input.requestId, startedAt: new Date().toISOString(), settledAt: null });
      await appendLine(broker, caseRoot, serializeRow(pending));
    },
    async complete() {
      if (pending === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
      const current = await readSignatureLedger(broker, caseRoot);
      if (!observesSegment(pending, current)) return refuse('IDEMPOTENCY_DIVERGENCE');
      await settle(pending, 'committed');
      return accepted(pending).result;
    },
  };
}
