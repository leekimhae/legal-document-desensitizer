import { z } from 'zod';
import { correlationId, uuidSchema } from './ipc-contract.ts';
import { caseLabelSchema } from './workspace-contract.ts';

export const artifactRestoreChannel = 'case-redactor:artifact-restore-v1';
export const artifactTextLimit = 32 * 1024 * 1024;
export const artifactFileLimit = artifactTextLimit;
export const artifactWordWireLimit = 256 * 1024 * 1024;
const text = z.string().min(1).max(artifactTextLimit);
export const artifactBatchLimit = 64;
const envelope = { protocolVersion: z.literal(1), requestId: uuidSchema };
const base = { ...envelope, workspaceId: uuidSchema };
export const artifactOutputFormatSchema = z.enum(['docx', 'original']);
export type ArtifactOutputFormat = z.infer<typeof artifactOutputFormatSchema>;
const outputFormat = artifactOutputFormatSchema.optional(); // Absent keeps the v1 text/Markdown behavior.
export const artifactRestoreRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...envelope, action: z.literal('list-cases') }),
  z.strictObject({ ...base, action: z.literal('batch-files'), outputFormat }),
  z.strictObject({ ...base, action: z.literal('batch-folder'), outputFormat }),
  z.strictObject({ ...base, action: z.literal('text'), text }),
  z.strictObject({ ...base, action: z.literal('save-text'), text, outputFormat }),
  z.strictObject({ ...base, action: z.literal('file'), outputFormat }),
]);
const tokens = z.array(z.string().min(3).max(40));
const count = z.number().int().nonnegative();
const filename = z.string().min(1).max(255).regex(/^[^\\/:]+$/u);
const resultSchema = z.strictObject({ restoredText: text.nullable(), count,
  unmatched: tokens, ambiguous: tokens, savedPath: filename.nullable() });
export const restoreCaseLabelSchema = caseLabelSchema.regex(/^(?!.*(?:[a-z]:[\\/]|\\\\|^\/)).+$/iu);
const caseSummary = z.strictObject({ workspaceId: uuidSchema, caseLabel: restoreCaseLabelSchema,
  updatedAt: z.iso.datetime(), createdAt: z.iso.datetime(), status: z.enum(['ready', 'empty', 'needs-unlock', 'needs-migration']), tokenCount: count });
export const artifactRestoreMessages = {
  INVALID_REQUEST: '复敏请求无效。请检查输入长度后重试。',
  INVALID_RESPONSE: '未收到可核验的本机复敏结果。',
  CASE_CHANGED: '当前案件已切换或正在处理其他操作。请回到本案后重试。',
  CANCELLED: '已取消。',
  BUSY: '本案正在处理其他操作，请稍后重试。',
  REVIEW_REQUIRED: '请先到步骤 03 确认本案的复核结果。',
  UNLOCK_REQUIRED: '请先到步骤 04 的「恢复内部映射」按提示输入口令，完成后返回步骤 05 重试。',
  MIGRATION_REQUIRED: '这是旧格式案件。请先打开该案件，按提示创建新版迁移副本，再选择新版项目复敏。',
  MAPPING_INVALID: '无法验证本案的映射或复核记录，请检查案件完整性。',
  AGENT_DIRECTORY: '复敏文件含真实信息，不能保存到发布目录及其子目录。请换一个私有目录保存。',
  INPUT_READ: '无法读取所选文件。请确认文件仍在本机，关闭正在编辑它的程序后重新选择。',
  INPUT_FORMAT: '无法从文件中读取正文。请选择含正文的 .md、.txt 或 .docx 文件。Word 文件应能正常打开且未设置打开密码。',
  OUTPUT_EXISTS: '该文件名已存在。请换一个新文件名保存复敏结果。',
  OUTPUT_WRITE: '无法保存复敏文件。请在有写入权限的本机私有目录中新建 .docx、.md 或 .txt 文件。',
  CASE_UNAVAILABLE: '当前案件目录或发布记录未通过校验。请保留案件目录，重新打开本案后重试。',
  FILE_ERROR: '文件无法安全读取或写入。请确认格式受支持，并选择本机普通目录和一个尚不存在的新文件名。',
  FILE_LIMIT: '文件超出本机处理范围。输入文件、复敏正文（UTF-8）和生成的 Word 文件最多 32 MiB。',
  BATCH_LIMIT: '所选范围太大。每批最多 64 份文件，文件夹最多检查 4096 项、32 层子目录。请缩小选择范围。',
  NO_FILES: '所选文件夹中没有可处理的普通 .md、.txt 或 .docx 文件。',
  MATCH_WARNING: '当前项目与产物的代称匹配度过低，已按选择跳过。请核对案件代号。',
} as const;
const code = z.enum(Object.keys(artifactRestoreMessages) as [keyof typeof artifactRestoreMessages, ...(keyof typeof artifactRestoreMessages)[]]);
export type ArtifactRestoreCode = keyof typeof artifactRestoreMessages;
const fileReport = z.strictObject({ sourceName: filename, outputName: filename.nullable(), count,
  ambiguousCount: count, unmatchedCount: count, status: z.enum(['success', 'skipped', 'failed']), code: code.nullable(),
  formatNote: z.enum(['word-from-markdown', 'word-from-text', 'word-basic-layout']).optional() });
const payload = z.union([resultSchema, z.strictObject({ cases: z.array(caseSummary) }),
  z.strictObject({ files: z.array(fileReport).min(1).max(artifactBatchLimit) })]);
export const artifactRestoreResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...envelope, ok: z.literal(true), result: payload }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false),
    error: z.strictObject({ code, message: z.string().max(200) }) }),
]);
export type ArtifactRestoreRequest = z.infer<typeof artifactRestoreRequestSchema>;
export type ArtifactRestoreResponse = z.infer<typeof artifactRestoreResponseSchema>;
export type ArtifactRestoreResult = z.infer<typeof resultSchema>;
export type ArtifactCaseSummary = z.infer<typeof caseSummary>;
export type ArtifactFileReport = z.infer<typeof fileReport>;
export interface ArtifactRestoreBridge { request(raw: ArtifactRestoreRequest): Promise<ArtifactRestoreResponse> }
declare global { interface Window { caseRestore: ArtifactRestoreBridge } }

export function restoreFailure(requestId: string | null, code: ArtifactRestoreCode): ArtifactRestoreResponse {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: artifactRestoreMessages[code] } };
}
export function restoreRequestFailure(requestId: string | null, error: z.ZodError): ArtifactRestoreResponse {
  const oversizedText = error.issues.some(issue => issue.code === 'too_big' && issue.path[0] === 'text');
  return restoreFailure(requestId, oversizedText ? 'FILE_LIMIT' : 'INVALID_REQUEST');
}
export function createArtifactRestoreBridge(invoke: (channel: string, input: unknown) => Promise<unknown>): ArtifactRestoreBridge {
  return Object.freeze({ async request(raw: ArtifactRestoreRequest) {
    const request = artifactRestoreRequestSchema.safeParse(raw);
    if (!request.success) return restoreRequestFailure(correlationId(raw), request.error);
    const id = request.data.requestId;
    try {
      const response = artifactRestoreResponseSchema.safeParse(await invoke(artifactRestoreChannel, request.data));
      if (!response.success || response.data.requestId !== id) return restoreFailure(id, 'INVALID_RESPONSE');
      if (!response.data.ok) return restoreFailure(id, response.data.error.code);
      const result = response.data.result, action = request.data.action;
      if ('cases' in result) return action === 'list-cases' ? response.data : restoreFailure(id, 'INVALID_RESPONSE');
      if ('files' in result) return action === 'batch-files' || action === 'batch-folder' ? response.data : restoreFailure(id, 'INVALID_RESPONSE');
      if (!['text', 'file', 'save-text'].includes(action) ||
          (action === 'text') !== (result.savedPath === null) || (action === 'text') !== (result.restoredText !== null))
        return restoreFailure(id, 'INVALID_RESPONSE');
      return response.data;
    } catch { return restoreFailure(id, 'INVALID_RESPONSE'); }
  } });
}
