import { z } from 'zod';
import { ERROR_MESSAGES, uuidSchema } from './ipc-contract.ts';
import { routeModeSchema, routeSummarySchema } from './routing-contract.ts';
import { importMessages, importViewSchema } from './import-contract.ts';

export const workspaceChannel = 'case-redactor:workspace:v1';
// eslint-disable-next-line no-control-regex -- Persisted case labels must exclude control characters.
export const caseLabelSchema = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/);
export const workspaceSummarySchema = z.strictObject({
  workspaceId: uuidSchema, caseLabel: caseLabelSchema, revision: z.number().int().min(1).max(99999999),
  publication: z.literal('unpublished'),
});
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;
export const workspaceMessages = Object.freeze({
  ...ERROR_MESSAGES,
  ...importMessages,
  INVALID_REQUEST: '工作区请求格式不符合约定。',
  FORBIDDEN: '此页面无权操作工作区。',
  BUSY: '工作区正在处理另一项操作，请稍后重试。',
  WORKSPACE_COLLISION: '目标目录已存在。请选择另一个发布父目录，已有内容不会被覆盖。',
  WORKSPACE_INVALID: '工作区结构或清单校验未通过，已停止操作。',
  WORKSPACE_VERSION: '此工作区的数据版本不受当前应用支持。',
  WORKSPACE_CONFLICT: '清单版本已变化，请重新打开工作区。',
  WORKSPACE_IO: '本地工作区操作未完成，请检查目录权限和可用空间。',
  WORKSPACE_RECOVERY: '中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留工作区并检查目录权限。',
  INVALID_RESPONSE: '工作区响应校验未通过。',
});
export type WorkspaceErrorCode = keyof typeof workspaceMessages;
const errorSchema = z.union((Object.keys(workspaceMessages) as WorkspaceErrorCode[]).map((code) => z.strictObject({
  code: z.literal(code), message: z.literal(workspaceMessages[code]),
})));
const base = { protocolVersion: z.literal(1), requestId: uuidSchema };
export const workspaceRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...base, action: z.literal('create'), caseLabel: caseLabelSchema }),
  z.strictObject({ ...base, action: z.enum(['open', 'status', 'import-files', 'import-folder', 'list-imports', 'list-routes']) }),
  z.strictObject({ ...base, action: z.literal('route-material'), materialId: uuidSchema, mode: routeModeSchema, timeoutMs: z.number().int().min(1).max(840000) }),
]);
export type WorkspaceRequest = z.infer<typeof workspaceRequestSchema>;
export const workspaceResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...base, ok: z.literal(true), workspace: workspaceSummarySchema.nullable(), cancelled: z.boolean(), imports: importViewSchema.optional(), routes: z.array(routeSummarySchema).max(10000).optional(), route: routeSummarySchema.optional() }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false), error: errorSchema }),
]);
export type WorkspaceResponse = z.infer<typeof workspaceResponseSchema>;
export function matchesWorkspaceResponse(input: WorkspaceRequest, response: WorkspaceResponse): boolean {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  if (input.action === 'route-material') return !!response.workspace && !response.cancelled && !response.routes && !response.imports &&
    !!response.route && response.route.workspaceId === response.workspace.workspaceId && response.route.materialId === input.materialId && response.route.mode === input.mode;
  if (input.action === 'list-routes') return !!response.workspace && !response.cancelled && !response.route && !response.imports &&
    !!response.routes && response.routes.every(route => route.workspaceId === response.workspace!.workspaceId);
  return !response.route && !response.routes;
}
export interface WorkspaceBridge { request(input: WorkspaceRequest): Promise<WorkspaceResponse> }
export function workspaceFailure(requestId: string | null, code: WorkspaceErrorCode): WorkspaceResponse {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: workspaceMessages[code] } };
}
