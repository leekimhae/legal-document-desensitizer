import { z } from 'zod';
import { correlationId, ERROR_MESSAGES, uuidSchema } from './ipc-contract.ts';
import { workspaceMessages } from './workspace-contract.ts';
import {
  caseScanReceiptSchema, SENSITIVE_MAX_CASE_FINDINGS,
  sensitiveCategoryCatalogSchema, sensitivePassphraseMessages, sensitivePolicyCodeSchema, sensitivePolicyMessages, sensitivePolicySchema,
  sensitiveResolutionCodeSchema, sensitiveResolutionDecisionSchema, sensitiveResolutionMessages,
  sensitiveResolutionReceiptSchema,
  sensitiveScanCodeSchema, sensitiveScanMessages, sensitiveVaultCodeSchema, sensitiveVaultMessages,
  sensitiveVaultReceiptSchema,
} from './sensitive-contract.ts';
// WB-03.  The review family's three codes travel on this channel now, and they
// are *imported* rather than restated: each one already has an owner, a message
// and a pin in its own contract, and a second copy here is how two readings of
// one refusal start.
import { sensitiveBatchCodeSchema, sensitiveBatchMessages, sensitiveBatchPlanSchema,
  sensitiveBatchRequestSchema } from './batch-contract.ts';
import { sensitiveDecisionActorSchema, sensitiveDecisionCodeSchema,
  sensitiveDecisionMessages, sensitiveDecisionRowIdSchema, sensitiveDecisionTokenSchema,
  sensitiveDecisionViewSchema, SENSITIVE_DECISION_KINDS } from './decision-contract.ts';
import {
  sensitivePreviewCodeSchema, sensitivePreviewLayoutSchema, sensitivePreviewMessages, sensitivePreviewSchema,
  SENSITIVE_PREVIEW_DEFAULT_LAYOUT,
} from './preview-contract.ts';
import {
  sensitiveReviewCodeSchema, sensitiveReviewMessages, sensitiveReviewSelectorSchema,
  sensitiveReviewViewSchema,
} from './review-contract.ts';
import { sensitiveManualCodeSchema, sensitiveManualMessages, sensitiveManualRequestSchema,
  sensitiveManualPlanSchema, sensitiveManualDraftSchema } from './manual-contract.ts';
import { sensitiveRegionCodeSchema, sensitiveRegionDocumentIdSchema,
  sensitiveRegionMessages, sensitiveRegionPlanSchema, SENSITIVE_REGION_MAX_PAGES } from './region-contract.ts';
import { finalRegionPlanSchema } from './final-region-contract.ts';
import { regionPageResultSchema, regionRenderResultSchema } from './region-render-contract.ts';
import { previewConfirmationSchema, reviewReadinessSchema } from './review-readiness-contract.ts';

// WB-02.  The two new channels exist because P05/P06 share one "case as it now
// stands" and one set of staleness rules, while P07/P08 share one version
// identity: splitting either group across channels would scatter the digest
// comparisons that decide whether a preview is stale, and "is this stale" has to
// have exactly one answer.  The existing two channels are untouched.
export const caseChannel = 'case-redactor:case:v1';
export const releaseChannel = 'case-redactor:release:v1';

// ---- 动作闭集（§4.2.1 / §4.2.2 的表，逐行抄写） ---------------------------
// The channel table is the declared action vocabulary. CASE_WIRED_ACTIONS below
// identifies the subset with a validated request and an actual Main handler.
export const CASE_CHANNEL_ACTIONS = ['policy.catalog', 'policy.get', 'policy.set', 'scan.run',
  'scan.receipt', 'resolve.run', 'resolve.receipt', 'resolve.decide', 'vault.seal', 'vault.status', 'vault.verify', 'review.list',
  'review.preview', 'review.decide', 'decisions.state', 'review.snapshot', 'batch.plan', 'batch.apply', 'manual.plan',
  'manual.apply', 'manual.revoke', 'manual.state', 'region.plan', 'region.final-plan',
  'region.render', 'region.page', 'review.readiness', 'review.confirm-preview', 'task.status'] as const;
export type CaseChannelAction = typeof CASE_CHANNEL_ACTIONS[number];
export const caseChannelActionSchema = z.enum(CASE_CHANNEL_ACTIONS);

/** The actions this step already answers.  `caseRequestSchema` is the union over
 *  these; an unwired name is refused as `INVALID_REQUEST`, exactly as the
 *  workspace channel already refuses a method it does not carry.
 *
 *  The set is asserted against the request union dynamically by the IPC test,
 *  so adding a name without its request shape fails. */
export const CASE_WIRED_ACTIONS = ['policy.catalog', 'policy.get', 'policy.set', 'scan.run',
  'scan.receipt', 'resolve.run', 'resolve.receipt', 'resolve.decide', 'vault.seal', 'vault.status', 'task.status',
  'review.list', 'review.preview', 'decisions.state', 'review.snapshot',
  // WB-03's write pair, plus the read that has to precede one of them: a batch is
  // applied against the `scopeDigest` a plan produced, so `batch.plan` is not
  // optional decoration - without it `batch.apply` has nothing to name.
  'review.decide', 'batch.plan', 'batch.apply',
  'manual.plan', 'manual.apply', 'manual.revoke', 'manual.state', 'region.plan',
  'region.final-plan', 'region.render', 'region.page', 'review.readiness',
  'review.confirm-preview'] as const;
/** The actions that write, and therefore owe a `clientToken` and the digest of
 *  what they read (§4.7.1).  `review.decide` and `batch.apply` write an
 *  *append-files* product rather than replacing one artifact; the requirement is
 *  the same and so is the code that enforces it. */
export const CASE_WRITE_ACTIONS = ['policy.set', 'scan.run', 'resolve.run', 'resolve.decide', 'vault.seal',
  'review.decide', 'batch.apply', 'manual.apply', 'manual.revoke', 'region.render',
  'review.confirm-preview'] as const;

// ---- 信封字段 --------------------------------------------------------------
export const clientTokenSchema = uuidSchema;
export const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);
// §4.2.3 keeps the identifier alphabet rather than the UUID one: the session
// registry compares this against the active workspace, and a reader should be
// able to see that this is an identifier, not necessarily a case folder name.
export const caseWorkspaceIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);

// ---- 错误码 ----------------------------------------------------------------
// §4.3.1: the 17 new codes live in the new contracts only; they do not join the
// workspace table.  The count is the design's and is asserted, not maintained by
// hand: `tests/product/case-ipc-contract.test.mjs` compares this table against
// the §4.3.1 list name by name.
export const CASE_NEW_ERROR_MESSAGES = Object.freeze({
  SENSITIVE_POLICY_STALE: '脱敏类别设置已被改动，请重新读取后再提交。',
  SENSITIVE_SCAN_STALE: '扫描回执与提交时读到的不一致，请重新扫描后再提交。',
  SENSITIVE_RESOLUTION_STALE: '跨文件解析回执已被改动，请重新解析后再提交。',
  SENSITIVE_VAULT_KEY_UNAVAILABLE: '案件主秘密当前在应用内不可得，未封存映射——这是具名拒绝，不是空回执。',
  SENSITIVE_DECISION_STALE: '复核决定已被改动，请重新读取后再提交。',
  SENSITIVE_REVIEW_CONTEXT_STALE: '复核清单或替换结果已变化，请重新读取全案后再提交。',
  SENSITIVE_MANUAL_RULE_UNKNOWN: '要撤销的人工规则不在生效列表中。',
  SENSITIVE_REGION_STALE: '图片区域计划已被改动，请重新生成计划后再出图。',
  DUPLICATE_IN_FLIGHT: '同一次确认正在处理中，请等待它结束而不是重新提交。',
  IDEMPOTENCY_TOKEN_REUSED: '此确认标识已用于另一次内容不同的操作，请重新发起一次新的确认。',
  IDEMPOTENCY_DIVERGENCE: '保存的处理结果与它的摘要不一致，已停止返回结果。',
  IDEMPOTENCY_ABANDONED: '上一次受理并未施加到案件上，可以用同一次确认重新提交。',
  IDEMPOTENCY_INDETERMINATE: '上一次受理是否已经施加无法判定，已阻止此操作的后续请求，需人工确认后处理。',
  IDEMPOTENCY_RESULT_UNAVAILABLE: '此次确认已判定为已施加，但保存的结果不可用，不能按当前产物重算后顶替。',
  IDEMPOTENCY_LIMIT: '本案的保存结果或确认记录超出容量上限。请拆分案件，或联系维护人员处理后再继续。',
  IDEMPOTENCY_LEDGER_INVALID: '确认台账不可解析或最后一行不完整，已停止此操作的读写，不做自动截断。',
  SENSITIVE_SIGN_LEDGER_TRUNCATED: '签署台账最后一行不完整（崩溃留下的半行），需先按恢复流程处置。',
  WORKSPACE_DRAINING: '正在切换案件，暂不接受新的写请求。',
});
export const CASE_NEW_ERROR_CODES = Object.freeze(Object.keys(CASE_NEW_ERROR_MESSAGES));

// Reused rather than re-declared (§4.3.1): these already have an owner, and a
// second table for the same code is how two readings of one measurement start.
const REUSED_FROM_IPC = ['INVALID_REQUEST', 'UNSUPPORTED_VERSION', 'UNKNOWN_METHOD', 'FORBIDDEN',
  'INVALID_RESPONSE', 'INTERNAL_ERROR', 'CANCELLED', 'TIMEOUT', 'DUPLICATE_REQUEST', 'RESOURCE_LIMIT',
  'ISOLATION_REQUIRED'] as const;

// Codes whose user-facing text is already fixed somewhere else in the repository.
// The pin below is a shape, not the text: a case-channel failure carries the code
// the layer that refused produced, and the message that layer owns.  The product
// test does the equality the JSON Schema cannot (`.refine()` is dropped by
// `z.toJSONSchema`, an existing and documented limit here).
export const caseErrorMessages: Readonly<Record<string, string>> = Object.freeze({
  ...Object.fromEntries(REUSED_FROM_IPC.map((code) => [code, ERROR_MESSAGES[code]])),
  // The whole workspace family, not two of its members.  `handle`'s catch returns
  // `error.code` for a `WorkspaceError`, so *any* code that vocabulary carries can leave
  // through this channel - and the two that were listed here were the two somebody had
  // already met.  Measured 2026-09-22: twenty-four of the thirty-eight workspace codes were
  // not admitted, `BUSY` among them, so a busy write answered by Main came back to the
  // lawyer as INVALID_RESPONSE ("响应格式不符合约定") instead of "工作区正在处理另一项操作".
  // Spreading the map keeps each code's own sentence and its own owner: this is the reuse
  // the two entries above were already doing, extended to the rest of its family.
  ...workspaceMessages,
  ...sensitivePolicyMessages,
  ...sensitiveScanMessages,
  ...sensitiveResolutionMessages,
  ...sensitiveVaultMessages,
  // The passphrase record's six names.  They are here rather than in
  // `casePassthroughCodeSchema` because in this step Main is the party that owns
  // the record (§3.4.2.1), so "the record is missing", "the record is unsupported"
  // and "the record is damaged" are refusals this channel raises itself - and a
  // refusal with no message would reach the lawyer as a bare identifier.
  ...sensitivePassphraseMessages,
  ...CASE_NEW_ERROR_MESSAGES,
  SENSITIVE_RESCAN_REVIEW_HISTORY: '新识别结果与本案已有复核记录不同。原记录已保留。要使用新结果，请新建案件，重新导入原材料并运行识别。',
  // WB-03's three domains.  The codes are in `casePassthroughCodeSchema`
  // (they are not new), but this table is what turns a code into the sentence a
  // lawyer reads, and a refusal with no message reaches them as a bare
  // identifier.  Listing them here does not make them "new": this map is
  // `Object.keys`-derived and its own set is not the thing §4.3.1 pins.
  ...sensitiveReviewMessages,
  ...sensitivePreviewMessages,
  ...sensitiveDecisionMessages,
  ...sensitiveBatchMessages,
  ...sensitiveManualMessages,
  ...sensitiveRegionMessages,
  SENSITIVE_REGION_EXPORT_UNAVAILABLE: '图片安全导出尚未接通，不能生成或发布图片材料。',
  SENSITIVE_REGION_SOURCE_UNAVAILABLE: '本案缺少可与解析回执核对的 OCR 页图来源，不能规划图片区域。',
  SENSITIVE_REGION_OUTPUT_INVALID: '安全图片产物与计划或收据不符，拒绝提交。',
  SENSITIVE_REGION_MANIFEST_TAMPERED: '安全图片清单或页面损坏，拒绝读取或复核。',
});
/** Codes a case-channel action can raise from the case layer itself. */
export const caseOwnedCodeSchema = z.enum(Object.keys(caseErrorMessages) as [string, ...string[]]);
/** Codes whose text and shape belong to a vocabulary this repository already
 *  pins.  Three of the four were the engine's, and Main only passed them on.
 *
 *  WB-03 adds three domains whose codes Main *raises itself* - the review, the
 *  decision and the batch contract each own their refusals, and the layer that
 *  computes the answer is the layer that declines to give one.  They join this
 *  arm rather than `CASE_NEW_ERROR_MESSAGES` on purpose: §4.3.1's table is a
 *  closed set of seventeen codes that WB-02 asserted, and six codes that already
 *  exist with their own owners are not new codes.  Putting them here keeps that
 *  table's set equality true, which is the assertion that makes the table worth
 *  having. */
export const casePassthroughCodeSchema = z.union([sensitiveScanCodeSchema, sensitivePolicyCodeSchema,
  sensitiveResolutionCodeSchema, sensitiveVaultCodeSchema,
  sensitiveReviewCodeSchema, sensitivePreviewCodeSchema, sensitiveDecisionCodeSchema,
  sensitiveBatchCodeSchema,
  sensitiveManualCodeSchema.exclude(['SENSITIVE_MANUAL_RULE_UNKNOWN']), sensitiveRegionCodeSchema]);
export const caseErrorCodeSchema = z.union([caseOwnedCodeSchema, casePassthroughCodeSchema]);
export type CaseErrorCode = z.infer<typeof caseErrorCodeSchema>;
export const caseErrorSchema = z.strictObject({ code: caseErrorCodeSchema, message: z.string().min(1).max(200),
  operationId: uuidSchema.optional() });

// ---- 任务记录（§4.4）-------------------------------------------------------
// `task.status` is the only producer of `unknown`, and it is the only place a
// task record is read.  `workspaceId` travels with the record for the renderer's
// cross-check; the decision is Main's (§4.11).
export const caseTaskStateSchema = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled', 'unknown']);
// The closed stage vocabulary is the sidecar host's existing `progress.stage`
// list, not a second one: the design reuses that mechanism rather than inventing
// a per-action table nothing can check.
export const caseTaskStageSchema = z.enum(['starting', 'checking', 'converting', 'sampling',
  'loading-model', 'ready', 'rendering', 'recognizing', 'writing', 'complete']);
export const caseTaskRecordSchema = z.strictObject({
  requestId: uuidSchema, action: z.string().min(1).max(64), workspaceId: caseWorkspaceIdSchema.nullable(),
  state: caseTaskStateSchema, stage: caseTaskStageSchema.nullable(),
  percent: z.number().int().min(0).max(100),
  startedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  endedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  code: z.string().min(1).max(64).nullable(),
  operationId: uuidSchema.optional(),
});
export type CaseTaskRecord = z.infer<typeof caseTaskRecordSchema>;
/** A polling frequency guard, not a promise about the engine: the container is
 *  allowed at most four reads a second, and `task.status` never occupies a long
 *  execution slot. */
export const CASE_TASK_POLL_INTERVAL_MS = 250;
/** Records kept per `(workspaceId, action)`.  Bounded so a long session cannot
 *  grow the map without limit; the oldest is evicted, which is why a refresh can
 *  read the task that just ended rather than an empty answer. */
export const CASE_TASK_RETENTION = 4;
/** Upper bound for `scan.run`.  The design fixes one per action in the contract
 *  rather than exposing a setting: 1800000 matches what the sidecar host already
 *  allows an ordinary engine job. */
export const CASE_SCAN_TIMEOUT_MAX_MS = 1_800_000;

// ---- 请求 ------------------------------------------------------------------
const base = { protocolVersion: z.literal(1), requestId: uuidSchema };
export const caseRequestSchema = z.discriminatedUnion('action', [
  // 1. policy.catalog - no workspaceId: the catalogue is static.
  z.strictObject({ ...base, action: z.literal('policy.catalog') }),
  // 2. policy.get
  z.strictObject({ ...base, action: z.literal('policy.get'), workspaceId: caseWorkspaceIdSchema }),
  // 3. policy.set - writes, so it carries what it read and its intent token.
  z.strictObject({ ...base, action: z.literal('policy.set'), workspaceId: caseWorkspaceIdSchema,
    policy: sensitivePolicySchema, expectedPolicyDigest: digestSchema, clientToken: clientTokenSchema }),
  // 4. scan.run
  z.strictObject({ ...base, action: z.literal('scan.run'), workspaceId: caseWorkspaceIdSchema,
    policyDigest: digestSchema, materialIds: z.array(uuidSchema).min(1).max(10_000).optional(),
    timeoutMs: z.number().int().min(1).max(CASE_SCAN_TIMEOUT_MAX_MS), clientToken: clientTokenSchema }),
  // 5. scan.receipt - "not scanned yet" is not an error, so no failure branch.
  z.strictObject({ ...base, action: z.literal('scan.receipt'), workspaceId: caseWorkspaceIdSchema }),
  // 6. resolve.run
  z.strictObject({ ...base, action: z.literal('resolve.run'), workspaceId: caseWorkspaceIdSchema,
    scanReceiptDigest: digestSchema, clientToken: clientTokenSchema }),
  // Read the committed grouping after a process restart. Re-running resolve.run
  // would replace a lawyer's newer resolve.decide receipt in the same slot.
  z.strictObject({ ...base, action: z.literal('resolve.receipt'), workspaceId: caseWorkspaceIdSchema }),
  // 7. vault.seal
  z.strictObject({ ...base, action: z.literal('vault.seal'), workspaceId: caseWorkspaceIdSchema,
    resolutionDigest: digestSchema, clientToken: clientTokenSchema, createOnly: z.literal(true).optional() }),
  z.strictObject({ ...base, action: z.literal('vault.status'), workspaceId: caseWorkspaceIdSchema }),
  // 8. task.status - the queried action's id is `targetRequestId`.  The envelope's
  //    `requestId` is this query's own id; the two must not share a name, or
  //    "poll a task" and "replay a request" become indistinguishable.
  z.strictObject({ ...base, action: z.literal('task.status'),
    workspaceId: caseWorkspaceIdSchema.nullable(), targetRequestId: uuidSchema }),
  // ---- WB-03: the review family's reads -------------------------------------
  // 9. review.list - the filtered occurrence list.  The selector is absent or
  //    present; an absent axis means unconstrained and a present one must name at
  //    least one value, which is the selector contract's own rule rather than a
  //    second one stated here.
  z.strictObject({ ...base, action: z.literal('review.list'), workspaceId: caseWorkspaceIdSchema,
    selector: sensitiveReviewSelectorSchema.optional() }),
  // 10. review.preview - the two-pane (or three-pane) comparison of the case's
  //     own text against the receipt's occurrences.
  //
  //     The request carries no `documentId`, and that is a correction rather than
  //     an omission: §4.2.1's row for this action lists one, and the projection
  //     cannot honour it.  `buildSensitivePreview` refuses when *any* row's
  //     document is missing from the documents it is handed, so narrowing the
  //     list would refuse every case that has more than one document - and
  //     §4.2.4's premise is that no response shape is rewritten for a request's
  //     convenience.  Accepting the field and answering about the whole case would
  //     be worse than refusing it: the lawyer would have asked about one document
  //     and been shown another.  Which document a reader is looking at is a
  //     renderer concern, and the response carries them all.
  z.strictObject({ ...base, action: z.literal('review.preview'), workspaceId: caseWorkspaceIdSchema,
    layout: sensitivePreviewLayoutSchema.default(SENSITIVE_PREVIEW_DEFAULT_LAYOUT) }),
  // 11. decisions.state - the trail folded into a state.  No arguments: the
  //     response carries `readyToPublish`, which is the reading that makes
  //     "unresolved conflicts block publication" checkable without a second rule.
  z.strictObject({ ...base, action: z.literal('decisions.state'), workspaceId: caseWorkspaceIdSchema }),
  // 15a. review.snapshot - the same two readings as `decisions.state` and `review.list`,
  //      but taken inside **one** case lock so that they describe one moment.  Two requests
  //      cannot be made to agree by comparing their answers: a regrouping can leave row ids,
  //      entity ids and risk untouched while the substitution changes, and a decision can
  //      change while all three stay the same.
  z.strictObject({ ...base, action: z.literal('review.snapshot'), workspaceId: caseWorkspaceIdSchema }),
  // 12. review.decide - one act on one occurrence.
  //
  //     Two of §4.2.1's request fields are not here, and both omissions are
  //     corrections with a reason rather than trimming:
  //       * `valueDigest` is a reading the case's salt produces, and the salt may
  //         not enter the renderer (D8) - so the only legitimate caller could not
  //         fill it.  The binding it was meant to give is already enforced where
  //         it can be: every record carries the value digest Main computed, and
  //         `replayDecisions` re-derives it from the row on every read.
  //       * `revokes` *is* here, and §4.2.1's row omits it: `appendDecision`
  //         requires the sequence number a revoke withdraws, and a revoke that
  //         could not name it would be unexpressible rather than merely unchecked.
  //     `actor` is here too: it is the one thing about a decision this layer cannot
  //     derive, and the trail records who made it.  `at` is not, because Main owns
  //     the clock that stamps the record.
  z.strictObject({ ...base, action: z.literal('review.decide'), workspaceId: caseWorkspaceIdSchema,
    kind: z.enum(SENSITIVE_DECISION_KINDS), rowId: sensitiveDecisionRowIdSchema,
    scope: z.enum(['single', 'matching']).optional(),
    token: sensitiveDecisionTokenSchema.nullable().optional(),
    revokes: z.number().int().min(1).max(20_000).nullable().optional(),
    actor: sensitiveDecisionActorSchema, expectedDecisionDigest: digestSchema,
    reviewContextDigest: digestSchema, clientToken: clientTokenSchema }),
  // 13. batch.plan - what the act would change, enumerated, writing nothing.  Its
  //     request is the batch contract's own, spread rather than restated.
  z.strictObject({ ...base, action: z.literal('batch.plan'), workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape }),
  // 14. batch.apply - the same act, confirmed against the digest of the plan that
  //     was read.
  z.strictObject({ ...base, action: z.literal('batch.apply'), workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape, scopeDigest: digestSchema, actor: sensitiveDecisionActorSchema,
    expectedDecisionDigest: digestSchema, reviewContextDigest: digestSchema,
    clientToken: clientTokenSchema }),
  z.strictObject({ ...base, action: z.literal('manual.plan'), workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape }),
  z.strictObject({ ...base, action: z.literal('manual.apply'), workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape, scopeDigest: digestSchema,
    actor: sensitiveDecisionActorSchema, clientToken: clientTokenSchema }),
  z.strictObject({ ...base, action: z.literal('manual.revoke'), workspaceId: caseWorkspaceIdSchema,
    ruleId: z.string().regex(/^rule-\d{6}$/), actor: sensitiveDecisionActorSchema,
    mode: z.enum(['keep', 'restore']).optional(),
    clientToken: clientTokenSchema }),
  z.strictObject({ ...base, action: z.literal('manual.state'), workspaceId: caseWorkspaceIdSchema }),
  z.strictObject({ ...base, action: z.literal('region.plan'), workspaceId: caseWorkspaceIdSchema }),
  z.strictObject({ ...base, action: z.literal('region.final-plan'), workspaceId: caseWorkspaceIdSchema }),
  z.strictObject({ ...base, action: z.literal('region.render'), workspaceId: caseWorkspaceIdSchema,
    planDigest: digestSchema, clientToken: clientTokenSchema }),
  z.strictObject({ ...base, action: z.literal('region.page'), workspaceId: caseWorkspaceIdSchema,
    renderDigest: digestSchema, documentId: sensitiveRegionDocumentIdSchema,
    page: z.number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES) }),
  z.strictObject({ ...base, action: z.literal('review.readiness'), workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema.nullable() }),
  z.strictObject({ ...base, action: z.literal('review.confirm-preview'),
    workspaceId: caseWorkspaceIdSchema, expectedPreviewDigest: digestSchema,
    clientToken: clientTokenSchema }),
  // 15. resolve.decide - the lawyer's own partition, run through the engine and
  //     committed as the case's new resolution receipt.
  //
  //     §4.2.1's row describes the request as "one `partition` per category", and
  //     the field is an *array* of them: the category is not named here because
  //     `decideSensitiveDecisions` derives it from the mentions a cluster lists,
  //     and a request that also named it could name a category its own clusters do
  //     not belong to - two answers to one question, with nothing to say which was
  //     meant.  The decision shape is the resolution contract's own, imported
  //     rather than restated for the same reason every other shape is.
  //
  //     `expectedResolutionDigest` is the grouping this re-groups.  It is not
  //     decoration: a decision placed against a superseded receipt would land on
  //     rows that no longer hold what the lawyer saw, which is exactly what §4.9.1
  //     forbids.
  z.strictObject({ ...base, action: z.literal('resolve.decide'), workspaceId: caseWorkspaceIdSchema,
    decisions: z.array(sensitiveResolutionDecisionSchema).max(12),
    expectedResolutionDigest: digestSchema, clientToken: clientTokenSchema }),
]);
export type CaseRequest = z.infer<typeof caseRequestSchema>;

export function caseRequestFailure(raw: unknown, error: z.ZodError): CaseResponse {
  const groupingTooLarge = error.issues.some(issue => issue.code === 'too_big'
    && issue.path[0] === 'decisions' && issue.maximum === SENSITIVE_MAX_CASE_FINDINGS);
  return caseFailure(correlationId(raw), groupingTooLarge ? 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED' : 'INVALID_REQUEST');
}

// ---- 响应 ------------------------------------------------------------------
// §4.2.3: no response payload is rewritten.  The `result` member of each wired
// action is the existing shape, imported rather than restated, and the envelope
// is the existing one (`{protocolVersion, requestId, ok, result}`).  `scan.run`
// is the one name whose schema is spelled here rather than imported, and the
// shape's own difference is the reason: what `scan.run` answers with is a
// `resultPayload` - a product plus its binding readings - while the imported
// `sensitiveScanReceiptSchema` describes exactly one scanned text.  The
// case-level part of it is still imported; only the binding is added.
export const casePolicyViewSchema = z.strictObject({ policy: sensitivePolicySchema,
  revision: z.number().int().min(1).max(99_999_999), policyDigest: digestSchema });
export const casePolicyWriteSchema = z.strictObject({ revision: z.number().int().min(1).max(99_999_999),
  policyDigest: digestSchema });
// §4.7.4.2 / §666: `resultPayload` is "the first response's stable-field closed
// set, **verbatim**", and R1 answers a retry out of the committed row's
// `resultPayload` alone - which is only possible if the first response *is* that
// object.  So a `replace` action's wire result is its product **plus** the
// binding readings the run was made under:
//   policy.set   -> {revision, policyDigest}                  (its whole payload)
//   vault.seal   -> the 16-field `envelope_receipt`           (§4.7.4.4 / §959)
//   scan.run     -> the case-level receipt + `policyDigest`
// The last line is why this schema exists: the container's `payload` stays the
// receipt alone (§4.7.4.4 - that is the product `scan.receipt` hands back), and
// the digest of the policy the scan was made under travels beside it.
export const caseScanRunResultSchema = caseScanReceiptSchema.safeExtend({ policyDigest: digestSchema });
export const caseScanReceiptViewSchema = z.strictObject({ receipt: caseScanReceiptSchema.nullable(),
  stale: z.boolean() });
/** A read-only, secret-free Main snapshot. Ready describes structure and binding;
 * the password-backed integrity check remains a separate operation. */
export const caseVaultStatusSchema = z.strictObject({ state: z.enum(['missing', 'ready', 'invalid']),
  resolutionDigest: digestSchema.nullable() });
export type CaseVaultStatus = z.infer<typeof caseVaultStatusSchema>;
// WB-03's consistent snapshot: **two existing shapes side by side**, captured inside one
// case lock.  Nothing is rewritten and no field is added to either member - the whole
// reason the action exists is that reading them in two requests cannot be made to agree
// (row ids, entity ids and risk move on a regrouping, and a substitution or a decision can
// change while all three stay put).  The pair is the reading; the caller compares nothing.
export const caseReviewSnapshotSchema = z.strictObject({
  decision: sensitiveDecisionViewSchema, listing: sensitiveReviewViewSchema });
export const caseResultSchema = z.union([sensitiveCategoryCatalogSchema, casePolicyViewSchema,
  casePolicyWriteSchema, caseScanRunResultSchema, caseScanReceiptViewSchema,
  sensitiveResolutionReceiptSchema, sensitiveVaultReceiptSchema, caseVaultStatusSchema, caseTaskRecordSchema,
  // WB-03 adds no shape: each of these three is the review family's own contract,
  // imported and handed on unchanged (§4.2.4 - "do not rewrite any response
  // shape" is this design's premise, not a preference).
  sensitiveReviewViewSchema, sensitivePreviewSchema, sensitiveDecisionViewSchema,
  // The snapshot answers with both readings at once; each member is the shape its own
  // action already answers with, imported rather than restated.
  caseReviewSnapshotSchema,
  // The write pair answers with the folded state and, for a plan, the plan's own
  // shape.  `batch.plan` writes nothing, so its answer is the plan the caller will
  // hand back to `batch.apply` - including the `scopeDigest` that names it.
  sensitiveBatchPlanSchema, sensitiveManualPlanSchema, sensitiveManualDraftSchema,
  sensitiveRegionPlanSchema, finalRegionPlanSchema, regionRenderResultSchema,
  regionPageResultSchema, reviewReadinessSchema, previewConfirmationSchema]);
export const caseResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ...base, ok: z.literal(true), result: caseResultSchema }),
  z.strictObject({ protocolVersion: z.literal(1), requestId: uuidSchema.nullable(), ok: z.literal(false),
    error: caseErrorSchema }),
]);
export type CaseResponse = z.infer<typeof caseResponseSchema>;

/** The pairing check.  A response whose `requestId` is not the request's, or
 *  whose payload belongs to another action, is refused in both directions - the
 *  workspace channel already proves both directions are reachable. */
export function matchesCaseResponse(input: CaseRequest, response: CaseResponse): boolean {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  const result = response.result;
  switch (input.action) {
    case 'policy.catalog': return sensitiveCategoryCatalogSchema.safeParse(result).success;
    case 'policy.get': return casePolicyViewSchema.safeParse(result).success;
    case 'policy.set': return casePolicyWriteSchema.safeParse(result).success;
    case 'scan.run': return caseScanRunResultSchema.safeParse(result).success;
    case 'scan.receipt': return caseScanReceiptViewSchema.safeParse(result).success;
    case 'resolve.run': return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case 'resolve.receipt': return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case 'resolve.decide': return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case 'vault.seal': return sensitiveVaultReceiptSchema.safeParse(result).success;
    case 'vault.status': return caseVaultStatusSchema.safeParse(result).success;
    case 'task.status': {
      const record = caseTaskRecordSchema.safeParse(result);
      if (!record.success) return false;
      // Main decides (§4.11); this only pins the two comparisons a reader can
      // make without the session: the queried id, and the workspace it claimed.
      return record.data.requestId === input.targetRequestId &&
        (input.workspaceId === null || record.data.workspaceId === input.workspaceId);
    }
    // WB-03.  The same one-line rule as the rest: the payload has to be the
    // shape *this* action answers with, so a decision view arriving for a
    // `review.list` is refused in both directions.
    case 'review.list': return sensitiveReviewViewSchema.safeParse(result).success;
    case 'review.preview': return sensitivePreviewSchema.safeParse(result).success;
    case 'decisions.state': return sensitiveDecisionViewSchema.safeParse(result).success;
    case 'review.snapshot': return caseReviewSnapshotSchema.safeParse(result).success;
    case 'review.decide': return sensitiveDecisionViewSchema.safeParse(result).success;
    case 'batch.plan': return sensitiveBatchPlanSchema.safeParse(result).success;
    case 'batch.apply': return sensitiveDecisionViewSchema.safeParse(result).success;
    case 'manual.plan': return sensitiveManualPlanSchema.safeParse(result).success;
    case 'manual.apply':
    case 'manual.revoke':
    case 'manual.state': return sensitiveManualDraftSchema.safeParse(result).success;
    case 'region.plan': return sensitiveRegionPlanSchema.safeParse(result).success;
    case 'region.final-plan': return finalRegionPlanSchema.safeParse(result).success;
    case 'region.render': return regionRenderResultSchema.safeParse(result).success;
    case 'region.page': return regionPageResultSchema.safeParse(result).success;
    case 'review.readiness': return reviewReadinessSchema.safeParse(result).success;
    case 'review.confirm-preview': {
      const confirmed = previewConfirmationSchema.safeParse(result);
      return confirmed.success && confirmed.data.previewDigest === input.expectedPreviewDigest;
    }
  }
}

export interface CaseBridge { request(input: CaseRequest): Promise<CaseResponse> }
export function caseFailure(requestId: string | null, code: CaseErrorCode, message?: string, operationId?: string): CaseResponse {
  return { protocolVersion: 1, requestId, ok: false,
    error: { code, message: message ?? caseErrorMessages[code] ?? code,
      ...(operationId === undefined ? {} : { operationId }) } };
}
