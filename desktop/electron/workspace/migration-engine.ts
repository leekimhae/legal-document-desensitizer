import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';
import { migrationParamsSchema, caseEngineResultSchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { bytesDigest, canonicalJson } from '../case/commit-container.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';

const hex = (length: number) => z.string().regex(new RegExp(`^[a-f0-9]{${length}}$`, 'u'));
export const migrationEnvelopeSchema = z.strictObject({
  vaultVersion: z.literal('sensitive-vault-v1'), kdfVersion: z.literal('vault-kdf-v1'),
  cipherVersion: z.literal('vault-cipher-v1'), caseId: z.uuid(), kind: z.literal('mapping'),
  salt: hex(32), nonce: hex(24), tag: hex(32), ciphertext: z.string().min(2).max(700000).regex(/^(?:[a-f0-9]{2})+$/u),
  recordCount: z.number().int().min(1).max(2000), valueCount: z.number().int().min(1).max(20000),
  plaintextBytes: z.number().int().min(1).max(350000),
}).refine(value => value.ciphertext.length === value.plaintextBytes * 2);
const verifiedSchema = z.strictObject({ verified: z.literal(true), sourceEnvelopeSha256: hex(64), targetEnvelopeSha256: hex(64) });
const encryptedSchema = verifiedSchema.extend({ envelope: migrationEnvelopeSchema, receipt: sensitiveVaultReceiptSchema });
export type MigrationEncrypted = z.infer<typeof encryptedSchema>;
export function migrationSecretBundle(old: Buffer, next: Buffer): Buffer {
  if (!Buffer.isBuffer(old) || !Buffer.isBuffer(next) || !old.length || !next.length)
    throw new SidecarError('SENSITIVE_MIGRATION_INVALID');
  if (old.length + next.length + 8 > 4096) throw new SidecarError('RESOURCE_LIMIT');
  const result = Buffer.alloc(8 + old.length + next.length);
  result.write('MIG1', 0, 'ascii'); result.writeUInt32BE(old.length, 4);
  old.copy(result, 8); next.copy(result, 8 + old.length); return result;
}
export interface MigrationEngineDeps { installRoot: string; recoveryRoot: string; onStage?: (stage: string) => void }
/** Pure crypto job: no workspace or publication ACL is granted to the worker. */
export async function runMigrationCalculation(deps: MigrationEngineDeps, raw: z.infer<typeof migrationParamsSchema>,
  oldSecret: Buffer, newSecret: Buffer, signal: AbortSignal): Promise<MigrationEncrypted | z.infer<typeof verifiedSchema>> {
  if (signal.aborted) throw new SidecarError('CANCELLED');
  const params = migrationParamsSchema.parse(raw), jobId = randomUUID();
  const request = sidecarRequestSchema.parse({ protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
    caseId: params.newCaseId, method: 'sensitive.migrate-vault', params, timeoutMs: 600000 });
  if (Buffer.byteLength(JSON.stringify(request)) > 1048576) throw new SidecarError('RESOURCE_LIMIT');
  const bundle = migrationSecretBundle(oldSecret, newSecret);
  try {
    await mkdir(deps.recoveryRoot, { recursive: true });
    const host = new NativeHostTransport(deps.installRoot);
    const pending = superviseConversation(host, request, { workingDirectory: join(deps.installRoot, 'python-core'), signal,
      cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
      onStarted: () => { deps.onStage?.('started'); host.sendSecret(bundle); },
      onPrepared: async () => { deps.onStage?.('prepared'); }, onExited: async () => { deps.onStage?.('exited'); } });
    try { host.send({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }); }
    catch { host.terminate(); }
    const terminal = await pending;
    if (terminal.type !== 'result') throw new SidecarError('INVALID_RESPONSE');
    const result = caseEngineResultSchema.parse(terminal.result);
    const encrypted = params.mode === 'reencrypt' ? encryptedSchema.parse(result.receipt) : null;
    const value = encrypted ?? verifiedSchema.parse(result.receipt);
    const source = migrationEnvelopeSchema.parse(JSON.parse(Buffer.from(params.envelopeBase64, 'base64').toString('utf8')));
    if (source.caseId !== params.oldCaseId || value.sourceEnvelopeSha256 !== bytesDigest(Buffer.from(canonicalJson(source))))
      throw new SidecarError('INVALID_RESPONSE');
    const target = encrypted ? encrypted.envelope : migrationEnvelopeSchema.parse(JSON.parse(
      Buffer.from(params.targetEnvelopeBase64!, 'base64').toString('utf8')));
    if (target.caseId !== params.newCaseId || value.targetEnvelopeSha256 !== bytesDigest(Buffer.from(canonicalJson(target))) ||
      target.salt === source.salt || target.nonce === source.nonce || (encrypted &&
        (encrypted.receipt.caseId !== target.caseId || encrypted.receipt.envelopeSha256 !== value.targetEnvelopeSha256)))
      throw new SidecarError('INVALID_RESPONSE');
    deps.onStage?.('cleaned'); return value;
  } finally { bundle.fill(0); }
}
