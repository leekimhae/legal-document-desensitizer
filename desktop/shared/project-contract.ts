import { z } from 'zod';
import { correlationId, uuidSchema } from './ipc-contract.ts';
import { restoreCaseLabelSchema } from './artifact-restore-contract.ts';
import { workspaceFailure, workspaceResponseSchema, workspaceSummarySchema } from './workspace-contract.ts';

export const projectChannel = 'case-redactor:projects:v1';
const envelope = { protocolVersion: z.literal(1), requestId: uuidSchema };
export const projectRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...envelope, action: z.literal('list') }),
  z.strictObject({ ...envelope, action: z.enum(['copy-directory', 'remove']), workspaceId: uuidSchema }),
]);

const projectSummary = z.strictObject({
  workspaceId: uuidSchema,
  caseLabel: restoreCaseLabelSchema,
  publishRootName: workspaceSummarySchema.shape.publishRootName.unwrap(),
  status: z.enum(['exported', 'in-progress', 'needs-migration']),
});
const result = z.union([
  z.strictObject({ projects: z.array(projectSummary) }),
  z.strictObject({ copied: z.literal(true) }),
  z.strictObject({ cancelled: z.literal(true) }),
  z.strictObject({ workspace: workspaceSummarySchema.extend({ caseLabel: restoreCaseLabelSchema }).nullable() }),
]);
export const projectResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...envelope, ok: z.literal(true), result }),
  workspaceResponseSchema.options[1].omit({ operationId: true }),
]);
export type LocalProject = z.infer<typeof projectSummary>;
export type ProjectRequest = z.infer<typeof projectRequestSchema>;
export type ProjectResponse = z.infer<typeof projectResponseSchema>;
export const projectFailure = workspaceFailure;
export interface ProjectBridge { request(input: ProjectRequest): Promise<ProjectResponse> }
declare global { interface Window { caseProjects: ProjectBridge } }

export function createProjectBridge(invoke: (channel: string, input: unknown) => Promise<unknown>): ProjectBridge {
  return Object.freeze({ async request(raw: ProjectRequest) {
    const request = projectRequestSchema.safeParse(raw);
    if (!request.success) return projectFailure(correlationId(raw), 'INVALID_REQUEST');
    const input = request.data;
    try {
      const response = projectResponseSchema.safeParse(await invoke(projectChannel, input));
      if (!response.success || response.data.requestId !== input.requestId) return projectFailure(input.requestId, 'INVALID_RESPONSE');
      if (!response.data.ok) return response.data;
      const value = response.data.result;
      switch (input.action) {
        case 'list': if ('projects' in value) return response.data; break;
        case 'copy-directory': if ('copied' in value) return response.data; break;
        case 'remove': if ('cancelled' in value || ('workspace' in value && value.workspace?.workspaceId !== input.workspaceId)) return response.data;
      }
      return projectFailure(input.requestId, 'INVALID_RESPONSE');
    } catch { return projectFailure(input.requestId, 'WORKSPACE_IO'); }
  } });
}
