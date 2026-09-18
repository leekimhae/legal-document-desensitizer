import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';
import { CASE_NEW_ERROR_CODES, caseErrorMessages, caseErrorSchema, caseOwnedCodeSchema,
  casePassthroughCodeSchema, type CaseErrorCode } from './case-contract.ts';

// WB-02, second of the two new channels.  `release:v1` is where P07/P08 live:
// planning, publishing, signing, rollback, release recovery, Agent access and the
// audit reads.  They share one version identity and one fail-closed gate, which
// is why they are one channel and why they are not merged into `case:v1`.
//
// This file is deliberately thin in this step.  §4.2.3 fixes the fields of eight
// `case:v1` actions; it does not fix any `release:v1` action's fields, and
// inventing them now would hand WB-04 a contract to argue with instead of a
// design to implement.  What WB-02 does pin is the part that is *already*
// decided: the channel name, the 14-name action table, the shared refusal
// vocabulary, and the fact that nothing on this channel is answerable yet.
export const releaseChannel = 'case-redactor:release:v1';

export const RELEASE_CHANNEL_ACTIONS = ['release.plan', 'release.publish', 'release.status',
  'release.rollback', 'release.sign', 'release.recover', 'access.grant', 'access.read', 'access.revoke',
  'recovery.warning', 'recovery.confirm', 'recovery.run', 'audit.read', 'audit.verify'] as const;
export type ReleaseChannelAction = typeof RELEASE_CHANNEL_ACTIONS[number];
export const releaseChannelActionSchema = z.enum(RELEASE_CHANNEL_ACTIONS);

// §4.3.1: the 17 new codes belong to *both* new contracts.  A code that only one
// of the two carried would make "which channel can refuse with this" depend on
// which file a reader happened to open.
export const releaseErrorMessages: Readonly<Record<string, string>> = Object.freeze({ ...caseErrorMessages });
export const releaseOwnedCodeSchema = caseOwnedCodeSchema;
export const releasePassthroughCodeSchema = casePassthroughCodeSchema;
export const releaseErrorCodeSchema = z.union([releaseOwnedCodeSchema, releasePassthroughCodeSchema]);
export const releaseErrorSchema = caseErrorSchema;
export type ReleaseErrorCode = CaseErrorCode;
export const RELEASE_INHERITED_NEW_CODES = CASE_NEW_ERROR_CODES;

/** What a request on this channel may look like while no action is wired: one of
 *  the 14 declared names, and nothing else.  `strictObject` is the point - an
 *  unwired action must be refused by name (`UNKNOWN_METHOD` semantics live in the
 *  request schema), and a permissive envelope would look like a wired channel
 *  that happens to ignore its parameters. */
export const releaseRequestSchema = z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema,
  action: releaseChannelActionSchema });
export type ReleaseRequest = z.infer<typeof releaseRequestSchema>;

/** The only answer this channel can give in this step is a refusal.  There is no
 *  success variant yet because there is no action whose result shape is fixed;
 *  a success variant with `result: z.unknown()` would be the placeholder this
 *  step is forbidden from shipping. */
export const releaseResponseSchema = z.strictObject({ protocolVersion: z.literal(1),
  requestId: uuidSchema.nullable(), ok: z.literal(false), error: releaseErrorSchema });
export type ReleaseResponse = z.infer<typeof releaseResponseSchema>;

export function releaseFailure(requestId: string | null, code: ReleaseErrorCode): ReleaseResponse {
  return { protocolVersion: 1, requestId, ok: false,
    error: { code, message: releaseErrorMessages[code] ?? code } };
}
