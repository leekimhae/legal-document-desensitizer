import { correlationId } from '../../shared/ipc-contract.ts';
import { releaseStatusViewSchema } from '../../shared/release-actions-contract.ts';
import { matchesReleaseResponse, releaseErrorCodeSchema, releaseFailure,
  releaseRequestSchema, releaseResponseSchema, type ReleaseErrorCode, type ReleaseResponse }
  from '../../shared/release-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import { PathError } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import { WorkspaceError } from '../workspace/layout.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { runReleaseStatusJob } from './release-engine-session.ts';
import { createReleasePlanController } from './release-plan-controller.ts';

export interface ReleaseControllerOptions {
  store: WorkspaceStore;
  session: CaseSessionRegistry;
  installRoot: string;
  recoveryRoot: string;
  caseController: Pick<CaseController, 'handle'>;
  /** Pure controller tests replace only the job; production always uses the
   * inspector grant and the real SidecarHost transport. */
  statusJob?: (workspaceId: string, signal: AbortSignal) => Promise<unknown>;
}

export interface ReleaseController {
  cancelActive(): void;
  reclaim(): Promise<boolean>;
  handle(raw: unknown, alive: () => boolean): Promise<ReleaseResponse>;
}

function namedFailure(error: unknown): ReleaseErrorCode {
  if (error instanceof SidecarError || error instanceof PathError || error instanceof WorkspaceError) {
    const code = releaseErrorCodeSchema.safeParse(error.code);
    return code.success ? code.data : 'INTERNAL_ERROR';
  }
  return 'INTERNAL_ERROR';
}

export function createReleaseController(deps: ReleaseControllerOptions): ReleaseController {
  const plan = createReleasePlanController(deps.caseController);
  const statusJob = deps.statusJob ?? ((workspaceId: string, signal: AbortSignal) =>
    runReleaseStatusJob({ store: deps.store, installRoot: deps.installRoot,
      recoveryRoot: deps.recoveryRoot }, workspaceId, signal));
  const running = new Set<AbortController>();
  const seen = new Set<string>();
  // A failed ACL/host cleanup is not proof that the inspector job's authority
  // was reclaimed. Hold the session closed until restart recovery establishes
  // that fact; merely removing an AbortController from `running` cannot do it.
  let isolationFailed = false;
  return {
    cancelActive(): void { for (const controller of running) controller.abort(); },
    async reclaim(): Promise<boolean> {
      const deadline = Date.now() + 30_000;
      while (running.size && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25));
      return running.size === 0 && !isolationFailed;
    },
    async handle(raw: unknown, alive: () => boolean): Promise<ReleaseResponse> {
      const id = correlationId(raw);
      const parsed = releaseRequestSchema.safeParse(raw);
      if (!parsed.success) return releaseFailure(id, 'INVALID_REQUEST');
      const input = parsed.data;
      if (seen.has(input.requestId) || seen.size >= 4096)
        return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
      seen.add(input.requestId);
      // A status read starts a real AppContainer job. Starting that job during
      // draining could race the old case's already completed reclaim step.
      const start = deps.session.snapshot();
      if (start.state !== 'open') return releaseFailure(input.requestId, 'WORKSPACE_DRAINING');
      if (start.workspaceId !== input.workspaceId)
        return releaseFailure(input.requestId, 'WORKSPACE_CONFLICT');
      if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
      if (input.action !== 'release.status' && input.action !== 'release.plan')
        return releaseFailure(input.requestId, 'UNKNOWN_METHOD');
      const controller = new AbortController();
      running.add(controller);
      try {
        let result: ReleaseResponse;
        if (input.action === 'release.plan') result = await plan.plan(input, alive);
        else {
          const reading = releaseStatusViewSchema.safeParse(
            await statusJob(input.workspaceId, controller.signal));
          if (!reading.success) return releaseFailure(input.requestId, 'INVALID_RESPONSE');
          result = { protocolVersion: 1, requestId: input.requestId, ok: true,
            result: reading.data };
        }
        if (!alive() || !deps.session.sameEpoch(start))
          return releaseFailure(input.requestId, 'FORBIDDEN');
        const response = releaseResponseSchema.safeParse(result);
        if (response.success && !response.data.ok &&
          (response.data.error.code === 'ISOLATION_REQUIRED' ||
            response.data.error.code === 'PATH_RECOVERY')) isolationFailed = true;
        return response.success && matchesReleaseResponse(input, response.data)
          ? response.data : releaseFailure(input.requestId, 'INVALID_RESPONSE');
      } catch (error) {
        const code = namedFailure(error);
        if (code === 'ISOLATION_REQUIRED' || code === 'PATH_RECOVERY') isolationFailed = true;
        if (!alive() || !deps.session.sameEpoch(start))
          return releaseFailure(input.requestId, 'FORBIDDEN');
        return releaseFailure(input.requestId, code);
      } finally { running.delete(controller); }
    },
  };
}
