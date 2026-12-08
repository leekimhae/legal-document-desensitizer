import { CASE_CONTAINER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { digestSchema } from '../../shared/case-contract.ts';
import { recoveryRunViewSchema, releaseReviewerSchema } from '../../shared/release-actions-contract.ts';
import { SENSITIVE_RECOVERY_VERSION, SENSITIVE_VAULT_MAX_RECORDS, SENSITIVE_VAULT_MAX_VALUES,
  sensitiveCategoryIdSchema } from '../../shared/sensitive-contract.ts';
import { recoveryStagedViewSchema } from '../../shared/sidecar-contract.ts';
import { canonicalJson, bytesDigest, verifyContainer } from '../case/commit-container.ts';
import { appendLine, readLedger, ADMISSION_CODES } from '../case/commit-store.ts';
import { admit, adjudicate, buildRow, foldLedger, nextSeq, serializeRow, settleRow,
  IDEMPOTENCY_MAX_ROWS, type LedgerRow, type ArtifactObservation } from '../case/idempotency-ledger.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { recoveryArtifactNames } from '../paths/contained-recovery-lease.ts';
import { appendStorageAdmission } from '../case/case-storage.ts';
import { exists } from '../workspace/recovery-io.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { RecoveryRunInput } from './release-recovery-controller.ts';

export const recoveryResultPayloadSchema = z.strictObject({
  caseId: uuidSchema, recoveryVersion: z.literal(SENSITIVE_RECOVERY_VERSION),
  recordCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  categories: z.array(sensitiveCategoryIdSchema).min(1).max(12), warningSha256: digestSchema,
  actor: releaseReviewerSchema, target: recoveryRunViewSchema.shape.target,
});
function fail(code: string): never { throw new SidecarError(code); }
const hashObject = (value: unknown) => bytesDigest(Buffer.from(canonicalJson(value)));
export function recoveryRequestDigest(input: RecoveryRunInput): string {
  const { requestId: _requestId, clientToken: _token, ...semantic } = input;
  return hashObject(semantic);
}
export function verifyRecoveryContainer(raw: Buffer, workspaceId?: string) {
  try { strictJson(new TextDecoder('utf-8', { fatal: true }).decode(raw)); }
  catch { return fail('SENSITIVE_RECOVERY_INPUT_INVALID'); }
  const verified = verifyContainer(raw);
  if (!verified.ok || verified.container.action !== 'recovery.run') fail('SENSITIVE_RECOVERY_INPUT_INVALID');
  const container = verified.container;
  const metadata = recoveryResultPayloadSchema.safeParse(container.resultPayload);
  const payload = z.strictObject({ caseId: uuidSchema, recoveryVersion: z.literal(SENSITIVE_RECOVERY_VERSION),
    records: z.array(z.strictObject({ token: z.string().min(1), categoryId: sensitiveCategoryIdSchema,
      values: z.array(z.string().min(1)).min(1).max(SENSITIVE_VAULT_MAX_VALUES) })).min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  }).safeParse(container.payload);
  if (!metadata.success || !payload.success || metadata.data.caseId !== payload.data.caseId ||
      workspaceId !== undefined && metadata.data.caseId !== workspaceId ||
      metadata.data.recordCount !== payload.data.records.length ||
      metadata.data.valueCount !== payload.data.records.reduce((sum, row) => sum + row.values.length, 0) ||
      canonicalJson(metadata.data.categories) !== canonicalJson([...new Set(payload.data.records.map(row => row.categoryId))].sort()) ||
      container.stableDigest !== hashObject(metadata.data)) fail('SENSITIVE_RECOVERY_INPUT_INVALID');
  return { container, metadata: metadata.data, records: payload.data.records };
}
async function artifact(broker: NativePathBroker, root: string, path: string): Promise<ArtifactObservation> {
  if (!await exists(path)) return { kind: 'absent' };
  const anchor = await broker.inspect(root);
  return { kind: 'bytes', bytes: await broker.readBounded(path, { anchor: root,
    anchorIdentity: anchor.identity, maxBytes: CASE_CONTAINER_MAX_BYTES }) };
}
async function rowsInLock(broker: NativePathBroker, root: string): Promise<LedgerRow[]> {
  const ledger = await readLedger(broker, root);
  if (!ledger.ok) fail(ledger.code);
  return ledger.rows;
}
function accepted(row: LedgerRow) {
  const parsed = z.strictObject({ view: recoveryRunViewSchema, metadata: recoveryResultPayloadSchema }).safeParse(row.acceptedResult);
  if (!parsed.success || parsed.data.view.operationId !== row.operationId ||
      parsed.data.metadata.caseId !== row.workspaceId ||
      parsed.data.view.recordCount !== parsed.data.metadata.recordCount ||
      parsed.data.view.valueCount !== parsed.data.metadata.valueCount ||
      parsed.data.view.target !== parsed.data.metadata.target) fail('IDEMPOTENCY_DIVERGENCE');
  return parsed.data;
}

/** Main writes only intention/settlement rows. The engine owns staging and the
 * atomic business write; V1-V4 are reused to reconcile its single container. */
export async function openRecoveryIntent(broker: NativePathBroker, root: string,
  input: RecoveryRunInput, inputDigest: string) {
  const storageCode=await appendStorageAdmission(broker,root,input.workspaceId,input.clientToken);
  if(storageCode)fail(storageCode);
  const names = recoveryArtifactNames(root);
  let rows = await rowsInLock(broker, root);
  let observed = await artifact(broker, root, names.target);
  for (const row of foldLedger(rows).pending.filter(row => row.workspaceId === input.workspaceId && row.action === input.action)) {
    accepted(row);
    const verdict = adjudicate(row, foldLedger(rows), observed);
    if (verdict.block) fail('IDEMPOTENCY_INDETERMINATE');
    if (verdict.settle) {
      if (rows.length >= IDEMPOTENCY_MAX_ROWS) fail('IDEMPOTENCY_LIMIT');
      await appendLine(broker, root, serializeRow(settleRow(row, verdict.settle, nextSeq(rows), observed)));
      rows = await rowsInLock(broker, root);
    }
  }
  const requestDigest = recoveryRequestDigest(input);
  const admission = admit(foldLedger(rows), { workspaceId: input.workspaceId, action: input.action,
    token: input.clientToken, requestDigest });
  if (admission.kind === 'replay') {
    const first = accepted(admission.row);
    const verdict = adjudicate(admission.row, foldLedger(rows), observed);
    if (verdict.divergent || !verdict.resultPayload ||
        canonicalJson(verdict.resultPayload) !== canonicalJson(first.metadata)) fail('IDEMPOTENCY_DIVERGENCE');
    if (observed.kind === 'bytes') {
      const product = verifyRecoveryContainer(observed.bytes, input.workspaceId);
      const witness = [...rows].reverse().find(row => row.state === 'committed' && row.action === input.action &&
        row.workspaceId === input.workspaceId && row.operationId === product.container.operationId);
      if (!witness || witness.intendedWriteDigest !== bytesDigest(observed.bytes) ||
          witness.intendedWriteBytes !== observed.bytes.length ||
          witness.requestDigest !== product.container.requestDigest || witness.inputDigest !== product.container.inputDigest ||
          witness.preStateDigest !== product.container.preStateDigest ||
          canonicalJson(accepted(witness).metadata) !== canonicalJson(product.metadata)) fail('IDEMPOTENCY_DIVERGENCE');
    }
    return { replay: first.view, context: null, begin: async (_: unknown) => fail('DUPLICATE_IN_FLIGHT'),
      complete: async () => first.view };
  }
  if (admission.kind !== 'proceed') fail(ADMISSION_CODES[admission.kind]);
  if (rows.length + 2 > IDEMPOTENCY_MAX_ROWS) fail('IDEMPOTENCY_LIMIT');
  if (observed.kind === 'bytes') verifyRecoveryContainer(observed.bytes, input.workspaceId);
  const context = { operationId: randomUUID(), requestDigest, inputDigest,
    preStateDigest: observed.kind === 'bytes' ? bytesDigest(observed.bytes) : null };
  const preStateBytes = observed.kind === 'bytes' ? observed.bytes.length : null;
  let pending: LedgerRow | null = null;
  return { replay: null, context,
    async begin(raw: unknown): Promise<void> {
      if (pending) fail('DUPLICATE_IN_FLIGHT');
      const stage = recoveryStagedViewSchema.safeParse(raw);
      if (!stage.success || stage.data.operationId !== context.operationId) fail('INVALID_RESPONSE');
      const staged = await artifact(broker, root, names.stage);
      if (staged.kind !== 'bytes' || staged.bytes.length !== stage.data.artifactBytes ||
          bytesDigest(staged.bytes) !== stage.data.artifactSha256) fail('PATH_CHANGED');
      const current = verifyRecoveryContainer(staged.bytes, input.workspaceId);
      if (Object.entries(context).some(([key, value]) => current.container[key as keyof typeof current.container] !== value) ||
          current.container.containerSha256 !== stage.data.containerSha256 ||
          current.metadata.recordCount !== stage.data.recordCount || current.metadata.valueCount !== stage.data.valueCount)
        fail('INVALID_RESPONSE');
      observed = await artifact(broker, root, names.target);
      if ((observed.kind === 'bytes' ? bytesDigest(observed.bytes) : null) !== context.preStateDigest) fail('PATH_CHANGED');
      rows = await rowsInLock(broker, root);
      const view = recoveryRunViewSchema.parse({ operationId: context.operationId,
        containerSha256: current.container.containerSha256, recordCount: current.metadata.recordCount,
        valueCount: current.metadata.valueCount, target: current.metadata.target });
      pending = buildRow({ schemaVersion: 2, seq: nextSeq(rows), token: input.clientToken,
        workspaceId: input.workspaceId, action: input.action, ...context, preStateBytes,
        commitKind: 'replace', intendedWriteBytes: staged.bytes.length, intendedWriteDigest: bytesDigest(staged.bytes),
        acceptedResult: { view, metadata: current.metadata }, state: 'pending', artifactBytes: null,
        artifactDigest: null, resultPayload: {}, stableDigest: null,
        requestId: input.requestId, startedAt: new Date().toISOString(), settledAt: null });
      await appendLine(broker, root, serializeRow(pending));
    },
    async complete() {
      if (!pending) fail('IDEMPOTENCY_RESULT_UNAVAILABLE');
      rows = await rowsInLock(broker, root);
      const current = await artifact(broker, root, names.target);
      const verdict = adjudicate(pending, foldLedger(rows), current);
      if (verdict.apply !== 'committed' || verdict.settle !== 'committed') fail('IDEMPOTENCY_DIVERGENCE');
      if (current.kind !== 'bytes') fail('IDEMPOTENCY_RESULT_UNAVAILABLE');
      verifyRecoveryContainer(current.bytes, input.workspaceId);
      await appendLine(broker, root, serializeRow(settleRow(pending, 'committed', nextSeq(rows), current)));
      return accepted(pending).view;
    },
  };
}
