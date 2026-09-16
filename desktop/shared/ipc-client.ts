import type { z } from 'zod';
import {
  IPC_CHANNELS, DEFAULT_TIMEOUT_MS, cancelOptionsSchema, cancelResponseSchema,
  correlationId, failure, statusOptionsSchema, statusResponseSchema, timeoutSchema,
  type CaseRedactorBridge, type Failure, type StatusResponse,
} from './ipc-contract.ts';

type Invoke = (channel: string, payload: unknown) => Promise<unknown>;

function checkedResponse<T extends { requestId: string | null; ok: boolean }>(
  schema: z.ZodType<T>, raw: unknown, requestId: string,
): T | Failure {
  const parsed = schema.safeParse(raw);
  if (!parsed.success || parsed.data.requestId !== requestId) return failure(requestId, 'INVALID_RESPONSE');
  return parsed.data;
}

// Invoke failures are values on our boundary: Electron serializes thrown errors lossy and may include paths.
async function boundedCall<T extends { requestId: string | null; ok: boolean }>(
  call: () => Promise<unknown>, schema: z.ZodType<T>, requestId: string,
  timeoutMs: number, onStop: () => void = () => {}, signal?: AbortSignal,
): Promise<T | Failure> {
  if (signal?.aborted) return failure(requestId, 'CANCELLED');
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (response: T | Failure) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve(response);
    };
    const deadline = performance.now() + timeoutMs;
    const expire = () => { if (!settled) { finish(failure(requestId, 'TIMEOUT')); onStop(); } };
    const abort = () => { if (!settled) { finish(failure(requestId, 'CANCELLED')); onStop(); } };
    const timer = setTimeout(expire, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    void Promise.resolve().then(call).then((raw) => {
      if (performance.now() >= deadline) expire();
      else finish(checkedResponse(schema, raw, requestId));
    }).catch(() => finish(failure(requestId, 'TRANSPORT_ERROR')));
  });
}

export function createBridge(invoke: Invoke): CaseRedactorBridge {
  const cancel: CaseRedactorBridge['cancel'] = async (raw) => {
    const parsed = cancelOptionsSchema.safeParse(raw);
    if (!parsed.success) return failure(correlationId(raw), 'INVALID_REQUEST');
    const input = parsed.data;
    return await boundedCall(
      () => invoke(IPC_CHANNELS.cancel, { protocolVersion: 1, ...input }),
      cancelResponseSchema, input.requestId, 1_000,
    );
  };
  const getStatus: CaseRedactorBridge['getStatus'] = async (raw) => {
    const parsed = statusOptionsSchema.safeParse(raw);
    if (!parsed.success) return failure(correlationId(raw), 'INVALID_REQUEST');
    const { requestId, timeoutMs = DEFAULT_TIMEOUT_MS } = parsed.data;
    return await boundedCall(
      () => invoke(IPC_CHANNELS.request, { protocolVersion: 1, requestId, method: 'app.status', params: {}, timeoutMs }),
      statusResponseSchema, requestId, timeoutMs + 100,
      () => { void cancel({ requestId: crypto.randomUUID(), targetRequestId: requestId }); },
    );
  };
  return Object.freeze({ getStatus, cancel });
}

export function createClient(bridge: CaseRedactorBridge) {
  async function getStatus(options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<StatusResponse> {
    const requestId = crypto.randomUUID();
    const timeout = timeoutSchema.safeParse(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (!timeout.success) return failure(requestId, 'INVALID_REQUEST');
    if (options.signal?.aborted) return failure(requestId, 'CANCELLED');
    const cancel = () => {
      void Promise.resolve().then(() => bridge.cancel({ requestId: crypto.randomUUID(), targetRequestId: requestId })).catch(() => {});
    };
    return await boundedCall(
      () => bridge.getStatus({ requestId, timeoutMs: timeout.data }),
      statusResponseSchema, requestId, timeout.data + 250, cancel, options.signal,
    );
  }
  return Object.freeze({ getStatus });
}
