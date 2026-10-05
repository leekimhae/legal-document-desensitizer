import { correlationId } from './ipc-contract.ts';
import { caseChannel, caseFailure, caseRequestSchema, caseResponseSchema, matchesCaseResponse, type CaseBridge, type CaseRequest } from './case-contract.ts';

/** The renderer half.  It validates on both sides of the call and refuses a
 *  response that belongs to a different request or a different action - the same
 *  pairing the workspace bridge already does, for the same reason: a mis-paired
 *  answer that parses is worse than no answer. */
export function createCaseBridge(invoke: (channel: string, input: unknown) => Promise<unknown>): CaseBridge {
  return Object.freeze({ request: async (raw: CaseRequest) => {
    const parsed = caseRequestSchema.safeParse(raw);
    if (!parsed.success) return caseFailure(correlationId(raw), 'INVALID_REQUEST');
    try {
      const response = caseResponseSchema.safeParse(await invoke(caseChannel, parsed.data));
      if (!response.success || !matchesCaseResponse(parsed.data, response.data)) {
        return caseFailure(parsed.data.requestId, 'INVALID_RESPONSE');
      }
      return response.data;
    } catch { return caseFailure(parsed.data.requestId, 'INTERNAL_ERROR'); }
  } });
}
