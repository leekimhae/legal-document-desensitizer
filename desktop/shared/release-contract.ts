import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';
import { CASE_NEW_ERROR_CODES, caseErrorMessages, caseOwnedCodeSchema,
  casePassthroughCodeSchema, caseWorkspaceIdSchema, clientTokenSchema, digestSchema }
  from './case-contract.ts';
import { RELEASE_04A_ACTIONS, RELEASE_PATH_CODES, RELEASE_TTL_MAX_MS, accessGrantViewSchema,
  accessReadResultSchema, accessRevokeViewSchema, releasePathCodeSchema, releasePlanViewSchema,
  releasePublishedSchema, releaseRollbackViewSchema, releasePublishCodeSchema, releasePublishMessages, releaseReadPathSchema,
  releaseRecoverViewSchema, releaseResultSchema, releaseReviewerSchema, releaseStatusViewSchema }
  from './release-actions-contract.ts';
import { releaseSignedSchema, recoveryGrantIdSchema, recoveryWarningViewSchema,
  recoveryGrantViewSchema, recoveryRunViewSchema } from './release-actions-contract.ts';
import { sensitiveSignCodeSchema, sensitiveSignMessages, sensitiveRecoveryCodeSchema,
  sensitiveRecoveryMessages, sensitiveAuditCodeSchema, sensitiveAuditMessages,
  sensitiveIntegrityCodeSchema, sensitiveIntegrityMessages } from './sensitive-contract.ts';
import { auditReadViewSchema, auditVerifyViewSchema } from './release-audit-contract.ts';
import { REVIEW_READINESS_BLOCKERS, reviewReadinessBlockerSchema }
  from './review-readiness-contract.ts';

// WB-02, second of the two new channels.  `release:v1` is where P07/P08 live:
// planning, publishing, signing, rollback, release recovery, Agent access and the
// audit reads.  They share one version identity and one fail-closed gate, which
// is why they are one channel and why they are not merged into `case:v1`.
//
// WB-04a wires eight names; WB-04b now adds controlled signing. What WB-02 pinned and this step does
// not touch: the channel name, the fourteen-name action table, and the fact that
// the vocabulary of a refusal is the case channel's (one table, one owner).  What
// this step adds: a request branch with a validated shape per wired action, a
// response union that can answer, and the `PATH_*` family - the codes every
// `access.*` refusal travels in, which until now no shared contract admitted.
//
// The comment that used to stand here said the channel was "deliberately thin in
// this step ... nothing on this channel is answerable yet".  That was true of
// WB-02 and is not true of this one, so it is replaced rather than extended.
export const releaseChannel = 'case-redactor:release:v1';

export const RELEASE_CHANNEL_ACTIONS = ['release.plan', 'release.publish', 'release.status',
  'release.rollback', 'release.sign', 'release.recover', 'access.grant', 'access.read', 'access.revoke',
  'recovery.warning', 'recovery.confirm', 'recovery.run', 'audit.read', 'audit.verify'] as const;
export type ReleaseChannelAction = typeof RELEASE_CHANNEL_ACTIONS[number];
export const releaseChannelActionSchema = z.enum(RELEASE_CHANNEL_ACTIONS);

/** The actions this step answers.  `releaseRequestSchema` is the union *over
 *  these*, so a declared-but-unwired name is refused as `INVALID_REQUEST` before
 *  a handler is looked for - the same shape `case-contract.ts` uses for the names
 *  it does not carry yet. All fourteen declared names now have handlers. */
export const RELEASE_WIRED_ACTIONS = [...RELEASE_04A_ACTIONS, 'release.sign',
  'recovery.warning', 'recovery.confirm', 'recovery.run', 'audit.read', 'audit.verify'] as const;
export type ReleaseWiredAction = typeof RELEASE_WIRED_ACTIONS[number];

/** The sentences for the path family.  They are written here because this is the
 *  first contract that carries these codes: `native-broker.ts` has the codes and
 *  no messages, and a refusal that reaches the lawyer as a bare identifier is the
 *  failure mode `case-contract.ts:138-143` records for the passphrase record.
 *  Keeping each code's own sentence beside the code is the same discipline the
 *  case channel's table follows. */
const releasePathMessages: Readonly<Record<string, string>> = Object.freeze({
  PATH_INVALID: '该路径不符合发布区允许的形状，已拒绝。',
  PATH_DENIED: '该位置不在本次授权范围内，已拒绝。',
  PATH_LINK: '该位置是链接或被硬链接，不作为普通文件处理。',
  PATH_CHANGED: '我认识的那个对象已经变了（内容或被替换），已停止操作。',
  PATH_COLLISION: '目标已存在，拒绝创建而不覆盖。',
  PATH_LIMIT: '路径或授权数量已达上限，已停止操作。',
  PATH_BUSY: '另一个实例正在处理同一位置，请等待它结束。',
  PATH_IO: '本地文件操作未完成，请检查目录权限与可用空间。',
  PATH_PROTOCOL: '本地文件代理的请求或应答不符合约定。',
  PATH_EXPIRED: '该授权已到期，请重新授权。',
  PATH_REVOKED: '该授权已被撤权或会话已关闭。',
  PATH_RECOVERY: '中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留现场并检查目录权限。',
  PUBLICATION_CHANGED: '发布版本已变化，本次授权已失效，请重新申请授权。',
});

// §4.3.1: the 17 new codes belong to *both* new contracts.  A code that only one
// of the two carried would make "which channel can refuse with this" depend on
// which file a reader happened to open.
export const releaseErrorMessages: Readonly<Record<string, string>> = Object.freeze({
  ...caseErrorMessages, ...releasePathMessages, ...releasePublishMessages, ...sensitiveSignMessages,
  ...sensitiveRecoveryMessages, ...sensitiveAuditMessages, ...sensitiveIntegrityMessages });
export const releaseOwnedCodeSchema = caseOwnedCodeSchema;
export const releasePassthroughCodeSchema = casePassthroughCodeSchema;
/** Four arms: what the release layer says itself, what the case domains already
 *  own, the path family a grant or a read refuses with, and the publish / access
 *  families a publish or a read refuses with.  The last two are admissions of
 *  codes that already had owners, not new codes - see
 *  `release-actions-contract.ts` for the gap this closes (found before any
 *  release path was wired) and for what is deliberately still missing (the
 *  WB-04b families). */
export const releaseErrorCodeSchema = z.union([releaseOwnedCodeSchema,
  releasePassthroughCodeSchema, releasePathCodeSchema, releasePublishCodeSchema, sensitiveSignCodeSchema,
  sensitiveRecoveryCodeSchema, sensitiveAuditCodeSchema, sensitiveIntegrityCodeSchema,z.literal('PUBLICATION_CHANGED')]);
/** The type has to be the schema's own, not the case channel's: `CaseErrorCode`
 *  is the union of the case arms only, so aliasing it would have made every
 *  `PATH_*` and `SENSITIVE_PUBLISH_*` refusal a type error at the point of use -
 *  and, worse, would have let a caller believe the set is smaller than what the
 *  channel will actually accept.  Derived rather than restated, so the type cannot
 *  drift from the schema it describes. */
export type ReleaseErrorCode = z.infer<typeof releaseErrorCodeSchema>;
/** The refusal's own shape, spelled here rather than aliased to
 *  `caseErrorSchema`: that schema validates the *code* against the case
 *  channel's union, so aliasing it would have refused every `PATH_*` and
 *  `SENSITIVE_PUBLISH_*` refusal the arms above were just widened to admit - a
 *  board that only widened the union and stopped would have produced exactly that
 *  bug, which is why the first run of the test file failed on it. */
export const releaseErrorSchema = z.strictObject({ code: releaseErrorCodeSchema,
  message: z.string().min(1).max(200),
  operationId:uuidSchema.optional(),
  blockers: z.array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length)
    .optional() }).superRefine((error, ctx) => {
  if (error.blockers === undefined) return;
  if (error.code !== 'SENSITIVE_RELEASE_PLAN_STALE' || !error.blockers.length ||
      error.blockers.some((blocker, index) => index > 0 &&
        REVIEW_READINESS_BLOCKERS.indexOf(blocker)
        <= REVIEW_READINESS_BLOCKERS.indexOf(error.blockers![index - 1])))
    ctx.addIssue({ code: 'custom', message: 'Invalid release readiness blockers' });
});
export const RELEASE_INHERITED_NEW_CODES = CASE_NEW_ERROR_CODES;
export const RELEASE_PATH_CODE_SET = RELEASE_PATH_CODES;

const base = { protocolVersion: z.literal(1), requestId: uuidSchema };

// ---- 请求 ------------------------------------------------------------------
// `strictObject` throughout: an extra key is refused before any handler runs, so
// "the renderer sent something this step does not know" is a refusal about the
// request rather than a field quietly ignored.
export const releaseRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...base, action: z.literal('audit.read'), workspaceId: caseWorkspaceIdSchema,
    limit: z.number().int().min(1).max(100).optional() }),
  z.strictObject({ ...base, action: z.literal('audit.verify'), workspaceId: caseWorkspaceIdSchema }),
  z.strictObject({ ...base, action: z.literal('recovery.warning'), workspaceId: caseWorkspaceIdSchema }),
  z.strictObject({ ...base, action: z.literal('recovery.confirm'), workspaceId: caseWorkspaceIdSchema,
    warningSha256: digestSchema, warningText: z.string().min(1).max(4096), actor: releaseReviewerSchema }),
  z.strictObject({ ...base, action: z.literal('recovery.run'), workspaceId: caseWorkspaceIdSchema,
    grantId: recoveryGrantIdSchema, clientToken: clientTokenSchema }),
  z.strictObject({ ...base, action: z.literal('release.sign'), workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema, manifestSha256: digestSchema, safetyReportDigest: digestSchema,
    reviewer: releaseReviewerSchema, clientToken: clientTokenSchema }),
  // 1. release.plan - read-only. The lawyer echoes the digest of the preview
  //    actually inspected; Main validates a separate durable disk witness.
  z.strictObject({ ...base, action: z.literal('release.plan'),
    workspaceId: caseWorkspaceIdSchema, expectedPreviewDigest: digestSchema }),
  // 2. release.publish - return the one-time release ID issued with the plan
  //    digest, who asks for it, that this is one intent, and the case. Main must
  //    check the ID/digest pair against its case-locked plan record and consume it.
  //    The same lawyer preview digest must still match the disk witness.
  z.strictObject({ ...base, action: z.literal('release.publish'), workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema, planDigest: digestSchema, reviewer: releaseReviewerSchema,
    expectedPreviewDigest: digestSchema, clientToken: clientTokenSchema }),
  // 3. release.status - read-only, and the action that must be able to say
  //    "there is a candidate nobody has claimed" after a restart (§3.7).
  z.strictObject({ ...base, action: z.literal('release.status'), workspaceId: caseWorkspaceIdSchema }),
  // 4. release.rollback - names the version to go back to.  Which versions are
  //    eligible ("the one the pointer names was preceded by") is Main's rule and
  //    not a shape.
  z.strictObject({ ...base, action: z.literal('release.rollback'), workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema, clientToken: clientTokenSchema }),
  // 5. release.recover - `adopt` is deliberately required rather than defaulted:
  //    "clean up around a candidate" and "make this candidate current" are the two
  //    answers a lawyer gives, and a default would let a caller express one while
  //    thinking the other.  §3.9's gate is what an `adopt: true` has to pass.
  z.discriminatedUnion('adopt', [
    z.strictObject({ ...base, action: z.literal('release.recover'),
      workspaceId: caseWorkspaceIdSchema, adopt: z.literal(true), releaseId: uuidSchema,
      expectedPreviewDigest: digestSchema, clientToken: clientTokenSchema }),
    z.strictObject({ ...base, action: z.literal('release.recover'),
      workspaceId: caseWorkspaceIdSchema, adopt: z.literal(false),
      expectedPreviewDigest: z.null(), clientToken: clientTokenSchema }),
  ]),
  // 6. access.grant - a read-only lease on the version the pointer names *now*.
  z.strictObject({ ...base, action: z.literal('access.grant'), workspaceId: caseWorkspaceIdSchema,
    ttlMs: z.number().int().min(1).max(RELEASE_TTL_MAX_MS), clientToken: clientTokenSchema }),
  // 7. access.read - the path is release-relative and shaped by the publication
  //    policy; whether it may be read *now* depends on the pointer and is Main's.
  z.strictObject({ ...base, action: z.literal('access.read'), workspaceId: caseWorkspaceIdSchema,
    grantId: uuidSchema, path: releaseReadPathSchema }),
  // 8. access.revoke - the lease to end.
  z.strictObject({ ...base, action: z.literal('access.revoke'), workspaceId: caseWorkspaceIdSchema,
    grantId: uuidSchema, clientToken: clientTokenSchema }),
]);
export type ReleaseRequest = z.infer<typeof releaseRequestSchema>;

// ---- 响应 ------------------------------------------------------------------
/** §4.7.2's "the first response *is* the object a retry returns" is why each
 *  action's answer is one member of the result union rather than a per-action
 *  envelope.  The union itself lives beside the shapes it collects. */
export const releaseResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...base, ok: z.literal(true), result: releaseResultSchema }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false),
    error: releaseErrorSchema }),
]);
export type ReleaseResponse = z.infer<typeof releaseResponseSchema>;

/** The pairing check, the case channel's own rule applied here: a response whose
 *  `requestId` is not the request's, or whose payload belongs to another action,
 *  is refused in both directions.  A refusal is admissible for any action - a
 *  refusal is about the action, not a claim about its payload. */
export function matchesReleaseResponse(input: ReleaseRequest, response: ReleaseResponse): boolean {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  const result = response.result;
  switch (input.action) {
    case 'audit.read': {
      const view = auditReadViewSchema.safeParse(result);
      return view.success && view.data.entries.length <= (input.limit ?? 50) &&
        view.data.entries.every(entry => entry.caseId === input.workspaceId);
    }
    case 'audit.verify': return auditVerifyViewSchema.safeParse(result).success;
    case 'recovery.warning': return recoveryWarningViewSchema.safeParse(result).success;
    case 'recovery.confirm': {
      const parsed = recoveryGrantViewSchema.safeParse(result);
      return parsed.success && parsed.data.warningSha256 === input.warningSha256;
    }
    case 'recovery.run': return recoveryRunViewSchema.safeParse(result).success;
    case 'release.sign': {
      const signed = releaseSignedSchema.safeParse(result);
      return signed.success && signed.data.releaseId === input.releaseId &&
        signed.data.manifestSha256 === input.manifestSha256 &&
        signed.data.safetyReportDigest === input.safetyReportDigest &&
        signed.data.reviewer === input.reviewer;
    }
    case 'release.plan': return releasePlanViewSchema.safeParse(result).success;
    case 'release.publish': {
      const published = releasePublishedSchema.safeParse(result);
      return published.success && published.data.current.releaseId === input.releaseId;
    }
    case 'release.status': return releaseStatusViewSchema.safeParse(result).success;
    case 'release.rollback': return releaseRollbackViewSchema.safeParse(result).success;
    case 'release.recover': return releaseRecoverViewSchema.safeParse(result).success;
    case 'access.grant': return accessGrantViewSchema.safeParse(result).success;
    // Material and Main-mediated root markers have fixed shapes
    // in `release-actions-contract.ts`; an arbitrary object cannot cross here.
    case 'access.read': return accessReadResultSchema.safeParse(result).success;
    case 'access.revoke': return accessRevokeViewSchema.safeParse(result).success;
  }
}

export function releaseFailure(requestId: string | null, code: ReleaseErrorCode,
  blockers?: readonly z.infer<typeof reviewReadinessBlockerSchema>[],operationId?:string): ReleaseResponse {
  return { protocolVersion: 1, requestId, ok: false,
    error: { code, message: releaseErrorMessages[code] ?? code,
      ...(blockers?.length ? { blockers: [...blockers] } : {}),...(operationId?{operationId}:{}) } };
}
