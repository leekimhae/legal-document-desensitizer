import { PUBLISH_MAX_ENTRIES } from '../../shared/publication-limits.ts';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {signatureRecordV2Schema} from '../../shared/signature-v2-contract.ts';
import { digestSchema } from '../../shared/case-contract.ts';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { releaseReviewerSchema } from '../../shared/release-actions-contract.ts';
import { MAX_CASE_FRAME_BYTES, signatureParamsSchema, sidecarRequestSchema, caseEngineResultSchema }
  from '../../shared/sidecar-contract.ts';
import { SENSITIVE_POLICY_VERSION, SENSITIVE_RULE_SET_VERSION, supportedRecognitionVersionSchema, SENSITIVE_SIGN_RECORD_VERSION }
  from '../../shared/sensitive-contract.ts';
import { canonicalJson } from '../case/commit-container.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';

export const signatureRecordSchema = z.strictObject({
  recordVersion: z.literal(SENSITIVE_SIGN_RECORD_VERSION), releaseId: uuidSchema,
  manifestDigest: digestSchema, reviewer: releaseReviewerSchema,
  ruleSetVersion: supportedRecognitionVersionSchema,
  policyVersion: z.literal(SENSITIVE_POLICY_VERSION), reportDigest: digestSchema,
  reportDocumentCount: z.number().int().min(0), reportRefusedCount: z.literal(0),
  materialCount: z.number().int().min(1).max(PUBLISH_MAX_ENTRIES), materialRoot: digestSchema,
  signedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  correlationId: z.string().min(1).max(64), recordDigest: z.string().regex(/^[a-f0-9]{32}$/u),
});
export const signatureCalculationSchema = z.strictObject({
  record: z.discriminatedUnion('recordVersion',[signatureRecordSchema,signatureRecordV2Schema]), line: z.string().min(1).max(1_048_576),
}).superRefine((reading, ctx) => {
  try {
    if (!reading.line.endsWith('\n') || reading.line.split('\n').length !== 2 ||
        canonicalJson(JSON.parse(reading.line)) !== canonicalJson(reading.record)) throw Error();
    const { recordDigest, ...content } = reading.record;
    if (recordDigest !== createHash('sha256').update(canonicalJson(content)).digest('hex').slice(0, 32)) throw Error();
  } catch { ctx.addIssue({ code: 'custom', message: 'Signature line/digest mismatch' }); }
});

/** This calculation uses only the host's installed read/execute resources.
 * There are no case/material/ledger ACLs and no worker write grant. */
export async function runSignatureCalculation(deps: { installRoot: string; recoveryRoot: string;
  onStage?: (stage: string, percent?: number) => void },
  workspaceId: string, params: z.infer<typeof signatureParamsSchema>, signal: AbortSignal) {
  if (signal.aborted) throw new SidecarError('CANCELLED');
  const jobId = randomUUID();
  const frame = sidecarRequestSchema.parse({ protocolVersion: 1, type: 'request',
    requestId: randomUUID(), jobId, caseId: workspaceId, method: 'sensitive.signature',
    params, timeoutMs: 60_000 });
  if (Buffer.byteLength(JSON.stringify(frame), 'utf8') > MAX_CASE_FRAME_BYTES)
    throw new SidecarError('RESOURCE_LIMIT');
  await mkdir(deps.recoveryRoot, { recursive: true });
  const host = new NativeHostTransport(deps.installRoot);
  deps.onStage?.('preparing');
  const pending = superviseConversation(host, frame, {
    workingDirectory: join(deps.installRoot, 'python-core'), signal,
    cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
    onPrepared: async () => { deps.onStage?.('prepared'); },
    onStarted: () => { deps.onStage?.('started'); },
    onProgress: (stage, percent) => { deps.onStage?.(stage, percent); },
    onExited: async () => { deps.onStage?.('exited'); },
  });
  try { host.send({ protocolVersion: 1, type: 'host.prepare', jobId,
    installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }); }
  catch { host.terminate(); }
  const terminal = await pending;
  deps.onStage?.('cleaned');
  if (terminal.type !== 'result') throw new SidecarError('INVALID_RESPONSE');
  const answer = caseEngineResultSchema.safeParse(terminal.result);
  if (!answer.success) throw new SidecarError('INVALID_RESPONSE');
  const receipt = signatureCalculationSchema.safeParse(answer.data.receipt);
  if (!receipt.success || receipt.data.record.ruleSetVersion !== (params.recognitionVersion ?? SENSITIVE_RULE_SET_VERSION) ||
      receipt.data.record.manifestDigest !== params.manifestSha256 ||
      receipt.data.record.reviewer !== params.reviewer ||
      receipt.data.record.signedAt !== params.signedAt)
    throw new SidecarError('INVALID_RESPONSE');
  if(params.publicationBinding){const record=signatureRecordV2Schema.safeParse(receipt.data.record);
    if(!record.success||Object.entries(params.publicationBinding).some(([key,value])=>
      record.data[key as keyof typeof params.publicationBinding]!==value))throw new SidecarError('INVALID_RESPONSE');
  }else if(receipt.data.record.recordVersion!==SENSITIVE_SIGN_RECORD_VERSION)throw new SidecarError('INVALID_RESPONSE');
  return receipt.data;
}
