import {
  cancelRequestSchema, cancelResponseSchema, correlationId, failure, requestError,
  statusRequestSchema, statusResponseSchema, statusSchema,
  type CancelResponse, type ErrorCode, type StatusResponse,
} from '../../shared/ipc-contract.ts';

export interface RequestContext {
  requestId: string;
  signal: AbortSignal;
}
export type StatusHandler = (context: RequestContext) => unknown | Promise<unknown>;

export function createExecutionBudget() {
  let active = 0;
  return {
    acquire(): (() => void) | null {
      if (active >= 32) return null;
      active++;
      let released = false;
      return () => { if (!released) { released = true; active--; } };
    },
  };
}

export function createDispatcher(handler: StatusHandler, budget = createExecutionBudget()) {
  const seen = new Set<string>();
  const effectiveCancellations = new Set<string>();
  const running = new Map<string, { stop: (code: 'CANCELLED' | 'TIMEOUT') => boolean }>();
  let closed = false;

  function claim(id: string): ErrorCode | null {
    if (closed) return 'FORBIDDEN';
    if (seen.has(id) || effectiveCancellations.has(id)) return 'DUPLICATE_REQUEST';
    if (seen.size >= 4096) return 'RESOURCE_LIMIT';
    seen.add(id);
    return null;
  }

  async function request(raw: unknown): Promise<StatusResponse> {
    const id = correlationId(raw);
    if (closed) return failure(id, 'FORBIDDEN');
    const parsed = statusRequestSchema.safeParse(raw);
    if (!parsed.success) return failure(id, requestError(raw, true));
    const input = parsed.data;
    const claimed = claim(input.requestId);
    if (claimed) return failure(input.requestId, claimed);
    const release = budget.acquire();
    if (!release) return failure(input.requestId, 'RESOURCE_LIMIT');

    return await new Promise<StatusResponse>((resolve) => {
      const controller = new AbortController();
      const deadline = performance.now() + input.timeoutMs;
      let settled = false;
      const settle = (response: StatusResponse) => {
        if (settled) return false;
        settled = true;
        clearTimeout(timer);
        resolve(statusResponseSchema.parse(response));
        return true;
      };
      const stop = (code: 'CANCELLED' | 'TIMEOUT') => {
        const changed = settle(failure(input.requestId, code));
        if (changed) controller.abort(code);
        return changed;
      };
      const timer = setTimeout(() => stop('TIMEOUT'), input.timeoutMs);
      running.set(input.requestId, { stop });
      // A cancelled handler keeps its slot until it actually ends. This bounds uncooperative work.
      void Promise.resolve().then(async () => {
        if (settled) return;
        try {
          const result = await handler({ requestId: input.requestId, signal: controller.signal });
          if (performance.now() >= deadline) { stop('TIMEOUT'); return; }
          if (settled) return;
          const output = statusSchema.safeParse(result);
          settle(output.success
            ? { protocolVersion: 1, requestId: input.requestId, ok: true, result: output.data }
            : failure(input.requestId, 'INVALID_RESPONSE'));
        } catch {
          if (performance.now() >= deadline) stop('TIMEOUT');
          else settle(failure(input.requestId, 'INTERNAL_ERROR'));
        }
      }).finally(() => { running.delete(input.requestId); release(); });
    });
  }

  async function cancel(raw: unknown): Promise<CancelResponse> {
    const id = correlationId(raw);
    if (closed) return failure(id, 'FORBIDDEN');
    const parsed = cancelRequestSchema.safeParse(raw);
    if (!parsed.success) return failure(id, requestError(raw, false));
    const input = parsed.data;
    if (seen.has(input.requestId) || effectiveCancellations.has(input.requestId)) return failure(input.requestId, 'DUPLICATE_REQUEST');
    const cancelled = running.get(input.targetRequestId)?.stop('CANCELLED') ?? false;
    // At most one effective cancellation per admitted request (<=4096). No-op cancels
    // are idempotent and consume no budget, so traffic cannot disable cancellation.
    if (cancelled) effectiveCancellations.add(input.requestId);
    return cancelResponseSchema.parse({ protocolVersion: 1, requestId: input.requestId, ok: true, result: { cancelled } });
  }

  function dispose(): void {
    closed = true;
    for (const job of running.values()) job.stop('CANCELLED');
  }
  return { request, cancel, dispose };
}
