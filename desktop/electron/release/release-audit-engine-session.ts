import { MAX_CASE_FRAME_BYTES, MAX_FRAME_BYTES } from '../../shared/sidecar-contract.ts';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { CaseController } from '../case/case-controller.ts';
import { bytesDigest, canonicalJson, verifyContainer } from '../case/commit-container.ts';
import { CASE_ARTIFACTS } from '../case/commit-store.ts';
import { readCaseContainerBytes, registeredCaseStorage } from '../case/case-storage.ts';
import { SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { nativeSecretPrompt } from '../case/secret-prompt.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import { exists } from '../workspace/recovery-io.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { auditEntryViewSchema, auditReadViewSchema, auditVerifyViewSchema,
  auditEntityProjectionSchema, auditDocumentProjectionSchema } from '../../shared/release-audit-contract.ts';
import { scrubAuditText, sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';
import { caseEngineResultSchema, sidecarRequestSchema, auditVerifyParamsSchema } from '../../shared/sidecar-contract.ts';
import type { AuditReadInput, AuditVerifyInput } from './release-audit-controller.ts';

export interface ReleaseAuditEngineDeps {
  store: WorkspaceStore; installRoot: string; recoveryRoot: string;
  caseController: Pick<CaseController, 'withReleasePointerScope'>;
  collectSecret?: (signal: AbortSignal) => Promise<Buffer | null>;
  calculation?: typeof runAuditCalculation;
  onStage?: (stage: string, pid?: number) => void;
}
function fail(code: string): never { throw new SidecarError(code); }
async function readFixed(broker: NativePathBroker, root: string, relative: string, optional = false, maxBytes = 1_048_576) {
  const path = join(root, ...relative.split('/'));
  if (optional && !(await exists(path))) return null;
  const anchor = await broker.inspect(root);
  try { return await broker.read(path, { anchor: root, anchorIdentity: anchor.identity, maxBytes }); }
  catch (error) { if (error instanceof PathError && error.code === 'PATH_LIMIT') fail('RESOURCE_LIMIT'); throw error; }
}
function parsedContainer(raw: Buffer) {
  try {
    const parsed = strictJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
    const current = verifyContainer(raw);
    if (!current.ok || canonicalJson(current.container) !== canonicalJson(parsed)) fail('SENSITIVE_INTEGRITY_INPUT_INVALID');
    return current.container;
  } catch { fail('SENSITIVE_INTEGRITY_INPUT_INVALID'); }
}
export function validateLog(raw: Buffer, workspaceId: string) {
  if (!raw.length) return [];
  try {
    if (raw.at(-1) !== 10) fail('SENSITIVE_AUDIT_INPUT_INVALID');
    const lines = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw).split('\n').slice(0, -1);
    if (lines.length > 10_000) fail('RESOURCE_LIMIT');
    const entries: Array<ReturnType<typeof auditEntryViewSchema.parse>> = [];
    for (const line of lines) {
      const entry = auditEntryViewSchema.safeParse(strictJson(line));
      if (!entry.success) fail(entry.error.issues.some(issue => issue.code === 'unrecognized_keys')
        ? 'SENSITIVE_AUDIT_FIELD_UNKNOWN' : 'SENSITIVE_AUDIT_INPUT_INVALID');
      const { entryDigest, ...body } = entry.data;
      if (body.caseId !== workspaceId || entryDigest !== bytesDigest(Buffer.from(canonicalJson(body))).slice(0, 32))
        fail('SENSITIVE_AUDIT_INPUT_INVALID');
      for (const value of [body.actor, body.objectId, body.correlationId]) if (value !== null &&
          (scrubAuditText(value).count > 0 || /[A-Za-z]:[\\/]|\\\\|^\//u.test(value))) fail('SENSITIVE_AUDIT_INPUT_INVALID');
      entries.push(entry.data);
    }
    return entries;
  } catch (error) { if (error instanceof SidecarError) throw error; fail('SENSITIVE_AUDIT_INPUT_INVALID'); }
}
async function mappingSnapshot(broker: NativePathBroker, root: string) {
  const bound=registeredCaseStorage(broker,root);
  const mapping = bound ? await readCaseContainerBytes(broker,root,'vault.seal') : await readFixed(broker, root, '03_实体与映射/mapping.json');
  if (!mapping) fail('SENSITIVE_INTEGRITY_INPUT_INVALID');
  const current = parsedContainer(mapping), receipt = sensitiveVaultReceiptSchema.safeParse(current.resultPayload);
  const envelope = Buffer.from(canonicalJson(current.payload));
  if (current.action !== 'vault.seal' || !receipt.success || receipt.data.caseId !== current.payload.caseId ||
      receipt.data.envelopeSha256 !== bytesDigest(envelope)) fail('SENSITIVE_INTEGRITY_INPUT_INVALID');
  const salt = await readFixed(broker, root, SALT_FILE_RELATIVE, false, 8192);
  if (!salt) fail('SENSITIVE_INTEGRITY_KEY_MISSING');
  const resolution = bound ? await readCaseContainerBytes(broker,root,'resolve.run') : await readFixed(broker, root, CASE_ARTIFACTS['resolve.run'], true);
  let entities = null, documents = null;
  if (resolution !== null) {
    const resolved = parsedContainer(resolution);
    if (!['resolve.run','resolve.decide'].includes(resolved.action) || !Array.isArray(resolved.payload.entities) || !Array.isArray(resolved.payload.documents))
      fail('SENSITIVE_INTEGRITY_ENTITY_INVALID');
    try {
      entities = resolved.payload.entities.map(entity => auditEntityProjectionSchema.parse({
        entityId: entity.entityId, categoryId: entity.categoryId, token: entity.token, ordinal: entity.ordinal ?? null }));
      documents = resolved.payload.documents.map(document => auditDocumentProjectionSchema.parse({ documentId: document.documentId,
        findings: document.findings.map((finding: { entityId?: unknown; suggestedToken?: unknown }) => ({
          entityId: finding.entityId ?? null, suggestedToken: finding.suggestedToken ?? null })) }));
    } catch { fail('SENSITIVE_INTEGRITY_ENTITY_INVALID'); }
  }
  const params = auditVerifyParamsSchema.safeParse({ envelopeBase64: envelope.toString('base64'), saltRecordBase64: salt.toString('base64'), entities, documents });
  if (!params.success) fail('RESOURCE_LIMIT');
  return { params: params.data, digest: bytesDigest(Buffer.from(canonicalJson({ mapping: bytesDigest(mapping),
    salt: bytesDigest(salt), resolution: resolution === null ? null : bytesDigest(resolution) }))) };
}

/** Snapshot calculations have no case ACL or write grant. */
export async function runAuditCalculation(deps: ReleaseAuditEngineDeps, workspaceId: string,
  method: 'sensitive.audit-read' | 'sensitive.audit-verify', params: unknown, signal: AbortSignal, secret?: Buffer) {
  if (signal.aborted) fail('CANCELLED');
  const jobId = randomUUID();
  const frame = sidecarRequestSchema.parse({ protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId,
    caseId: workspaceId, method, params, timeoutMs: 60_000 });
  if (Buffer.byteLength(JSON.stringify(frame)) > (method === 'sensitive.audit-verify' ? MAX_CASE_FRAME_BYTES : MAX_FRAME_BYTES))
    fail('RESOURCE_LIMIT');
  await mkdir(deps.recoveryRoot, { recursive: true });
  const host = new NativeHostTransport(deps.installRoot);
  deps.onStage?.('preparing');
  const pending = superviseConversation(host, frame, { signal, workingDirectory: join(deps.installRoot, 'python-core'),
    cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
    onPrepared: async () => { deps.onStage?.('prepared'); },
    onStarted: pid => { deps.onStage?.('started', pid); if (secret) host.sendSecret(secret); },
    onProgress: stage => deps.onStage?.(stage), onExited: async () => { deps.onStage?.('exited'); } });
  try { host.send({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }); }
  catch { host.terminate(); }
  const terminal = await pending;
  deps.onStage?.('cleaned');
  const result = terminal.type === 'result' ? caseEngineResultSchema.safeParse(terminal.result) : null;
  if (!result?.success) fail('INVALID_RESPONSE');
  return (method === 'sensitive.audit-read' ? auditReadViewSchema : auditVerifyViewSchema).parse(result.data.receipt);
}
export async function runReleaseAuditRead(deps: ReleaseAuditEngineDeps, input: AuditReadInput, signal: AbortSignal) {
  return deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
    const combined = AbortSignal.any([signal, scope.signal]); if (combined.aborted) fail('CANCELLED');
    const { caseRoot } = await deps.store.businessContext(input.workspaceId);
    const raw = await readFixed(scope.broker, caseRoot, '04_审计与恢复/audit-log.jsonl', true);
    if (raw === null || !raw.length) return { entries: [], total: 0, truncated: false };
    const entries = validateLog(raw, input.workspaceId), limit = input.limit ?? 50;
    const result = auditReadViewSchema.parse(await (deps.calculation ?? runAuditCalculation)(deps, input.workspaceId,
      'sensitive.audit-read', { logBase64: raw.toString('base64'), logSha256: bytesDigest(raw), limit: input.limit ?? 50 }, combined));
    const now = await readFixed(scope.broker, caseRoot, '04_审计与恢复/audit-log.jsonl', true);
    if (!now?.equals(raw)) fail('PATH_CHANGED');
    const expected = { entries: entries.slice(-limit), total: entries.length, truncated: entries.length > limit };
    if (canonicalJson(result) !== canonicalJson(expected)) fail('INVALID_RESPONSE');
    if (result.entries.length > (input.limit ?? 50) || result.entries.some(entry => entry.caseId !== input.workspaceId)) fail('INVALID_RESPONSE');
    return result;
  });
}
export async function runReleaseAuditVerify(deps: ReleaseAuditEngineDeps, input: AuditVerifyInput, signal: AbortSignal) {
  return deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
    const combined = AbortSignal.any([signal, scope.signal]); if (combined.aborted) fail('CANCELLED');
    const { caseRoot } = await deps.store.businessContext(input.workspaceId);
    const before = await mappingSnapshot(scope.broker, caseRoot);
    let secret: Buffer | null = null;
    try {
      secret = await (deps.collectSecret ?? (current => nativeSecretPrompt({ signal: current })))(combined);
      if (!secret || combined.aborted) fail('CANCELLED');
      if ((await mappingSnapshot(scope.broker, caseRoot)).digest !== before.digest) fail('PATH_CHANGED');
      const result = auditVerifyViewSchema.parse(await (deps.calculation ?? runAuditCalculation)(deps, input.workspaceId,
        'sensitive.audit-verify', before.params, combined, secret));
      if (result.claims.envelope === null || result.claims.binding === null ||
          (result.claims.tokens === null) !== (before.params.entities === null)) fail('INVALID_RESPONSE');
      if ((await mappingSnapshot(scope.broker, caseRoot)).digest !== before.digest) fail('PATH_CHANGED');
      return result;
    } finally { secret?.fill(0); }
  });
}
