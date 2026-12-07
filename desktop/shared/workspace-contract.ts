import { PDF_OCR_TIMEOUT_MS } from './pdf-ocr-limits.ts';
import { z } from 'zod';
import { ERROR_MESSAGES, uuidSchema } from './ipc-contract.ts';
import { routeModeSchema, routeSummarySchema } from './routing-contract.ts';
import { importMessages, importViewSchema } from './import-contract.ts';
import { migrationViewSchema, migrationReceiptSchema, legacyExportReceiptSchema } from './migration-contract.ts';
import { sensitiveVaultMessages, sensitivePassphraseMessages } from './sensitive-contract.ts';
import {parsingBatchInputSchema,parsingBatchSnapshotSchema} from './parsing-batch-contract.ts';
import { isPublishRootName, publishRootNamePattern } from './publish-root.ts';

export const workspaceChannel = 'case-redactor:workspace:v1';
// eslint-disable-next-line no-control-regex -- Persisted case labels must exclude control characters.
export const caseLabelSchema = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/);
export const workspaceSummarySchema = z.strictObject({
  workspaceId: uuidSchema, caseLabel: caseLabelSchema, revision: z.number().int().min(1).max(99999999),
  publication: z.literal('unpublished'),
  publishRootName: z.string().regex(publishRootNamePattern).refine(isPublishRootName).optional(),
  storageFormat:z.enum(['legacy-v1','activation-v2']).optional(),
});
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;
export const workspaceMessages = Object.freeze({
  ...ERROR_MESSAGES,
  ...importMessages,
  ...sensitiveVaultMessages, ...sensitivePassphraseMessages,
  SENSITIVE_MIGRATION_INVALID:'迁移认证参数或两次新口令校验未通过，未登记新副本。',
  MIGRATION_SOURCE_CHANGED:'旧工作区的已验证内容已变化，请重新查看迁移预检。',
  MIGRATION_LIMIT:'迁移选择集超过 2048 个文件或保护资源上限，原件已保留，未登记副本。',
  MIGRATION_INDETERMINATE:'迁移结果待确认，请保留操作编号与现场。未完成验证的副本不能继续处理。',
  INVALID_REQUEST: '工作区请求格式不符合约定。',
  FORBIDDEN: '此页面无权操作工作区。',
  BUSY: '工作区正在处理另一项操作，请稍后重试。',
  WORKSPACE_COLLISION: '目标目录已存在。请选择另一个发布父目录，已有内容不会被覆盖。',
  WORKSPACE_INVALID: '工作区结构或清单校验未通过，已停止操作。',
  WORKSPACE_VERSION: '此工作区的数据版本不受当前应用支持。',
  WORKSPACE_READ_ONLY:'旧格式工作区以只读方式打开。请显式迁移到新副本后继续处理。',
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
  z.strictObject({ ...base, action: z.literal('open-registered'), workspaceId: uuidSchema }),
  z.strictObject({ ...base, action: z.enum(['open', 'status', 'import-files', 'import-folder', 'list-imports', 'list-routes']) }),
  z.strictObject({ ...base, action: z.literal('route-material'), materialId: uuidSchema, mode: routeModeSchema, timeoutMs: z.number().int().min(1).max(PDF_OCR_TIMEOUT_MS) }),
  z.strictObject({...base,action:z.literal('route-batch'),...parsingBatchInputSchema.shape}),
  z.strictObject({...base,action:z.enum(['route-batch-status','route-batch-cancel']),workspaceId:uuidSchema,batchId:uuidSchema}),
  z.strictObject({ ...base, action:z.literal('migration.inspect') }),
  z.strictObject({ ...base, action:z.literal('history.export'),workspaceId:uuidSchema,releaseId:uuidSchema,
    sourceDigest:z.string().regex(/^[a-f0-9]{64}$/u) }),
  z.strictObject({ ...base, action:z.literal('migration.cancel'),workspaceId:uuidSchema }),
  z.strictObject({ ...base, action:z.literal('migration.run'),workspaceId:uuidSchema,clientToken:uuidSchema,
    sourceDigest:z.string().regex(/^[a-f0-9]{64}$/u),confirmed:z.literal(true) }),
]);
export type WorkspaceRequest = z.infer<typeof workspaceRequestSchema>;
export const workspaceResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...base, ok: z.literal(true), workspace: workspaceSummarySchema.nullable(), cancelled: z.boolean(), imports: importViewSchema.optional(), routes: z.array(routeSummarySchema).max(10000).optional(), route: routeSummarySchema.optional(),
    migrationView:migrationViewSchema.nullable().optional(),migrationReceipt:migrationReceiptSchema.optional(),historyExport:legacyExportReceiptSchema.optional(),parsingBatch:parsingBatchSnapshotSchema.optional() }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false), error: errorSchema,operationId:uuidSchema.optional() }),
]);
export type WorkspaceResponse = z.infer<typeof workspaceResponseSchema>;
export function matchesWorkspaceResponse(input: WorkspaceRequest, response: WorkspaceResponse): boolean {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  if(input.action==='route-batch'||input.action==='route-batch-status'||input.action==='route-batch-cancel'){
    const batch=response.parsingBatch;
    return response.workspace?.workspaceId===input.workspaceId&&!response.cancelled&&!response.route&&!response.routes&&!response.imports&&
      response.migrationView===undefined&&!response.migrationReceipt&&!response.historyExport&&!!batch&&batch.workspaceId===input.workspaceId&&
      (input.action==='route-batch'?batch.batchId===input.requestId&&batch.items.length===input.materialIds.length&&batch.items.every((item,index)=>item.materialId===input.materialIds[index]):batch.batchId===input.batchId);
  }
  if(response.parsingBatch)return false;
  if(input.action==='history.export')return response.workspace?.workspaceId===input.workspaceId&&
    !response.imports&&!response.route&&!response.routes&&response.migrationView===undefined&&!response.migrationReceipt&&
    (response.cancelled?!response.historyExport:!!response.historyExport&&response.historyExport.sourceWorkspaceId===input.workspaceId&&
      response.historyExport.releaseId===input.releaseId);
  if(response.historyExport)return false;
  if(input.action==='migration.inspect')return !!response.workspace&&!response.cancelled&&response.migrationView!==undefined&&
    !response.migrationReceipt&&!response.route&&!response.routes&&!response.imports;
  if(input.action==='migration.run')return !!response.workspace&&!response.route&&!response.routes&&!response.imports&&!response.migrationView&&
    (response.cancelled?!response.migrationReceipt:!!response.migrationReceipt&&response.migrationReceipt.sourceWorkspaceId===input.workspaceId&&
      response.migrationReceipt.targetWorkspaceId===response.workspace.workspaceId);
  if(response.migrationView!==undefined||response.migrationReceipt)return false;
  if (input.action === 'open-registered') return !response.cancelled && !response.imports && !response.route &&
    !response.routes && response.workspace?.workspaceId === input.workspaceId;
  if (input.action === 'route-material') return !!response.workspace && !response.cancelled && !response.routes && !response.imports &&
    !!response.route && response.route.workspaceId === response.workspace.workspaceId && response.route.materialId === input.materialId && response.route.mode === input.mode;
  if (input.action === 'list-routes') return !!response.workspace && !response.cancelled && !response.route && !response.imports &&
    !!response.routes && response.routes.every(route => route.workspaceId === response.workspace!.workspaceId);
  return !response.route && !response.routes;
}
export interface WorkspaceBridge { request(input: WorkspaceRequest): Promise<WorkspaceResponse> }
export function workspaceFailure(requestId: string | null, code: WorkspaceErrorCode): Extract<WorkspaceResponse,{ok:false}> {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: workspaceMessages[code] } };
}
