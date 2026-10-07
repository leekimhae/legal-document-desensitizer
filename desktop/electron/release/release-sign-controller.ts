import { releaseSignedSchema } from '../../shared/release-actions-contract.ts';
import {SignatureOutcomeUncertain} from './release-sign-v2.ts';
import { matchesReleaseResponse, releaseErrorCodeSchema, releaseFailure,
  type ReleaseRequest, type ReleaseResponse } from '../../shared/release-contract.ts';

export type ReleaseSignInput = Extract<ReleaseRequest, { action: 'release.sign' }>;
export interface ReleaseSignDeps {
  signJob: (input: ReleaseSignInput, signal: AbortSignal) => Promise<unknown>;
}

export function createReleaseSignController(deps: ReleaseSignDeps) {
  return {
    async sign(input: ReleaseSignInput, alive: () => boolean,
      signal: AbortSignal): Promise<ReleaseResponse> {
      if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
      if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
      try {
        const raw = await deps.signJob(input, signal);
        if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
        if (signal.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        const parsed = releaseSignedSchema.safeParse(raw);
        if (!parsed.success) return releaseFailure(input.requestId, 'INVALID_RESPONSE');
        const response: ReleaseResponse = { protocolVersion: 1, requestId: input.requestId,
          ok: true, result: parsed.data };
        return matchesReleaseResponse(input, response) ? response
          : releaseFailure(input.requestId, 'INVALID_RESPONSE');
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
        const parsed = releaseErrorCodeSchema.safeParse(code);
        return releaseFailure(input.requestId, parsed.success ? parsed.data : 'INTERNAL_ERROR',undefined,
          error instanceof SignatureOutcomeUncertain?error.operationId:undefined);
      }
    },
  };
}
