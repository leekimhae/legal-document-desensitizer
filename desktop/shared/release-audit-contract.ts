import { z } from 'zod';
import { SENSITIVE_AUDIT_ENTRY_VERSION, SENSITIVE_AUDIT_ACTIONS, SENSITIVE_AUDIT_OUTCOMES,
  SENSITIVE_AUDIT_STRUCTURAL_LABELS, SENSITIVE_MAX_CASE_FINDINGS, SENSITIVE_VAULT_SECRET_LABELS,
  sensitiveCategoryIdSchema, SENSITIVE_INTEGRITY_ISSUE_CODES } from './sensitive-contract.ts';

const handle = (max: number) => z.string().min(1).max(max).refine(text => !!text.trim() &&
  /^(?:[A-Za-z0-9._:-]|\[已屏蔽\])+$/u.test(text));
export const auditEntryViewSchema = z.strictObject({
  entryVersion: z.literal(SENSITIVE_AUDIT_ENTRY_VERSION), caseId: z.string().min(1).max(64),
  actor: handle(64), action: z.enum(SENSITIVE_AUDIT_ACTIONS), outcome: z.enum(SENSITIVE_AUDIT_OUTCOMES),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  correlationId: handle(64).refine(text => /^[A-Za-z0-9._-]+$/u.test(text.replaceAll('[已屏蔽]', 'A'))),
  objectId: handle(128).nullable(), categoryId: sensitiveCategoryIdSchema.nullable(),
  recordCount: z.number().int().min(0).max(100_000).nullable(), redactedCount: z.number().int().min(0).max(100_000),
  redactionLabels: z.array(z.enum([...SENSITIVE_AUDIT_STRUCTURAL_LABELS, ...SENSITIVE_VAULT_SECRET_LABELS, 'opaque-token'])).max(8),
  entryDigest: z.string().regex(/^[a-f0-9]{32}$/u),
}).superRefine((entry, ctx) => {
  if (entry.redactionLabels.join('|') !== [...new Set(entry.redactionLabels)].sort().join('|') ||
      !!entry.redactedCount !== !!entry.redactionLabels.length)
    ctx.addIssue({ code: 'custom', message: 'Audit redaction metadata mismatch' });
});
export const auditReadViewSchema = z.strictObject({ entries: z.array(auditEntryViewSchema).max(100),
  total: z.number().int().min(0).max(10_000), truncated: z.boolean() }).superRefine((view, ctx) => {
  if (view.total < view.entries.length || view.truncated !== (view.total > view.entries.length))
    ctx.addIssue({ code: 'custom', message: 'Audit count mismatch' });
});
export const auditVerifyViewSchema = z.strictObject({ ok: z.boolean(),
  claims: z.strictObject({ tokens: z.boolean().nullable(), envelope: z.boolean().nullable(), binding: z.boolean().nullable() }),
  issues: z.array(z.enum(SENSITIVE_INTEGRITY_ISSUE_CODES)).max(4096),
}).superRefine((view, ctx) => {
  if (view.ok !== Object.values(view.claims).every(claim => claim !== false) || new Set(view.issues).size !== view.issues.length)
    ctx.addIssue({ code: 'custom', message: 'Mapping verification claim mismatch' });
});
const projectionId = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/u);
export const auditEntityProjectionSchema = z.strictObject({ entityId: projectionId,
  categoryId: projectionId.max(64), token: z.string().max(40), ordinal: z.number().int().min(0).max(2_147_483_647).nullable() });
export const auditDocumentProjectionSchema = z.strictObject({ documentId: projectionId,
  findings: z.array(z.strictObject({ entityId: projectionId.nullable(), suggestedToken: z.string().max(40).nullable() })).max(SENSITIVE_MAX_CASE_FINDINGS) });
