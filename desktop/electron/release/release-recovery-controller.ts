import type { z } from 'zod';
import { recoveryWarningViewSchema, recoveryGrantViewSchema, recoveryRunViewSchema }
  from '../../shared/release-actions-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, type ReleaseRequest, type ReleaseResponse }
  from '../../shared/release-contract.ts';

type WarningInput = Extract<ReleaseRequest, { action: 'recovery.warning' }>;
type ConfirmInput = Extract<ReleaseRequest, { action: 'recovery.confirm' }>;
export type RecoveryRunInput = Extract<ReleaseRequest, { action: 'recovery.run' }>;
export interface LiveRecoveryEngine {
  warning: unknown;
  checkBinding(): Promise<void>;
  confirm(input: ConfirmInput, signal: AbortSignal): Promise<unknown>;
  run(input: RecoveryRunInput, signal: AbortSignal): Promise<unknown>;
  cancel(): void;
  reclaim(): Promise<boolean>;
}
export interface ReleaseRecoveryDeps {
  open(workspaceId: string, signal: AbortSignal): Promise<LiveRecoveryEngine>;
  replay?(input: RecoveryRunInput): Promise<unknown | null>;
}
type Live = { workspaceId: string; lifetime: AbortController; engine: LiveRecoveryEngine;
  warning: z.infer<typeof recoveryWarningViewSchema>; grant: z.infer<typeof recoveryGrantViewSchema> | null };
function refusal(code: string): never { throw Object.assign(Error(code), { code }); }

/** The engine remains owned between IPC calls. A request completing does not
 * release its ACLs; only verified host/lease cleanup can do that. */
export function createReleaseRecoveryController(deps: ReleaseRecoveryDeps) {
  let live: Live | null = null, opening: AbortController | null = null, busy = false, isolationFailed = false;
  const spent = new Set<string>(), work = new Set<Promise<unknown>>(), retired = new Set<Promise<boolean>>();
  const retire = async (): Promise<boolean> => {
    const old = live;
    if (!old) return !isolationFailed;
    live = null;
    old.lifetime.abort(); old.engine.cancel();
    const pending = old.engine.reclaim().catch(() => false);
    retired.add(pending);
    const ok = await pending;
    retired.delete(pending);
    if (!ok) isolationFailed = true;
    return ok;
  };
  const perform = (input: WarningInput | ConfirmInput | RecoveryRunInput,
    alive: () => boolean, signal: AbortSignal, body: () => Promise<unknown>): Promise<ReleaseResponse> => {
    if (!alive()) return Promise.resolve(releaseFailure(input.requestId, 'FORBIDDEN'));
    if (signal.aborted) return Promise.resolve(releaseFailure(input.requestId, 'CANCELLED'));
    if (isolationFailed) return Promise.resolve(releaseFailure(input.requestId, 'ISOLATION_REQUIRED'));
    if (busy || retired.size > 0) return Promise.resolve(releaseFailure(input.requestId, 'BUSY'));
    busy = true;
    const abort = () => { opening?.abort(); live?.lifetime.abort(); live?.engine.cancel(); };
    signal.addEventListener('abort', abort, { once: true });
    const pending = (async (): Promise<ReleaseResponse> => {
      try {
        const result = await body();
        if (!alive()) { await retire(); return releaseFailure(input.requestId, 'FORBIDDEN'); }
        if (signal.aborted) { await retire(); return releaseFailure(input.requestId, 'CANCELLED'); }
        const schema = input.action === 'recovery.warning' ? recoveryWarningViewSchema
          : input.action === 'recovery.confirm' ? recoveryGrantViewSchema : recoveryRunViewSchema;
        const parsed = schema.safeParse(result);
        if (!parsed.success) refusal('INVALID_RESPONSE');
        return { protocolVersion: 1, requestId: input.requestId, ok: true, result: parsed.data };
      } catch (error) {
        const reclaimed = await retire();
        const code = releaseErrorCodeSchema.safeParse((error as { code?: unknown })?.code);
        return releaseFailure(input.requestId, !reclaimed ? 'ISOLATION_REQUIRED'
          : code.success ? code.data : 'INTERNAL_ERROR');
      } finally { busy = false; signal.removeEventListener('abort', abort); }
    })();
    work.add(pending);
    void pending.finally(() => work.delete(pending));
    return pending;
  };
  const owned = (workspaceId: string): Live => {
    if (!live || live.workspaceId !== workspaceId) refusal('SENSITIVE_RECOVERY_GRANT_UNKNOWN');
    if (live.lifetime.signal.aborted) refusal('SENSITIVE_RECOVERY_SESSION_CLOSED');
    return live;
  };
  return {
    hasLiveWork(): boolean { return !!live || !!opening || busy || retired.size > 0; },
    hasIsolationFailure(): boolean { return isolationFailed; },
    cancelActive(): void {
      opening?.abort();
      if (live) { live.lifetime.abort(); live.engine.cancel(); }
      // Navigation has no separate reclaim caller. Idle conversations must
      // drain automatically; pending requests already retire in perform().
      if (!busy) void retire().catch(() => { isolationFailed = true; });
    },
    async reclaim(): Promise<boolean> {
      await Promise.allSettled([...work]);
      await retire();
      const results = await Promise.all([...retired]);
      return results.every(Boolean) && !isolationFailed;
    },
    warning(input: WarningInput, alive: () => boolean, signal: AbortSignal) {
      return perform(input, alive, signal, async () => {
        if (live?.workspaceId === input.workspaceId && !live.lifetime.signal.aborted) {
          await live.engine.checkBinding(); return live.warning;
        }
        if (!(await retire())) refusal('ISOLATION_REQUIRED');
        const lifetime = new AbortController(); opening = lifetime;
        try {
          const engine = await deps.open(input.workspaceId, lifetime.signal);
          const warning = recoveryWarningViewSchema.safeParse(engine.warning);
          if (!warning.success || lifetime.signal.aborted) {
            engine.cancel(); if (!(await engine.reclaim())) isolationFailed = true;
            refusal(lifetime.signal.aborted ? 'CANCELLED' : 'INVALID_RESPONSE');
          }
          live = { workspaceId: input.workspaceId, lifetime, engine, warning: warning.data, grant: null };
          return live.warning;
        } finally { opening = null; }
      });
    },
    confirm(input: ConfirmInput, alive: () => boolean, signal: AbortSignal) {
      if (!alive()) return Promise.resolve(releaseFailure(input.requestId, 'FORBIDDEN'));
      if (signal.aborted) return Promise.resolve(releaseFailure(input.requestId, 'CANCELLED'));
      if (live && live.workspaceId === input.workspaceId) {
        if (live.grant) return Promise.resolve(releaseFailure(input.requestId, 'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY'));
        if (input.warningSha256 !== live.warning.warningSha256)
          return Promise.resolve(releaseFailure(input.requestId, 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH'));
        if (input.warningText !== live.warning.warningText)
          return Promise.resolve(releaseFailure(input.requestId, 'SENSITIVE_RECOVERY_WARNING_DRIFT'));
      }
      return perform(input, alive, signal, async () => {
        const current = owned(input.workspaceId);
        await current.engine.checkBinding();
        const grant = recoveryGrantViewSchema.safeParse(await current.engine.confirm(input, signal));
        if (!grant.success || grant.data.warningSha256 !== current.warning.warningSha256) refusal('INVALID_RESPONSE');
        current.grant = grant.data;
        return current.grant;
      });
    },
    run(input: RecoveryRunInput, alive: () => boolean, signal: AbortSignal) {
      return perform(input, alive, signal, async () => {
        const replay = await deps.replay?.(input);
        if (replay !== undefined && replay !== null) return replay;
        if (spent.has(input.grantId)) refusal('SENSITIVE_RECOVERY_GRANT_SPENT');
        const current = owned(input.workspaceId);
        if (!current.grant || current.grant.grantId !== input.grantId) refusal('SENSITIVE_RECOVERY_GRANT_UNKNOWN');
        await current.engine.checkBinding();
        if (spent.size >= 4096) refusal('RESOURCE_LIMIT');
        spent.add(input.grantId);
        const result = await current.engine.run(input, signal);
        if (!(await retire())) refusal('ISOLATION_REQUIRED');
        return result;
      });
    },
  };
}
