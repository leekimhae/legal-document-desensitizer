import { auditReadViewSchema, auditVerifyViewSchema } from '../../shared/release-audit-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, type ReleaseRequest, type ReleaseResponse } from '../../shared/release-contract.ts';
export type AuditReadInput = Extract<ReleaseRequest, { action: 'audit.read' }>;
export type AuditVerifyInput = Extract<ReleaseRequest, { action: 'audit.verify' }>;
export interface ReleaseAuditDeps {
  read(input: AuditReadInput, signal: AbortSignal): Promise<unknown>;
  verify(input: AuditVerifyInput, signal: AbortSignal): Promise<unknown>;
}
export function createReleaseAuditController(deps: ReleaseAuditDeps) {
  const perform = async (input: AuditReadInput | AuditVerifyInput, alive: () => boolean,
    signal: AbortSignal): Promise<ReleaseResponse> => {
    if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
    if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
    try {
      const result = input.action === 'audit.read' ? await deps.read(input, signal) : await deps.verify(input, signal);
      if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      const parsed = (input.action === 'audit.read' ? auditReadViewSchema : auditVerifyViewSchema).safeParse(result);
      if (!parsed.success || Buffer.byteLength(JSON.stringify(parsed.data)) > 524_288)
        return releaseFailure(input.requestId, 'INVALID_RESPONSE');
      return { protocolVersion: 1, requestId: input.requestId, ok: true, result: parsed.data };
    } catch (error) {
      const code = releaseErrorCodeSchema.safeParse((error as { code?: unknown })?.code);
      return releaseFailure(input.requestId, code.success ? code.data : 'INTERNAL_ERROR');
    }
  };
  return { read: (input: AuditReadInput, alive: () => boolean, signal: AbortSignal) => perform(input, alive, signal),
    verify: (input: AuditVerifyInput, alive: () => boolean, signal: AbortSignal) => perform(input, alive, signal) };
}
