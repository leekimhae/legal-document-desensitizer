import { z } from 'zod';
import { correlationId, uuidSchema } from './ipc-contract.ts';

export const artifactRestoreChannel = 'case-redactor:artifact-restore-v1';
export const artifactTextLimit = 1_048_576;
const text = z.string().min(1).max(artifactTextLimit);
const base = { protocolVersion: z.literal(1), requestId: uuidSchema, workspaceId: uuidSchema };
export const artifactRestoreRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...base, action: z.literal('text'), text }),
  z.strictObject({ ...base, action: z.literal('save-text'), text }),
  z.strictObject({ ...base, action: z.literal('file') }),
]);
const tokens = z.array(z.string().min(3).max(40));
const resultSchema = z.strictObject({ restoredText: text.nullable(), count: z.number().int().nonnegative(),
  unmatched: tokens, ambiguous: tokens, savedPath: z.string().min(1).nullable() });
export const artifactRestoreMessages = {
  INVALID_REQUEST: '复敏请求无效。请检查输入长度后重试。',
  INVALID_RESPONSE: '未收到可核验的本机复敏结果。',
  CASE_CHANGED: '当前案件已切换或正在处理其他操作。请回到本案后重试。',
  CANCELLED: '已取消。',
  BUSY: '本案正在处理其他操作，请稍后重试。',
  REVIEW_REQUIRED: '请先到步骤 03 确认本案的复核结果。',
  UNLOCK_REQUIRED: '请先到步骤 04 的「恢复内部映射」按提示输入口令，完成后返回步骤 05 重试。',
  MAPPING_INVALID: '无法验证本案的映射或复核记录，请检查案件完整性。',
  AGENT_DIRECTORY: '复敏文件含真实信息，不能保存到 02_Agent脱敏材料 目录及其子目录。请换一个私有目录保存。',
  INPUT_READ: '无法读取所选文件。请确认文件仍在本机，关闭正在编辑它的程序后重新选择。',
  INPUT_FORMAT: '无法从文件中读取正文。请选择含正文的 .md、.txt 或 .docx 文件。Word 文件应能正常打开且未设置打开密码。',
  OUTPUT_EXISTS: '该文件名已存在。请换一个新文件名保存复敏结果。',
  OUTPUT_WRITE: '无法保存复敏文件。请在有写入权限的本机私有目录中新建 .md 或 .txt 文件。',
  CASE_UNAVAILABLE: '当前案件目录或发布记录未通过校验。请保留案件目录，重新打开本案后重试。',
  FILE_ERROR: '文件无法安全读取或写入。请确认格式受支持，并选择本机普通目录和一个尚不存在的新文件名。',
  FILE_LIMIT: '文件超出本机处理范围。输入文件最多 32 MiB，复敏正文最多 1 MiB（UTF-8）。',
} as const;
const code = z.enum(Object.keys(artifactRestoreMessages) as [keyof typeof artifactRestoreMessages, ...(keyof typeof artifactRestoreMessages)[]]);
export type ArtifactRestoreCode = keyof typeof artifactRestoreMessages;
export const artifactRestoreResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema, ok: z.literal(true), result: resultSchema }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false),
    error: z.strictObject({ code, message: z.string().max(200) }) }),
]);
export type ArtifactRestoreRequest = z.infer<typeof artifactRestoreRequestSchema>;
export type ArtifactRestoreResponse = z.infer<typeof artifactRestoreResponseSchema>;
export type ArtifactRestoreResult = z.infer<typeof resultSchema>;
export interface ArtifactRestoreBridge { request(raw: ArtifactRestoreRequest): Promise<ArtifactRestoreResponse> }
declare global { interface Window { caseRestore: ArtifactRestoreBridge } }

export function restoreFailure(requestId: string | null, code: ArtifactRestoreCode): ArtifactRestoreResponse {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: artifactRestoreMessages[code] } };
}
export function createArtifactRestoreBridge(invoke: (channel: string, input: unknown) => Promise<unknown>): ArtifactRestoreBridge {
  return Object.freeze({ async request(raw: ArtifactRestoreRequest) {
    const request = artifactRestoreRequestSchema.safeParse(raw);
    if (!request.success) return restoreFailure(correlationId(raw), 'INVALID_REQUEST');
    const id = request.data.requestId;
    try {
      const response = artifactRestoreResponseSchema.safeParse(await invoke(artifactRestoreChannel, request.data));
      if (!response.success || response.data.requestId !== id) return restoreFailure(id, 'INVALID_RESPONSE');
      if (!response.data.ok) return restoreFailure(id, response.data.error.code);
      const { savedPath, restoredText } = response.data.result;
      if ((raw.action === 'text') !== (savedPath === null) || (raw.action === 'text') !== (restoredText !== null))
        return restoreFailure(id, 'INVALID_RESPONSE');
      return response.data;
    } catch { return restoreFailure(id, 'INVALID_RESPONSE'); }
  } });
}
