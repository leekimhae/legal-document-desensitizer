import { z } from 'zod';

export const IPC_CHANNELS = Object.freeze({
  request: 'case-redactor:request:v1',
  cancel: 'case-redactor:cancel:v1',
});
export const DEFAULT_TIMEOUT_MS = 5_000;
export const MAX_TIMEOUT_MS = 30_000;
export const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export const timeoutSchema = z.number().int().min(1).max(MAX_TIMEOUT_MS);

export const ERROR_MESSAGES = Object.freeze({
  INVALID_REQUEST: '请求格式不符合约定。',
  UNSUPPORTED_VERSION: '不支持此通信协议版本。',
  UNKNOWN_METHOD: '不支持此操作。',
  FORBIDDEN: '此页面无权执行该操作。',
  INVALID_RESPONSE: '响应格式不符合约定。',
  INTERNAL_ERROR: '操作未能完成。',
  CANCELLED: '操作已取消。',
  TIMEOUT: '操作已超时。',
  DUPLICATE_REQUEST: '请求标识已使用。',
  RESOURCE_LIMIT: '请求数量已达上限。',
  TRANSPORT_ERROR: '通信连接不可用。',
  PROTOCOL_ERROR: '通信协议校验失败。',
  RUNTIME_INTEGRITY: '运行环境完整性校验失败。',
  MODEL_LOAD_FAILED: '模型加载失败。',
  ISOLATION_REQUIRED: '缺少必要的进程隔离。',
  MEMORY_LIMIT: '运行内存不足。',
  PDF_ENCRYPTED: 'PDF 已加密，请先解除打开密码后再导入。',
  INVALID_PDF: 'PDF 文件损坏或格式不受支持，无法解析。',
  DOCUMENT_LIMIT_EXCEEDED: '文档页数或体积超出单份处理上限（当前单份 PDF 最多 1000 页），请拆分后再导入。',
  DOCUMENT_CONVERSION_FAILED: '文档无效或无法解析。',
  UNSUPPORTED_TEXT_ENCODING: '无法识别文本编码。',
  MARKITDOWN_RUNTIME_INTEGRITY: '旧版解析运行环境完整性校验失败。',
});
export type ErrorCode = keyof typeof ERROR_MESSAGES;
export const errorCodeSchema = z.enum(Object.keys(ERROR_MESSAGES) as [ErrorCode, ...ErrorCode[]]);
export const errorSchema = z.union((Object.keys(ERROR_MESSAGES) as ErrorCode[]).map((code) => z.strictObject({
  code: z.literal(code), message: z.literal(ERROR_MESSAGES[code]),
})));
export const failureSchema = z.strictObject({
  protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false), error: errorSchema,
});
export type Failure = z.infer<typeof failureSchema>;

export const statusSchema = z.strictObject({
  application: z.literal('case-redactor'), ipcVersion: z.literal(1), core: z.literal('not-connected'),
});
export type ApplicationStatus = z.infer<typeof statusSchema>;
export const statusRequestSchema = z.strictObject({
  protocolVersion: z.literal(1), requestId: uuidSchema, method: z.literal('app.status'),
  params: z.strictObject({}), timeoutMs: timeoutSchema,
});
export const statusResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema, ok: z.literal(true), result: statusSchema }),
  failureSchema,
]);
export type StatusResponse = z.infer<typeof statusResponseSchema>;
export const cancelRequestSchema = z.strictObject({
  protocolVersion: z.literal(1), requestId: uuidSchema, targetRequestId: uuidSchema,
});
export const cancelResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    protocolVersion: z.literal(1), requestId: uuidSchema, ok: z.literal(true),
    result: z.strictObject({ cancelled: z.boolean() }),
  }),
  failureSchema,
]);
export type CancelResponse = z.infer<typeof cancelResponseSchema>;
export const statusOptionsSchema = z.strictObject({ requestId: uuidSchema, timeoutMs: timeoutSchema.optional() });
export const cancelOptionsSchema = z.strictObject({ requestId: uuidSchema, targetRequestId: uuidSchema });
export type StatusOptions = z.infer<typeof statusOptionsSchema>;
export type CancelOptions = z.infer<typeof cancelOptionsSchema>;
export interface CaseRedactorBridge {
  getStatus(options: StatusOptions): Promise<StatusResponse>;
  cancel(options: CancelOptions): Promise<CancelResponse>;
}

export function correlationId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const parsed = uuidSchema.safeParse((raw as Record<string, unknown>).requestId);
  return parsed.success ? parsed.data : null;
}

export function failure(requestId: string | null, code: ErrorCode): Failure {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: ERROR_MESSAGES[code] } };
}

export function requestError(raw: unknown, checkMethod: boolean): ErrorCode {
  if (typeof raw === 'object' && raw !== null) {
    const object = raw as Record<string, unknown>;
    if (typeof object.protocolVersion === 'number' && object.protocolVersion !== 1) return 'UNSUPPORTED_VERSION';
    if (checkMethod && typeof object.method === 'string' && object.method !== 'app.status') return 'UNKNOWN_METHOD';
  }
  return 'INVALID_REQUEST';
}
