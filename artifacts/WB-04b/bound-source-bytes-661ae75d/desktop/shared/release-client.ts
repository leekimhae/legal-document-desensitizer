import { correlationId } from './ipc-contract.ts';
import { matchesReleaseResponse, releaseChannel, releaseFailure, releaseRequestSchema,
  releaseResponseSchema, type ReleaseRequest, type ReleaseResponse } from './release-contract.ts';

export interface ReleaseBridge {
  request(input: ReleaseRequest): Promise<ReleaseResponse>;
}

/** Preload's one release capability. The Main handler separately checks the
 * sender; this boundary checks both wire shapes and the request/answer pairing. */
export function createReleaseBridge(
  invoke: (channel: string, input: unknown) => Promise<unknown>,
): ReleaseBridge {
  return Object.freeze({ request: async (raw: ReleaseRequest) => {
    const parsed = releaseRequestSchema.safeParse(raw);
    if (!parsed.success) return releaseFailure(correlationId(raw), 'INVALID_REQUEST');
    try {
      const response = releaseResponseSchema.safeParse(await invoke(releaseChannel, parsed.data));
      if (!response.success || !matchesReleaseResponse(parsed.data, response.data)) {
        return releaseFailure(parsed.data.requestId, 'INVALID_RESPONSE');
      }
      return response.data;
    } catch { return releaseFailure(parsed.data.requestId, 'INTERNAL_ERROR'); }
  } });
}
