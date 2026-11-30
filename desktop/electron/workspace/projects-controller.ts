import { correlationId } from '../../shared/ipc-contract.ts';
import {
  projectFailure, projectRequestSchema, projectResponseSchema,
  type ProjectResponse,
} from '../../shared/project-contract.ts';
import { restoreCaseLabelSchema } from '../../shared/artifact-restore-contract.ts';
import type { CaseSessionRegistry } from '../case/session-registry.ts';
import { WorkspaceError } from './layout.ts';
import type { WorkspaceController } from './workspace-controller.ts';
import type { WorkspaceStore } from './workspace-store.ts';

export interface ProjectIpcDeps {
  store: WorkspaceStore;
  workspace: WorkspaceController;
  session?: CaseSessionRegistry;
  copyText: (text: string) => void | Promise<void>;
  confirmRemove: (label: string, workspaceId: string) => Promise<boolean>;
}

function safeWorkspaceSummary(workspace: ReturnType<WorkspaceController['currentWorkspace']>) {
  if (!workspace) return null;
  const label = restoreCaseLabelSchema.safeParse(workspace.caseLabel).success
    ? workspace.caseLabel : `案件 ${workspace.workspaceId.slice(0, 8)}`;
  return { ...workspace, caseLabel: label };
}

export function createProjectHandler(deps: ProjectIpcDeps) {
  let busy = false;
  return async (raw: unknown, alive: () => boolean = () => true): Promise<ProjectResponse> => {
    const id = correlationId(raw);
    const parsed = projectRequestSchema.safeParse(raw);
    if (!parsed.success) return projectFailure(id, 'INVALID_REQUEST');
    if (!alive()) return projectFailure(id, 'FORBIDDEN');
    const input = parsed.data;
    if (input.action === 'remove') {
      if (busy) return projectFailure(id, 'BUSY');
      if (deps.session && deps.session.snapshot().state !== 'open') return projectFailure(id, 'BUSY');
    }
    if (input.action === 'remove') busy = true;
    try {
      if (input.action === 'list') {
        const projects = await deps.store.listProjects();
        if (!alive()) return projectFailure(id, 'FORBIDDEN');
        const response = projectResponseSchema.safeParse({
          protocolVersion: 1, requestId: input.requestId, ok: true, result: { projects },
        });
        return response.success ? response.data : projectFailure(id, 'INVALID_RESPONSE');
      }
      if (input.action === 'copy-directory') {
        const context = await deps.store.businessContext(input.workspaceId);
        if (!alive()) return projectFailure(id, 'FORBIDDEN');
        await deps.copyText(context.publishRoot);
        return { protocolVersion: 1, requestId: input.requestId, ok: true, result: { copied: true } };
      }
      const projects = await deps.store.listProjects();
      const target = projects.find((item) => item.workspaceId === input.workspaceId);
      const label = target?.caseLabel ?? `案件 ${input.workspaceId.slice(0, 8)}`;
      const confirmed = await deps.confirmRemove(label, input.workspaceId);
      if (!alive()) return projectFailure(id, 'FORBIDDEN');
      if (!confirmed) {
        return { protocolVersion: 1, requestId: input.requestId, ok: true, result: { cancelled: true } };
      }
      const activeId = deps.session?.snapshot().workspaceId ?? deps.workspace.currentWorkspace()?.workspaceId ?? null;
      const removingActive = activeId === input.workspaceId;
      if (removingActive && deps.session) {
        if (!deps.session.beginDraining()) return projectFailure(id, 'BUSY');
        const reclaimed = await deps.session.reclaimAll();
        if (!reclaimed) return projectFailure(id, 'ISOLATION_REQUIRED');
        try {
          await deps.store.removeWorkspace(input.workspaceId);
        } catch (error) {
          deps.session.abort();
          throw error;
        }
        const remaining = deps.workspace.clearWorkspace(input.workspaceId);
        await deps.session.settle(null);
        return {
          protocolVersion: 1, requestId: input.requestId, ok: true,
          result: { workspace: safeWorkspaceSummary(remaining) },
        };
      }
      await deps.store.removeWorkspace(input.workspaceId);
      const remaining = deps.workspace.clearWorkspace(input.workspaceId);
      return {
        protocolVersion: 1, requestId: input.requestId, ok: true,
        result: { workspace: safeWorkspaceSummary(remaining) },
      };
    } catch (error) {
      if (!alive()) return projectFailure(id, 'FORBIDDEN');
      if (error instanceof WorkspaceError) return projectFailure(id, error.code);
      return projectFailure(id, 'WORKSPACE_IO');
    } finally {
      if (input.action === 'remove') busy = false;
    }
  };
}
