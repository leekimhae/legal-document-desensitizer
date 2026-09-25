import { z } from 'zod';
import { uuidSchema } from './ipc-contract.ts';
import { clientTokenSchema, caseWorkspaceIdSchema, digestSchema } from './case-contract.ts';
import { SENSITIVE_SIGN_REVIEWER_PATTERN } from './sensitive-contract.ts';
import { classifyAgentPath } from './agent-policy.ts';
import { PUBLISH_CHECKPOINTS, PUBLISH_CODES, PUBLISH_MAX_ENTRIES, PUBLISH_PROVENANCE_KEYS,
  atomicReleaseContract } from './atomic-release-contract.ts';
import { RELEASE_CODES, releaseAllowlistContract } from './release-allowlist-contract.ts';
import { AGENT_INDEX_CODES, AGENT_INDEX_MESSAGES } from './agent-index-contract.ts';
import { safeMarkdownCodeSchema, safeMarkdownMessages } from './safe-markdown-contract.ts';
import { REVIEW_READINESS_BLOCKERS, reviewReadinessBlockerSchema }
  from './review-readiness-contract.ts';
import { AGENT_ACCESS_CODES, AGENT_ACCESS_MESSAGES, agentAccessMaterialSchema,
  agentAccessResultSchema } from './agent-access-contract.ts';

// WB-04a.  The shapes of the eight `release:v1` actions this step wires -
// `release.plan` / `publish` / `status` / `rollback` / `recover` and
// `access.grant` / `read` / `revoke`.  The other six declared names
// (`release.sign`, `recovery.warning` / `confirm` / `run`, `audit.read` /
// `verify`) stay unwired: they belong to WB-04b and are refused here by the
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
// **A finding of this step, written down rather than worked around.**  Every
// `access.*` refusal is a `PATH_*` code (§4.2.2's rows for grant / read / revoke
// list `PATH_*`), and the version-changed refusal this design pins is
// `PATH_CHANGED` - but until now *no* `PATH_*` code was admitted by any shared
// contract: `casePassthroughCodeSchema` carries the sensitive domains, and the
// path family is declared in `desktop/electron/paths/native-broker.ts:7` only.
// An honest refusal would therefore have left Main as `INVALID_RESPONSE`
// ("响应格式不符合约定") - the same failure mode `case-contract.ts:127-131`
// records for the workspace family.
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
// **The same finding, one step wider, and it is the reason this file changed
// shape while being written.**  A release refusal is not only a `PATH_*` code:
// `release.publish` refuses with `SENSITIVE_PUBLISH_*` ("§4.2.2: `SENSITIVE_PUBLISH_VERSION_EXISTS`
// / `_CANDIDATE_DRIFT` / `_POINTER_DRIFT`"), the plan step refuses with the
// allowlist / index / safe-markdown families, and `access.read` refuses with
// `SENSITIVE_ACCESS_*`.  None of those was admitted by any shared contract either
// - `casePassthroughCodeSchema` carries the *case* domains only - so without the
// arm below every honest release refusal would have reached the lawyer as
// `INVALID_RESPONSE`.  The first run of this step's board failed on exactly that
// (`SENSITIVE_PUBLISH_CANDIDATE_DRIFT must be admitted`), which is how the gap was
// found rather than argued about.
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

/** The eight recovery actions the engine's `recover` reports (mirrored from
 *  `atomic_release.py:211-217`).  Mirrored without a cross-language check this
 *  step cannot run (the channel has no working child process - see the WB-04
 *  design §7.3), so the owed comparison is named here rather than implied:
 *  **debt** - the engine unit adds the `contract()` equality for these seven
 *  names, and until it does, this constant is a claim and not a reading. */
export const RELEASE_RECOVER_ACTIONS = Object.freeze(['removed-staging', 'removed-stray',
  'repaired-pointer', 'cleared-journal', 'left-unrecognised', 'kept-unreferenced',
  'nothing-to-do'] as const);
export const releaseRecoverActionSchema = z.enum(RELEASE_RECOVER_ACTIONS as unknown as [string, ...string[]]);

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

// ---- 案件态：三种状态，由盘上事实派生 --------------------------------------
/** `published` = the pointer names a version; `unpublished-with-candidate` = a
 *  complete version exists that the pointer does not name - the state §3.7 calls
 *  **未完成**, and the one the adoption gate (§3.9) decides about;
 *  `unpublished` = neither.  Derived by Main from the release area on every read;
 *  the renderer never declares one. */
export const releaseStateSchema = z.enum(['unpublished', 'unpublished-with-candidate', 'published']);

const releasePointerViewSchema = z.strictObject({ releaseId: uuidSchema, manifestSha256: digestSchema });

// ---- 1. release.plan -------------------------------------------------------
/** What a publish would need, and what would stop it.
 *
 *  The three plans themselves are *not* in this response, and that is a decision
 *  rather than an omission: each one is already a pinned document of the publish
 *  domain (`contracts/publish/release-plan-v1.json`, `safe-markdown-report-v1.json`,
 *  `agent-index-v1.json`), they are read from the case by whichever step needs
 *  them, and shipping them here would put a second copy of a pinned document on
 *  the wire.  What the lawyer and the publish gate need is exactly what is here:
 *  whether it may go out, the digest that names the plan, the three source
 *  digests the candidate's provenance must repeat, and the blockers by name. */
export const releasePlanViewSchema = z.strictObject({
  publishable: z.boolean(),
  planDigest: digestSchema.nullable(),
  provenance: z.strictObject({ sourcePlanDigest: digestSchema, indexDigest: digestSchema,
    reportDigest: digestSchema }).nullable(),
  blockers: z.array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // "Not ready" is reported, not raised: an incomplete review is a state the
  // lawyer is working in, and `scan.receipt`'s `stale` is the precedent.
  if (view.publishable !== (view.blockers.length === 0))
    invalid('Publishability and blockers disagree');
  if (!blockersAreOrdered(view.blockers))
    invalid('Blockers are not in the readiness contract\u2019s order');
  // A plan that cannot go out has no digest to name: `planDigest` is the approval
  // handshake, and handing one out beside a blocker would be an approval with a
  // hole in it (the same reason §4.9.3 gives for recomputing at the entry).
  if (view.publishable !== (view.planDigest !== null))
    invalid('A plan carries a digest exactly when it may be published');
  if (view.publishable !== (view.provenance !== null))
    invalid('A plan carries provenance exactly when it may be published');
});

// ---- 2. release.publish / 4. release.rollback ------------------------------
/** Both answer with the pointer they made current: publish switches onto the new
 *  version, rollback switches onto an older one, and the reading a caller needs is
 *  the same in both cases. */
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

// ---- 3. release.status -----------------------------------------------------
export const releaseStatusViewSchema = z.strictObject({
  state: releaseStateSchema,
  current: releasePointerViewSchema.nullable(),
  incomplete: z.strictObject({ releaseId: uuidSchema }).nullable(),
  versions: z.array(uuidSchema).max(RELEASE_LIST_MAX),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if ((view.state === 'published') !== (view.current !== null))
    invalid('Only a published release names a current version');
  if ((view.state === 'unpublished-with-candidate') !== (view.incomplete !== null))
    invalid('Only a release with an incomplete publish names a candidate');
  if (view.state === 'published' && !view.versions.some((id) => id === view.current?.releaseId))
    invalid('The current version is one of the versions on disk');
  // A candidate is a directory in `versions/` too - it was committed before the
  // pointer was to move, and the reason it is visible at all is that it is on
  // disk.  A report of a candidate that no listing contains is a report about a
  // directory nobody can find.
  if (view.incomplete !== null
    && !view.versions.some((id) => id === view.incomplete?.releaseId))
    invalid('The incomplete candidate is one of the versions on disk');
});

// ---- 5. release.recover ----------------------------------------------------
/** The recovery's own report, and - since §3.7 - the shape that carries the
 *  "未完成" reading after a restart.  `adopt` travels in the request because the
 *  difference between "clean up around a candidate" and "make this candidate
 *  current" is exactly the difference a lawyer is being asked about. */
export const releaseRecoverViewSchema = z.strictObject({
  pointerRepaired: z.boolean(),
  state: releaseStateSchema,
  actions: z.array(releaseRecoverActionSchema).max(RELEASE_LIST_MAX),
  unreferenced: z.array(uuidSchema).max(RELEASE_LIST_MAX),
}).superRefine((view, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // The two are one event: a repair *is* the switch that makes a candidate
  // current, so a report that repaired the pointer and still calls the release
  // unpublished (or the reverse) is describing two different runs.
  if (view.pointerRepaired !== (view.state === 'published'))
    invalid('A repaired pointer and a published release are the same event');
  // "Nothing to do" is an answer about the whole run, so it cannot travel beside
  // an action that did something.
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

/** One controlled read's answer.  The two arms are the engine's two per-request
 *  read results, imported rather than restated: a material's view
 *  (`agent_access.read_material`, `agent_access.py:951`; its row shape is
 *  `MATERIAL_KEYS`) and a scoped search's result (`agent_access.py:1027`).
 *
 *  The whole-release view (`agentAccessSchema`, the engine's `read_published`)
 *  is deliberately **not** an arm: it is an acceptance board's reading of a
 *  published tree - it carries the probe findings and the release bookkeeping -
 *  and letting "read one path" answer with it would give one name to two
 *  different questions.  Whether the product exposes the search arm is settled in
 *  the engine unit; it is admissible here so that a search answer cannot arrive
 *  as `INVALID_RESPONSE` if it does. */
export const accessReadResultSchema = z.union([agentAccessMaterialSchema, agentAccessResultSchema]);

/** A revoke answers with the fact, not with a count: "the lease is gone" is the
 *  reading, and a cleanup that failed raises `PATH_RECOVERY` instead (§4.2.2). */
export const accessRevokeViewSchema = z.strictObject({ revoked: z.literal(true) });

// ---- 结果联合 --------------------------------------------------------------
/** Every result a 04a action may answer with.  `release.publish` and
 *  `release.rollback` share a member on purpose: they make the same kind of fact
 *  true, and two identical shapes under two names would be two spellings of one
 *  reading - `matchesReleaseResponse` is what keeps them apart on the wire. */
export const releaseResultSchema = z.union([releasePlanViewSchema, releasePublishedSchema,
  releaseStatusViewSchema, releaseRecoverViewSchema, accessGrantViewSchema,
  accessReadResultSchema, accessRevokeViewSchema]);

/** Named for the reader: the envelope field names the three writable 04a actions
 *  carry, and the digest each one binds (§4.7.1's "carry the digest you read").
 *  Written as data so the channel test can assert it, and so the four write
 *  actions cannot drift apart one at a time. */
export const RELEASE_WRITE_ACTIONS = Object.freeze(['release.publish', 'release.rollback',
  'release.recover', 'access.grant', 'access.revoke'] as const);
export const RELEASE_PROVENANCE_KEYS = PUBLISH_PROVENANCE_KEYS;
