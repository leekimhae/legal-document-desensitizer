import { z } from 'zod';
import { auditReadViewSchema, auditVerifyViewSchema } from './release-audit-contract.ts';
import { uuidSchema } from './ipc-contract.ts';
import { clientTokenSchema, caseWorkspaceIdSchema, digestSchema } from './case-contract.ts';
import { SENSITIVE_SIGN_REVIEWER_PATTERN, SENSITIVE_RECOVERY_WARNING_FACTS,
  SENSITIVE_RECOVERY_SECTION, SENSITIVE_RECOVERED_NAME, renderRecoveryWarning,
  SENSITIVE_VAULT_MAX_RECORDS, SENSITIVE_VAULT_MAX_VALUES } from './sensitive-contract.ts';
import { classifyAgentPath } from './agent-policy.ts';
import { PUBLISH_CHECKPOINTS, PUBLISH_CODES, PUBLISH_MAX_ENTRIES, PUBLISH_PROVENANCE_KEYS,
  atomicReleaseContract } from './atomic-release-contract.ts';
import { RELEASE_CODES, releaseAllowlistContract } from './release-allowlist-contract.ts';
import { AGENT_INDEX_CODES, AGENT_INDEX_MESSAGES } from './agent-index-contract.ts';
import { safeMarkdownCodeSchema, safeMarkdownMessages } from './safe-markdown-contract.ts';
import { REVIEW_READINESS_BLOCKERS, reviewReadinessBlockerSchema }
  from './review-readiness-contract.ts';
import { AGENT_ACCESS_CODES, AGENT_ACCESS_MESSAGES, agentAccessMaterialSchema }
  from './agent-access-contract.ts';

// WB-04a.  The shapes of the eight `release:v1` actions this step wires -
// `release.plan` / `publish` / `status` / `rollback` / `recover` and
// `access.grant` / `read` / `revoke`. WB-04b adds the controlled signing branch.
// The five recovery/audit names stay unwired and are refused by the
// request union, exactly as `case-contract.ts` refuses a name it does not carry.
//
// Why this file exists beside `release-contract.ts`.  That file is the channel:
// the name, the fourteen-name action table and the refusal vocabulary.  This
// file is the payload vocabulary.  Splitting them keeps the channel's own test
// (which pins the action table and the code set) readable next to the table it
// pins, and keeps the payloads in a module a reader can open on its own.
//
// Three rules it obeys, and they are the design's rather than this file's:
//
//   * **Nothing existing is restated.**  Every shape that already has an owner is
//     *imported*: the readiness blockers, the publish checkpoints and provenance
//     keys, the agent-policy path classifier, the agent-access read results, the
//     reviewer pattern.  A second spelling of a measurement is how two readings
//     of it start.
//   * **No new code.**  §4.3.1's closed set stays as WB-02 left it; what this
//     step adds is not a code but an admission - see `RELEASE_PATH_CODES` below,
//     which is the family `access.*` refusals travel in.
//   * **A refusal names a shape, not a policy.**  Whether a path may be read
//     *now* depends on the current pointer and is Main's call; what is fixed here
//     is only whether the string could name anything inside the release area.

/** The eight actions WB-04a wires.  The remainder of the channel's fourteen
 *  names are refused by `releaseRequestSchema`, and the channel test asserts the
 *  difference is exactly the six WB-04b owns. */
export const RELEASE_04A_ACTIONS = ['release.plan', 'release.publish', 'release.status',
  'release.rollback', 'release.recover', 'access.grant', 'access.read', 'access.revoke'] as const;

/** `release.publish`'s bounds are the channel's longest work: §4.3 gives
 *  publish / sign / recovery 840000 ms, and the grant TTL takes the same ceiling
 *  as the only other lifetime in the family.  The floor is 1: "expires at once"
 *  is a caller's mistake, not a lifetime. */
export const RELEASE_TTL_MAX_MS = 840_000;
/** A read request names a release-relative path.  `agent-access-contract.ts:410`
 *  bounds the same kind of string at 240 characters, and `path-grant-service.ts:37`
 *  bounds its own at 512; the narrower of the two is taken so that a path this
 *  contract accepts cannot be one the reader's own contract would refuse. */
export const RELEASE_PATH_MAX_CHARS = 240;
/** A listing (versions, recovery actions, unreferenced versions) is bounded so
 *  that a damaged release area cannot answer with an unbounded response.  The
 *  ceiling is the publish layer's own entry ceiling: more versions than that
 *  cannot have been published by it. */
export const RELEASE_LIST_MAX = PUBLISH_MAX_ENTRIES;

// ---- 拒绝码：把 `PATH_*` 家族接入本信道 ------------------------------------
// **A contract gap found before any wiring, not a defect that fired in the
// product.**  Every `access.*` refusal is a `PATH_*` code (§4.2.2's rows for grant
// / read / revoke list `PATH_*`), and the version-changed refusal this design pins
// is `PATH_CHANGED` - but *no* `PATH_*` code was admitted by any shared contract:
// `casePassthroughCodeSchema` carries the sensitive domains, and the path family
// is declared in `desktop/electron/paths/native-broker.ts:7` only.  `release:v1`
// has no handler at all yet, so nothing in the product can have hit this; what the
// gap means is that an honest refusal would become `INVALID_RESPONSE`
// ("响应格式不符合约定") as soon as a release path is wired in this shape - the
// failure mode `case-contract.ts:127-131` records for the workspace family.
//
// The family is listed here rather than imported from `native-broker.ts` on
// purpose: that module imports `node:child_process`, and this contract is
// reachable from the renderer - pulling a spawner into the renderer bundle to
// read twelve strings is not a trade this step makes.  The two lists are held
// equal by a test (`tests/product/release-ipc-contract.test.mjs` imports
// `pathCodes` and compares), so the copy cannot drift unnoticed.  **Debt
// (recorded, not silently accepted)**: `PathError` should one day take its codes
// from this table rather than a test comparing two lists - that change is Main's
// and is out of this unit's scope.
export const RELEASE_PATH_CODES = Object.freeze(['PATH_INVALID', 'PATH_DENIED', 'PATH_LINK',
  'PATH_CHANGED', 'PATH_COLLISION', 'PATH_LIMIT', 'PATH_BUSY', 'PATH_IO', 'PATH_PROTOCOL',
  'PATH_EXPIRED', 'PATH_REVOKED', 'PATH_RECOVERY'] as const);
export const releasePathCodeSchema = z.enum(RELEASE_PATH_CODES as unknown as [string, ...string[]]);

// ---- 拒绝码（续）：发布域与读取域自己的码 --------------------------------
// **The same gap, one step wider - still found before any wiring.**  A release
// refusal is not only a `PATH_*` code: `release.publish` refuses with
// `SENSITIVE_PUBLISH_*` (§4.2.2 lists `SENSITIVE_PUBLISH_VERSION_EXISTS` /
// `_CANDIDATE_DRIFT` / `_POINTER_DRIFT`), the plan step refuses with the
// allowlist / index / safe-markdown families, and `access.read` refuses with
// `SENSITIVE_ACCESS_*`.  None of those was admitted by any shared contract either
// - `casePassthroughCodeSchema` carries the *case* domains only - so **if a
// release path were wired in this shape**, every honest release refusal would
// arrive as `INVALID_RESPONSE`.  That sentence is deliberately conditional:
// `release:v1` has no handler, so no product path has hit this, and calling it a
// fired defect would be a claim this repository cannot support.  The board found
// it by failing on `SENSITIVE_PUBLISH_CANDIDATE_DRIFT must be admitted`.
//
// Each family is taken from the contract that owns it, list and sentence both:
// nothing here is retyped, so "which codes exist" and "what they say" each keep
// one owner.
//
// **Scope, stated so it is not mistaken for completeness**: the signing,
// recovery and audit families (`SENSITIVE_SIGN_*`, `SENSITIVE_RECOVERY_*`,
// `SENSITIVE_AUDIT_*`, `SENSITIVE_INTEGRITY_*`) are **not** admitted yet.  Their
// actions are the six WB-04b wires, so nothing in this step can raise them, and
// admitting a family whose actions do not exist would be a placeholder of exactly
// the kind WB-02 forbade.  WB-04b adds that arm with its own board.
export const releasePublishCodeSchema = z.union([
  z.enum(PUBLISH_CODES as unknown as [string, ...string[]]),
  z.enum(RELEASE_CODES as unknown as [string, ...string[]]),
  z.enum(AGENT_INDEX_CODES as unknown as [string, ...string[]]),
  z.enum(AGENT_ACCESS_CODES as unknown as [string, ...string[]]),
  safeMarkdownCodeSchema,
]);

/** The sentences for those families, gathered from the contracts that own them.
 *  `Object.assign` rather than a spread chain so that a family map missing a code
 *  shows up as a hole the board can see, instead of as a silent `undefined`. */
export const releasePublishMessages: Readonly<Record<string, string>> = Object.freeze(
  Object.assign({}, atomicReleaseContract.messages, releaseAllowlistContract.messages,
    AGENT_INDEX_MESSAGES, AGENT_ACCESS_MESSAGES, safeMarkdownMessages));

/** The readiness contract's own order (`review-readiness-contract.ts:16-21`),
 *  applied to a blocker list: strictly increasing, no repeats, no outsiders.
 *  Restated as a predicate rather than imported because the rule there lives
 *  inside a `superRefine` about *its* view; the list it orders is imported, so
 *  the sort key still has one owner. */
function blockersAreOrdered(blockers: readonly string[]): boolean {
  return blockers.every((blocker, index) => index === 0
    || (REVIEW_READINESS_BLOCKERS as readonly string[]).indexOf(blockers[index - 1] as string)
    < REVIEW_READINESS_BLOCKERS.indexOf(blocker as never));
}

/** Recovery reports named filesystem cleanup, pointer repair and publication
 * history bookkeeping. Bare actions carry no object; recorded-publication carries
 * an exact release UUID, while filesystem objects retain their component rules. */
export const RELEASE_RECOVER_ACTIONS = Object.freeze(['removed-staging', 'removed-stray',
  'repaired-pointer', 'cleared-journal', 'left-unrecognised', 'kept-unreferenced',
  'recorded-publication', 'nothing-to-do'] as const);
export const RELEASE_RECOVER_ACTIONS_WITH_OBJECT = Object.freeze(['removed-staging',
  'removed-stray', 'repaired-pointer', 'left-unrecognised', 'kept-unreferenced',
  'recorded-publication'] as const);
export const RELEASE_RECOVER_ACTIONS_BARE = Object.freeze(['cleared-journal',
  'nothing-to-do'] as const);
/** The named object is a staging-directory name, a stray name, a version id or a
 *  directory entry.  **It is bounded by the filesystem, not by a number this
 *  contract chose**: `left-unrecognised` reports an entry of the *parent*
 *  directory exactly as `os.listdir` returned it (`atomic_release.py:1393-1396`),
 *  so a name with spaces is a name this vocabulary has to carry - the first
 *  version of this schema refused one, which the board caught.  Windows bounds a
 *  path component at 255 characters and forbids these nine characters, and that
 *  is what is enforced here: stricter than "any string", looser than a guess. */
export const RELEASE_RECOVER_OBJECT_MAX_CHARS = 255;
/** Derive the bound from the closed vocabulary and filesystem component limit. */
export const RELEASE_RECOVER_ACTION_MAX_CHARS = Math.max(...RELEASE_RECOVER_ACTIONS_WITH_OBJECT.map(action => action.length))
  + 1 + RELEASE_RECOVER_OBJECT_MAX_CHARS;
const RECOVER_OBJECT_PATTERN = /^[^/\\:*?"<>|\u0000-\u001f]+$/;
export const releaseRecoverActionSchema = z.string().min(1).max(RELEASE_RECOVER_ACTION_MAX_CHARS)
  .refine((value) => {
    const [action, ...rest] = value.split(':');
    if ((RELEASE_RECOVER_ACTIONS_BARE as readonly string[]).includes(action))
      return rest.length === 0;
    if (!(RELEASE_RECOVER_ACTIONS_WITH_OBJECT as readonly string[]).includes(action)) return false;
    if (action === 'recorded-publication') return rest.length === 1 && uuidSchema.safeParse(rest[0]).success;
    return rest.length === 1 && rest[0].length > 0
      && rest[0].length <= RELEASE_RECOVER_OBJECT_MAX_CHARS
      && RECOVER_OBJECT_PATTERN.test(rest[0]);
  }, 'Not an action this layer reports');

/** The reviewer field is the signing layer's identifier rule, imported rather
 *  than restated: `signature.py`'s `REVIEWER_PATTERN` is already mirrored once
 *  in `sensitive-contract.ts:1726`, and a third spelling would be a third
 *  reading of "which strings are identifiers". */
export const releaseReviewerSchema = z.string().regex(new RegExp(SENSITIVE_SIGN_REVIEWER_PATTERN));

/** A path a reader may ask for: the publication area's own whitelist decides the
 *  shape, because that whitelist is the product's answer to "which names exist
 *  inside a release" (`agent-policy.ts:63`).  It admits `AGENTS.md`,
 *  `current.json` and `versions/<release-id>/...`, so both root documents and
 *  every material are expressible, and it refuses an absolute path, a drive
 *  letter, a backslash, a `.`/`..` component and a trailing dot or space before
 *  anything is asked of a filesystem.  Whether the named version is the *current*
 *  one is a runtime question and stays in Main (§3.3). */
export const releaseReadPathSchema = z.string().min(1).max(RELEASE_PATH_MAX_CHARS)
  .refine((path) => classifyAgentPath(path) !== null, 'Not a path inside a release');

// ---- 案件态：两个独立的读数，不是一台状态机 --------------------------------
/** **This replaced a three-value state machine, and the replacement is the fix.**
 *  The first version had `'published' | 'unpublished-with-candidate' |
 *  'unpublished'` and made them exclusive, which the engine's own state document
 *  contradicts: `_state_of` (`atomic_release.py:1222-1279`) reports `current`
 *  (null or a pointer) and the versions on disk **separately**, and a publish that
 *  committed a version and died before switching leaves the *older* release
 *  current and the new one unclaimed - a legal, reachable state the machine could
 *  not express.  So the status view now carries `current` and `unclaimed` as two
 *  independent readings, and `issues` as the engine's own list. */
const releasePointerViewSchema = z.strictObject({ releaseId: uuidSchema, manifestSha256: digestSchema });
/** The engine's `kind:detail` issues (`atomic_release.py:1234-1267`): five kinds,
 *  each naming something by name rather than by path - which is why the detail is
 *  colon-free and bounded. */
export const RELEASE_ISSUE_KINDS = ['pointer', 'journal', 'ledger', 'staging', 'stray'] as const;
export const releaseIssueSchema = z.string().min(1).max(200)
  .regex(/^(pointer|journal|ledger|staging|stray):[^\s:]{1,160}$/);

// ---- 1. release.plan -------------------------------------------------------
/** What a publish would need, and what would stop it.
 *
 *  The three plans themselves are *not* in this response, and that is a decision
 *  rather than an omission: each one is already a pinned document of the publish
 *  domain (`contracts/publish/release-plan-v1.json`, `safe-markdown-report-v1.json`,
 *  `agent-index-v1.json`), they are read from the case by whichever step needs
 *  them, and shipping them here would put a second copy of a pinned document on
 *  the wire.  What the lawyer and the publish gate need is exactly what is here:
 *  whether it may go out, the one-time release ID and digest that name the plan,
 *  the three source digests the candidate's provenance must repeat, and the
 *  blockers by name.  Main enforces one-time use under the case lock. */
export const releasePlanViewSchema = z.strictObject({
  publishable: z.boolean(),
  releaseId: uuidSchema.nullable(),
  planDigest: digestSchema.nullable(),
  provenance: z.strictObject({ sourcePlanDigest: digestSchema, indexDigest: digestSchema,
    reportDigest: digestSchema }).nullable(),
  blockers: z.array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length),
  // Only version-scoped output names may be shown in the UI. Older clients
  // omit this display projection; it is never a publication credential.
  materialFiles: z.array(z.string().regex(/^(?:documents\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md|assets\/[a-f0-9]{64}\.png)$/u))
    .min(1).max(PUBLISH_MAX_ENTRIES).optional(),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // "Not ready" is reported, not raised: an incomplete review is a state the
  // lawyer is working in, and `scan.receipt`'s `stale` is the precedent.
  if (view.publishable !== (view.blockers.length === 0))
    invalid('Publishability and blockers disagree');
  if (!blockersAreOrdered(view.blockers))
    invalid('Blockers are not in the readiness contract\u2019s order');
  if (view.materialFiles && (!view.publishable || new Set(view.materialFiles).size !== view.materialFiles.length))
    invalid('Only a publishable plan can list unique safe material files');
  // A plan that cannot go out has no digest to name: `planDigest` is the approval
  // handshake, and handing one out beside a blocker would be an approval with a
  // hole in it (the same reason §4.9.3 gives for recomputing at the entry).
  if (view.publishable !== (view.planDigest !== null))
    invalid('A plan carries a digest exactly when it may be published');
  if (view.publishable !== (view.releaseId !== null))
    invalid('A plan carries a release ID exactly when it may be published');
  if (view.publishable !== (view.provenance !== null))
    invalid('A plan carries provenance exactly when it may be published');
});

// ---- 2. release.publish / 4. release.rollback ------------------------------
/** Publish reports the checkpoints reached while creating a new version. */
export const releasePublishedSchema = z.strictObject({
  current: releasePointerViewSchema,
  /** The eight checkpoints the engine prints (`atomic_release.py:159-167`),
   *  imported from the pin that already holds them, so "which points exist" has
   *  one answer in this repository rather than two. */
  reached: z.array(z.enum(PUBLISH_CHECKPOINTS as unknown as [string, ...string[]]))
    .max(PUBLISH_CHECKPOINTS.length),
}).superRefine((view, ctx) => {
  // A run reaches the checkpoints in the order the engine prints them, and once
  // each: a repeat would describe two runs, and an inversion would describe a run
  // that switched the pointer before writing it.  Ordering is the reason to
  // import the pin rather than to bound a count.
  const positions = view.reached.map(
    (name) => (PUBLISH_CHECKPOINTS as readonly string[]).indexOf(name));
  if (positions.some((position, index) => index > 0 && position <= positions[index - 1]))
    ctx.addIssue({ code: 'custom', message: 'Checkpoints are reached in order, once each' });
});

/** Rollback switches onto an existing, previously published version. The engine
 * reports the version it left; no publish checkpoint is run on that path. */
export const releaseRollbackViewSchema = z.strictObject({
  current: releasePointerViewSchema,
  previousReleaseId: uuidSchema.nullable(),
});

// ---- 3. release.status -----------------------------------------------------
/** What the release area looks like now, as two independent readings rather than
 *  one state: `current` (the pointer, or null) and `unclaimed` (versions on disk
 *  that the pointer does not name **and** the ledger does not record as published
 *  - §3.7 R-取消3's identification rule, computed by Main).  They can both be
 *  non-empty; that is the state a cancelled or interrupted first publish leaves
 *  behind, and the state the adoption gate decides about. */
export const releaseStatusViewSchema = z.strictObject({
  current: releasePointerViewSchema.nullable(),
  signing: z.strictObject({ releaseId: uuidSchema, manifestSha256: digestSchema,
    safetyReportDigest: digestSchema }).nullable().optional(),
  versions: z.array(uuidSchema).max(RELEASE_LIST_MAX),
  unclaimed: z.array(uuidSchema).max(RELEASE_LIST_MAX),
  issues: z.array(releaseIssueSchema).max(RELEASE_LIST_MAX),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // The four equations a reader can check without the disk: both readings name
  // versions that are on it, and a version cannot be both current and unclaimed.
  if (view.current !== null && !view.versions.includes(view.current.releaseId))
    invalid('The current version is one of the versions on disk');
  if (view.signing && (view.signing.releaseId !== view.current?.releaseId ||
      view.signing.manifestSha256 !== view.current?.manifestSha256))
    invalid('Signing metadata binds the current published manifest');
  for (const releaseId of view.unclaimed) {
    if (!view.versions.includes(releaseId))
      invalid('An unclaimed candidate is one of the versions on disk');
    if (releaseId === view.current?.releaseId)
      invalid('A version cannot be both current and unclaimed');
  }
});

// ---- 5. release.recover ----------------------------------------------------
/** The recovery's own report, and - since §3.7 - the shape that carries the
 *  "未完成" reading after a restart.  `adopt` travels in the request because the
 *  difference between "clean up around a candidate" and "make this candidate
 *  current" is exactly the difference a lawyer is being asked about.
 *
 *  **`pointerRepaired` and "there is a published version" are not negations.**
 *  The repair branch runs only when the pointer has to be put back
 *  (`atomic_release.py:1398-1401`); an area that was already consistent *and
 *  published* reports `pointerRepaired: false` and a current version both.  The
 *  rule below is therefore one-directional, and the version that was corrected had
 *  the biconditional - which would have refused the ordinary "nothing to do" answer
 *  of a published case. */
export const releaseRecoverViewSchema = z.strictObject({
  pointerRepaired: z.boolean(),
  current: releasePointerViewSchema.nullable(),
  actions: z.array(releaseRecoverActionSchema).max(RELEASE_LIST_MAX),
  unreferenced: z.array(uuidSchema).max(RELEASE_LIST_MAX),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (view.pointerRepaired && view.current === null)
    invalid('A repaired pointer names a version');
  // "Nothing to do" is an answer about the whole run (`atomic_release.py:1412`
  // substitutes it for the empty list), so it cannot travel beside an action that
  // did something.
  if (view.actions.includes('nothing-to-do') && view.actions.length > 1)
    invalid('"Nothing to do" is the whole answer or none of it');
});

// ---- 6-8. access.grant / read / revoke -------------------------------------
/** What a grant hands back: the version it is bound to, and when it lapses.  No
 *  path appears here (§3.1's D15 - a reading a reader may not act on is not a
 *  reading), and no ability is claimed: this is a read-only lease on one version,
 *  not an identity. */
export const accessGrantViewSchema = z.strictObject({
  grantId: uuidSchema,
  releaseId: uuidSchema,
  manifestSha256: digestSchema,
  ttlMs: z.number().int().min(1).max(RELEASE_TTL_MAX_MS),
});

/** One controlled read's answer. The engine owns a material's view
 *  (`agent_access.read_material`, `agent_access.py:951`; its row shape is
 *  `MATERIAL_KEYS`) and a scoped search's result (`agent_access.py:1027`).
 *
 *  A path-only request has no query, so the engine's search result is not a
 *  valid response to `access.read`. The two mutable root markers are mediated by Main, which checks the fixed
 *  version around the read. The AppContainer has no direct ACL for them.
 *  The whole-release view (`agentAccessSchema`, the engine's `read_published`)
 *  is deliberately **not** an arm: it is an acceptance board's reading of a
 *  published tree - it carries the probe findings and the release bookkeeping -
 *  and letting "read one path" answer with it would give one name to two
 *  different questions. */
export const accessReadBoundarySchema = z.strictObject({
  path: z.enum(['AGENTS.md', 'current.json']),
  text: z.string().max(65_536),
  sha256: digestSchema,
});
export const agentMaterialHeadingOriginSchema = z.enum(['markdown', 'first-paragraph', 'none']);
/** A controlled read adds only the source of the canonical heading. In a
 *  heading-less document that heading aliases paragraph zero; equality alone
 *  cannot distinguish it from a real Markdown heading followed by equal text.
 *  The original material vocabulary, paragraph positions and digest stay intact. */
export const accessMaterialDisplaySchema = z.strictObject({
  material: agentAccessMaterialSchema,
  headingOrigin: agentMaterialHeadingOriginSchema,
}).superRefine(({ material, headingOrigin }, ctx) => {
  const { heading, paragraphs } = material;
  const consistent = headingOrigin === 'none'
    ? heading === null && paragraphs.length === 0
    : headingOrigin === 'markdown' ? heading !== null
      : paragraphs.length > 0 && paragraphs[0].length > 0 && heading === paragraphs[0];
  if (!consistent) ctx.addIssue({ code: 'custom', path: ['headingOrigin'],
    message: 'Heading origin must agree with the canonical material sections' });
});
export const accessReadResultSchema = z.union([accessMaterialDisplaySchema, agentAccessMaterialSchema,
  accessReadBoundarySchema]);

/** A revoke answers with the fact, not with a count: "the lease is gone" is the
 *  reading, and a cleanup that failed raises `PATH_RECOVERY` instead (§4.2.2). */
export const accessRevokeViewSchema = z.strictObject({ revoked: z.literal(true) });

// ---- 结果联合 --------------------------------------------------------------
/** Every currently wired release action's result. Publish and rollback share the
 * current pointer fact, while only publish reports its eight checkpoints. */
export const releaseSignedSchema = z.strictObject({
  releaseId: uuidSchema, manifestSha256: digestSchema, safetyReportDigest: digestSchema,
  reviewer: releaseReviewerSchema,
  signedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  recordDigest: z.string().regex(/^[a-f0-9]{32}$/u),
});

export const recoveryGrantIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
export const recoveryWarningViewSchema = z.strictObject({
  warningSha256: digestSchema, warningText: z.string().min(1).max(4096),
  facts: z.array(z.enum(SENSITIVE_RECOVERY_WARNING_FACTS)).length(5),
  recordCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS), valueCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
}).superRefine((value, ctx) => {
  const lines = renderRecoveryWarning(value.recordCount, value.valueCount);
  if (value.facts.some((fact, index) => fact !== SENSITIVE_RECOVERY_WARNING_FACTS[index]) ||
      value.warningText !== SENSITIVE_RECOVERY_WARNING_FACTS.map(fact => lines[fact]).join('\n'))
    ctx.addIssue({ code: 'custom', message: 'Recovery warning facts/text mismatch' });
});
export const recoveryGrantViewSchema = z.strictObject({
  grantId: recoveryGrantIdSchema, warningSha256: digestSchema,
});
export const recoveryRunViewSchema = z.strictObject({
  recordCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS), valueCount: z.number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  target: z.literal(`${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`),
  containerSha256: digestSchema, operationId: uuidSchema,
});

export const copyPublishRootResultSchema = z.strictObject({ copied: z.literal(true) });

export const releaseResultSchema = z.union([copyPublishRootResultSchema, auditReadViewSchema, auditVerifyViewSchema, recoveryWarningViewSchema, recoveryGrantViewSchema,
  recoveryRunViewSchema, releaseSignedSchema, releasePlanViewSchema, releasePublishedSchema,
  releaseRollbackViewSchema,
  releaseStatusViewSchema, releaseRecoverViewSchema, accessGrantViewSchema,
  accessReadResultSchema, accessRevokeViewSchema]);

/** Named for the reader: the envelope field names the three writable 04a actions
 *  carry, and the digest each one binds (§4.7.1's "carry the digest you read").
 *  Written as data so the channel test can assert it, and so the four write
 *  actions cannot drift apart one at a time. */
export const RELEASE_WRITE_ACTIONS = Object.freeze(['release.publish', 'release.rollback',
  'release.recover', 'access.grant', 'access.revoke', 'release.sign', 'recovery.confirm', 'recovery.run'] as const);
export const RELEASE_PROVENANCE_KEYS = PUBLISH_PROVENANCE_KEYS;
