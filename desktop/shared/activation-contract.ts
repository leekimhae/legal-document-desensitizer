import { z } from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES } from './publication-limits.ts';
import { publishReleaseIdRefusal } from './atomic-release-contract.ts';
import { CASE_CONTAINER_MAX_BYTES } from './case-storage-limits.ts';

export const ACTIVATION_PROTOCOL = 'wb05-activation-v2';
export const ACTIVATION_MAX_RECORD_BYTES = 4096;
export const ACTIVATION_MAX_CHAIN = 4096;
export const CASE_RESOURCE_KEYS = ['policy', 'scan', 'resolve', 'mapping', 'region', 'preview-confirmation'] as const;
export const ACTIVATION_RESOURCES = [...CASE_RESOURCE_KEYS, 'publication'] as const;
export type CaseResourceKey = typeof CASE_RESOURCE_KEYS[number];
export const ACTIVATION_CODES = ['STATE_CONFLICT', 'ACTIVATION_INVALID', 'OBJECT_INCOMPLETE',
  'FORMAT_UNSUPPORTED', 'CHAIN_LIMIT', 'OUTCOME_UNCERTAIN'] as const;
export class ActivationError extends Error {
  readonly code: typeof ACTIVATION_CODES[number];
  constructor(code: typeof ACTIVATION_CODES[number]) { super(code); this.code = code; }
}
const ACTION_RESOURCES = {
  'policy.set': 'policy', 'scan.run': 'scan', 'resolve.run': 'resolve', 'resolve.decide': 'resolve',
  'vault.seal': 'mapping', 'region.render': 'region', 'review.confirm-preview': 'preview-confirmation',
} as const;
const action = z.enum(Object.keys(ACTION_RESOURCES) as [keyof typeof ACTION_RESOURCES, ...Array<keyof typeof ACTION_RESOURCES>]);
export function actionResource(value: string): CaseResourceKey {
  const parsed = action.safeParse(value);
  if (!parsed.success) throw new ActivationError('ACTIVATION_INVALID');
  return ACTION_RESOURCES[parsed.data];
}
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.uuid().refine(value => value === value.toLowerCase());
export const activationFormatSchema = z.strictObject({
  schemaVersion: z.literal(2), protocol: z.literal(ACTIVATION_PROTOCOL), workspaceId: id, epochId: id,
  rootRole: z.enum(['case', 'publication']), resourceKeys: z.array(z.enum(ACTIVATION_RESOURCES)),
}).superRefine((value, ctx) => {
  const expected = value.rootRole === 'case' ? CASE_RESOURCE_KEYS : ['publication'];
  if (value.resourceKeys.join('\0') !== expected.join('\0'))
    ctx.addIssue({ code: 'custom', message: 'Root resource set must match its role' });
});
export type FormatDocument = z.infer<typeof activationFormatSchema>;
const objectSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('container'), generationId: id,
    bytes: z.number().int().min(0).max(CASE_CONTAINER_MAX_BYTES), sha256: digest, containerAction: action }),
  z.strictObject({ kind: z.literal('publication'), releaseId: z.string().refine(value => publishReleaseIdRefusal(value) === null),
    manifestSha256: digest, contentDigest: digest, entryCount: z.number().int().min(0).max(PUBLISH_MAX_ENTRIES),
    byteCount: z.number().int().min(0).max(PUBLISH_MAX_ENTRIES * PUBLISH_MAX_FILE_BYTES), sourcePlanDigest: digest }),
]);
export const activationRecordSchema = z.strictObject({
  schemaVersion: z.literal(2), protocol: z.literal(ACTIVATION_PROTOCOL), workspaceId: id, epochId: id,
  resourceKey: z.enum(ACTIVATION_RESOURCES), sequence: z.number().int().min(1).max(ACTIVATION_MAX_CHAIN),
  predecessorDigest: digest, operationId: id, tokenDigest: digest, requestDigest: digest, object: objectSchema,
}).superRefine((value, ctx) => {
  if ((value.object.kind === 'publication' && value.resourceKey !== 'publication') ||
    (value.object.kind === 'container' && actionResource(value.object.containerAction) !== value.resourceKey))
    ctx.addIssue({ code: 'custom', message: 'Object action and resource must match' });
});
export type ActivationRecord = z.infer<typeof activationRecordSchema>;

function scalarString(value: string): void {
  for (const char of value) {
    const point = char.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) throw new ActivationError('ACTIVATION_INVALID');
  }
}
function compareKeys(a: string, b: string): number {
  const left = Array.from(a, char => char.codePointAt(0)!), right = Array.from(b, char => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(left.length, right.length); i++) if (left[i] !== right[i]) return left[i] - right[i];
  return left.length - right.length;
}
function canonical(value: unknown, depth = 0): string {
  if (depth > 12) throw new ActivationError('ACTIVATION_INVALID');
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') { scalarString(value); return JSON.stringify(value); }
  if (typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => canonical(item, depth + 1)).join(',') + ']';
  if (typeof value === 'object' && value !== null &&
      [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    const obj = value as Record<string, unknown>;
    return '{' + Object.keys(obj).sort(compareKeys).map(key => {
      scalarString(key); return JSON.stringify(key) + ':' + canonical(obj[key], depth + 1);
    }).join(',') + '}';
  }
  throw new ActivationError('ACTIVATION_INVALID');
}
export function canonicalBytes(value: unknown): Uint8Array { return new TextEncoder().encode(canonical(value)); }
function pack<T>(value: unknown, schema: z.ZodType<T>, code: 'ACTIVATION_INVALID' | 'FORMAT_UNSUPPORTED'): Uint8Array {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ActivationError(code);
  const bytes = canonicalBytes(parsed.data);
  if (bytes.length > ACTIVATION_MAX_RECORD_BYTES) throw new ActivationError(code);
  return bytes;
}
function parse<T>(bytes: Uint8Array, schema: z.ZodType<T>, code: 'ACTIVATION_INVALID' | 'FORMAT_UNSUPPORTED'): T {
  if (bytes.length === 0 || bytes.length > ACTIVATION_MAX_RECORD_BYTES) throw new ActivationError(code);
  try {
    const parsed = schema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)));
    const expected = pack(parsed, schema, code);
    if (bytes.length !== expected.length || bytes.some((byte, i) => byte !== expected[i])) throw new ActivationError(code);
    return parsed;
  } catch { throw new ActivationError(code); }
}
export const formatBytes = (value: unknown): Uint8Array => pack(value, activationFormatSchema, 'FORMAT_UNSUPPORTED');
export const recordBytes = (value: unknown): Uint8Array => pack(value, activationRecordSchema, 'ACTIVATION_INVALID');
export const parseFormat = (bytes: Uint8Array): FormatDocument => parse(bytes, activationFormatSchema, 'FORMAT_UNSUPPORTED');
export const parseActivation = (bytes: Uint8Array): ActivationRecord => parse(bytes, activationRecordSchema, 'ACTIVATION_INVALID');
