import { PUBLISH_MAX_ENTRIES } from './publication-limits.ts';
import {z} from 'zod';
import {digestSchema} from './case-contract.ts';
import {uuidSchema} from './ipc-contract.ts';
import {releaseReviewerSchema} from './release-actions-contract.ts';
import {SENSITIVE_POLICY_VERSION,supportedRecognitionVersionSchema} from './sensitive-contract.ts';

export const signaturePublicationBindingSchema=z.strictObject({workspaceId:uuidSchema,epochId:uuidSchema,
  headDigest:digestSchema,sourcePlanDigest:digestSchema});
export type SignaturePublicationBinding=z.infer<typeof signaturePublicationBindingSchema>;
/** Separate v2 pin; the legacy signature contract and its digest algorithm stay unchanged. */
export const signatureRecordV2Schema=z.strictObject({
  recordVersion:z.literal('release-signature-v2'),releaseId:uuidSchema,manifestDigest:digestSchema,
  reviewer:releaseReviewerSchema,ruleSetVersion:supportedRecognitionVersionSchema,
  policyVersion:z.literal(SENSITIVE_POLICY_VERSION),reportDigest:digestSchema,
  reportDocumentCount:z.number().int().min(0),reportRefusedCount:z.literal(0),
  materialCount:z.number().int().min(2).max(PUBLISH_MAX_ENTRIES),materialRoot:digestSchema,
  signedAt:z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  correlationId:z.string().min(1).max(64),recordDigest:z.string().regex(/^[a-f0-9]{32}$/u),
  ...signaturePublicationBindingSchema.shape,
});
export const signatureV2Contract={schemaVersion:2,recordVersion:'release-signature-v2',digestAlgorithm:'sha256-first-32-hex',
  recordFields:Object.keys(signatureRecordV2Schema.shape).sort(),bindingFields:Object.keys(signaturePublicationBindingSchema.shape).sort(),
  maxMaterials:PUBLISH_MAX_ENTRIES,uniquenessFields:['workspaceId','epochId','headDigest']};
