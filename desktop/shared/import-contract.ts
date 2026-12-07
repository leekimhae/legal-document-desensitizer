import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';

export const importLimits = Object.freeze({ fileBytes: 1024 * 1024 * 1024, batchBytes: 8 * 1024 ** 3,
  workspaceBytes: 8 * 1024 ** 3, batchFiles: 64, workspaceFiles: 256, entries: 512, depth: 16, batches: 64 });
export const importMessages = Object.freeze({
  IMPORT_PATH: '文件路径不符合本地导入边界。', IMPORT_LINK: '不允许导入链接或通过链接访问材料。',
  IMPORT_COLLISION: '内部目标已存在或目录类型不正确，未覆盖已有内容。',
  IMPORT_TYPE: '文件类型不支持，或文件内容与扩展名不一致。', IMPORT_LIMIT: '材料超过导入上限。请按界面列出的单文件、每批和案件限额缩小批次，或拆分案件后重试。',
  FILE_TOO_LARGE: `单份导入文件最多 ${importLimits.fileBytes / 1024 ** 3} GiB，请拆分文件后重试。`,
  IMPORT_CHANGED: '导入过程中源文件发生变化，请确认文件已保存后重试。',
  IMPORT_INTEGRITY: '导入清单或副本完整性校验失败。', IMPORT_IO: '本地导入未完成，请检查文件占用、权限和可用空间。',
  IMPORT_DUPLICATE: '本批已包含这份材料，重复选择已跳过。', IMPORT_NO_WORKSPACE: '请先创建或打开工作区。',
  IMPORT_CANCELLED: '导入已停止，未提交本批结果。',
});
export type ImportCode = keyof typeof importMessages;
export const importCodeSchema = z.enum(Object.keys(importMessages) as [ImportCode, ...ImportCode[]]);
export const extensionSchema = z.enum(['.pdf', '.docx', '.txt', '.html', '.htm']);
const shaSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const importNameSchema = z.string().min(1).max(255);
export const importedDocumentSchema = z.strictObject({ materialId: uuidSchema, name: importNameSchema,
  bytes: z.number().int().min(1).max(importLimits.fileBytes), sha256: shaSchema,
  extension: extensionSchema, importedAt: z.iso.datetime() });
export type ImportedDocument = z.infer<typeof importedDocumentSchema>;
export const rejectionSchema = z.strictObject({ name: importNameSchema, code: importCodeSchema });
export type ImportRejection = z.infer<typeof rejectionSchema>;
export const batchSummarySchema = z.strictObject({ batchId: uuidSchema, importedAt: z.iso.datetime(),
  accepted: z.number().int().min(0).max(importLimits.batchFiles), rejected: z.array(rejectionSchema).max(importLimits.batchFiles) });
export const importViewSchema = z.strictObject({ documents: z.array(importedDocumentSchema).max(importLimits.workspaceFiles), lastBatch: batchSummarySchema.nullable() });
export type ImportView = z.infer<typeof importViewSchema>;
export const sourceRecordSchema = importedDocumentSchema.extend({
  sourcePath: z.string().min(1).max(1024), selectionRoot: z.string().min(1).max(1024), relativeSource: z.string().min(1).max(1024),
  sourceSha256: shaSchema, mime: z.enum(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/html']),
  sourceIdentity: z.strictObject({ device: z.string().regex(/^\d+$/), inode: z.string().regex(/^\d+$/), mtimeNs: z.string().regex(/^\d+$/), ctimeNs: z.string().regex(/^\d+$/) }),
});
export type SourceRecord = z.infer<typeof sourceRecordSchema>;
export const importReceiptSchema = z.strictObject({ schemaVersion: z.literal(1), workspaceId: uuidSchema, batchId: uuidSchema,
  sequence: z.number().int().min(1).max(importLimits.batches),
  importedAt: z.iso.datetime(), appVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  files: z.array(sourceRecordSchema).max(importLimits.batchFiles), rejected: z.array(rejectionSchema).max(importLimits.batchFiles) });
export type ImportReceipt = z.infer<typeof importReceiptSchema>;
