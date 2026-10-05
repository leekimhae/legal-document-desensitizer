import { correlationId } from './ipc-contract.ts';
import { matchesWorkspaceResponse, workspaceChannel, workspaceFailure, workspaceRequestSchema, workspaceResponseSchema, type WorkspaceBridge } from './workspace-contract.ts';

export function createWorkspaceBridge(invoke: (channel: string, input: unknown) => Promise<unknown>): WorkspaceBridge {
  return Object.freeze({ request: async (raw: unknown) => {
    const parsed = workspaceRequestSchema.safeParse(raw);
    if (!parsed.success) return workspaceFailure(correlationId(raw), 'INVALID_REQUEST');
    try {
      // Native folder selection owns cancellation; do not time out a user choosing a directory.
      const response = workspaceResponseSchema.safeParse(await invoke(workspaceChannel, parsed.data));
      if (!response.success || !matchesWorkspaceResponse(parsed.data, response.data)) return workspaceFailure(parsed.data.requestId, 'INVALID_RESPONSE');
      return response.data;
    } catch { return workspaceFailure(parsed.data.requestId, 'WORKSPACE_IO'); }
  } });
}
